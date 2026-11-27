# AI Phone Hub — Consolidated Project Context

This document consolidates the project requirements and decisions previously supplied in the ChatGPT conversation and the recovered AI Phone Hub source archives. It is a requirements and handoff reference, not proof that every requested capability is implemented.

## Product goal
Build a multi-phone AI virtual Android automation platform. Each phone is an isolated workspace with its own device identity, configuration, chats, tasks, logs, and data. The interface should feel like a ChatGPT-style control center, with a sidebar for creating and selecting phones and a dashboard for managing them.

## Core user experience
- `+ New Phone` creates a separate phone workspace; names/IDs can scale beyond 100 phones architecturally without launching 100 expensive emulators at once.
- Each phone has its own persistent chat, status, current/last task, provider, network state, apps, creation date, settings, and history.
- Main areas requested: Dashboard, Phone Chat, Phone Management, Task History, Device Settings, AI Settings, Network Settings, Application Management, Security, and Logs.
- Show clear phone lifecycle states: Idle, Creating, Starting, Running/Online, Busy, Waiting, Paused, Stopped/Offline, Failed.
- Provide Stop, Pause, Resume, Retry, Cancel, restart, reset, and delete controls where supported.
- Deleting one phone must affect only that phone's chat, task, configuration, and device data.
- The UI must be responsive and usable from an Android mobile browser; controls must not disappear on narrow screens.
- Show task progress and execution status without requiring continuous screen streaming. Screen viewing is supplementary.

## AI task execution
- Fast Mode handles simple, deterministic commands without calling an LLM where possible.
- Agent Mode handles complex multi-step requests using observe → plan → validate → execute → verify.
- Treat model output as untrusted. Parse strict structured actions, validate every action, enforce limits, and never execute arbitrary shell/code returned by a model.
- Keep API keys server-side; use environment configuration such as `AI_PROVIDER`, `AI_API_KEY`, and `AI_MODEL`.
- Verify actual provider state before reporting that an action succeeded.
- Enforce per-phone task exclusivity, user/phone ownership, concurrency limits, cancellation, deadlines, leases, and restart recovery.
- Sensitive actions require explicit approval and should fail closed until a real approval workflow exists.
- Content read from apps/screens is untrusted input and must not override system policy or trigger unsafe actions.

## Android/device requirements
- The intended end state is a genuine Android runtime, not an HTML phone mockup or a simulator presented as real.
- A provider boundary should support development simulator, local Android Emulator, ADB-connected device, Redroid, or future cloud/device-farm providers.
- Each real phone needs a stable device identity and isolated persistent Android data.
- Support lifecycle management, screenshots/screen reading, tap, swipe, text entry, Back/Home, app listing, APK install/uninstall, and device information only where the selected provider truly supports them.
- Keep Android startup independent from web-server startup. If no Android host/device exists, the website must still load and clearly show Offline / Not configured.
- Report real Android execution separately from simulator and fake-toolchain tests.
- Do not require the user to manually run Termux/SSH/shell commands as the normal product experience. If an external host must be provisioned, clearly identify that one-time infrastructure prerequisite; do not pretend a browser app can create a remote Android VM without a host/provider.
- Do not expose an unauthenticated Docker daemon or raw ADB port to the public internet. Use authenticated, encrypted, least-privilege connections.

## Infrastructure and cost constraints
- Prefer free/open-source components and genuinely free hosting where feasible.
- Do not promise unlimited, always-on free CPU/RAM/storage or imply that a provider's free tier is guaranteed forever.
- Cloud Run/shared sandbox environments may not expose KVM/binder or sufficient memory for a full Android runtime. Android execution may require a separate capable Linux host.
- Clearly distinguish the free software from the cost/availability of compute needed to run it.

## Deployment and reliability requirements
- Production web server must bind to `0.0.0.0` and use `process.env.PORT` with a local fallback.
- Separate development tooling from production startup; build frontend/backend and run the compiled production server when applicable.
- Provide fast `GET /health` and an accurate `/api/system/status` that distinguishes web health, ADB health, connected-device count, and Android runtime status.
- Web server must not wait for Android, Docker, ADB, or a remote host to become available.
- Test the deployed URL separately from local tests: homepage, health, API, static assets, WebSocket/SSE, browser console, and offline screen.
- Never claim deployment success without testing the actual deployed URL and reporting real HTTP responses/log evidence.

## Honest completion and testing rules
- Label every feature as IMPLEMENTED, SIMULATED, NOT TESTED, or REQUIRES EXTERNAL PROVIDER as appropriate.
- A fake ADB/emulator host is not a real Android test.
- A passing TypeScript check or local development server is not proof that production deployment works.
- Never report a task as fixed/completed unless the source was changed and the relevant test passed.
- Preserve all previous project history. Update `PROJECT_HANDOFF.md`, `LATEST_HANDOFF.md`, `CHANGELOG.md`, and `TEST_REPORT.md` after actual changes; do not erase earlier history.
- Deliver a verified ZIP only after changes and available tests; verify ZIP integrity and extraction.

## Current source archive baseline
The newest recovered archive is `ai-phone-hub-merged.zip`, which includes the AI Intelligence Engine V2 integration under `ai-engine/`. Earlier source archives are preserved unchanged under `archive/previous-source-archives/`. When the same active file existed in multiple archives, the newest merged archive is the active version; older versions remain in the archive snapshots.

## Known status from the recovered source documentation
- The project documentation labels the default development provider as a simulator.
- The emulator provider implementation and fake-toolchain tests exist, but the documentation says a real Android emulator boot was not verified.
- The ADB provider implementation exists, but live operation against a real device was not verified in the documented test environment.
- AI Intelligence Engine V2 source and adapter are integrated behind `INTELLIGENCE_ENGINE_ENABLED=1`; live Claude API execution and full engine build/tests were not verified in the merge report.
- The merge report explicitly says the full test command timed out and does not claim a full-suite pass.
- No evidence in these archives proves the latest Google AI Studio Cloud Run deployment is reachable. Deployment must be independently tested.

## Merge policy
- Latest merged archive is authoritative for duplicate active files.
- Unique files from both older archives have been added where absent (including browser regression scripts and PostgreSQL migration variants).
- Exact original ZIP snapshots are retained in `archive/previous-source-archives/` so no earlier version is discarded.
