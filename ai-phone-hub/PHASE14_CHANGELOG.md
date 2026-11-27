# Phase 14 — guarded device recovery

- Added opt-in recovery after an automatic/on-demand health probe reports an online phone unreachable. Enable only with `AUTO_RECOVERY_ENABLED=1`; default is off.
- Recovery is restricted to phones stored as `online`, skips `busy` phones and phones with an active running task, and requires provider confirmation that the device is running after stop/start.
- Persisted recovery attempts/results in SQLite/PostgreSQL migration `010_phone_recovery.sql` so cooldowns survive backend restarts.
- Safety limits: one attempt per phone per 15 minutes and no more than two attempts per rolling hour. Failed recovery is recorded and is not immediately retried.
- Provider errors are redacted and bounded in audit records. No factory reset, data wipe, account logout, or app reinstall is performed.

## Verification

- Focused phone-health/recovery tests: 7 passed, 0 failed.
- JavaScript syntax checks: `ext.mjs`, `server.mjs`, and `public/app.js` passed.
- Mock provider only. No physical Android, real provider, production PostgreSQL, or fleet-scale test has been run.
