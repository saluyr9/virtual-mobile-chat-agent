# Roadmap

Virtual Mobile Chat Agent — AI Phone Hub with a distributed fleet layer
for real Android devices. Status is stated honestly per phase: "done"
means implemented and covered by the automated test suite in this
repository; it does not mean "proven on live third-party infrastructure"
unless the phase says so.

## Phase 0 — Hub and MCP control plane — DONE

- AI Phone Hub: multi-user accounts (first account becomes owner),
  scrypt-hashed passwords, hashed session tokens, login lockout.
- Phone inventory and a durable, DB-backed task scheduler (leases,
  fencing tokens, one running task per phone) on SQLite.
- MCP bridge (`POST /mcp`, JSON-RPC) exposing phone control to an AI
  agent, with a long-lived service-token path so the bridge does not die
  with the 12-hour session expiry.
- Chat-first web UI served by the hub.

## Phase 1 — Real-device providers — DONE (code), live runs pending credentials

Each provider implements the same contract (`ai-phone-hub/PROVIDER.md`)
and is labelled honestly in the UI:

- `adb` / `remote-adb` — any Android reachable via `adb connect`
  (Genymotion SaaS, Samsung Remote Test Lab, Sauce private-device
  bridge, VSPhone tunnels, a VPS running Redroid).
- `vsphone` — VSPhone cloud phones over their native REST API
  (allocates already-rented phones only; never purchases).
- `oracle` — Redroid on the operator's own Oracle Cloud instance,
  driven over SSH tunnels with a resource manager that refuses
  over-allocation.
- `emulator` — local Android Emulator AVDs on a KVM host.
- `appium` — session-based real devices at Appium/WebDriver device
  clouds (BrowserStack / Sauce Labs / LambdaTest), built for the
  account-testing engine; sessions are not persistent and the provider
  says so.
- `mock` — the simulator, always labelled SIMULATED; production refuses
  to start on it unless explicitly allowed.

All providers are tested against fake/stub transports running the real
provider code paths. None has yet been run against a live third-party
account — that requires account credentials only the project owner can
create.

## Phase 2 — Fleet layer — DONE

- Node registry (persisted, atomic writes): nodes, device→node
  allocations, capacity accounting, runtime registration via MCP.
- Contributor node agent: explicit-consent enrolment with a shared
  enrolment token, per-node credentials stored as SHA-256 hashes only,
  heartbeats, immediate revocation; heartbeat retries with exponential
  backoff so a hub outage does not kill contributor agents.
- Capacity estimator and planner: per-profile (light/standard/heavy)
  device counts computed from real host reports; the host reserve rule
  and the scarcest-resource rule are enforced everywhere — the planner
  cannot promise more than the estimator grants.
- Reservations: capacity holds placed before device creation so
  concurrent creates cannot claim the same last slot.
- Failure handling: per-node health, stale-node detection, and an
  orphan assessment that states plainly that devices on a failed node
  cannot be migrated — only recreated.
- Profile-aware creation: Redroid containers get real memory/CPU limits
  and per-profile display geometry.
- Node doctor: a read-only pre-enrolment audit that reports exactly
  what a machine can and cannot run.
- Account-test workflow engine: safe step vocabulary over provider
  primitives, synthetic test identities (example.invalid), workflow
  recording/replay, and a hard human-handoff rule on any
  CAPTCHA/verification screen — it never attempts to solve one.

## Phase 3 — First external node and first real Android verification — NOT STARTED (external requirements)

- Enrol the first genuinely compatible machine (owned hardware, a
  sponsored KVM VM, or a temporary credit window such as Netvaz /
  AceCloud).
- Run the full first-device verification end to end on real Android:
  boot, ADB connect, Android property checks, test APK install and
  launch, UI automation, stop/restart, persistence check.
- Publish the results — including failures — in the project docs.

This phase is blocked only on a machine and, where a provider account
is involved, on credentials the project owner must create personally.
Draft sponsorship applications for this phase are prepared in
`SPONSORSHIP.md`; none has been submitted.

## Phase 4 — Density and multi-node operation — PLANNED

- Measure real per-device RAM/CPU on a live node and recalibrate the
  capacity profiles against measurements (today they are researched
  planning figures, not benchmarks).
- Multi-node scheduling refinements: placement by measured headroom,
  idle-device suspension where the backend supports it honestly.
- GPU-accelerated rendering evaluation on nodes that have a GPU
  (`gpu_mode=host` is the largest known density lever).

## Phase 5 — Contributor network — PLANNED

- Public contributor onboarding: signed agent releases, a public node
  map (opt-in), per-node utilisation reporting.
- Grow toward tens of nodes. The arithmetic is stated openly in
  `ai-phone-hub/FLEET.md`: 100 standard-profile devices need roughly
  300 GB of real node RAM and 200 real vCPUs across the fleet. The
  project will not claim capacity it does not have.
