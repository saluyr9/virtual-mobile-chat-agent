# Changelog

## Unreleased — real virtual devices (Android Emulator provider) and a real device lifecycle
Added
- `emulator-provider.mjs` (`PROVIDER=emulator`): creates one genuine Android Emulator AVD per phone (own AVD directory and userdata image, private `ANDROID_AVD_HOME`), unique stable identity derived from the phone id, boot with verified readiness (adb `device` + `sys.boot_completed` + bootanim stopped + package manager), clean shutdown (`adb emu kill`, guarded SIGTERM/SIGKILL), restart, `-wipe-data` reset, verified delete, host capacity limit and port allocation, resume of a boot in progress after a Hub restart, per-device lock with cancellation of a start in flight. **Never run on real hardware** (see EMULATOR_SETUP.md).
- Real host detection: `checkHost()` / `npm run emulator:doctor` (SDK, binaries, system image, ABI, KVM/HVF acceleration, memory, disk) with the exact fix per failing check; included in `GET /provider/health`.
- Lifecycle statuses end to end: **creating, starting, running, stopping, stopped, failed** (`lifecycle` field), failure reason stored on the phone (`status_detail`, migration `006`) and shown in the UI; create/start/stop/restart/reset run as background jobs for providers with `asyncLifecycle`; stopping during a boot cancels it; restart recovery (`recoverLifecycle`); `reconcile` understands failed/starting; orphan-device reporting (`orphanDevices`, destroy only with `HUB_PURGE_ORPHAN_DEVICES=1`).
- UI: lifecycle labels (Creating/Starting/Running/Stopping/Stopped/Failed), buttons that follow the state (Start disabled while starting, Stop becomes Cancel start), explanation text while starting, failure reason, and a **live** status refresh on every phone tab (previously only the Chat tab updated).
- `scripts/setup-emulator-host.sh` (`npm run emulator:setup`): automated SDK + emulator + system image installer for a capable host; refuses without hardware virtualization and without explicit `--accept-licenses`; `emulator.setup.test.mjs` runs its safety checks for real. A successful install was NOT run (no network/virtualization on the dev host).
- `EMULATOR_SETUP.md`; `AdbProvider` hooks (`knows`, `adbSerial`, `shell`, `adb`, `attached`) so a provider's stable device id can differ from the adb serial.
- Tests: `emulator.test.mjs` (29, fake toolchain + one real host probe), `emulator.hub.test.mjs` (13, fake toolchain), `emulator.real.test.mjs` (6 real-device tests, skipped without a capable host), browser `lifecycle.py` (fake toolchain).
Changed
- `power()` for non-async providers is unchanged. A phone that failed after its device was created can now be started again (async providers only).
- Display label of the stored `online` status is now **Running** (provisioning is **Creating**); browser scripts updated accordingly.
- Provider contract: after `resetDevice` the device may be stopped; the contract now starts it before comparing the app list. `getDeviceStatus` may report `creating|starting|failed` and `detail`.
Verified on this host (no virtualization, no SDK, no network): the host check reports the machine truthfully and is asserted against reality in a test.

## Unreleased — adb provider, Global AI, device controls
Added
- `adb-provider.mjs` (`PROVIDER=adb`) + `test-support/fake-adb.mjs`; provider contract extended (swipe, readScreen, findUiElement, getDeviceInfo, healthCheck), per-operation `ctx`, factory configuration and clearer unknown-provider error.
- Global AI: phone lists, single phone, `on N phones`, ranges with en dash, `every N seconds`, explicit phone ids, instruction derived from one command box.
- `POST /phones/:id/control`, `GET /phones/:id/info`, `GET /provider/health`; UI device controls (Back, Home, Tap, Swipe, Type), LIVE/SIMULATED label, provider health in the banner.
- `AI_PROVIDER`, `AI_API_KEY`, `AI_MODEL`, `AI_CALLS_PER_HOUR`; agent mode reads redacted screen text when the provider supports it.
- Migration `005_device_unique` (one live phone per provider device).
Fixed
- **Mobile:** the phone list hid its only "Open Chat" button on narrow screens, so a phone's chat could not be opened below ~700 px. The phone name is now a link that opens it (found by the new browser test; the old layout check did not catch it).
- `HUB_SECRET_KEY` minimum length (32) was documented but not enforced.
- "All phones" silently stopped at 200 phones.
- Action validation accepted inherited names (`constructor`, `toString`) and `NaN`; coordinates, app names and text length are now bounded.
- Verification compared the foreground to the lowercase app name only (fails with real package ids).
- A device-allocation race found by the new tests (fixed before release).
Tests: 145 SQLite (109 → 145), PostgreSQL adapter path 142 + 3 skipped, 9 browser suites.

## 2026-10-30 — AI Intelligence Engine V2 integration
- Added the complete V2 Intelligence Engine source, original unit suites, API/security/architecture docs, and build scripts under `ai-engine/`.
- Added `PhoneHubDeviceAdapter` to bridge the engine's device interface to the existing `VirtualDeviceManager`; device operations remain behind the existing provider boundary.
- Added an opt-in runtime loader (`INTELLIGENCE_ENGINE_ENABLED=1`). Deterministic tasks continue through the original Fast Mode path; complex Agent Mode tasks can run through V2 while retaining Hub scheduling, task ownership, lease checks, cancellation polling, logs, and task status.
- Added per-user/per-phone hashed memory file naming, engine build/test scripts, adapter tests, and integration documentation.
- Sensitive actions fail closed until the Hub has an interactive per-action approval workflow. Real Android and live Claude API tests remain environment-dependent and were not run here.


## 2026-11-01 — Conversation archive consolidation
- Consolidated the latest AI Phone Hub + Intelligence Engine V2 archive with unique files from both earlier AI Phone Hub archives.
- Preserved all three original ZIP archives under `archive/previous-source-archives/`.
- Added `MASTER_PROJECT_CONTEXT.md` to capture the product requirements and honest verification constraints gathered in the project conversation.
- Added `MERGE_ALL_HISTORY_REPORT.md`; this is a source consolidation only, not a claim of new runtime fixes or real Android verification.
