import { drizzle } from 'drizzle-orm/node-postgres';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { Pool, type PoolClient } from 'pg';
import path from 'node:path';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

const TRANSIENT_PG_PATTERN =
  /Connection terminated|ECONNRESET|ETIMEDOUT|EPIPE|57P01|57P02|57P03|08001|08003|08006|53300|client has encountered a connection error|server closed the connection unexpectedly|too many clients/i;

export function isTransientPostgresError(err: unknown): boolean {
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current; depth += 1) {
    const e = current as { code?: unknown; message?: unknown; cause?: unknown };
    const code = typeof e.code === 'string' ? e.code : '';
    const msg = current instanceof Error ? current.message : String(e.message ?? current);
    if (TRANSIENT_PG_PATTERN.test(code) || TRANSIENT_PG_PATTERN.test(msg)) {
      return true;
    }
    current = e.cause;
  }
  return false;
}

export function formatPostgresError(err: unknown): string {
  const parts: string[] = [];
  let current: unknown = err;
  for (let depth = 0; depth < 5 && current; depth += 1) {
    const e = current as { code?: unknown; message?: unknown; cause?: unknown };
    const code = typeof e.code === 'string' ? e.code : '';
    const msg = current instanceof Error ? current.message : String(e.message ?? current);
    if (msg) parts.push(code ? `[${code}] ${msg}` : msg);
    current = e.cause;
  }
  return parts.join(' <- ') || 'Unknown database error';
}

const guardedClients = new WeakSet<PoolClient>();

export const isPostgresConfigured = (): boolean =>
  Boolean(
    process.env['SQL_HOST'] &&
      process.env['SQL_USER'] &&
      process.env['SQL_PASSWORD'] &&
      process.env['SQL_DB_NAME']
  );

export const createPool = () => {
  if (!global._postgresPool) {
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      connectionTimeoutMillis: 15000,
      idleTimeoutMillis: 10000,
      keepAlive: true,
      keepAliveInitialDelayMillis: 5000,
      allowExitOnIdle: true,
    });

    global._postgresPool.on('error', (err) => {
      if (isTransientPostgresError(err)) {
        console.warn('[db] Idle PostgreSQL connection reset; pool will reconnect automatically:', err.message);
        return;
      }
      console.error('[db] Unexpected error on idle PostgreSQL pool client:', err.message);
    });

    // Guard checked-out clients (e.g. during db.transaction) so sudden Cloud SQL
    // disconnects never bubble up as an unhandled EventEmitter 'error' crash.
    global._postgresPool.on('connect', (client) => {
      if (guardedClients.has(client)) return;
      guardedClients.add(client);
      client.on('error', (err) => {
        if (isTransientPostgresError(err)) {
          console.warn('[db] PostgreSQL client connection reset; retrying on a fresh connection:', err.message);
          return;
        }
        console.error('[db] PostgreSQL client connection error:', err.message);
      });
    });
  }
  return global._postgresPool;
};

const pool = createPool();
export const db = drizzle(pool, { schema });

/**
 * Apply checked-in Drizzle migrations before the store reads or writes data.
 * This keeps a newly provisioned Render database from silently falling back
 * to memory because its tables have not been created yet.
 */
export async function migratePostgresSchema(): Promise<void> {
  if (!isPostgresConfigured()) return;
  await migrate(db, { migrationsFolder: path.resolve(process.cwd(), 'drizzle') });
}
