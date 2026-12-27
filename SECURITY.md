# Security policy

## Reporting a vulnerability

Please do not open a public issue for credentials, authentication bypasses, data exposure, or remote-code-execution reports. Contact the repository owner privately through the GitHub security reporting flow for this repository and include:

- A concise description of the issue and its impact.
- The affected route, component, or commit.
- Reproduction steps that do not expose real credentials or personal data.
- Any suggested mitigation.

Please allow time for triage before public disclosure.

## Project security notes

- Secrets belong in environment variables or the deployment provider’s secret manager.
- Admin routes enforce server-side authorization; hiding UI controls is not treated as authorization.
- Chat is rate-limited and moderated before persistence/broadcast.
- AI output is treated as untrusted content and is grounded against match facts where available.
