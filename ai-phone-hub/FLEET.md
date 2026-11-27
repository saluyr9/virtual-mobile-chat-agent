# The distributed fleet: many Android nodes, one hub

The fleet provider (`PROVIDER=fleet`) turns the AI Phone Hub into a
multi-node Android fleet. Instead of one Android host, the hub manages an
inventory of **execution nodes** — machines the operator legitimately
controls (their own PCs/servers, free-tier VMs they obtained, community
nodes) — and allocates devices across them by real, accounted capacity.

Nothing about the fleet invents capacity: a device exists only when a real
node's backend created it, and the fleet refuses to create devices when no
node has a free slot, naming the real totals in the error.

## Architecture

```
                        ┌────────────────────────────────────────────┐
   Muse / MCP ────────▶ │              AI Phone Hub                  │
   (16 tools incl.      │  Hub (phones, tasks, scheduler, SQLite)    │
    fleet_nodes,        │        │                                   │
    fleet_capacity,     │  VirtualDeviceManager                      │
    fleet_register_node)│        │                                   │
                        │  FleetProvider  (name 'fleet')             │
                        │        │                                   │
                        │  NodeRegistry ── data/fleet-nodes.json     │
                        │  (nodes + device→node allocations,         │
                        │   atomic writes, health/heartbeats)        │
                        └───────┬───────────────────────┬────────────┘
                                │                       │
                 per 'redroid' node           per 'remote-adb' node
                        │                       │
                 RedroidProvider          RemoteAdbProvider
                        │                       │
                 Docker API + adb          adb connect endpoint
                        │                       │
              ┌─────────▼─────────┐   ┌─────────▼──────────────┐
              │ Node A (own host) │   │ Node B (cloud phone /  │
              │ Redroid containers│   │ device lab / tunnel)   │
              └───────────────────┘   └────────────────────────┘
```

- **NodeRegistry** (`fleet-nodes.mjs`) is the persistent inventory: node
  records (id, label, kind, connection config, optional `maxDevices` cap,
  per-device resource assumptions, enabled flag, last health/heartbeat) and
  the device→node allocation map, in one JSON file
  (`FLEET_NODES_FILE`, default `./data/fleet-nodes.json`) written atomically
  (temp file + rename). Plain Maps — no hardcoded fleet-size limit; the
  inventory scales to thousands of records, and the hub-wide `MAX_DEVICES`
  setting remains the operator's inventory ceiling.
- **FleetProvider** (`fleet-provider.mjs`) owns one backend provider
  instance per node (constructed lazily), routes every device operation to
  the owning node, and allocates new devices to the enabled, healthy node
  with the most free slots (deterministic tie-break on node id). Device ids
  are namespaced `fleet:<nodeId>:<backendDeviceId>`.
- **Allocation choice & health**: a node with no recorded health yet is
  eligible (unknown ≠ down); a node whose last health check failed, a
  disabled node, or (when `FLEET_NODE_STALE_MS` is set) a node whose
  heartbeat is too old, is excluded until it recovers. `healthCheck()`
  re-probes every node, records the outcome as its heartbeat, and reports
  aggregate health + capacity without ever throwing.

## Node kinds

| Kind | Backend | Connection config | What it is |
|---|---|---|---|
| `redroid` | `RedroidProvider` | `dockerUrl` | A Linux host running Redroid containers. Normally an SSH-tunnel loopback URL such as `http://127.0.0.1:23750`. Prepare the host with `deploy/fleet/setup-android-node.sh`. |
| `remote-adb` | `RemoteAdbProvider` | `adbEndpoint` (`host:port`) | Anything reachable with `adb connect`: a cloud phone's ADB tunnel, Samsung RTL's `rdb` bridge, Genymotion's `gmsaas adbconnect` endpoint, a phone on the LAN. One endpoint = one device slot unless `maxDevices` says otherwise (set it to 1). |

A node's record may also carry a `providerConfig` object passed through to
its backend (e.g. `adbPath`, `image`, `extraBootArgs` for redroid;
`bin`, `apkDir`, `aliases` for remote-adb).

## Adding a node

1. **Prepare the host** (redroid nodes): on the node, as root —
   `sudo bash deploy/fleet/setup-android-node.sh`. It installs Docker,
   loads `binder_linux`, sets the loopback-only Docker listener, pulls the
   image and smoke-tests a real boot, then prints the exact tunnel +
   registration values for that host.
2. **Tunnel**: on the hub host, keep an SSH tunnel to the node's Docker
   API: `ssh -N -L 23750:127.0.0.1:2375 <user>@<node>` (distinct local port
   per node). Device ADB ports are mapped on the node's loopback — forward
   them the same way once devices exist, as the script's output explains.
3. **Register** (no hub restart): MCP tool `fleet_register_node` with
   `{id, kind:'redroid', dockerUrl:'http://127.0.0.1:23750', maxDevices:2, label:'…'}`,
   or seed nodes at boot with the `FLEET_NODES` JSON env var (seeds apply
   only to ids not already persisted; afterwards the registry file is
   authoritative).
4. **Verify**: `fleet_nodes` shows the node with its capacity;
   `fleet_capacity` shows fleet totals; create a phone as usual — it lands
   on the node with the most free slots.

Run the hub with:

```
PROVIDER=fleet
FLEET_NODES_FILE=./data/fleet-nodes.json
# optional seed:
FLEET_NODES=[{"id":"node-1","kind":"redroid","dockerUrl":"http://127.0.0.1:23750","maxDevices":2}]
```

## Capacity model — the honest maths

A node's slot count is its operator-set `maxDevices` (or uncapped, in which
case the fleet total is reported as uncapped and the node's own backend
limits apply). Set `maxDevices` from the node's **real** resources:

```
slots ≈ floor((total RAM MB − host reserve) / per-device RAM MB)
```

Defaults used across this project: **per-device 3072 MB RAM / 10240 MB
disk** for Android 13 Redroid, **2048 MB reserved** for the host OS.

Worked examples:

| Node | Honest active Android 13 devices |
|---|---|
| 12 GB RAM free-tier ARM VM (2 OCPU) | **2** (3 only if light/idle) |
| 16 GB RAM home server | **4** |
| 32 GB RAM server | **9** |
| 64 GB RAM server | **20** |

**Fleet capacity = the sum of node slots.** There is no multiplier: 100
simultaneous devices need roughly 300 GB of aggregate node RAM; 1,000 need
roughly 3 TB across however many nodes the operator actually has. The
registry and scheduler handle inventories of 1,000+ records without
structural changes — the binding constraint is real hardware, and the
fleet says so (`fleet_capacity`) instead of pretending otherwise.
Registered/stopped devices cost a slot only while allocated; delete
devices to free slots.

Per-node records carry `perDeviceRamMb`/`perDeviceDiskMb` so an operator
running lighter images can record their own measured assumptions; the
registry's accounting uses `maxDevices` as the enforceable cap.

## MCP tools

The 10 phone/task tools work unchanged — phones created under
`PROVIDER=fleet` are ordinary hub phones whose devices live on fleet
nodes. Nine fleet tools plus one testing tool are added (listed always;
the node-management ones return a clear error when the active provider is
not `fleet`):

| Tool | Returns |
|---|---|
| `fleet_nodes` | Every registered node with health, heartbeat and per-node capacity (total/used/free slots). |
| `fleet_capacity` | Fleet totals: nodes, enabled/healthy counts, total slots (null if any node is uncapped), used, free, allocated devices, per-node breakdown. |
| `fleet_register_node` | Register or update a node at runtime: `id`, `kind`, `dockerUrl` (redroid) or `adbEndpoint` (remote-adb), optional `label`, `maxDevices`. |
| `fleet_remove_node` | Remove a node record. Refused while devices are allocated on it — delete those devices first. |
| `fleet_revoke_node` | Revoke a node: clears its agent credential and disables it. Existing devices stay allocated; new allocations skip it; its heartbeats are refused. |
| `fleet_estimate` | The capacity estimator for an arbitrary host report (pure calculation — works with any active provider). |
| `fleet_catalog` | The curated worldwide resource catalog (`resource-catalog.json`): verified-usable / potential / unsuitable sources with limits, card requirements and verification status. |
| `fleet_status` | Per-node state (available / down / disabled), the devices on each node, and orphan recovery assessments for devices on down nodes (v3 — see below). |
| `fleet_plan` | The capacity planner (v3): nodes needed for a target device count per researched node type; with `PROVIDER=fleet` it also plans against the live fleet and reports the shortfall. |
| `account_test_run` | Run a legitimate account-testing workflow (v3) on an owned online phone — own apps / sandbox / explicitly permitted testing only; stops for human handoff on any verification challenge. See `deploy/fleet/ACCOUNT_TESTING.md`. |

## Contributor nodes: the agent protocol (v2)

Operator registration (above) suits machines the hub owner administers.
**Contributor nodes** — machines owned by people who have explicitly
volunteered them — enrol themselves through the node agent
(`deploy/fleet/node-agent.mjs`, guide: `deploy/fleet/CONTRIBUTOR_GUIDE.md`):

```
contributor machine                                hub
───────────────────                                ───
node-agent.mjs ── POST /fleet/agent/register ────▶ agentRegister()
  probes host        {enrollmentToken, node, host}   • enrolment token checked (timing-safe)
  (RAM/CPU/disk/                                   • node fields validated like registerNode
   docker/binder/kvm)                              • maxDevices derived from the host report
                                                     via the estimator when not declared
                   ◀── 200 {nodeId, nodeToken,     • per-node token issued ONCE;
                        capacity}                      hub stores only its SHA-256 hash
  saves token (0600)
node-agent.mjs ── POST /fleet/agent/heartbeat ───▶ agentHeartbeat()
  every 60 s         {nodeId, nodeToken, host}       • token verified against the stored hash
                                                     • lastSeen/health updated; reported
                                                       capacity recomputed from the report
```

- **Enrolment is fail-closed.** The hub owner sets a shared enrolment
  secret (`FLEET_ENROLLMENT_TOKEN` in the hub's environment; never
  hardcoded, never committed). If it is unset, `agentRegister` refuses
  every enrolment with a clear error. Operator registration via
  `fleet_register_node` does not use the enrolment token.
- **Per-node credentials.** Enrolment generates a random 32-byte node
  token; the hub stores **only its SHA-256 hash** on the node record
  (`credentialHash`, never exposed by `fleet_nodes` — it reports
  `agentEnrolled` instead). The plaintext exists only in the agent's
  local token file (mode 0600) and in the single enrolment response.
- **Revocation.** `fleet_revoke_node` clears the credential hash and
  disables the node: heartbeats are refused, new allocations skip it,
  existing device allocations stay recorded. Re-enrolment issues a fresh
  token.
- **What the agent is not.** The agent opens no listeners, exposes no
  Docker/ADB, installs nothing, and does **not** tunnel. The Android
  control path remains the SSH tunnel the hub **owner** establishes to
  the node's loopback Docker/ADB (step 2 of the contributor guide).
  Without that tunnel the hub sees heartbeats and capacity but cannot
  create devices on the node — the guide states this plainly.

### Capacity profiles and the estimator

`fleet-capacity.mjs` turns a host report into honest device counts. The
host OS always keeps a reserve — the greater of **2048 MB or 20% of
RAM** — and each profile's count is the minimum of its RAM, CPU and disk
bounds:

| Profile | Per device | For |
|---|---|---|
| `light` | 1536 MB RAM, 1 vCPU, 6144 MB disk | Background / messaging-class apps |
| `standard` | 3072 MB RAM, 2 vCPU, 10240 MB disk | General apps (the default) |
| `heavy` | 6144 MB RAM, 4 vCPU, 20480 MB disk | Games / GPU-class apps |

Engine selection is part of the estimate: **binder present → Redroid**;
**no binder but /dev/kvm → emulator/Cuttlefish**; **neither, or no
Docker → incompatible, 0 devices**, with the reasons spelled out. The
estimator is a pure function — `fleet_estimate` exposes it over MCP, and
enrolment/heartbeat use it to size and re-size nodes. It never reports
devices a host cannot run.

### Architecture decision: why a custom agent, not Kubernetes/Nomad

The obvious off-the-shelf answers were considered and rejected for
contributor fleets:

- **NAT and inbound connectivity.** Contributor machines sit behind home
  NATs and firewalls; the hub generally cannot dial into them at all.
  Cluster schedulers assume the control plane can reach every node's
  kubelet/agent API. The fleet inverts this: the node agent makes only
  **outbound** calls (register + heartbeat), and the single inbound path
  is an SSH tunnel the owner deliberately establishes.
- **Trust.** Kubernetes/Nomad enrolment gives the cluster operator
  cluster-admin-equivalent power over a volunteer's machine (run any
  pod, mount any path). That is far more authority than a contributor
  should hand over, and more liability than the hub should hold. The
  fleet's authority over a node is narrow and legible: create/remove
  Redroid containers through the owner's own Docker tunnel, nothing else.
- **Weight.** A kubelet/Nomad agent plus overlay networking dwarfs the
  thing being scheduled (a Docker container) and excludes exactly the
  small machines (Pi-class boards, old PCs) that make a volunteer fleet
  plausible. The node agent is one zero-dependency Node file.
- **What we kept from the schedulers' playbook:** a registry with
  heartbeats and staleness, capacity-aware placement (most free slots,
  deterministic tie-break), health-gated allocation, and revocable node
  credentials — implemented in `fleet-nodes.mjs`/`fleet-provider.mjs` at
  the scale this project actually needs.

For machines the operator fully owns on one LAN, nothing stops them
running K3s/Nomad themselves and registering the resulting Docker/ADB
endpoints as ordinary fleet nodes — the fleet composes with that instead
of competing with it.

### Resource catalog

`resource-catalog.json` (+ `resource-catalog.mjs`, served by
`fleet_catalog`) is the curated worldwide catalog from the 2026-11-27
deep research: each entry records free status
(`verified-usable` / `potential` / `unsuitable`), card requirement,
limits, Android compatibility and verification status. It is curated
data, not a live discovery feed — an entry is only ever as good as its
stated verification, and "verified-usable" means usable for the exact
purpose in its limits (e.g. Samsung RTL for supervised real-device
testing), never "free fleet capacity".

## Reservations, failure handling and planning (v3)

**Reservations.** Creating a device takes time (image pull, container
start, boot wait), and the old flow only recorded the allocation *after*
the backend succeeded — two creates racing for a node's last slot could
both be admitted by the scheduler and one would fail late, or worse, the
node would be oversubscribed. `createDevice` now **reserves first**: the
registry places a hold (`reserve()`) that counts against the node's free
capacity exactly like an allocation, then creates on the backend, then
converts the hold into the allocation. Any failure releases the hold.
Holds expire after 10 minutes by default (`DEFAULT_RESERVATION_TTL_MS`)
and are swept lazily on every capacity computation and on reserve, so a
crashed create cannot leak capacity forever. `fleet_capacity` reports
`reservedSlots` per node and in the totals, alongside `usedSlots`
(allocations). Reservations are persisted in the same registry file;
stores written before v3 (no `reservations` key) load unchanged.

**Node failure and reassignment — the honest version.** `fleet_status`
classifies each node as `available`, `down` (last health check failed, or
heartbeat older than `FLEET_NODE_STALE_MS`), or `disabled`, and lists the
devices allocated on it. Devices on a down node are reported as
**orphaned** with `canReassign: false`, because that is the truth: a
Redroid device's data volume lives on its node, so the device **cannot be
migrated** to another node. What the fleet *can* do is recreate a fresh
device elsewhere — the assessment's `recreatePlan` names a healthy node
with free capacity when one exists (and says so when none does). Nothing
in the fleet pretends a migration happened or moves data it cannot move.

**Capacity planner.** `fleet-planner.mjs` (MCP: `fleet_plan`) answers
"what will N devices cost in nodes?" using the same estimator as
everything else — never a second, rosier set of numbers. It plans against
a built-in table of researched node types (owned 32/16/8 GB machines,
FOSSVPS 4 GB, Oracle A1 12 GB, Pi 5 16 GB) and, when the fleet provider is
active, against the live fleet's actual nodes (`planWithFleet`): current
capacity from each node's agent-reported estimate or operator cap, the
shortfall, and how many additional nodes of a chosen type close it.
Caveats travel with the plan: the Oracle type is flagged `cardRequired`
(signup needs a card), the FOSSVPS type `binderUnverified` (binder has
not yet been test-loaded on one).

**Account-test workflows.** `workflows/account-test.mjs` (MCP:
`account_test_run`) runs small, fixed-vocabulary UI workflows —
open_app, tap, tap_text, type (with `{{field}}` substitution from a
synthetic test identity), wait, expect_text, screenshot, back, home —
for legitimate testing of the operator's own apps and sandbox
environments. Test identities are clearly labelled (`Fleet Test …`,
`@example.invalid`). If any screen the engine reads shows a CAPTCHA or
verification challenge, the workflow stops with
`human_handoff_required`; it never attempts to solve or bypass one.
Scope and an example: `deploy/fleet/ACCOUNT_TESTING.md`.

## Profile-aware creation, engine classification, node doctor, recordings (v4)

**Profile-aware creation (density, honestly bounded).** Every fleet
create now carries one effective capacity profile, used identically for
the reservation and for the device itself. A caller may request
`profile` (`light` | `standard` | `heavy`); the hub's `phone_create` has
no profile channel, so normally the profile is derived from the chosen
node's per-device RAM assumption (the same `profileForNode` derivation
reservations already used: 1536 MB → light, 3072 MB → standard,
6144 MB → heavy). On a Redroid node the profile becomes real container
bounds in the Docker create payload:

| Profile  | HostConfig.Memory | HostConfig.NanoCpus | MemorySwap | Display (androidboot.redroid_*) |
|----------|-------------------|---------------------|------------|---------------------------------|
| light    | 1536 MB           | 1.0 CPU             | = Memory   | 540×960 @ 240 dpi               |
| standard | 3072 MB           | 2.0 CPU             | = Memory   | 720×1280 @ 320 dpi              |
| heavy    | 6144 MB           | 4.0 CPU             | = Memory   | 1080×2400 @ 420 dpi             |

MemorySwap equals Memory, so a bounded device cannot grow into swap; the
smaller display is a genuine density win (fewer pixels for the software
renderer, every frame). Creating a Redroid device *without* a profile
(direct provider use) is unchanged: no limits, 1080×2400 @ 420 dpi. An
unknown profile name is refused before anything is reserved or created.

**Engine classification.** When an agent host report is recorded
(enrolment or heartbeat), the registry also stores the estimator's
engine verdict on the node record as `engine`: `redroid` (binder
present), `emulator` (/dev/kvm only), or `none`. Because it is copied
from the same estimate that produced the node's capacity, the two can
never disagree. Operator-registered nodes that have never reported keep
`engine: null` — unknown, never guessed from the node kind. The field
surfaces in `fleet_nodes`, `fleet_capacity` and `fleet_status` output.

**Node doctor.** `deploy/fleet/node-doctor.mjs` is a read-only,
zero-dependency audit a machine owner runs *before* enrolment: OS,
architecture, virtualisation/container status (an LXC/OpenVZ guest is
called out — it cannot load binder_linux, so it can never be a node),
RAM, disk, Docker CLI + daemon, binder, /dev/kvm, root/sudo. It feeds
the probed host report into the hub's own estimator and prints a
verdict — `READY (redroid)`, `READY (emulator)`, or `NOT READY` with
the exact blockers — exiting 0/1 accordingly; `--json` emits the full
report. It contacts no hub and changes nothing on the machine. On this
hub's own VM it honestly reports NOT READY (no Docker, no binder, no
/dev/kvm).

**Workflow recording + replay.** `account_test_run` accepts
`record: true`; the result then carries a `recording` of the steps that
were actually executed, normalised: a `tap_text` step records the x/y it
really tapped, and a `type` step records its original `{{field}}`
placeholders (plus the field names) — **never** the substituted values,
so a recording holds no test-identity secrets. `replayWorkflow()` (in
`workflows/account-test.mjs`) re-executes a recording, typically
against a fresh test identity: recorded taps replay at their recorded
coordinates, `{{field}}` placeholders substitute from the replay's new
record, and every screen the replay reads goes through the same
CAPTCHA/verification handoff scan as a live run.

## Security

- **SSH tunnels only.** Docker's API (2375) and ADB (5555+) are
  unauthenticated control channels. On every node they stay bound to
  loopback; the hub reaches them through SSH tunnels. Never publish them,
  never put a node's public Docker URL in a node record.
- Node records contain connection config only — no credentials. SSH keys
  stay in the operator's ssh setup, outside the registry file.
- Contributor agent credentials are stored as SHA-256 hashes only; the
  enrolment secret lives in the hub's environment, never in the registry
  or any archive. Revocation (`fleet_revoke_node`) is immediate.
- The registry file is written with mode 0600.
- Fleet allocation never crosses ownership boundaries: nodes are the
  operator's own infrastructure, registered deliberately. The fleet does
  not discover, scan or conscript third-party machines.

## Status

Implemented 2026-11-27 (v1: registry, provider, MCP node tools; v2:
contributor agent protocol, capacity estimator, resource catalog; v3:
capacity reservations, fleet status/orphan assessment, capacity planner,
account-test workflow engine; v4: profile-aware creation with real
container limits, node engine classification, the node doctor, workflow
recording + replay; v5: stale-node state in fleet status, node-agent
heartbeat backoff, the Appium cloud-session provider for the
account-test engine — covered by `fleet-v5.test.mjs` and
`appium.test.mjs`).
Covered by `fleet.test.mjs` (registry persistence and capacity maths,
allocation across two nodes, capacity refusal, full lifecycle through
the real Redroid code path against fake Docker/adb hosts, runtime
registration, health aggregation), by `fleet-agent.test.mjs` (estimator
maths, enrolment fail-closed, hash-only credential storage, heartbeat
auth and capacity updates, revocation, catalog validity, and the HTTP
agent endpoints end-to-end on a throwaway server), by
`fleet-v3.test.mjs` (reservation holds/expiry/conversion/release on
backend failure, concurrent-create exclusion, old-store compatibility,
orphan assessment, planner maths, and the workflow engine against
scripted-screen stub providers incl. the CAPTCHA handoff),
`fleet-v4.test.mjs` (exact Docker create payloads per profile against a
payload-capturing fake Docker, reservation/create profile agreement,
engine classification incl. persistence, recording normalisation with a
no-secret-values assertion, replay against fresh test data and into a
CAPTCHA handoff, and the node doctor executed as a child process), and by the MCP
integration test (tool catalogue incl. the fleet tools, `fleet_estimate`,
`fleet_catalog`, `fleet_plan` and `account_test_run` assertions,
graceful behaviour when fleet is not the active provider). **Not yet run
against live fleet nodes** — none are registered yet; the first node is
one `setup-android-node.sh` run away.

## Stale nodes, agent backoff, Appium sessions (v5)

- **Stale is its own state.** `fleetStatus()` now reports a node whose
  last heartbeat/health record is older than the stale threshold as
  `stale` — distinct from `down` (a health check actually failed) and
  from `disabled`. The threshold reuses `FLEET_NODE_STALE_MS` and
  defaults to 180000 ms when unset. A stale node's devices are orphaned
  with the same honest assessment as a down node's (`canReassign:false`,
  a recreate plan naming an available node), because a silent node
  cannot be reached or migrated either. A node that has never reported
  is unknown, not stale.
- **The node agent survives hub outages.** Heartbeat failures that are
  transient (network errors, hub 5xx) are retried with exponential
  backoff — `AGENT_BACKOFF_BASE_MS` (default 5000) doubling to the
  `AGENT_BACKOFF_MAX_MS` cap (default 60000) — and the agent keeps
  running. A revocation response still stops it immediately.
- **Appium cloud sessions** (not a fleet feature — a separate provider,
  `PROVIDER=appium`, see PROVIDER.md) give the account-test engine real
  devices at Appium device clouds, e.g. under their open-source
  programmes. Sessions are billed and end; the provider is
  `persistent:false` and says so.

## Capacity planning (computed, not promised)

The table below was COMPUTED by running the project's own estimator and
planner (`fleet-capacity.mjs` / `fleet-planner.mjs`) over the built-in
owned-hardware node types — the same code the node agent, `fleet_estimate`
and `fleet_plan` use — not estimated by hand:

```
node --input-type=module -e "
  import { planFleet, devicesPerNode } from './fleet-planner.mjs';
  // per node type + profile: devicesPerNode(type, profile)
  // per target: planFleet({targetDevices, profile, nodeTypes:[...]}).perNodeType[].nodesNeeded
"
```

Assumptions (all enforced by the estimator): the host keeps a reserve of
the greater of 2048 MB or 20% of total RAM; a device's count is the
MINIMUM of the RAM, CPU and disk bounds, so the scarcest resource
decides — on every owned node type below, CPU is the binding constraint
at both profiles (e.g. a 32 GB / 16-core node fits 17 light devices by
RAM but only 16 by CPU). Per-device profiles: light 1536 MB / 1 vCPU /
6144 MB disk; standard 3072 MB / 2 vCPU / 10240 MB disk. Disk assumes
the node's full free disk shown in `fleet-planner.mjs` (512 GB / 256 GB
/ 128 GB). These are planning figures for idle-to-moderate automation
workloads, not benchmarks: no live node has been measured yet.

Devices per node: owned-8gb (4 cores) — light 4, standard 2 ·
owned-16gb (8 cores) — light 8, standard 4 · owned-32gb (16 cores) —
light 16, standard 8.

| Target devices | Profile | owned-8gb nodes | owned-16gb nodes | owned-32gb nodes |
|---|---|---|---|---|
| 10 | light | 3 | 2 | 1 |
| 25 | light | 7 | 4 | 2 |
| 50 | light | 13 | 7 | 4 |
| 100 | light | 25 | 13 | 7 |
| 10 | standard | 5 | 3 | 2 |
| 25 | standard | 13 | 7 | 4 |
| 50 | standard | 25 | 13 | 7 |
| 100 | standard | 50 | 25 | 13 |

Read it plainly: 100 standard-profile devices need roughly 300 GB of
real node RAM and 200 real vCPUs no matter how they are sliced. There
is no configuration of this software that changes that arithmetic.
