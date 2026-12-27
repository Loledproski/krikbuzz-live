# Contributing to Krikbuzz Live

Thanks for helping make the match centre better.

## Before you start

1. Open an issue for a large feature or behavior change so the direction is clear.
2. Keep simulated and real-world match data strictly separated.
3. Never commit API keys, database passwords, Firebase service-account material, or `.env` files.

## Local workflow

```bash
npm ci
npm run lint
npm test
npm run build
```

For UI work, run `npm run dev` and verify the live simulator, reconnect behavior, responsive layout, and PWA install surface.

## Pull requests

- Explain what changed and why.
- Include test coverage for scoring, parsing, auth, or transport changes.
- Call out environment-variable or migration changes explicitly.
- Keep commits focused and avoid generated output such as `dist/` and `node_modules/`.
