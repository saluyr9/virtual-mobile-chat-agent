# AI Phone Hub + AI Intelligence Engine V2 — Merge Report

Date: 2026-10-30

## Integrated
- V2 source, tests, schemas, docs, and build script are preserved under `ai-engine/`.
- `ai-engine/phone-hub-device-adapter.mjs` implements the engine device contract using the existing `VirtualDeviceManager` only.
- `ai-engine/runtime.mjs` loads the TypeScript engine and builds a per-task `CommandInterpreter` using the server-side Anthropic key.
- `core.mjs` routes complex Agent Mode tasks through the V2 runner when configured; the original deterministic Fast Mode stays unchanged. Existing database scheduler, per-phone leases, ownership checks, cancellation polling, progress, and logs remain in charge.
- `server.mjs` loads V2 only when `INTELLIGENCE_ENGINE_ENABLED=1`; `/capabilities` reports whether it loaded.
- Persistent engine memory uses a separate JSON file for each hashed user/phone identity.

## Security behavior
- API keys remain server-side.
- No arbitrary shell command interface was added; all device actions go through the Hub provider facade.
- Sensitive action approvals fail closed (denied) until an interactive per-action approval workflow is implemented.
- Unsupported actions such as Enter/volume/power or clear-existing-text fail instead of being silently treated as successful.

## Test evidence
- `node --check` passed for modified JavaScript modules.
- Node strip-types syntax checks passed for all TypeScript files in `ai-engine/`.
- `hub.test.mjs`: 53/53 passed, including the new scheduler-to-Intelligence-Engine runner test.
- Selected existing test batch (DB, durable queue, global AI, HTTP, operations, provider contracts, rate limits): 57/57 passed.
- Targeted adapter + scheduler integration test selection: 2/2 passed; standalone adapter test: 1/1 passed.
- A broader emulator/stress batch displayed 39 passing tests before the command timed out; it did not produce a final suite summary.
- Full `npm test` command timed out at the command limit before completing; no full-suite pass claim is made.
- `npm install` timed out in this environment. Dependencies are declared in `package.json`, but `test:engine`, `build:engine`, and the TSX runtime loader could not be executed here.

## Not verified / remaining
- Live Claude API request (requires valid API key and network access).
- V2 engine test suite and esbuild bundle (requires installing declared dependencies).
- Real Android emulator boot or real hardware execution. Existing emulator real-device tests remain skipped unless explicitly enabled on a capable host.
- Vision input requires screenshot bytes from a real provider and a vision-capable configured Claude model.
- Interactive sensitive-action approval UI is not connected; sensitive actions are blocked by design until it is.
