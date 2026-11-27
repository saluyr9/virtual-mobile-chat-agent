# Virtual Mobile Chat Agent

A self-hosted chat-first manager for Android containers (Redroid) with a provider abstraction, phone/task APIs, F-Droid repository discovery, APK integrity checking, optional local Ollama planning, task scheduling, health and recovery features.

## Quick start (compatible Linux host)

1. Install a compatible Ubuntu/Debian Linux host with Android binder/binderfs support and adequate resources.
2. Run `sudo bash deploy/install-redroid-host.sh` from this project directory.
3. Run `cp .env.example .env`, inspect the provider/network settings, and create `data/`.
4. Run `npm install`.
5. For local free AI planning, install Ollama, then run `bash deploy/setup-free-agent.sh`; set `LOCAL_AI_ENABLED=1` in `.env`.
6. Run `npm run hub:start` for a foreground test, or `sudo bash deploy/install-hub-service.sh` to install a persistent systemd service.
7. Browse to `http://HOST:3000` on your private network for testing. Internet deployment requires an HTTPS reverse proxy and correct production configuration.

Read [DEPLOY-ALL.md](DEPLOY-ALL.md) and [FREE-START.md](FREE-START.md) before deployment. Redroid depends on compatible kernel/container features; this package does not create free compute resources. Live device boot, app install, networking, concurrency and persistence should be verified on the target host.

## Chat examples

- `create phone`
- `start phone 1`
- `open Chrome on phone 1`
- `tap text Allow on phone 1`
- `read screen phone 1`
- `wifi status phone 1`
- `find app Firefox`
- `install fdroid org.mozilla.fennec_fdroid on phone 1`
- `install APK https://host/app.apk on phone 1`
- `launch org.mozilla.fennec_fdroid on phone 1`

## Tests

`npm run hub:test` runs the Hub test files. Mock-provider tests are not proof of live Redroid operation.


## Virtual Mobile Chat Agent deployment

See `DEPLOY-ALL.md`. On a compatible Linux host the complete installer is `sudo bash deploy/complete-install.sh`; optional local AI is `sudo bash deploy/complete-install.sh --local-ai`.

## Architecture

- **AI Phone Hub** (`ai-phone-hub/server.mjs`): multi-user hub with a
  phone inventory, a durable DB-backed task scheduler (leases, fencing,
  one running task per phone), a chat-first web UI, and an MCP bridge
  (`POST /mcp`) that lets an AI agent control phones.
- **Provider layer** (`ai-phone-hub/provider.mjs`): the application
  talks to Android only through `VirtualDeviceManager` →
  `AndroidProvider`. A real provider is one class + one registration
  line; see `ai-phone-hub/PROVIDER.md` for the contract.
- **Fleet layer** (`ai-phone-hub/fleet-*.mjs`): a registry of execution
  nodes (persisted JSON, atomic writes) with allocations, capacity
  reservations, health/staleness tracking and runtime node management
  over MCP. See `ai-phone-hub/FLEET.md`.
- **Node agent** (`deploy/fleet/node-agent.mjs`): a zero-dependency,
  consent-first agent a machine owner runs to enrol their machine as a
  fleet node (host reporting + heartbeats only; it opens no listeners).

## Providers (honest status)

| Provider (`PROVIDER=`) | What it drives | Status |
|---|---|---|
| `mock` | Simulator — always labelled SIMULATED; production refuses it unless `ALLOW_SIMULATOR=1` | Development only |
| `adb` / `remote-adb` | Any Android reachable via `adb connect` (Genymotion, Samsung RTL, tunnels, VPS Redroid) | Implemented; needs a live endpoint |
| `vsphone` | VSPhone cloud phones via their native REST API (allocates already-rented phones; never purchases) | Implemented; needs account keys |
| `oracle` | Redroid on your own Oracle Cloud instance, over SSH tunnels, with an over-allocation-refusing resource manager | Implemented; needs an OCI account/instance |
| `emulator` | Local Android Emulator AVDs on a KVM host | Implemented; needs a KVM host |
| `fleet` | Many Redroid / remote-ADB nodes behind one hub | Implemented; needs its first node |
| `appium` | Session-based REAL devices at Appium device clouds (BrowserStack / Sauce Labs / LambdaTest) — **not persistent; sessions end** | Implemented; needs programme/account access |

Every provider is covered by automated tests against fake/stub
transports running the real provider code paths. As of this writing,
**no live fleet node and no live third-party provider account has been
run yet** — the remaining requirements are a compatible machine and
account credentials only the project owner can create. `ROADMAP.md`
tracks this phase by phase.

## Fleet node quick start

On a machine you own (or are sponsored) and have prepared to contribute:

1. **Audit it first (read-only, changes nothing):**
   `node deploy/fleet/node-doctor.mjs` — prints PASS/FAIL per check
   (OS, arch, virtualisation, RAM, disk, Docker, binder, KVM,
   privileges), the supported engines, estimated capacity per profile,
   and a READY / NOT READY verdict.
2. **Prepare a READY host:** `sudo bash deploy/fleet/setup-android-node.sh`
   (Docker, `binder_linux`, loopback-only Docker listener, image pull,
   real Redroid boot smoke test).
3. **Enrol:** run `deploy/fleet/node-agent.mjs` with `HUB_URL` and the
   hub owner's `FLEET_ENROLLMENT_TOKEN` (see
   `deploy/fleet/CONTRIBUTOR_GUIDE.md`). The hub issues a per-node
   credential; only its SHA-256 hash is stored hub-side.
4. **Connect:** the hub owner opens the SSH tunnel to the node's
   loopback Docker (`ssh -N -L 23750:127.0.0.1:2375 …`). Docker 2375 and
   ADB 5555 are never exposed publicly.
5. **Verify:** create the first phone through the hub/MCP and watch it
   boot. Revoke or stop the agent at any time — revocation is
   immediate.

## Testing

`npm run hub:test` runs the full hub suite (providers, fleet,
reservations, profiles, engine classification, workflow
recording/replay, human handoff, MCP, security) — 280+ tests.
`npm run hub:test` results and their scope are described in
`ai-phone-hub/FLEET.md` and `ROADMAP.md`. Mock/stub tests are not proof
of live operation, and the docs say so wherever it matters.

## Sponsorship

The software is complete; the project is looking for its first external
machine (one KVM VM, device-testing programme access, or a donated
node). See `SPONSORSHIP.md` — including prepared draft applications
that have **not** been submitted anywhere.

## License

MIT — see `LICENSE`. Project page: `docs/index.html`.
