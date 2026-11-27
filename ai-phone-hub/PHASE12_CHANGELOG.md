# Phase 12 — provider-confirmed phone health checks

- Added SQLite and PostgreSQL migration `009_phone_health.sql` with one latest health record per phone.
- Added owner-scoped `Hub.checkPhoneHealth()` and `Hub.phoneHealth()` methods. A check calls the configured Android provider's `observe()` method; success records the provider-reported state and last-success time. Failures are recorded as unreachable while preserving the last successful contact timestamp.
- Added authenticated `POST /phones/:id/health` to actively probe a single phone and `GET /phones/:id/health` to read its latest result. Responses do not expose internal provider device IDs or credentials.
- Added a Check connection action and health summary to the phone detail Overview. It is explicitly on-demand; no background polling or claim of continuous heartbeat is made.
- Health records are tied to phone rows and cascade-delete with them. No bulk probe is provided, avoiding accidental provider overload.

## Validation

- Syntax checks passed for `ext.mjs`, `server.mjs`, `public/app.js`, and new/updated tests.
- Focused backend suite: 86 passed, 0 failed (includes migration parity, phone-health unit tests, HTTP auth/ownership tests, group/fleet and core Hub tests).
- No production PostgreSQL instance, physical Android device, real provider outage, browser automation, or fleet load test was available. Provider behavior was exercised using the mock provider, including a simulated missing device.
