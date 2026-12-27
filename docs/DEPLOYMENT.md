# Deployment guide

## Render Web Service

Krikbuzz Live is a long-running Node service because it owns the Express server, Socket.IO transport, and native WebSocket upgrade path. Deploy it as a Render **Web Service**, not a static site.

Use:

```text
Build command: npm ci && npm run build
Start command: npm run start
Health check:  /api/health
```

The service serves the Vite output from `dist/` when `NODE_ENV=production` and binds to Render’s injected `PORT` on `0.0.0.0`.

## Minimum production setup

The demo simulator can start with no external services. For a durable production deployment, add these environment variables in Render:

```text
NODE_ENV=production
SESSION_SECRET=<long-random-value>
SQL_HOST=<postgres-host>
SQL_DB_NAME=<database-name>
SQL_USER=<runtime-user>
SQL_PASSWORD=<runtime-password>
```

Add `SQL_ADMIN_USER` and `SQL_ADMIN_PASSWORD` only where Drizzle schema tooling needs them. Keep all secrets in Render’s environment settings; do not commit a `.env` file.

## Optional integrations

- `GEMINI_API_KEY` enables grounded commentary, moderation, summaries, and Q&A. On Render it can be an environment variable or a Secret File named `GEMINI_API_KEY`.
- `GEMINI_MODEL` is optional and defaults to `gemini-helium`. If Helium reports temporary high demand, the server tries `gemini-3.5-flash-lite` and then `gemini-4-hydrogen` automatically. When the daily quota is exhausted, Ask Match switches to a verified scorecard-only basic mode; a billing-enabled or refreshed Gemini key restores full AI answers.
- `CRICKET_API_KEY` enables the real-match provider.
- `REDIS_URL` enables multi-instance pub/sub when scaling beyond one process.

The service applies the checked-in Drizzle migrations from `drizzle/` automatically during startup whenever the four runtime `SQL_*` variables are present. This initializes a new Render PostgreSQL database before the match store loads; no one-off job is required.
- `ADMIN_EMAIL` and `ADMIN_PASSWORD` provision a known admin account at startup.

## Post-deploy checks

```bash
curl https://<service>.onrender.com/api/health
```

Then open the homepage, enter Demo Arena, confirm the score advances, and verify that reconnecting does not duplicate ball sequence numbers. The free Render tier may spin down after inactivity, so the first request after a quiet period can be delayed.

## Common failure modes

| Symptom | Check |
| --- | --- |
| Build fails at dependency resolution | Keep `package-lock.json` committed and use `npm ci`; the project pins a Vite-compatible `esbuild`. |
| Service starts but persistence is disabled | Check the four `SQL_*` runtime variables and database network access. |
| AI panels show an unavailable state | Add `GEMINI_API_KEY` to the service environment or as a Render Secret File named `GEMINI_API_KEY`; inspect the deploy logs for authentication errors. Ask Match remains available in basic mode during quota exhaustion. |
| Real Matches is empty | Add `CRICKET_API_KEY`; the empty state is intentional when no provider is configured. |
| WebSocket clients cannot reconnect | Confirm the service is a Web Service and that the client and server use the same origin paths `/socket.io` and `/ws`. |
