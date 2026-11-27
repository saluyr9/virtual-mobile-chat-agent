# AI Phone Hub

A web app for managing and instructing virtual Android devices through a ChatGPT-style chat, with email-style organisation (lists, filters, bulk selection) and device management (lifecycle, apps, networks, accounts, logs).

> **STATE OF THIS BUILD: DEVELOPMENT SIMULATOR.** No real Android is connected. Every device action in this repository is performed by a simulator and is labelled as such in the UI (`DEVELOPMENT SIMULATOR` banner, `SIMULATOR` badges, results "…in SIMULATOR"). A real device farm / emulator service plugs in behind one interface (`PROVIDER.md`) without changes to the rest of the app.
>
> **Real virtual devices:** `PROVIDER=emulator` creates, boots, stops, restarts and deletes genuine Android Emulator (AVD) devices — one isolated Android instance with its own data per phone. **It has never booted a real Android system**: the development host has no hardware virtualization, no SDK and no network, so it was tested only against a fake toolchain. Setup and the real-device test run: [EMULATOR_SETUP.md](EMULATOR_SETUP.md).

## Quick start
```
node server.mjs              # or: npm start        (Node 22+, zero npm dependencies) → http://localhost:3000
npm test                     # all automated tests (≈2 min)
npm run test:pg-adapter      # same suite through the PostgreSQL adapter using a FAKE pg driver
sh scripts/browser-regression.sh   # real-browser checks (needs: pip install playwright && playwright install chromium)
```

## Architecture
```
Browser UI ──HTTP/SSE──▶ server.mjs ──▶ Hub (core.mjs / ext.mjs)
                                          │  auth, phones, chat, tasks, networks, accounts, audit
                                          ▼
                        Durable scheduler = DevicePool over the database (leases, compare-and-set claims)
                                          ▼
                        VirtualDeviceManager  (normalises results, never trusts a bare "ok")
                                          ▼
                        AndroidProvider  ◀── the ONLY layer that knows provider specifics
                         ├─ MockAndroidProvider      (development simulator)
                         ├─ SharedFileProvider        (test double: several processes share devices)
                         └─ <your real provider>      (REQUIRES EXTERNAL PROVIDER — see PROVIDER.md)
Database boundary (db.mjs): SQLite today; PostgreSQL adapter experimental (pg.mjs).
```
Natural language → `fastPlan` (deterministic commands) or the `AIProvider` (agent mode, external model) → strictly validated action schema → queue → executor → provider. Nothing an AI returns is executed unless it passes the schema.

## The durable scheduler (what it guarantees)
All queue state lives in the database, not in memory: queued/running/paused/waiting-for-approval/cancelled targets, per-task and per-user pause, STOP ALL, cooldowns, stagger times, cancel requests and leases. Consequences:
- **Restart-safe.** After a restart queued work stays queued; paused/approval/STOP ALL state persists; nothing is lost or silently re-run.
- **Multi-worker.** Any number of worker processes may share one database. A worker *claims* a target with a compare-and-set `UPDATE … WHERE status='queued'`. A **partial UNIQUE index (one `running` target per phone)** makes "a phone never runs two tasks at once" a database guarantee. A global cap (`MAX_CONCURRENT_TASKS`) and per-task concurrency are checked before and after each claim.
- **Leases + heartbeats + fencing tokens.** A running target holds a lease that its worker renews. Every write by the executor is a compare-and-set on a per-claim token, so a stale or zombie worker can never overwrite the outcome of a retry.
- **Crash semantics (honest).** A target whose lease expires (worker killed/frozen) is marked **failed — "Interrupted…" — and is never re-run automatically**, because its device action may already have happened. It can be retried explicitly. Until the lease lapses the phone and the capacity stay reserved (no early reclaim). A cleanly stopping worker releases its own work immediately (graceful shutdown).
- **Deadlines.** Every provider call is bounded by the task deadline; a hung provider call fails the target and frees the phone. (A timed-out call may still complete at the provider; that is not knowable here.)
- **Provider-independent concurrency.** Exclusivity, caps, cooldown, stagger, pause and cancellation are enforced in the scheduler/database, not by the provider.
- **Scoping.** Every task target is bound to userId + phoneId + taskId; the claim query re-checks that task owner = phone owner (tampering test included).
- **Deleting a phone mid-run** keeps the running target's slot until its in-flight call ends, then removes it; other phones are unaffected.
- **Reconciliation.** `hub.reconcile()` (also hourly, and `POST /phones/reconcile`) corrects stored phone status from the provider, the source of truth, and marks vanished devices `failed`.

## Status

**IMPLEMENTED**
Accounts & sessions (scrypt, hashed tokens, persistent login lockout, change password, sign-out-everywhere, audit log) · phones (create/list/update/start/stop/restart/reset/delete, bulk ops with explicit id lists, search/filter/paging) · owner-scoped device groups with explicit membership and controlled group start/stop/restart · per-phone persistent chat · fast mode + agent-mode loop (plan→execute→observe→verify, 12-step cap) behind a strict action schema · global AI scheduling from natural language (selected / first N / ranges / all; concurrency, stagger, cooldown, approval) · durable DB-backed queue and DevicePool (above) · pause/resume/retry/cancel/approve, per-user pause, STOP ALL · idle timeout, device limits · applications (provider-confirmed), networks (encrypted config, never returned), account references (credentials refused) · logs, live SSE updates · reconciliation, deleted-device cleanup retry · versioned migrations (SQLite; generated PostgreSQL set) · UI for all of it, light/dark, responsive, keyboard and screen-reader semantics, explicit REAL PROVIDER vs DEVELOPMENT SIMULATOR labelling · ops: health check, security headers/CSP, rate limits, graceful shutdown, retention pruning, backups.

**TESTED** (193 automated tests on SQLite: 187 pass, **6 skipped = the real-emulator tests, which have never run**; through the PostgreSQL adapter path 184 pass + 9 skipped (6 real-emulator + 3 pre-existing); 10 browser checks pass; rerun with the commands above)
- `emulator.test.mjs` (29) **[FAKE TOOLCHAIN + one REAL HOST PROBE]**: the provider contract against `EmulatorProvider` driving `test-support/fake-emulator-host.mjs` (a test double: NOT Android), plus identity (unique, derived from the phone id, persisted, stable across provider restarts), avdmanager arguments, verified readiness (never `running` before adb + boot_completed + bootanim + package manager), boot timeout/boot crash/crash-after-boot, stop escalation (`emu kill` -> SIGTERM -> SIGKILL, never signalling a recycled pid that is not our emulator), per-device storage and `-wipe-data` reset, delete (verified removal, refuses while the emulator cannot be stopped, cancels a boot in progress), host capacity/port allocation, resume after a Hub restart, stale-serial protection, host-check fixes. The `[REAL HOST PROBE]` test runs for real against this machine and asserts that the host check matches what the machine actually has (no SDK, no `/dev/kvm`, no `adb`).
- `emulator.hub.test.mjs` (13) **[FAKE TOOLCHAIN]**: Hub lifecycle on the emulator provider: creating -> stopped, starting -> running (API returns immediately; live events), failures shown with the real reason and recoverable, stop/restart/reset, delete during a boot (never resurrects the phone), undeletable device keeps files and retries cleanup, cross-user isolation, restart recovery of creating/starting/stopping phones, reconcile of crashed emulators, orphan devices, unchanged synchronous lifecycle for mock/adb.
- `emulator.real.test.mjs` (6) **[REAL EMULATOR — NOT RUN HERE]**: create two devices, boot (real `sys.boot_completed`, API level, ABI, PNG screenshot, different `android_id`), storage persistence across stop/start/restart and isolation, reset wipes only one device, real process exit, delete removes the AVD, Hub end-to-end. Reported as **skipped with the reason** unless `REAL_EMULATOR_TESTS=1` and the host check passes. Never executed to date.
- Browser `lifecycle.py` **[FAKE TOOLCHAIN]**: Starting is visible and updates live to Running without navigating, Start/Restart disabled while starting, Stop becomes Cancel start, failure reason (emulator output) shown, Start works again, at 390 px and 1280 px.
- `adb.test.mjs` (23): the same provider contract against the **adb adapter driven by a FAKE adb** (`test-support/fake-adb.mjs`), plus shell-injection quoting, app/serial validation, concurrent allocation, PNG validation, UI-dump parsing, install/reset/uninstall semantics, provider-unavailable/timeout, and a full Hub flow (REAL labelling, verification against provider state, cross-user control/info/screenshot refusal, delete never wipes).
- `globalai.test.mjs` (7): Global AI command shapes (phones 1, 2, 5 and 9 / 50 phones / 1–50 every 20 s / max 5 concurrent / single phone / explicit ids), 250-phone "all phones", cross-user id handling, new HTTP endpoints, action-schema hardening, AI budget + invalid AI output, device-uniqueness index, startup refusals.
- Browser `device-controls.py` (also found and fixed: on phone-sized screens the phone list hid its only way to open a phone's chat): manual Back/Home/Tap/Swipe/Type, SIMULATED label, one-box Global AI, at 390 px and 1280 px. The click-on-screenshot-to-fill-coordinates feature is **implemented but NOT browser-tested**: the simulator returns a text description, not an image, so it needs a real provider.
- Unit/integration (`hub`, `http`, `db`, `ops`, `ratelimit`): auth, isolation of phones/chat/tasks/networks/accounts between users, validation, redaction, bulk ops, error masking, guards against SQLite-only SQL and against code hidden in trailing comments.
- `durable.test.mjs`: restart survival (queue, pauses, approvals, STOP ALL), crash/zombie/fencing, exactly-once execution, DB-enforced phone exclusivity, tampered-target scoping, **100 phones** (failure isolation, configuration isolation, delete #37 mid-run), deletion slot semantics, hung-provider deadline, verified stop, failed-delete cleanup retry, reconciliation, STOP ALL across two workers.
- `multiproc.test.mjs`: **real OS processes** sharing one database — 3 workers (cap, exclusivity, exactly-once, distribution), **SIGKILL** of a worker mid-run (only its in-flight targets fail, none re-run, survivor finishes, retry works), STOP ALL cancelling targets owned by other processes. Execution is checked from an independent execution log.
- `stress.test.mjs` / `stress.multi.test.mjs`: seeded random operations (create/cancel/pause/resume/approve/retry, STOP ALL, delete/reset/stop phones, worker crashes and restarts) with invariants: global cap, one action per phone, no stuck/leaked work, task status derivable from targets, no orphans, no cross-tenant targets, no unhandled rejections. Final-code soak: **40 single-worker + 80 two-worker seeds, all green** (`npm run soak`).
- Provider contract (`provider.contract.test.mjs`) passes for three independent providers.
- Browser (`scripts/`): core flow, reset/approval/screenshot, keyboard & accessible names, live updates, layout at 390–1280 px (sabotage-verified), accessibility-tree check, label checks for both modes, scale (1000 phones: pages ≈130 ms, bulk start 0.3 s, 1000-target task 0.7 s).

**SIMULATED**
The emulator provider's tests use a fake avdmanager/emulator/adb (`test-support/fake-emulator-host.mjs`) and the browser lifecycle test uses it through `test-support/emulator-fake-fixture.mjs` (labelled "not Android"). All Android behaviour in tests and in development mode (devices, apps, screens, actions, networks). The **adb adapter is real code but was only exercised against a fake adb** — no real device or emulator has run it. The AI is a scripted test double or a fake HTTP transport in tests. The PostgreSQL runs use a fake `pg` driver backed by SQLite. `test-support/label-fixture.mjs` reports `simulated=false` only to test UI labelling — it is not Android.

**REQUIRES EXTERNAL PROVIDER**
**A host that can run Android emulators** (CPU virtualization + Android SDK + a system image; see EMULATOR_SETUP.md) to run `npm run test:real-emulator` — until that passes, nothing about real boot, shutdown, restart or storage isolation is verified. A first live run of the adb adapter against a real device/emulator (needs `adb` + an attached device); cloud/device-farm providers (no adapter exists — write one per `PROVIDER.md`) · a real network manager (proxy/VPN) · account authorisation flows (Google/Telegram OAuth etc.) · a live AI model call (`ai-anthropic.mjs` is written but has never touched the real API; the first live run may need prompt tuning) · a real PostgreSQL server to run the suite against.

**KNOWN LIMITATIONS**
- **Emulator provider (never run on real hardware):** the command lines follow the documented avdmanager/emulator/adb interfaces but were not executed; assumptions to verify on first run are listed in EMULATOR_SETUP.md. Linux and macOS only (Windows `.bat` handling and pid inspection are untested). Every start is a cold boot (`-no-snapshot`) so boots are slow (typically 1–3 minutes, longer without acceleration). Capacity is bounded by the host (`EMULATOR_MAX_RUNNING`); real emulators need roughly 2 GB RAM and 2 CPU cores each. A phone whose emulator cannot be stopped is not reported deleted; the files are kept and cleanup retried. Orphan AVDs (crash during creation) are reported in the audit log and destroyed only with `HUB_PURGE_ORPHAN_DEVICES=1`.
- No real device has ever been driven (the adb adapter is untested live: `dumpsys` output differs between Android versions, `stop` only sleeps the screen, `delete` only releases the serial and never wipes, `reset` removes third-party apps but is not a factory reset, `type_text` is printable ASCII only, install needs APK files); provider-specific failure modes (boot times, flaky networks, rate limits) are unknown.
- A hard crash leaves in-flight device actions in an unknown state (may have completed): they are failed, not re-run, and wait out the lease (default 20 s) before the phone is reusable.
- Multi-worker operation is verified with real processes on **one machine sharing a SQLite file**. Multi-host needs PostgreSQL; the PostgreSQL adapter is experimental (blocks the event loop per query, one connection) and unverified on a real server. SQLite on network filesystems is unsupported.
- SSE events only cover changes made by the process serving the stream; changes by other workers reach the UI through its 15 s refresh.
- Rate limits and some counters are per process and in memory. No TLS termination (use a proxy with `FORCE_HTTPS=1`); bearer tokens, no cookies.
- Screen-reader support is verified through the browser accessibility tree, keyboard navigation and accessible-name scans — **not with a real screen reader** (NVDA/JAWS/VoiceOver). Colour contrast was computed for theme tokens, not audited per page.
- Agent mode's AI observes the foreground app plus (when the provider can read the screen) up to 2000 characters of redacted screen text, treated as untrusted data. Note that screen text is sent to the AI provider. Results of actions that cannot be checked (tap, type, back, wait) are reported "not independently verified".
- Lists are paged with offscreen rows skipped, not windowed.

## Configuration (environment)
| Variable | Default | Purpose |
|---|---|---|
| `PORT`, `DB_FILE`, `DATABASE_URL` | 3000, `hub.db`, – | listen port; SQLite file; experimental Postgres URL |
| `PROVIDER`, `PROVIDER_MODULE` | `mock`, – | provider name (`mock`, `adb`, `emulator`); module that registers extra providers with `AndroidProviderFactory` |
| `ANDROID_SDK_ROOT`, `EMULATOR_HOME`, `EMULATOR_SYSTEM_IMAGE`, `EMULATOR_DEVICE_PROFILE` | —, `./data/emulators`, `system-images;android-34;google_apis;<host arch>`, `pixel_6` | `PROVIDER=emulator`: SDK location; private folder holding every AVD and per-device state (back this up: it IS the phones' data); system image; hardware profile |
| `EMULATOR_RAM_MB`, `EMULATOR_DATA_SIZE`, `EMULATOR_CORES`, `EMULATOR_GPU`, `EMULATOR_HEADLESS`, `EMULATOR_MAX_RUNNING`, `EMULATOR_BOOT_TIMEOUT_MS` | 2048, 6G, 2, `swiftshader_indirect`, on, from CPU/RAM, 300000 | per-device resources, headless mode, concurrent-emulator limit, how long Android may take to become ready |
| `HUB_PURGE_ORPHAN_DEVICES` | off | destroy provider devices no phone references (older than 10 min, never during provisioning) |
| `ADB_BIN`, `ADB_SERIALS`, `ADB_APK_DIR`, `ADB_ALIASES`, `ADB_TIMEOUT_MS` | `adb`, auto-discover, –, –, 15000 | adb provider: binary, comma-separated serials to manage (empty = any attached device), APK folder (`<alias>.apk`), extra `name=com.package` aliases, per-command timeout |
| `NODE_ENV=production` | – | refuses to start without `HUB_SECRET_KEY` (≥32 chars) **and** without a non-simulated provider unless `ALLOW_SIMULATOR=1` (the length is enforced) |
| `WORKER_ID`, `TASK_LEASE_MS`, `SCHEDULER_TICK_MS` | host:port, 20000, 1000 | worker identity (informational; keep unique), lease length, cross-process pick-up interval |
| `MAX_DEVICES`, `MAX_CONCURRENT_TASKS`, `DEVICE_IDLE_TIMEOUT_MS`, `MAX_SSE_PER_USER` | 100, 10, 0 (off), 10 | limits (the task cap is global across workers) |
| `RATE_LIMIT_PER_MIN`, `RATE_LIMIT_AUTH_PER_MIN`, `TRUST_PROXY` | 300, 30, off | per-IP limits; honour `X-Forwarded-For` only if set |
| `FORCE_HTTPS` | off | behind a TLS proxy: reject `x-forwarded-proto: http`, send HSTS |
| `LOG_RETENTION_DAYS`, `AUDIT_RETENTION_DAYS`, `SHUTDOWN_GRACE_MS` | 30, 365, 10000 | pruning; graceful shutdown wait |
| `AI_PROVIDER`, `AI_API_KEY` (or `ANTHROPIC_API_KEY`), `AI_MODEL`, `AI_CALLS_PER_HOUR` | `anthropic`, –, adapter default, 600 | enables agent mode; only `anthropic` has an adapter (other values refuse to start); per-user, per-process hourly AI call cap |
| `MOCK_DELAY_MS` | – | slow the simulator (testing) |

`GET /healthz` is unauthenticated and leaks nothing. Database/driver errors are masked as `500 Internal error`.

## Database status
- PostgreSQL available in the build environment: **NO.** Development database: **SQLite** (`node:sqlite`, WAL, busy timeout, FK on, versioned migrations 001–005, online backup `node scripts/backup.mjs <db> <out>`, integrity check).
- PostgreSQL: SQL is portable (guarded by a test), `migrations/postgres/` is generated from the SQLite set (a test proves identical tables/columns), and the full suite passes through `PgDatabase` — but against a **fake** driver. Production use requires running the suite against a real server and ideally converting the Hub to async queries (≈85 call sites; the scheduler's atomicity now rests on the database, which makes that conversion safer than before but it is not done).

## Honesty audit (what was checked)
No demo or sample data exists in production code paths. Every success claim is backed by provider confirmation: start/stop/restart/reset re-observe the device; app install/uninstall/launch re-list; idle-stop is verified; a simulated network check reports "Simulated check — not verified", not "Connected"; task results say "verified" only when every action was checked, otherwise "not independently verified". If a provider cannot destroy a deleted phone's device, the reference is kept and cleanup is retried — nothing is reported as cleaned up that is not.

## Integrated AI Intelligence Engine V2

The standalone V2 engine is now included under `ai-engine/` and bridged to the existing `VirtualDeviceManager` through `ai-engine/phone-hub-device-adapter.mjs`. The Hub scheduler, per-phone task lease, cancellation checks, provider abstraction, task logs, and ownership checks remain the orchestration layer. Deterministic commands continue through the original Fast Mode executor; complex Agent Mode tasks use the V2 `CommandInterpreter` when explicitly enabled.

### Enable it

1. Install dependencies with `npm install`.
2. Set `AI_API_KEY` (or `ANTHROPIC_API_KEY`) on the server and optionally set `AI_MODEL`.
3. Set `INTELLIGENCE_ENGINE_ENABLED=1` and optionally `INTELLIGENCE_MEMORY_DIR=./data/intelligence-memory`.
4. Start the server normally with `npm start`.

The feature is **off by default**. `/capabilities` reports `intelligenceEngine: true` only when the engine has loaded. Engine task memory is stored in separate per-user/per-phone JSON files whose filenames are hashed. Never commit API keys or the memory directory.

### Security and current limitations

- Sensitive actions are denied by the engine's approval callback until an interactive per-action approval workflow is connected; this is fail-closed, not automatic approval.
- All Android operations go through the existing provider facade. The adapter does not execute arbitrary shell commands.
- The current Hub provider action contract does not support every V2 navigation operation (for example Enter/volume/power); unsupported operations fail rather than being simulated as successful.
- Screenshot vision is available only when the selected real provider returns screenshot bytes and the configured Claude model supports vision. The mock provider supplies a textual simulator description, not a real screenshot.
- A real Claude API request, real emulator boot, and real-device task were not executed in this build environment. Configure a key and a working real Android provider to validate those paths.

### Tests and build

- `npm test` runs the existing Phone Hub suite plus the adapter/scheduler integration tests.
- `npm run test:engine` runs the V2 engine's 15 original suites (the live API test is conditional on its key).
- `npm run build:engine` bundles the V2 engine artifacts.

## Merged Redroid cloud build

This repository now includes `redroid-provider.mjs`, which connects the durable AI Phone Hub scheduler to private Docker Engine / Redroid containers, plus a React Native client in the workspace-level `../mobile/` directory. See `../MERGED_PROJECT_README.md` for the merged setup, security requirements, tested scope, and remaining work. The default `.env.example` selects the Redroid provider; do not deploy until the private Docker endpoint, ADB route, token, AI key, and stable `HUB_SECRET_KEY` are configured.

## Zero-cost self-hosted mode

For a no-paid-AI setup, copy `.env.example` to `.env` and keep `FREE_MODE=1`, `AI_PROVIDER=local`, `AI_API_KEY` empty, and `INTELLIGENCE_ENGINE_ENABLED=0`. This uses the built-in Fast Mode and prevents paid AI API configuration from being used. The example connects through ADB to your own Android phone or local emulator. See the repository-level `FREE_SERVICE_AUDIT.md` for the hardware and cloud-cost limitations.

### Authenticated device screen text

`GET /phones/:id/screen` returns bounded, redacted UI hierarchy text and visible element metadata for providers that support `readScreen`. It is owner-scoped, requires an online device, and refuses while a task is actively controlling the phone. Screen reads are audited. This is separate from `GET /phones/:id/screenshot`, which returns one PNG frame where supported.


### Latest update: Phase 10 fleet monitoring

See [PHASE10_CHANGELOG.md](PHASE10_CHANGELOG.md) for the owner-scoped fleet metrics endpoint, dashboard monitoring, and test limitations.

### Phase 11: paginated device groups

`GET /groups/:id?offset=0&limit=100` returns bounded membership pages with `phoneCount` and `nextOffset`. Page sizes must be between 1 and 200. Group list responses include the first 50 members. Bulk group operations resolve the complete saved membership separately and retain the existing 1,000-device explicit-ID safety cap.

### Phase 12 — phone connection checks

Open a phone and select **Check connection** to ask the configured Android provider for its current state. The Overview shows the latest provider check, reachability, provider state, and last successful contact. Checks are on-demand and owner-scoped; a failed check does not erase the last known successful contact. This is not a continuous heartbeat. See `PHASE12_CHANGELOG.md` in the backend project.


### Automatic phone health monitoring (optional)
Set `HEALTH_CHECK_INTERVAL_MS=60000` to check a small batch of online devices every minute. `HEALTH_CHECK_BATCH_SIZE` defaults to 5 (maximum 20). Monitoring is disabled by default; use a real provider for real reachability results. The dashboard then highlights unreachable, stale, or not-yet-checked phones.

### Chat-first app commands (free deterministic mode)

The chat interface supports provider-backed app inventory and package lifecycle commands in addition to direct controls:

- `list apps on phone 1` — list the installed Android packages.
- `launch com.example.app on phone 1` — launch a package and verify foreground state.
- `uninstall com.example.app on phone 1` — remove a package and verify it is absent.
- `install APK https://public-host.example/app.apk on phone 1` — install from a direct HTTPS APK URL (Redroid only; no redirect; public DNS/IP validation; 200 MB download limit).
- `tap text Install on phone 1`, `read screen on phone 1`, and `wifi on/off/status on phone 1` — provider-supported direct controls.

Commands are deterministic and only work when the selected provider actually implements them. The mock provider reports simulated results; Redroid commands require a deployed and connected Redroid host.
