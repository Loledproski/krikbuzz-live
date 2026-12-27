# Krikbuzz Live Architecture

Krikbuzz Live is a full-stack cricket match centre built as a single-origin React and Node.js application. The browser receives normal HTTP API responses for snapshots and uses Socket.IO or native WebSockets for live updates. The server owns match state, scoring rules, authentication, persistence, external-match synchronization, and grounded AI features.

## System overview

```mermaid
flowchart LR
    Browser[React PWA]
    API[Express server]
    REST[REST API]
    Realtime[Socket.IO + native WebSocket]
    Engine[Shared cricket engine]
    Store[MatchStore]
    PG[(PostgreSQL / Drizzle)]
    Simulator[Demo simulator]
    Real[Real-match synchronizer]
    Gemini[Gemini integration]
    Bus[In-process match event bus]
    External[SportScore, CricAPI, Google Search]

    Browser --> REST
    Browser --> Realtime
    REST --> API
    Realtime --> API
    API --> Engine
    API --> Store
    Simulator --> Engine
    Simulator --> Store
    Simulator --> Bus
    Bus --> Realtime
    Store <--> PG
    Real --> External
    Real --> Store
    Real --> Gemini
    Gemini --> External
```

The same Node process serves the built frontend, API routes, and real-time transports. This keeps the client/server contract simple for Render and avoids cross-origin configuration for the deployed app.

## Runtime boundaries

### Browser application

- `src/main.tsx` bootstraps the React application.
- `src/App.tsx` coordinates the hub, selected match, navigation, and main views.
- `src/components/` contains focused UI surfaces such as the live feed, scorecard, predictions, chat, real-match drawer, auth modal, and Ask Match panel.
- `src/hooks/` owns browser-side stateful integrations. `useMatchHub` loads the match catalogue and listens to hub ticks; `useMatchSocket` handles one match’s replay/live stream; `useRealMatchesSocket` handles the isolated real-match feed.
- `src/lib/api.ts` is the typed HTTP client. The bearer token is held in memory rather than persisted to local storage.
- `src/shared/types.ts` is the shared contract between the browser and server.
- Vite and `vite-plugin-pwa` build the responsive React client and service-worker assets.

### Node/Express server

`server.ts` is the composition root. It creates Express, installs JSON parsing and security headers, registers routes, initializes the store, starts the simulator, attaches `MatchWebSocketHub`, serves `dist/`, and shuts down background timers cleanly.

The main HTTP route groups are:

- Health: `/api/health`
- Authentication: `/api/auth/*`
- Match and series snapshots: `/api/matches`, `/api/series`
- Scorecards, analytics, balls, predictions, leaderboard, chat, and Ask Match under `/api/matches/:id/*`
- Real fixtures: `/api/real-matches*`
- Admin overview and simulator controls under `/api/admin/*` and `/api/matches/:id/simulate`

Incoming request bodies are validated with Zod before they reach domain logic. `asyncHandler` converts rejected route promises into the server’s error pipeline.

## Match state and scoring flow

The domain flow for a simulated delivery is:

```text
simulator timer
    -> generate a legal/illegal delivery outcome
    -> shared cricket engine applies score and innings rules
    -> MatchStore appends the BallEvent with a monotonic sequence number
    -> MatchStore updates the match and innings state
    -> matchBus publishes a typed event
    -> WebSocketHub broadcasts to the match room and hub room
    -> clients update the feed, scorecard, charts, predictions, and presence
```

`src/shared/cricketEngine.ts` is deliberately framework-independent. It computes innings scorecards, run rates, strike rates, bowling figures, analytics, prediction buckets, and grounded fact sheets. This keeps important cricket rules testable without a browser or database.

`src/server/simulator.ts` runs the Demo Arena loop. It generates ball events, manages innings transitions, seeds demo bot activity, resolves prediction outcomes, and publishes updates. Admin simulator commands can step, start, stop, reset, or force a four, six, wicket, wide, or no-ball.

## Persistence and caching

`src/server/store.ts` is the application’s persistence boundary. It maintains an in-memory read cache for fast score and WebSocket fan-out, while optionally persisting durable records through Drizzle ORM and PostgreSQL.

- When `SQL_HOST`, `SQL_USER`, `SQL_PASSWORD`, and `SQL_DB_NAME` are configured, the store loads and writes PostgreSQL records.
- When SQL variables are absent or PostgreSQL cannot be reached during startup, the application safely runs with seeded in-memory data so the demo remains usable.
- Writes are serialized through a queue and retried for transient PostgreSQL connection failures.
- `src/db/schema.ts` defines users, series, matches, balls, innings, predictions, prediction scores, chat messages, AI summaries, and application metadata.
- `src/db/index.ts` owns the PostgreSQL pool and transient database-error handling.

The store is also responsible for converting database rows into the shared domain types used by the API and browser.

## Data model

PostgreSQL is the durable model when SQL configuration is present. The in-memory store mirrors the same domain shape for the demo fallback. The main relationships are:

```mermaid
erDiagram
    USERS ||--o{ PREDICTIONS : makes
    USERS ||--o{ CHAT_MESSAGES : writes
    MATCHES ||--o{ INNINGS : contains
    MATCHES ||--o{ BALLS : contains
    MATCHES ||--o{ PREDICTIONS : receives
    MATCHES ||--o{ CHAT_MESSAGES : contains
    MATCHES ||--o{ INNINGS_SUMMARIES : produces
    REAL_MATCHES ||--o{ REAL_MATCH_COMMENTARY : has

    USERS {
        string id PK
        string email
        string role
        string passwordHash
    }
    MATCHES {
        string id PK
        string seriesId
        string status
        int lastSeq
    }
    INNINGS {
        string id PK
        string matchId FK
        int inningsNumber
        int runs
        int wickets
    }
    BALLS {
        string id PK
        string matchId FK
        int seq
        int over
        int ball
        int totalRuns
    }
    PREDICTIONS {
        string id PK
        string matchId FK
        string userId FK
        int innings
        int over
        string bucket
    }
    CHAT_MESSAGES {
        string id PK
        string matchId FK
        string userId FK
        string text
        datetime createdAt
    }
    INNINGS_SUMMARIES {
        string id PK
        string matchId FK
        int innings
        json highlights
    }
    REAL_MATCHES {
        string id PK
        string provider
        string status
    }
    REAL_MATCH_COMMENTARY {
        string id PK
        string realMatchId FK
        string text
    }
```

The schema also contains series, players, prediction scores, application metadata, and real-match synchronization state. `matchId + seq` is unique for balls, and prediction uniqueness is enforced for a user, innings, and over so replaying a request cannot create a second prediction.

## Real-time transport design

`src/server/wsHub.ts` exposes two compatible live transports:

1. Socket.IO at `/socket.io`, used for browser reconnection, rooms, hub ticks, and real-match updates.
2. Native WebSocket at `/ws?matchId=<id>&since=<seq>`, used for the explicit replay contract.

Both transports subscribe to `src/server/pubsub.ts`. The current event bus is process-local and typed. A reconnecting client sends its last sequence cursor; the server replays missed ball events in order, then switches the connection to live delivery. Heartbeats and connection metadata keep presence counts and dead-client cleanup predictable.

The `hub` room receives lightweight updates for all live matches. Match-specific rooms receive detailed ball, scorecard, chat, prediction, summary, and presence events.

## Authentication and authorization

`src/server/auth.ts` supports two authentication paths:

- Email/password signup and login issue an application-signed HMAC bearer token.
- Firebase ID tokens are verified with Firebase Admin and mapped to an application user.

Protected routes use `requireAuth`; simulator and administration routes use `requireAdmin`. Passwords are hashed with bcrypt. Session tokens expire after seven days, and the session secret comes from `SESSION_SECRET` in production, with a process-local generated fallback for local/demo use.

Chat has a per-user sliding-window limit of five messages per ten seconds. Severe abuse is blocked deterministically, and other messages can be checked by Gemini moderation when the integration is available.

## AI and grounding architecture

`src/server/gemini.ts` is the only module that owns Gemini client creation and AI request policy.

- The key can be provided as `GEMINI_API_KEY` or as a Render Secret File named `GEMINI_API_KEY` mounted at `/etc/secrets/GEMINI_API_KEY`.
- `gemini-helium` is the preferred model, with `gemini-3.5-flash-lite` and `gemini-4-hydrogen` as temporary overload fallbacks.
- Ask Match receives a fact sheet generated only from stored match, scorecard, and ball data.
- Responses are checked with numeric grounding verification before they are returned.
- Out-of-scope questions are refused instead of being answered from outside knowledge.
- If Gemini reaches its quota or times out, Ask Match switches to a deterministic scorecard-only mode for top scorer, wickets, score/run rate/extras, and recent-ball questions.
- The live simulator currently publishes deterministic `factText` commentary and deterministic three-highlight innings summaries. Gemini commentary and summary helpers remain isolated optional modules and are not on the critical delivery path yet.

`src/shared/cricketEngine.ts` provides `buildGroundedFactSheet` and `verifyNumericGrounding`; the server never asks the model to invent the underlying match state.

## Real matches boundary

`src/server/realMatches.ts` is intentionally separate from the Demo Arena. It synchronizes current, upcoming, and recent fixtures; normalizes provider payloads; caches detail responses; tracks quota state; and attaches source citations where available.

The preferred provider is SportScore. CricAPI can act as a configured provider/fallback, and Gemini Google Search grounding is used for specific web-search fallback tasks such as fixtures or confirmed lineups. Real-match records are never mixed into simulated score progression.

## Deployment and delivery

Render runs the service using:

```text
Build:  npm ci && npm run build
Start:  npm run start
Health: /api/health
```

The production process is a single Node web service. PostgreSQL, Gemini, cricket-provider, Firebase, admin, and session settings are supplied through Render environment variables or secret files. The public client is served from the same service origin.

GitHub Actions in `.github/workflows/ci.yml` runs on pushes and pull requests to `main` and performs dependency installation, TypeScript checking, tests, and a production client build.

## Trade-offs

- A single-origin Express service keeps deployment and the browser contract simple, but API, simulation, and realtime workloads will need to be split before very large scale.
- The process-local event bus is fast and easy to reason about, but it does not fan out between multiple Node instances. Redis pub/sub is the planned replacement for horizontal scaling.
- An in-memory read cache gives the live scorecard low latency, while PostgreSQL provides durability when configured. The deliberate memory-only fallback makes the demo resilient, but a production deployment without SQL can lose state on restart.
- Gemini is optional and never blocks ball delivery. This improves reliability and cost control, but the current simulator uses deterministic commentary and summaries until those AI helpers are explicitly wired into an asynchronous worker path.
- Supporting both Socket.IO and native WebSockets preserves the required `/ws` contract and improves browser ergonomics, at the cost of maintaining two realtime adapters.

## Repository map

```text
server.ts                 Express composition root and route registration
src/App.tsx               Browser application shell
src/components/           Product UI surfaces
src/hooks/                Browser data and real-time hooks
src/lib/api.ts            Typed HTTP client and auth-token handling
src/server/               Auth, persistence, simulation, AI, real matches, and transports
src/shared/               Domain types, cricket rules, parsers, and policy modules
src/db/                   Drizzle schema and PostgreSQL connection layer
docs/API.md               HTTP and real-time API contracts
docs/DEPLOYMENT.md        Render and production setup notes
ARCHITECTURE.md           This system design document
```

## Design principles

1. Keep cricket rules in pure shared functions so they can be tested independently.
2. Treat the server as the source of truth for match state and sequence ordering.
3. Use HTTP for snapshots and commands, and real-time transports for state changes.
4. Keep simulated and real-world match data visibly and technically isolated.
5. Ground AI features in stored facts and preserve a deterministic fallback for every optional integration.
6. Prefer graceful degradation over blocking the live match experience when an external service is unavailable.
