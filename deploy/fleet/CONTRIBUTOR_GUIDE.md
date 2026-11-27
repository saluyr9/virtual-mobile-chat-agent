# Contributing a machine as a fleet node

This guide is for a machine owner who has **explicitly agreed** to let a
Virtual Mobile hub run Android containers on their machine. Nothing here
installs itself, phones home silently, or runs without the owner's action:
the owner prepares the host, starts the agent, can stop it at any moment,
and the hub owner can revoke the node instantly.

## What you are contributing

- Your machine runs **Redroid Android containers** in Docker, prepared by
  `setup-android-node.sh` (binder kernel module, loopback-only Docker).
- The hub allocates Android devices to your machine up to the capacity the
  hub estimates from your hardware (roughly: total RAM minus a host
  reserve, at ~3 GB per standard Android 13 device — a 16 GB machine is
  about 4 devices, a 32 GB machine about 9).
- The node agent reports **host specs and health only** (RAM, CPU, disk,
  architecture, Docker/binder/KVM presence) — once at enrolment and then
  as a heartbeat every minute.

## Prerequisites

- A Linux machine you own/administer (x86_64 or arm64), Node.js 18+.
- Docker will be installed and the `binder_linux` kernel module loaded by
  the setup script (root required for that step).
- An SSH account on your machine that the **hub owner** can connect to
  (for the tunnel in step 3), and a way for your machine to reach the
  hub's agent endpoints (step 4) — a LAN address, a private network
  (e.g. the same VPN), or an address the hub owner arranges.
- The **enrolment token** from the hub owner (a shared secret they set as
  `FLEET_ENROLLMENT_TOKEN` on the hub; enrolment is refused if they have
  not set one).

## Step 0 — Audit your machine first (node doctor, read-only)

Before installing or changing anything, run the node doctor on your
machine. It is a zero-dependency, read-only audit: it contacts no hub,
installs nothing, and changes no settings — it only probes your OS,
architecture, virtualisation/container status, RAM, disk, Docker,
binder, /dev/kvm and privileges, then prints a verdict.

```bash
node deploy/fleet/node-doctor.mjs          # human-readable report
node deploy/fleet/node-doctor.mjs --json   # the same report as JSON
```

- `READY (redroid)` or `READY (emulator)` (exit code 0): your machine
  can host Android — continue to step 1.
- `NOT READY` (exit code 1): the report lists the exact blockers. Some
  are fixable by step 1's setup script (Docker missing, binder not yet
  loaded on a real VM). Some are not: if the doctor says your machine is
  itself an **LXC/OpenVZ container**, stop — a container guest cannot
  load the binder kernel module, so it can never be a fleet node; you
  need a real VM (KVM) or bare metal instead.

## Step 1 — Prepare the host (root, on your machine)

```bash
sudo bash deploy/fleet/setup-android-node.sh
```

It installs Docker, loads and persists `binder_linux`, binds the Docker
API to **loopback only** (127.0.0.1:2375), pulls the Redroid image, and
smoke-tests one real Android boot before removing it. Read its output —
it prints the tunnel and registration values for your host.

## Step 2 — The control tunnel (hub owner, on the hub host)

The Android control path is an SSH tunnel that the **hub owner**
establishes from the hub host to your machine — the same pattern as every
fleet node (see `ai-phone-hub/FLEET.md`):

```bash
ssh -N -L 23750:127.0.0.1:2375 <you>@<your-machine>
```

`-L 23750` is per-node: each node gets its own local port on the hub.
Device ADB ports (mapped on your machine's loopback when devices are
created) are forwarded the same way, as the setup script's output
explains. **Never** bind Docker (2375) or ADB (5555+) to a public
interface — on your machine they stay on loopback, and the tunnel is the
only way in.

> **Honest constraint:** the node agent (step 3) reports capacity and
> health — it does **not** create this tunnel and does not tunnel by
> itself in this version. Without the owner's SSH tunnel, the hub can see
> your node's heartbeat but cannot create or control Android devices on
> it.

## Step 3 — Run the node agent (on your machine)

One-off run:

```bash
HUB_URL=http://<hub-address>:3000 \
FLEET_ENROLLMENT_TOKEN=<token from the hub owner> \
NODE_ID=my-node-1 \
node deploy/fleet/node-agent.mjs
```

- On first run the agent enrols: the hub validates the enrolment token,
  registers your node, estimates its capacity from the host report, and
  issues a **per-node token**, which the agent saves to
  `./fleet-node-token.json` (mode 0600 — keep it private; it is this
  machine's fleet credential, and the hub stores only its SHA-256 hash).
- After that it heartbeats every 60 s (`AGENT_HEARTBEAT_MS` to change).
  Later runs reuse the saved token — the enrolment token is no longer
  needed.
- Read the consent text it prints at startup: it states exactly what is
  shared and how to stop.

As a service: install `deploy/fleet/node-agent.service` (instructions in
the file), fill in the environment values, then
`sudo systemctl enable --now fleet-node-agent`.

## Step 4 — Verify (hub owner)

- MCP `fleet_nodes` shows your node with its reported capacity;
  `fleet_capacity` includes its slots.
- Creating a phone in the hub can now land on your node (the fleet picks
  the healthy node with the most free slots).

## Stop, leave, or be revoked

- **Stop temporarily:** Ctrl-C, or `sudo systemctl stop fleet-node-agent`.
  Heartbeats cease; the hub marks the node stale/unhealthy and stops
  allocating to it. Devices already allocated keep their records.
- **Leave permanently:** stop the agent, delete `fleet-node-token.json`,
  and ask the hub owner to revoke you.
- **Revocation (hub owner):** MCP `fleet_revoke_node {nodeId}` clears the
  node's credential and disables it immediately — heartbeats from the old
  token are refused, new allocations skip the node, and existing device
  allocations stay recorded (they are deleted through the normal phone
  lifecycle). `fleet_remove_node {nodeId}` removes the record entirely
  once no devices are allocated on it.
- **Rejoining:** enrol again with the enrolment token — you will be
  issued a fresh node token.
