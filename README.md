# Krikbuzz Live

> A real-time cricket match centre for every ball, prediction, conversation, and momentum swing.

[![Live demo](https://img.shields.io/badge/Live%20Demo-Krikbuzz%20Live-16a34a?logo=render&logoColor=white)](https://krikbuzz-live-js1j.onrender.com)
[![CI](https://img.shields.io/badge/CI-npm%20test%20%2B%20build-16a34a?logo=githubactions&logoColor=white)](https://github.com/Loledproski/krikbuzz-live/actions/workflows/ci.yml)
[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=node.js&logoColor=white)](https://nodejs.org/)
[![React](https://img.shields.io/badge/React-19-61DAFB?logo=react&logoColor=111827)](https://react.dev/)

Krikbuzz Live is a full-stack live cricket experience built around a sequenced ball engine and a resilient real-time hub. It combines a React 19 PWA, Express, Socket.IO, native WebSockets, PostgreSQL with Drizzle ORM, Firebase authentication, and optional Gemini-powered moderation and match Q&A.

## Try it live

Open the [Krikbuzz Live](https://krikbuzz-live-js1j.onrender.com). The demo arena works without external API keys and starts with simulated fixtures immediately. The free Render instance may take a few seconds to wake after inactivity.

## What makes it different

| Experience | What it includes |
| --- | --- |
| Demo Arena | An always-live ball simulator with strict sequence numbers, replay, over locks, wickets, extras, and momentum. |
| Match Hub | Live, upcoming, and completed T20, ODI, and Test fixtures with scorecards, partnerships, form, points tables, and player comparisons. |
| Real Matches | A separate real-world match surface that never presents simulated scores as real scores. Configure a cricket provider when you are ready. |
| Fan layer | Sign-up/login, over predictions, leaderboards, fan chat, online presence, and PWA installation. |
| AI match desk | Grounded “Ask the Match” and moderation with numeric fact checks; deterministic ball commentary and innings highlights keep the demo useful when Gemini is unavailable. |
| Admin controls | Protected simulator controls, match stepping, force events, connection metrics, and persistence diagnostics. |

## Feature status

| Area | Status | Notes |
| --- | --- | --- |
| Auth and roles | Complete | Fan signup/login and server-enforced admin routes are implemented. |
| Live feed and scorecard | Complete | Sequenced balls, legal-ball overs, scorecards, replay, and reconnect catch-up are implemented. |
| Predictions | Complete | One prediction per fan per over, over locking, scoring, and leaderboard updates are implemented. |
| Fan chat | Complete | Realtime chat, five-message/ten-second rate limiting, and abuse moderation are implemented. |
| Ask the Match | Complete | Answers are grounded in stored match facts, numerically checked, and refused when unsupported; deterministic fallback covers quota/timeouts. |
| PWA and offline shell | Complete | Installable PWA assets and cached scorecard shell are included. |
| Gemini ball commentary / AI innings summary | Partial | The live simulator currently publishes deterministic cricket-fact commentary and three-highlight summaries. Gemini helpers exist, but are not on the simulator delivery path. |
| Durable production storage | Deployment-dependent | PostgreSQL support is implemented. Configure the SQL variables on the host; without them the service intentionally runs in memory-only demo mode. |
| Redis multi-instance hub | Planned | The current event bus is process-local. Redis is documented as the next scale-out transport, not claimed as shipped. |
| Voice Ask Match | Not implemented | This is a future bonus. |

## Architecture at a glance

```text
React 19 + Vite + Tailwind CSS
              │
              ├── REST API ───────────────┐
              ├── Socket.IO rooms         │
              └── native WebSocket /ws   │
                                          ▼
                              Express + sequenced ball engine
                                          │
                         ┌────────────────┼────────────────┐
                         ▼                ▼                ▼
                    PostgreSQL       Gemini API       Cricket provider
                   (Drizzle ORM)   (optional AI)      (optional real data)
```

The backend keeps an in-memory cache for fast fan-out and falls back to memory-only mode when SQL variables are absent. Production deployments should configure PostgreSQL for durable users, predictions, chat, and match history.

## Run locally

Requirements: Node.js 20 or newer and npm.

```bash
git clone https://github.com/Loledproski/krikbuzz-live.git
cd krikbuzz-live
npm ci
npm run dev
```

Open `http://localhost:3000`.

Useful commands:

```bash
npm run lint       # TypeScript validation
npm test           # scoring-engine tests
npm run test:live  # 50-client WebSocket latency + reconnect test against LIVE_URL
npm run build      # production client build
npm run start      # production server (after npm run build)
```

`npm run test:live` targets the deployed Render URL by default. Set `LIVE_URL` to test another deployment and `CLIENTS` to change the client count. It reports the delivery spread for one live ball and verifies ordered replay after reconnecting with `since=<last-seq>`.

### Latest live verification

The deployed Render service passed the 50-client WebSocket latency and reconnect test on 2026-12-27:

| Check | Result |
| --- | --- |
| Clients connected | 50 |
| Live ball delivered to every client | Pass |
| Fan-out arrival spread | 198.2 ms (under the 1-second target) |
| Reconnect replay | Pass; `since=120` replayed sequence `121` first and in order |
| Overall result | **Pass** |

The same deployment returned `200 {"status":"ok"}` from `GET /api/health`.

## Configuration

Copy the checked-in [.env.example](.env.example) to `.env` for local development. The demo works without any variables, using the in-memory store and simulated matches.

| Variable | Required for | Notes |
| --- | --- | --- |
| `NODE_ENV` | Production | Set to `production` on the host. |
| `SESSION_SECRET` | Durable auth | Use a long random value in production. |
| `SQL_HOST`, `SQL_DB_NAME`, `SQL_USER`, `SQL_PASSWORD` | PostgreSQL persistence | Enables durable match, user, prediction, and chat data. |
| `SQL_ADMIN_USER`, `SQL_ADMIN_PASSWORD` | Drizzle tooling | Admin credentials used for schema/migration operations. |
| `GEMINI_API_KEY` | AI features | Enables Gemini moderation and Ask Match. Ball commentary and demo summaries retain deterministic fallbacks. |
| `GEMINI_MODEL` | AI model selection | Optional; defaults to `gemini-helium`. Temporary overloads automatically try Flash-Lite and Hydrogen. |
| `CRICKET_API_KEY` | Real matches | Enables the external real-match provider; simulated data stays isolated. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Preconfigured admin | Optional; otherwise the first user can claim admin once. |
| `REDIS_URL` | Multi-instance scaling | Optional pub/sub transport for horizontally scaled real-time servers. |

Never commit `.env` files, service credentials, private keys, or API keys. Use the host’s secret manager/environment settings instead. On Render, either add `GEMINI_API_KEY` as an environment variable or create a Secret File named `GEMINI_API_KEY`; the server supports both.

## Test logins

No shared credentials are committed to the repository. For a local test account, use **Sign up** in the app with any disposable email and password. To test admin controls, set `ADMIN_EMAIL` and `ADMIN_PASSWORD` in the local environment before starting the server, then sign in with those values. If those variables are absent, the first authenticated user can use the one-time admin claim flow exposed by the app.

## AI usage log

| Feature | Data sent to the model | Guardrails and fallback |
| --- | --- | --- |
| Ask the Match | The user question plus a fact sheet built from stored match, innings, scorecard, and ball data. | Numeric grounding verification, refusal of unsupported questions, model fallback order, timeout/quota handling, and deterministic scorecard answers. |
| Fan chat moderation | The submitted chat text and a moderation instruction. | Deterministic severe-abuse blocking, a five-message/ten-second rate limit, and HTTP 422 for blocked messages. Gemini failure does not block the live match. |
| Ball commentary | No model call on the current simulator path; the server builds a short `factText` line from the generated ball. | Deterministic output is always available. The Gemini commentary helper is present but not wired into the critical delivery path. |
| Innings summary | No model call on the current demo path; the simulator builds three stored highlights from match facts. | Deterministic summary is always available. The optional Gemini summary helper is not currently wired into the simulator. |
| Real-match enrichment | Only when the optional provider/search integration is configured. | Provider isolation, caching, quota handling, and source citations keep external data separate from the simulated match. |

The Gemini key is read server-side only. Prompts are built from application data and the application does not intentionally store model credentials, bearer tokens, or raw secrets in the repository.

## Deploy to Render

The production service is a Render Web Service configured with:

```text
Build command:  npm ci && npm run build
Start command:  npm run start
Health check:   /api/health
```

See [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) for the full deployment checklist and production configuration notes.

When SQL variables are present, the server applies the checked-in Drizzle migrations from `drizzle/` during startup before loading the match store. A newly created Render PostgreSQL instance therefore initializes itself without requiring a paid one-off job or shell session.

## API and real-time contracts

The core contract is documented in [docs/API.md](docs/API.md). The most important endpoints are:

| Surface | Contract |
| --- | --- |
| Health | `GET /api/health` → `{ "status": "ok" }` |
| Matches | `GET /api/matches` and `GET /api/matches/:id/balls?since=<seq>` |
| Auth | `POST /api/auth/signup`, `POST /api/auth/login`, `GET /api/auth/me` |
| Real matches | `GET /api/real-matches` → configured provider state plus normalized fixtures |
| Socket.IO | `/socket.io` with `match:<id>` and `hub` rooms |
| WebSocket | `/ws?matchId=<id>&since=<seq>` with ordered replay-before-live catch-up |
| Fan features | predictions, leaderboard, moderated chat, and grounded match Q&A |

## Admin capabilities

The Admin Control Centre is protected by server-side role checks. An administrator can:

- View connected-client counts, storage mode, stored users, predictions, chat totals, and the current match/simulator status.
- Start, pause, resume, and reset the Demo Arena simulator.
- Choose the simulator ball interval: 1, 2, 3, or 5 seconds.
- Advance the next ball manually.
- Trigger controlled demo events: four, six, wicket, wide, or no-ball.
- Inspect sequence numbers, fan connections, current scorecards, and open any stored match from the admin overview.

Admin controls affect simulator-backed fixtures only; they do not edit scores from the real-match provider. The protected routes are `GET /api/admin/overview` and `POST /api/matches/:id/simulate`. Configure `ADMIN_EMAIL` and `ADMIN_PASSWORD`, or use the one-time first-admin claim when no admin credentials are configured.

## Repository map

```text
src/App.tsx                 Application shell and view routing
src/components/             Match, scorecard, fan, admin, and PWA UI
src/hooks/                  Socket, online-state, install, and commentary hooks
src/server/                 Auth, simulator, AI, real-match sync, store, and hubs
src/shared/                 Scoring engine, parsers, catalog, types, and tests
src/db/                     Drizzle schema and PostgreSQL integration
public/                     PWA icons and bundled public assets
docs/                       API, deployment, and maintainer documentation
```

## Engineering principles

- Simulated fixtures and real-world fixtures are explicitly separated.
- Every live ball has a monotonic sequence number for replay and reconnect safety.
- AI responses are grounded, rate-limited, timeout-protected, and never on the critical ball-delivery path.
- Authentication and admin actions are enforced server-side.
- The scoring engine is pure and testable independently from the UI and transport layers.

## Contributing

Please read [CONTRIBUTING.md](CONTRIBUTING.md) before opening a pull request. Run `npm run lint`, `npm test`, and `npm run build` locally before submitting changes.

## Security

For security-sensitive reports, follow [SECURITY.md](SECURITY.md) instead of opening a public issue with credentials or exploit details.
