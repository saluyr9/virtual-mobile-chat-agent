# Project handoff
Read README.md (status, limits, configuration), PROVIDER.md (provider contract + adb notes), CHANGELOG.md (what changed), LATEST_HANDOFF.md (next steps).
Layout: core.mjs (Hub, scheduler, planner/executor/verifier) · ext.mjs (accounts, networks, parseSchedule, apps) · provider.mjs (contract, mock, manager, factory) · adb-provider.mjs (real adb adapter) · server.mjs (HTTP/SSE) · public/ (UI) · migrations/ (+postgres/) · test-support/ (fakes: fake-adb, fake-pg, shared-provider, label-fixture) · scripts/ (browser + scale checks).
Test commands: `npm test` (SQLite) · `node --import ./test-support/pgfake-setup.mjs --test` (PG adapter path, split into two batches if your shell has a time limit) · `sh scripts/browser-regression.sh` (needs Playwright + Chromium).
Invariants to preserve: every query scoped by user; actions only through validateActions; no secrets in API/logs/chat; never report success without provider confirmation; simulator is never called a real phone.
Real devices: emulator-provider.mjs (PROVIDER=emulator) + EMULATOR_SETUP.md; fake toolchain in test-support/fake-emulator-host.mjs (a test double, never Android); the Hub's async lifecycle (provision/startJob/stopJob/powerAsync/recoverLifecycle/orphanDevices) is in core.mjs/ext.mjs. Device lifecycle statuses: creating, starting, running, stopping, stopped, failed (+ status_detail).
Test commands added: `npm run emulator:doctor` · `npm run test:real-emulator` (needs a host that passes the doctor).

## AI Intelligence Engine V2 integration (2026-10-30)
- The complete V2 TypeScript source is under `ai-engine/src/`; original V2 tests/docs/build script are under `ai-engine/`.
- Runtime bridge: `ai-engine/runtime.mjs` loads TS through `tsx/esm/api`; `ai-engine/phone-hub-device-adapter.mjs` implements the engine device contract over the existing `VirtualDeviceManager`.
- `core.mjs` accepts an optional `intelligenceRunner`. Complex Agent Mode tasks route through it only when supplied; original deterministic Fast Mode stays on the existing path. The existing task scheduler still owns per-phone leases, ownership, cancellation, progress, and logs.
- Server activation is opt-in: `INTELLIGENCE_ENGINE_ENABLED=1` plus server-side `AI_API_KEY` or `ANTHROPIC_API_KEY`. Feature is off by default. `GET /capabilities` includes `intelligenceEngine`.
- Memory files are separated by hashed user/phone identity in `INTELLIGENCE_MEMORY_DIR`.
- Security limitation: engine approval callback currently denies sensitive actions until a real interactive approval workflow is integrated. Unsupported device operations fail closed. Mock screenshots are not real vision input.
- Dependencies/scripts added to root `package.json`: `npm install`, `npm run test:engine`, `npm run build:engine`.
- Verification status for this merge: Node syntax checks and adapter/scheduler tests are run separately and recorded in LATEST_HANDOFF.md. No live Claude API request or real Android emulator test is claimed.
