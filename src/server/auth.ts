import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import type { NextFunction, Request, Response } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { store, toPublicUser, type StoredUser } from './store.ts';
import type { PublicUser, UserRole } from '../shared/types.ts';

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.trim().length >= 16
    ? process.env.SESSION_SECRET.trim()
    : crypto.randomBytes(32).toString('hex');

interface TokenPayload {
  sub: string;
  email: string;
  role: UserRole;
  exp: number;
}

export interface AuthedRequest extends Request {
  user?: PublicUser;
}

function base64UrlEncode(input: string): string {
  return Buffer.from(input, 'utf-8').toString('base64url');
}

function base64UrlDecode(input: string): string {
  return Buffer.from(input, 'base64url').toString('utf-8');
}

export function hashPassword(password: string): string {
  return bcrypt.hashSync(password, 10);
}

export function verifyPassword(password: string, hash: string | null): boolean {
  if (!hash) return false;
  return bcrypt.compareSync(password, hash);
}

export function issueToken(user: StoredUser | PublicUser): string {
  const payload: TokenPayload = {
    sub: user.id,
    email: user.email,
    role: user.role,
    exp: Date.now() + TOKEN_TTL_MS,
  };
  const encoded = base64UrlEncode(JSON.stringify(payload));
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(encoded)
    .digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyToken(token: string): TokenPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expectedSig = crypto
      .createHmac('sha256', SESSION_SECRET)
      .update(encoded)
      .digest('base64url');
    const sigBuf = Buffer.from(sig, 'utf-8');
    const expBuf = Buffer.from(expectedSig, 'utf-8');
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      return null;
    }
    const payload = JSON.parse(base64UrlDecode(encoded)) as TokenPayload;
    if (!payload.sub || typeof payload.exp !== 'number' || payload.exp < Date.now()) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || typeof header !== 'string') return null;
  const match = header.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

export function getEnvAdminConfig(): { email: string; password: string } | null {
  const email = process.env.ADMIN_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_PASSWORD?.trim();
  if (email && password && password.length >= 6) {
    return { email, password };
  }
  return null;
}

export function isAdminConfigured(): boolean {
  return Boolean(getEnvAdminConfig()) || store.isAdminClaimed();
}

export function ensureEnvAdminUser(): void {
  const envAdmin = getEnvAdminConfig();
  if (!envAdmin) return;
  const existing = store.findUserByEmail(envAdmin.email);
  if (existing) {
    store.updateUser(existing.id, {
      role: 'admin',
      passwordHash: hashPassword(envAdmin.password),
    });
    return;
  }
  store.createUser({
    id: `adm-${crypto.randomUUID()}`,
    uid: null,
    email: envAdmin.email,
    name: 'Match Admin',
    passwordHash: hashPassword(envAdmin.password),
    role: 'admin',
    createdAt: new Date().toISOString(),
  });
}

/**
 * Resolves either an app-issued HMAC/JWT Bearer token (contract signup/login)
 * OR a cryptographically verified Firebase ID token (Google Sign-In).
 */
export async function resolveAuthenticatedUserAsync(req: Request): Promise<PublicUser | null> {
  const token = extractBearerToken(req);
  if (!token) return null;

  // 1. Check app-issued signed token (2 segments: payload.sig)
  if (token.split('.').length === 2) {
    const payload = verifyToken(token);
    if (!payload) return null;
    const stored = store.findUserById(payload.sub);
    return stored ? toPublicUser(stored) : null;
  }

  // 2. Otherwise verify Firebase ID token (3-segment JWT)
  try {
    const decoded = await adminAuth.verifyIdToken(token);
    const email = decoded.email ?? `${decoded.uid}@users.krikbuzz.live`;
    const name = decoded.name ?? email.split('@')[0];
    const stored = await store.upsertFirebaseUser({ uid: decoded.uid, email, name });
    return toPublicUser(stored);
  } catch {
    return null;
  }
}

export function resolveAuthenticatedUser(req: Request): PublicUser | null {
  const token = extractBearerToken(req);
  if (!token) return null;
  const payload = verifyToken(token);
  if (!payload) return null;
  const stored = store.findUserById(payload.sub);
  return stored ? toPublicUser(stored) : null;
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  void resolveAuthenticatedUserAsync(req)
    .then((user) => {
      if (!user) {
        res.status(401).json({ error: 'Authentication required. Please sign in.' });
        return;
      }
      req.user = user;
      next();
    })
    .catch(() => {
      res.status(401).json({ error: 'Authentication required. Please sign in.' });
    });
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  void resolveAuthenticatedUserAsync(req)
    .then((user) => {
      if (!user) {
        res.status(401).json({ error: 'Authentication required.' });
        return;
      }
      if (user.role !== 'admin') {
        res.status(403).json({ error: 'Admin access required for this action.' });
        return;
      }
      req.user = user;
      next();
    })
    .catch(() => {
      res.status(401).json({ error: 'Authentication required.' });
    });
}

export function registerFan(params: { email: string; password: string; name: string }): {
  user: PublicUser;
  token: string;
} {
  const normalizedEmail = params.email.trim().toLowerCase();
  const existing = store.findUserByEmail(normalizedEmail);
  if (existing) {
    throw Object.assign(new Error('An account with this email already exists.'), { status: 409 });
  }
  const stored: StoredUser = {
    id: `usr-${crypto.randomUUID()}`,
    uid: null,
    email: normalizedEmail,
    name: params.name.trim(),
    passwordHash: hashPassword(params.password),
    role: 'fan',
    createdAt: new Date().toISOString(),
  };
  store.createUser(stored);
  return { user: toPublicUser(stored), token: issueToken(stored) };
}

export function claimFirstAdmin(params: { email: string; password: string; name: string }): {
  user: PublicUser;
  token: string;
} {
  if (getEnvAdminConfig()) {
    throw Object.assign(
      new Error('Admin credentials are already configured via environment secrets.'),
      { status: 409 }
    );
  }
  if (store.isAdminClaimed()) {
    throw Object.assign(
      new Error('An admin account has already been claimed on this server.'),
      { status: 409 }
    );
  }
  const normalizedEmail = params.email.trim().toLowerCase();
  const existing = store.findUserByEmail(normalizedEmail);
  if (existing) {
    throw Object.assign(new Error('This email is already registered.'), { status: 409 });
  }
  const stored: StoredUser = {
    id: `adm-${crypto.randomUUID()}`,
    uid: null,
    email: normalizedEmail,
    name: params.name.trim(),
    passwordHash: hashPassword(params.password),
    role: 'admin',
    createdAt: new Date().toISOString(),
  };
  store.createUser(stored);
  store.markAdminClaimed();
  return { user: toPublicUser(stored), token: issueToken(stored) };
}

export function loginUser(params: { email: string; password: string }): {
  user: PublicUser;
  token: string;
} {
  const normalizedEmail = params.email.trim().toLowerCase();
  const stored = store.findUserByEmail(normalizedEmail);
  if (!stored || !verifyPassword(params.password, stored.passwordHash)) {
    throw Object.assign(new Error('Invalid email or password.'), { status: 401 });
  }
  return { user: toPublicUser(stored), token: issueToken(stored) };
}
