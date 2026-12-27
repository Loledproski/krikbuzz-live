import 'dotenv/config';
import express, { type NextFunction, type Request, type Response } from 'express';
import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import {
  computeLeaderboard,
  computeMatchAnalytics,
  computeMatchScorecard,
  isOverLocked,
} from './src/shared/cricketEngine';
import type { ChatMessage, PredictionBucket, PredictionRecord } from './src/shared/types';
import {
  claimFirstAdmin,
  ensureEnvAdminUser,
  isAdminConfigured,
  loginUser,
  registerFan,
  requireAdmin,
  requireAuth,
  resolveAuthenticatedUserAsync,
  type AuthedRequest,
} from './src/server/auth.ts';
import { answerMatchQuestion, moderateChatMessage } from './src/server/gemini.ts';
import { migratePostgresSchema } from './src/db/index.ts';
import { matchBus } from './src/server/pubsub.ts';
import {
  fetchRealMatchGroundedLineup,
  getCachedRealMatchGroundedLineup,
  getLastSeriesDebugInfo,
  getRealMatchDetail,
  getRealMatches,
  getRealMatchParityAudit,
  stopRealMatchesScheduler,
} from './src/server/realMatches.ts';
import { simulator, type SimulateForceEvent } from './src/server/simulator.ts';
import { store } from './src/server/store.ts';
import { MatchWebSocketHub } from './src/server/wsHub.ts';

const PORT = Number.parseInt(process.env.PORT ?? '3000', 10) || 3000;
const IS_PROD = process.env.NODE_ENV === 'production';

// Sliding-window rate limiter for chat: 5 messages per 10 seconds per user
const chatTimestampsByUser = new Map<string, number[]>();
const CHAT_LIMIT_MAX = 5;
const CHAT_LIMIT_WINDOW_MS = 10_000;

function checkChatRateLimit(userId: string): { allowed: boolean; retryAfterSec: number } {
  const now = Date.now();
  const prev = chatTimestampsByUser.get(userId) ?? [];
  const active = prev.filter((ts) => now - ts < CHAT_LIMIT_WINDOW_MS);
  if (active.length >= CHAT_LIMIT_MAX) {
    const oldest = active[0];
    const retryAfterSec = Math.max(1, Math.ceil((CHAT_LIMIT_WINDOW_MS - (now - oldest)) / 1000));
    chatTimestampsByUser.set(userId, active);
    return { allowed: false, retryAfterSec };
  }
  active.push(now);
  chatTimestampsByUser.set(userId, active);
  return { allowed: true, retryAfterSec: 0 };
}

// Validation schemas
const signupSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(6, 'Password must be at least 6 characters'),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(60),
});

const loginSchema = z.object({
  email: z.string().email('Enter a valid email address'),
  password: z.string().min(1, 'Password is required'),
});

const predictionSchema = z.object({
  innings: z.union([z.literal(1), z.literal(2)]).optional(),
  over: z.number().int().min(1).max(120),
  bucket: z.enum(['0-5', '6-10', '11+']),
});

const chatSchema = z.object({
  text: z.string().trim().min(1, 'Message cannot be empty').max(400, 'Message must be 400 characters or fewer'),
});

const askSchema = z.object({
  question: z.string().trim().min(2, 'Please ask a specific question').max(300, 'Question is too long'),
});

const simulateSchema = z
  .object({
    action: z.enum(['step', 'start', 'stop', 'reset', 'four', 'six', 'wicket', 'wide', 'noball']).optional(),
    intervalMs: z.number().int().min(800).max(10000).optional(),
  })
  .optional();

function asyncHandler(
  fn: (req: AuthedRequest, res: Response, next: NextFunction) => Promise<void> | void
) {
  return (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req as AuthedRequest, res, next)).catch(next);
  };
}

async function createServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '512kb' }));

  // Basic security headers (no X-Frame-Options so AI Studio iframe works seamlessly)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  // --- Required Health Endpoint ---
  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  // --- Auth Endpoints ---
  app.get('/api/auth/admin-status', (_req, res) => {
    res.json({ configured: isAdminConfigured() });
  });

  app.get(
    '/api/auth/me',
    asyncHandler(async (req, res) => {
      const user = await resolveAuthenticatedUserAsync(req);
      if (!user) {
        res.status(401).json({ error: 'Not authenticated' });
        return;
      }
      res.json({ user });
    })
  );

  app.post(
    '/api/auth/signup',
    asyncHandler((req, res) => {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid signup input' });
        return;
      }
      const result = registerFan(parsed.data);
      res.status(201).json(result);
    })
  );

  app.post(
    '/api/auth/login',
    asyncHandler((req, res) => {
      const parsed = loginSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid login input' });
        return;
      }
      const result = loginUser(parsed.data);
      res.json(result);
    })
  );

  // One-time safe admin claim when ADMIN_EMAIL/ADMIN_PASSWORD env vars are not set
  app.post(
    '/api/auth/claim-admin',
    asyncHandler((req, res) => {
      const parsed = signupSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid admin setup input' });
        return;
      }
      const result = claimFirstAdmin(parsed.data);
      res.status(201).json(result);
    })
  );

  // --- Series Standings ---
  app.get('/api/series', (_req, res) => {
    res.json({ series: store.listSeries() });
  });

  // --- Real-World Cricket Matches (Primary: CricAPI, Fallback: Gemini Google Search grounding, cached in PostgreSQL) ---
  app.get(
    '/api/real-matches',
    asyncHandler(async (req, res) => {
      const phase = typeof req.query.phase === 'string' ? req.query.phase : undefined;
      const format = typeof req.query.format === 'string' ? req.query.format : undefined;
      const q = typeof req.query.q === 'string' ? req.query.q : undefined;
      const data = await getRealMatches({ phase, format, q });
      res.json(data);
    })
  );

  app.post(
    '/api/real-matches/refresh',
    asyncHandler(async (_req, res) => {
      const data = await getRealMatches({ forceRefresh: true });
      res.json(data);
    })
  );

  app.get(
    '/api/real-matches/parity',
    asyncHandler(async (_req, res) => {
      const report = await getRealMatchParityAudit();
      res.json({ ...report, seriesLoaded: getLastSeriesDebugInfo() });
    })
  );

  app.get(
    '/api/real-matches/:id/detail',
    asyncHandler(async (req, res) => {
      const matchId = decodeURIComponent(String(req.params.id));
      const detail = await getRealMatchDetail(matchId);
      res.json(detail);
    })
  );

  app.get(
    '/api/real-matches/:id/lineup-search',
    asyncHandler(async (req, res) => {
      const matchId = decodeURIComponent(String(req.params.id));
      const cached = getCachedRealMatchGroundedLineup(matchId);
      res.json({ cached: Boolean(cached), lineup: cached });
    })
  );

  app.post(
    '/api/real-matches/:id/lineup-search',
    asyncHandler(async (req, res) => {
      const matchId = decodeURIComponent(String(req.params.id));
      const forceRefresh = req.body?.refresh === true;
      const lineup = await fetchRealMatchGroundedLineup(matchId, { forceRefresh });
      res.json(lineup);
    })
  );

  // --- Protected Admin Overview ---
  app.get(
    '/api/admin/overview',
    requireAdmin,
    asyncHandler((_req, res) => {
      const demo = store.getMatch('demo');
      const demoScorecard = demo ? computeMatchScorecard(demo, store.getBalls('demo')) : null;
      const matches = store.listMatches().map((m) => {
        const sc = computeMatchScorecard(m, store.getBalls(m.id));
        return {
          id: m.id,
          title: m.title,
          format: m.format,
          status: sc.status,
          simulatorRunning: m.simulatorRunning,
          simulatorIntervalMs: m.simulatorIntervalMs,
          lastSeq: sc.lastSeq,
          connectedFans: wsHub.getConnectedCount(m.id),
          loopCount: m.loopCount,
        };
      });
      res.json({
        demo,
        demoScorecard,
        matches,
        connectedTotal: wsHub.getTotalConnectedClients(),
        storage: store.getStats(),
        busMode: matchBus.mode,
        realMatchesConfigured: Boolean(process.env.CRICKET_API_KEY?.trim()),
      });
    })
  );

  // --- Matches & Scorecard ---
  app.get('/api/matches', (req, res) => {
    const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toLowerCase() : '';
    const formatFilter = typeof req.query.format === 'string' ? req.query.format.trim().toLowerCase() : '';
    const seriesFilter = typeof req.query.seriesId === 'string' ? req.query.seriesId.trim() : '';

    const matches = store
      .listMatches()
      .map((m) => {
        const balls = store.getBalls(m.id);
        const scorecard = computeMatchScorecard(m, balls);
        return {
          ...m,
          status: scorecard.status,
          resultText: scorecard.resultText,
          scorecard,
          connectedFans: wsHub.getConnectedCount(m.id),
        };
      })
      .filter((m) => {
        if (statusFilter && statusFilter !== 'all') {
          if (statusFilter === 'live') {
            if (m.status !== 'live' && m.status !== 'innings_break') return false;
          } else if (m.status !== statusFilter) {
            return false;
          }
        }
        if (formatFilter && formatFilter !== 'all' && m.format.toLowerCase() !== formatFilter) {
          return false;
        }
        if (seriesFilter && seriesFilter !== 'all' && m.seriesId !== seriesFilter) {
          return false;
        }
        return true;
      });
    res.json({ matches });
  });

  app.get('/api/matches/:id', (req, res) => {
    const matchId = String(req.params.id);
    const match = store.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: `Match '${matchId}' not found.` });
      return;
    }
    const balls = store.getBalls(matchId);
    const scorecard = computeMatchScorecard(match, balls);
    const inningsSummaries = store.getInningsSummaries(matchId);
    res.json({
      match,
      scorecard,
      inningsSummaries,
      connectedFans: wsHub.getConnectedCount(matchId),
    });
  });

  app.get('/api/matches/:id/analytics', (req, res) => {
    const matchId = String(req.params.id);
    const match = store.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: `Match '${matchId}' not found.` });
      return;
    }
    const balls = store.getBalls(matchId);
    const analytics = computeMatchAnalytics(match, balls);
    res.json({ analytics });
  });

  app.get('/api/matches/:id/balls', (req, res) => {
    const matchId = String(req.params.id);
    const match = store.getMatch(matchId);
    if (!match) {
      res.status(404).json({ error: `Match '${matchId}' not found.` });
      return;
    }
    const sinceRaw = req.query.since;
    const since =
      typeof sinceRaw === 'string' && sinceRaw.trim() !== ''
        ? Math.max(0, Number.parseInt(sinceRaw, 10) || 0)
        : 0;
    const balls = store.getBallsSince(matchId, since);
    res.json({
      balls,
      latestSeq: match.lastSeq,
    });
  });

  // --- Predictions & Leaderboard ---
  app.get(
    '/api/matches/:id/predictions',
    asyncHandler(async (req, res) => {
      const matchId = String(req.params.id);
      const match = store.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: `Match '${matchId}' not found.` });
        return;
      }
      const balls = store.getBalls(matchId);
      const scorecard = computeMatchScorecard(match, balls);
      const allPreds = store.getPredictions(matchId);
      const user = await resolveAuthenticatedUserAsync(req);
      const myPredictions = user
        ? allPreds.filter((p) => p.userId === user.id).sort((a, b) => b.over - a.over || b.innings - a.innings)
        : [];

      res.json({
        predictions: myPredictions,
        nextPredictableInnings: scorecard.nextPredictableInnings,
        nextPredictableOver: scorecard.nextPredictableOver,
        totalPredictionsCount: allPreds.length,
      });
    })
  );

  app.post(
    '/api/matches/:id/predictions',
    requireAuth,
    asyncHandler((req: AuthedRequest, res) => {
      const matchId = String(req.params.id);
      const match = store.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: `Match '${matchId}' not found.` });
        return;
      }
      const parsed = predictionSchema.safeParse({
        innings: req.body?.innings !== undefined ? Number(req.body.innings) : undefined,
        over: Number(req.body?.over),
        bucket: req.body?.bucket,
      });
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid prediction payload.' });
        return;
      }

      const balls = store.getBalls(matchId);
      const scorecard = computeMatchScorecard(match, balls);
      const innings: 1 | 2 = parsed.data.innings ?? (scorecard.currentInnings === 1 ? 1 : 2);
      const { over, bucket } = parsed.data;

      if (over > match.totalOvers) {
        res.status(400).json({ error: `Over must be between 1 and ${match.totalOvers}.` });
        return;
      }

      // Lock enforcement: once the over has started, reject predictions
      if (isOverLocked(balls, innings, over, scorecard.status)) {
        res.status(409).json({
          error: `Predictions for Innings ${innings}, Over ${over} are locked because that over has already started.`,
        });
        return;
      }

      const existing = store.getPredictions(matchId).find(
        (p) => p.userId === req.user!.id && p.innings === innings && p.over === over
      );
      if (existing) {
        res.status(409).json({
          error: `You have already predicted '${existing.bucket}' for Innings ${innings}, Over ${over}.`,
        });
        return;
      }

      const record: PredictionRecord = {
        id: `pred-${crypto.randomUUID()}`,
        matchId,
        userId: req.user!.id,
        userName: req.user!.name,
        innings,
        over,
        bucket: bucket as PredictionBucket,
        status: 'pending',
        actualRuns: null,
        actualBucket: null,
        pointsAwarded: 0,
        createdAt: new Date().toISOString(),
        scoredAt: null,
      };
      store.addPrediction(matchId, record);

      const leaderboard = computeLeaderboard(store.getPredictions(matchId));
      matchBus.publish(matchId, {
        type: 'leaderboard',
        matchId,
        leaderboard,
      });

      res.status(201).json({ prediction: record, leaderboard });
    })
  );

  app.get('/api/matches/:id/leaderboard', (req, res) => {
    const matchId = String(req.params.id);
    if (!store.getMatch(matchId)) {
      res.status(404).json({ error: `Match '${matchId}' not found.` });
      return;
    }
    const leaderboard = computeLeaderboard(store.getPredictions(matchId));
    res.json({ leaderboard });
  });

  // --- Fan Chat (Realtime + 5 msgs / 10s rate limit + AI Moderation HTTP 422) ---
  app.get('/api/matches/:id/chat', (req, res) => {
    const matchId = String(req.params.id);
    if (!store.getMatch(matchId)) {
      res.status(404).json({ error: `Match '${matchId}' not found.` });
      return;
    }
    res.json({ messages: store.getChatMessages(matchId, 100) });
  });

  app.post(
    '/api/matches/:id/chat',
    requireAuth,
    asyncHandler(async (req: AuthedRequest, res) => {
      const matchId = String(req.params.id);
      if (!store.getMatch(matchId)) {
        res.status(404).json({ error: `Match '${matchId}' not found.` });
        return;
      }

      const parsed = chatSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid message text.' });
        return;
      }

      // Rate limit: 5 messages per 10 seconds per authenticated fan
      const rate = checkChatRateLimit(req.user!.id);
      if (!rate.allowed) {
        res.setHeader('Retry-After', String(rate.retryAfterSec));
        res.status(429).json({
          error: `Rate limit reached: maximum 5 messages per 10 seconds. Try again in ${rate.retryAfterSec}s.`,
          retryAfterSec: rate.retryAfterSec,
        });
        return;
      }

      // AI Moderation check (blocks abusive content with HTTP 422)
      const mod = await moderateChatMessage(parsed.data.text);
      if (!mod.allowed) {
        res.status(422).json({
          error: mod.reason ?? 'Message blocked by AI moderation.',
          moderated: true,
        });
        return;
      }

      const message: ChatMessage = {
        id: `chat-${crypto.randomUUID()}`,
        matchId,
        userId: req.user!.id,
        userName: req.user!.name,
        role: req.user!.role,
        text: parsed.data.text,
        timestamp: new Date().toISOString(),
      };
      store.appendChatMessage(matchId, message);
      matchBus.publish(matchId, {
        type: 'chat',
        matchId,
        message,
      });

      res.status(201).json({ message });
    })
  );

  // --- Ask the Match (Grounded AI Q&A) ---
  app.post(
    '/api/matches/:id/ask',
    asyncHandler(async (req, res) => {
      const matchId = String(req.params.id);
      const match = store.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: `Match '${matchId}' not found.` });
        return;
      }
      const parsed = askSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid question.' });
        return;
      }

      const balls = store.getBalls(matchId);
      const scorecard = computeMatchScorecard(match, balls);
      const answer = await answerMatchQuestion({
        question: parsed.data.question,
        match,
        scorecard,
        balls,
      });
      res.json(answer);
    })
  );

  // --- Admin-Only Simulator Endpoint ---
  app.post(
    '/api/matches/:id/simulate',
    requireAdmin,
    asyncHandler((req: AuthedRequest, res) => {
      const matchId = String(req.params.id);
      const match = store.getMatch(matchId);
      if (!match) {
        res.status(404).json({ error: `Match '${matchId}' not found.` });
        return;
      }

      const parsed = simulateSchema.safeParse(req.body);
      if (!parsed.success) {
        res.status(400).json({ error: 'Invalid simulation command.' });
        return;
      }

      const action = parsed.data?.action ?? 'step';
      const intervalMs = parsed.data?.intervalMs;

      if (action === 'stop') {
        simulator.stop(matchId);
        const updated = store.getMatch(matchId)!;
        matchBus.publish(matchId, { type: 'match_status', matchId, match: updated });
        res.json({ ok: true, action, match: updated });
        return;
      }

      if (action === 'start') {
        const updated = simulator.resume(intervalMs, matchId)!;
        matchBus.publish(matchId, { type: 'match_status', matchId, match: updated });
        res.json({ ok: true, action, match: updated });
        return;
      }

      if (action === 'reset') {
        const reset = simulator.resetLiveMatch(matchId);
        const resetBalls = store.getBalls(matchId);
        res.json({ ok: true, action, match: reset.match, scorecard: computeMatchScorecard(reset.match, resetBalls) });
        return;
      }

      const forceEvent: SimulateForceEvent | undefined =
        action === 'four' || action === 'six' || action === 'wicket' || action === 'wide' || action === 'noball'
          ? action
          : undefined;

      const ball = simulator.stepBall(matchId, forceEvent);
      const updated = store.getMatch(matchId)!;
      const scorecard = computeMatchScorecard(updated, store.getBalls(matchId));
      res.json({ ok: true, action, ball, match: updated, scorecard });
    })
  );

  // Error handler returning clean JSON for API errors
  app.use((err: Error & { status?: number }, req: Request, res: Response, next: NextFunction) => {
    if (res.headersSent) {
      next(err);
      return;
    }
    if (req.path.startsWith('/api/')) {
      const status = typeof err.status === 'number' ? err.status : 500;
      if (status >= 500) {
        console.error(`[api error] ${req.method} ${req.path}:`, err.message);
      }
      res.status(status).json({ error: err.message || 'Internal server error.' });
      return;
    }
    next(err);
  });

  const server = http.createServer(app);
  const wsHub = new MatchWebSocketHub(server);

  // Mount Vite dev middleware in development, or serve built dist/ in production
  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    if (fs.existsSync(distDir)) {
      app.use(express.static(distDir));
      app.get('*', (req, res, next) => {
        if (req.path.startsWith('/api/') || req.path.startsWith('/ws')) {
          next();
          return;
        }
        res.sendFile(path.join(distDir, 'index.html'));
      });
    }
  }

  // Create/update SQL tables before loading the durable match store.
  await migratePostgresSchema();

  // Initialize PostgreSQL store (loads persisted matches, users, balls, predictions, chat)
  await store.initialize();
  ensureEnvAdminUser();

  // Boot the always-live looping demo match simulator (and simulated live fixtures)
  simulator.start();

  server.listen(PORT, '0.0.0.0', () => {
    console.log(
      `[krikbuzz-live] Server listening on http://localhost:${PORT} (mode: ${IS_PROD ? 'prod' : 'dev'}, db: ${store.isDatabaseConnected() ? 'postgres' : 'memory'}, bus: ${matchBus.mode})`
    );
  });

  const shutdown = () => {
    stopRealMatchesScheduler();
    simulator.stop();
    wsHub.close();
    server.close(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

createServer().catch((err) => {
  console.error('[krikbuzz-live] Fatal startup error:', err);
  process.exit(1);
});
