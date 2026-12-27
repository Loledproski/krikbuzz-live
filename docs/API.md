# Krikbuzz Live API

The HTTP server listens on `PORT` (default `3000`) and serves the built client plus the API and real-time transports from the same origin.

## Health

```http
GET /api/health
```

Response:

```json
{ "status": "ok" }
```

## Authentication

```http
POST /api/auth/signup
Content-Type: application/json

{ "email": "fan@example.com", "password": "secret", "name": "Fan" }
```

```http
POST /api/auth/login
Content-Type: application/json

{ "email": "fan@example.com", "password": "secret" }
```

Both return `{ token, user }`. Send the token as `Authorization: Bearer <token>` for protected requests.

```http
GET /api/auth/me
Authorization: Bearer <token>
```

## Matches

```http
GET /api/matches
GET /api/matches/:id
GET /api/matches/:id/balls?since=42
GET /api/matches/:id/leaderboard
```

The `since` cursor lets a reconnecting client request only balls after its last observed sequence number.

## Predictions and chat

```http
POST /api/matches/:id/predictions
Authorization: Bearer <token>
Content-Type: application/json

{ "innings": 1, "over": 7, "bucket": "6-10" }
```

```http
POST /api/matches/:id/chat
Authorization: Bearer <token>
Content-Type: application/json

{ "text": "What a delivery!" }
```

Chat is rate-limited to five messages per ten seconds per user. Moderation failures return `422`; rate-limit failures return `429`.

## AI match desk

```http
POST /api/matches/:id/ask
Content-Type: application/json

{ "question": "Who is leading the chase?" }
```

The response includes `answer`, `grounded`, `refused`, and `factsUsed`. Without `GEMINI_API_KEY`, the endpoint explains that the feature is not configured rather than inventing an answer.

## Real matches

```http
GET /api/real-matches
GET /api/real-matches/:id/detail
POST /api/real-matches/refresh
```

Real fixtures remain isolated from simulated matches. If `CRICKET_API_KEY` is missing, the response reports an honest unconfigured state.

## Admin simulator

```http
GET /api/admin/overview
POST /api/matches/:id/simulate
Authorization: Bearer <admin-token>
Content-Type: application/json

{ "action": "step" }
```

Supported actions include `start`, `stop`, `step`, `reset`, `four`, `six`, `wicket`, `wide`, and `noball`.

## Real-time transports

Socket.IO uses the `/socket.io` path and supports match rooms (`match:<id>`) plus the `hub` room. The native WebSocket contract is:

```text
GET /ws?matchId=demo&since=42
```

The server replays missed events in sequence order before switching the connection to live delivery.
