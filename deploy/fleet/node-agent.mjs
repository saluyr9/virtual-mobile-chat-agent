#!/usr/bin/env node
/**
 * Fleet node agent — run this on YOUR OWN machine to contribute it as an
 * Android execution node to a Virtual Mobile hub you trust.
 *
 * Zero dependencies, Node 18+. The agent:
 *   1. Probes this host (RAM, CPU, disk, arch, Docker, binder, KVM).
 *   2. Enrols with the hub (POST /fleet/agent/register) using the shared
 *      enrolment token the hub owner gave you, and saves the per-node token
 *      the hub issues to a local file (mode 0600).
 *   3. Heartbeats every AGENT_HEARTBEAT_MS (default 60s) with a fresh host
 *      report, so the hub knows this node is alive and what it can run.
 *
 * What the agent does NOT do (by design):
 *   - It opens NO listeners and exposes NOTHING. Docker and ADB stay bound
 *     to this machine's loopback. The actual Android control path is the
 *     SSH tunnel that the hub OWNER establishes to this machine (see
 *     CONTRIBUTOR_GUIDE.md) — the agent does not tunnel by itself.
 *   - It installs nothing, changes no system settings, and runs no Android
 *     itself. Android containers are created by the hub through the owner's
 *     Docker tunnel, only after you have prepared the host with
 *     setup-android-node.sh and agreed to contribute it.
 *
 * Stop at any time: Ctrl-C (or systemctl stop), delete the token file, and
 * ask the hub owner to revoke the node (fleet_revoke_node) — revocation
 * disables the node and kills this credential immediately.
 *
 * Environment:
 *   HUB_URL                 e.g. http://127.0.0.1:3000 (required)
 *   FLEET_ENROLLMENT_TOKEN  the enrolment secret from the hub owner
 *                           (required for first enrolment only)
 *   NODE_ID                 default: sanitised hostname
 *   NODE_LABEL              default: hostname
 *   NODE_KIND               default: redroid ('redroid' | 'remote-adb')
 *   DOCKER_URL              default: http://127.0.0.1:2375 (redroid nodes) —
 *                           this is the address AS REACHED THROUGH THE
 *                           OWNER'S TUNNEL on the hub side; for most
 *                           contributors it is the loopback URL the hub
 *                           owner tells you to register.
 *   ADB_ENDPOINT            remote-adb nodes: host:port of the device
 *   NODE_TOKEN_FILE         default: ./fleet-node-token.json
 *   AGENT_HEARTBEAT_MS      default: 60000
 *   AGENT_BACKOFF_BASE_MS   first retry delay after a transient heartbeat
 *                           failure (default: 5000); doubles per failure
 *   AGENT_BACKOFF_MAX_MS    cap for that retry delay (default: 60000).
 *                           Transient failures (network errors, hub 5xx)
 *                           are retried with this backoff and the agent
 *                           keeps running; a REVOCATION response from the
 *                           hub still stops the agent immediately.
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';

const HUB_URL = String(process.env.HUB_URL || '').replace(/\/+$/, '');
const NODE_ID = String(process.env.NODE_ID || os.hostname()).toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 64) || 'node';
const NODE_LABEL = String(process.env.NODE_LABEL || os.hostname()).slice(0, 120);
const NODE_KIND = String(process.env.NODE_KIND || 'redroid');
const TOKEN_FILE = process.env.NODE_TOKEN_FILE || './fleet-node-token.json';
const HEARTBEAT_MS = Math.max(5000, Number(process.env.AGENT_HEARTBEAT_MS || 60000));
const BACKOFF_BASE_MS = Math.max(50, Number(process.env.AGENT_BACKOFF_BASE_MS || 5000) || 5000);
const BACKOFF_MAX_MS = Math.max(BACKOFF_BASE_MS, Number(process.env.AGENT_BACKOFF_MAX_MS || 60000) || 60000);

console.log(`Fleet node agent starting on ${os.hostname()} (node id: ${NODE_ID}).

CONSENT — please read before this runs:
  • This agent reports this machine's HOST SPECS AND HEALTH ONLY (total/free
    RAM, CPU cores, free disk, CPU architecture, and whether Docker, binder
    and KVM are present) to the hub at ${HUB_URL || '(HUB_URL not set)'}.
  • It sends that report once at enrolment and then every ${Math.round(HEARTBEAT_MS / 1000)}s as a heartbeat.
  • The hub can create Android containers ON THIS MACHINE through the SSH
    tunnel to this machine's loopback Docker that the hub OWNER establishes
    (the agent itself opens no ports and creates no tunnel).
  • It shares NO files, NO credentials other than the node token the hub
    issues to this machine, and NO personal data.
  • STOP any time: Ctrl-C, delete ${TOKEN_FILE}, and ask the hub owner to
    revoke this node — revocation is immediate.
`);

if (!HUB_URL) { console.error('HUB_URL is required (e.g. HUB_URL=http://127.0.0.1:3000)'); process.exit(1); }

/* ------------------------------- host probe ------------------------------ */
function probeDocker() {
  return new Promise((resolve) => {
    execFile('docker', ['version', '--format', '{{.Server.Version}}'], { timeout: 5000 }, (err, stdout) => {
      resolve(!err && String(stdout || '').trim().length > 0);
    });
  });
}
async function probeHost() {
  let freeDiskMb = 0;
  try {
    const s = fs.statfsSync(process.cwd());
    freeDiskMb = Math.floor((s.bavail * s.bsize) / (1024 * 1024));
  } catch { /* disk unknown → hub estimates 0 for the disk bound */ }
  let binder = false;
  try { binder = fs.readFileSync('/proc/filesystems', 'utf8').includes('binder') || fs.existsSync('/dev/binder') || fs.existsSync('/dev/binderfs'); } catch { /* non-Linux */ }
  let kvm = false;
  try { fs.accessSync('/dev/kvm', fs.constants.R_OK | fs.constants.W_OK); kvm = true; } catch { /* no KVM */ }
  return {
    totalRamMb: Math.floor(os.totalmem() / (1024 * 1024)),
    freeRamMb: Math.floor(os.freemem() / (1024 * 1024)),
    cpuCores: (os.cpus() || []).length,
    freeDiskMb,
    arch: os.arch(),
    binder,
    kvm,
    docker: await probeDocker(),
  };
}

/* -------------------------------- hub calls ------------------------------ */
async function post(route, body) {
  const res = await fetch(HUB_URL + route, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* leave null */ }
  if (!res.ok) throw new Error(`${route} failed: HTTP ${res.status}${data?.error ? ` — ${data.error}` : ''}`);
  return data;
}

function loadSavedToken() {
  try {
    const data = JSON.parse(fs.readFileSync(TOKEN_FILE, 'utf8'));
    if (data && data.nodeId === NODE_ID && typeof data.nodeToken === 'string' && data.nodeToken) return data;
  } catch { /* no saved enrolment yet */ }
  return null;
}
function saveToken(nodeId, nodeToken) {
  const file = path.resolve(TOKEN_FILE);
  fs.writeFileSync(file, JSON.stringify({ nodeId, nodeToken, hubUrl: HUB_URL, savedAt: new Date().toISOString() }, null, 1), { mode: 0o600 });
  fs.chmodSync(file, 0o600);
  console.log(`Node token saved to ${file} (mode 0600). Keep it private; delete it to unenrol this machine locally.`);
}

/* --------------------------------- main ---------------------------------- */
let timer = null;
let stopped = false;
let backoffMs = BACKOFF_BASE_MS;
function schedule(fn, ms) {
  if (stopped) return;
  // Deliberately NOT unref'd: this timer is the agent's lifeline. An
  // unref'd timer lets the process exit silently after a failed
  // heartbeat, before the retry ever fires.
  timer = setTimeout(fn, ms);
}
async function main() {
  let saved = loadSavedToken();
  if (!saved) {
    const enrollmentToken = process.env.FLEET_ENROLLMENT_TOKEN || '';
    if (!enrollmentToken) {
      console.error('No saved node token, and FLEET_ENROLLMENT_TOKEN is not set. Ask the hub owner for the enrolment token, then run again.');
      process.exit(1);
    }
    const node = { id: NODE_ID, label: NODE_LABEL, kind: NODE_KIND };
    if (NODE_KIND === 'redroid') node.dockerUrl = String(process.env.DOCKER_URL || 'http://127.0.0.1:2375');
    else node.adbEndpoint = String(process.env.ADB_ENDPOINT || '');
    const host = await probeHost();
    console.log(`Enrolling with the hub… host report: ${JSON.stringify(host)}`);
    const r = await post('/fleet/agent/register', { enrollmentToken, node, host });
    saveToken(r.nodeId, r.nodeToken);
    saved = { nodeId: r.nodeId, nodeToken: r.nodeToken };
    console.log(`Enrolled as node ${r.nodeId}. Hub-estimated capacity: ${JSON.stringify(r.capacity)}`);
  } else {
    console.log(`Reusing saved enrolment for node ${saved.nodeId} (${TOKEN_FILE}).`);
  }

  // Self-scheduling heartbeat loop. On success the next beat is one
  // HEARTBEAT_MS away and the backoff resets. On a TRANSIENT failure
  // (network error, hub 5xx, hub restarting) the agent retries with
  // exponential backoff — BASE, BASE*2, BASE*4, … capped at
  // AGENT_BACKOFF_MAX_MS — and keeps running: a hub reboot must not kill
  // every contributor agent. A REVOCATION response is not transient: the
  // agent stops immediately, exactly as before.
  const beat = async () => {
    if (stopped) return;
    try {
      const host = await probeHost();
      const r = await post('/fleet/agent/heartbeat', { nodeId: saved.nodeId, nodeToken: saved.nodeToken, host });
      console.log(`heartbeat ok — hub capacity for this node: ${JSON.stringify(r.capacity)}`);
      backoffMs = BACKOFF_BASE_MS;
      schedule(beat, HEARTBEAT_MS);
    } catch (e) {
      console.error(`heartbeat failed: ${e.message}`);
      if (/Invalid node token|no agent credential/i.test(e.message)) {
        console.error('This node appears to be REVOKED. Stopping — delete the token file and re-enrol only if the hub owner asks you to.');
        shutdown(1);
        return;
      }
      const wait = backoffMs;
      backoffMs = Math.min(backoffMs * 2, BACKOFF_MAX_MS);
      console.error(`Transient failure — retrying heartbeat in ${wait} ms (next backoff ${backoffMs} ms, cap ${BACKOFF_MAX_MS} ms). The agent keeps running.`);
      schedule(beat, wait);
    }
  };
  await beat();
}

function shutdown(code = 0) {
  if (stopped) return;
  stopped = true;
  if (timer) clearTimeout(timer);
  console.log('Fleet node agent stopped. This machine is no longer heartbeating; the hub will mark it stale/unhealthy. To leave permanently, delete the token file and ask the hub owner to revoke the node.');
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

main().catch((e) => { console.error(`Fleet node agent failed: ${e.message}`); process.exit(1); });
