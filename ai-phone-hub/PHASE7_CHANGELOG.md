# Phase 7 — Secure account authorization

- Added a server-operator-configured OAuth 2.0 / OpenID Connect authorization-code flow with PKCE (S256), opaque one-time state, ten-minute state expiry, HTTPS endpoint validation, and callback state validation.
- Access and refresh tokens are encrypted at rest using AES-256-GCM and the existing `HUB_SECRET_KEY`; token values and OAuth state/verifier are never returned by account APIs. Production already requires a stable `HUB_SECRET_KEY` so encrypted credentials remain decryptable after restart.
- Added token expiry/status reporting, account reauthorization, account deletion, and phone association retention.
- Added account UI controls to connect/reauthorize and delete accounts. Passwords, OTPs, cookies, and pasted credentials remain rejected.
- Added SQLite/PostgreSQL migration `007_account_oauth.sql`.
- Providers are not enabled by default. The operator must register an OAuth client and configure `OAUTH_PROVIDERS`; no Google/Telegram credentials or provider approval are bundled.

## Configuration

Set `HUB_SECRET_KEY` to a stable random value of at least 32 characters in production. Configure `OAUTH_PROVIDERS` as JSON. Each provider requires `authorizationUrl`, `tokenUrl`, `clientId`, and `redirectUri`; `clientSecret`, `userInfoUrl`, `issuer`, and `scopes` are optional where the provider supports public clients or OIDC. The registered redirect URI must exactly match `https://YOUR_HUB_HOST/oauth/callback`.

Example template is in `.env.example`. Never commit real client secrets or `HUB_SECRET_KEY`.

## Verification and limits

OAuth logic is covered with mocked HTTP responses, including PKCE, one-time state, token encryption, and no token leakage. No live provider account or real OAuth consent screen was used. Refresh-token rotation, revocation APIs, provider-specific scopes/policies, and external provider security review remain future work.
