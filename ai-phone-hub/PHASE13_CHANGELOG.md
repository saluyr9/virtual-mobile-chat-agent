# Phase 13 — Automatic phone health monitoring

- Added opt-in periodic provider-confirmed checks for online/busy phones.
- Monitoring is disabled by default. Set `HEALTH_CHECK_INTERVAL_MS` to at least `30000` to enable it; `HEALTH_CHECK_BATCH_SIZE` defaults to 5 and is capped at 20. Checks are sequential and bounded per sweep.
- Added owner-scoped `GET /phones/health-summary` reporting unreachable, stale, and unverified online phones.
- Dashboard displays a health attention notice and review action when devices need attention.
- Emits an owner-scoped live event when a previously checked device changes reachability.
- No database migration. The provider is still the source of truth; a failed probe is not a claim that the Android OS itself is powered off.

## Verification

- Focused phone-health and syntax checks: see Phase 13 handoff.
- Mock provider only; no real device, production provider, or fleet load test.
