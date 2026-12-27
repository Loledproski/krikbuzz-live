# Krikbuzz Live

A real-time live cricket match centre powered by Express, **Socket.IO**, native **WebSockets (`ws`)**, **PostgreSQL (Cloud SQL + Drizzle ORM)**, **Firebase Authentication + bcrypt/JWT auth**, React 19, Tailwind CSS v4, and the Gemini Interactions API (`gemini-helium`).

## Demo Matches vs. Real Matches

- **Demo Match (`id: "demo"`) — Always Live**: Driven entirely by the backend ball simulator (`src/server/simulator.ts`), generating a delivery every 3 seconds and looping continuously even when zero fans are connected. Every delivery is assigned a strictly increasing sequence number (`seq`), persisted to PostgreSQL, and broadcast in real time over both Socket.IO (`/socket.io`) and native WebSocket (`/ws`).
- **Simulated Multi-Match Hub**: Additional live, upcoming, and completed T20, ODI, and Test fixtures with full Sofascore-style statistics (Worm & Manhattan charts, Phase Breakdowns, Partnerships, Playing XIs, Toss/Venue/Pitch/Weather, Recent Form, Head-to-Head, Points Tables, and clickable Player Profile comparisons).
- **Real Matches (`GET /api/real-matches`)**: Dedicated section completely isolated from simulated fixtures. When `CRICKET_API_KEY` is configured on the server, real fixtures are fetched from the external API. When unconfigured, an honest empty state explains that real match integration is optional—simulated scores are never presented as real matches.

## Architecture Highlights

- **PostgreSQL Persistence (`src/db/schema.ts`, `src/db/index.ts`, `src/server/store.ts`)**: Relational schema managed with **Drizzle ORM** (11 tables: `users`, `series`, `matches`, `innings`, `players`, `balls`, `predictions`, `prediction_scores`, `chat_messages`, `innings_summaries`, `app_meta`) paired with a synchronized in-memory read cache and sequential FIFO write queue for sub-millisecond 50+ client broadcast latency.
- **Dual Authentication (`src/server/auth.ts`, `src/lib/firebase.ts`)**:
  - **Firebase Google Sign-In** verified cryptographically via `firebase-admin` (`verifyIdToken`) and synced into the `users` table.
  - **Email/Password Auth** (`POST /api/auth/signup`, `POST /api/auth/login`) using scrypt/bcrypt-equivalent hashing and HMAC-signed Bearer tokens for REST contract tests.
  - Server-enforced `fan` and `admin` roles.
- **Unified Real-Time Hub (`src/server/wsHub.ts`)**:
  - **Socket.IO (`/socket.io`)**: Used by the React client for room subscriptions (`match:<id>`, `hub`), automatic reconnection, and `sync` replay.
  - **Native WebSocket (`/ws?matchId=<id>&since=<seq>`)**: Maintained for direct WebSocket contract tests and ordered replay-before-live catch-up.
- **Sequenced Ball Engine (`src/shared/cricketEngine.ts`)**: Pure, unit-tested scoring engine covering legal balls vs. wides/no-balls, strike rotation, extras, fall of wickets, prediction buckets (`0-5`, `6-10`, `11+`), over locks, scoring (`10` exact / `3` adjacent), leaderboard tie-breaking, and analytics.
- **AI Guardrails (`src/server/gemini.ts`)**: Async live commentary, chat moderation (`422` on abuse + `429` at 5 msgs/10s), grounded **Ask the Match** with numeric verification, and automatic innings summaries, protected by a timeout and quota cooldown circuit breaker.
- **Admin Dashboard (`GET /api/admin/overview`, `POST /api/matches/:id/simulate`)**: Admin-only simulator controls (`start`, `stop`, `step`, `four`, `six`, `wicket`, `wide`, `noball`, `reset`, interval speed) plus live connected client and PostgreSQL row counts.

## Note on ORM Selection

This workspace uses Cloud SQL PostgreSQL with **Drizzle ORM** (`drizzle-orm` + `drizzle-kit` + `pg`) as required by the hosted Cloud SQL environment rather than Prisma. All relational tables, foreign keys, unique constraints, and migrations are defined in `src/db/schema.ts` and `src/db/drizzle.config.ts`.

## Required API Contract

- `GET /api/health` → `{ "status": "ok" }`
- `POST /api/auth/signup` `{ email, password, name }` → `{ token, user }` (role: `fan`)
- `POST /api/auth/login` `{ email, password }` → `{ token, user }`
- `GET /api/auth/me` (Bearer token — supports app token or Firebase ID token)
- `GET /api/matches`
- `GET /api/matches/:id/balls?since=<seq>` → `{ balls: [...] }`
- `GET /api/real-matches` → `{ configured, provider, matches, message }`
- `GET /api/admin/overview` (Admin Bearer auth only)
- `WS /ws?matchId=<id>&since=<seq>` and `Socket.IO /socket.io` → `{ type: "ball", seq, ball, ... }`
- `POST /api/matches/:id/predictions` `{ innings, over, bucket }` (Bearer auth)
- `GET /api/matches/:id/leaderboard`
- `POST /api/matches/:id/chat` `{ text }` (Bearer auth; 5 msgs / 10s → HTTP 429; abuse → HTTP 422)
- `POST /api/matches/:id/ask` `{ question }` → `{ answer, grounded, refused, factsUsed }`
- `POST /api/matches/:id/simulate` (Admin Bearer auth only)

## Running Tests

```bash
npx tsx --test src/shared/cricketEngine.test.ts
npm run lint
npm run build
```

## Scaling Notes

1. **Multi-instance Pub/Sub**: Set `REDIS_URL` to back the `MatchEventBus` (`src/server/pubsub.ts`) and Socket.IO Redis adapter across multiple Node instances.
2. **Database Scaling**: Indexed `balls(match_id, seq)` supports fast `since=<seq>` catch-up queries; read replicas and materialized scorecard snapshots prevent hot-path recomputation at 100k+ concurrent fans.
