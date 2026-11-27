/**
 * Fleet v5 tests: stale node state in fleetStatus() and node-agent
 * heartbeat backoff.
 *
 * - Stale state: pure registry/provider logic on fixture records — a node
 *   that never failed a health check but whose last heartbeat is older
 *   than the provider's stale threshold is 'stale' (distinct from 'down'
 *   and 'disabled'), its devices are orphaned with canReassign:false and
 *   a recreate plan, and a node that has never been seen is NOT stale.
 * - Agent backoff: the REAL deploy/fleet/node-agent.mjs runs as a child
 *   process against a stub hub whose heartbeat endpoint fails twice with
 *   HTTP 500 and then succeeds. With a tiny backoff base (env-configured)
 *   the agent must retry, survive, and deliver a successful heartbeat —
 *   while a revocation response must still stop it immediately.
 *
 * No live node and no real Android are involved, and nothing here claims
 * otherwise.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { NodeRegistry } from './fleet-nodes.mjs';
import { FleetProvider } from './fleet-provider.mjs';

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-v5-')), 'fleet-nodes.json');
const HUB_DIR = path.dirname(fileURLToPath(import.meta.url));
const AGENT = path.resolve(HUB_DIR, '..', 'deploy', 'fleet', 'node-agent.mjs');

/* ------------------------------ stale state ------------------------------ */
test('fleetStatus stale: quiet-but-healthy node is stale, devices orphaned, recreate plan names an available node', () => {
  const reg = new NodeRegistry({ file: tmpFile() });
  reg.register({ id: 'quiet', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23801', maxDevices: 2 });
  reg.register({ id: 'fresh', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23802', maxDevices: 2 });
  reg.recordAllocation('fleet:quiet:dev-1', 'quiet', 'dev-1');
  reg.recordHealth('quiet', { ok: true, detail: 'was fine' });
  reg.recordHealth('fresh', { ok: true, detail: 'ok' });
  reg.nodes.get('quiet').lastSeen = new Date(Date.now() - 10 * 60000).toISOString(); // 10 min quiet
  const p = new FleetProvider({ registry: reg }); // default stale threshold 180000
  assert.equal(p.staleMs, 180000, 'unset stale config defaults to 180000 ms');
  const st = p.fleetStatus();
  assert.equal(st.staleMs, 180000);
  const quiet = st.nodes.find(n => n.id === 'quiet');
  assert.equal(quiet.state, 'stale');
  assert.equal(quiet.stale, true);
  assert.deepEqual(quiet.devices, ['fleet:quiet:dev-1']);
  assert.equal(st.nodes.find(n => n.id === 'fresh').state, 'available');
  assert.equal(st.orphans.length, 1);
  const o = st.orphans[0];
  assert.equal(o.nodeId, 'quiet');
  assert.equal(o.canReassign, false, 'a stale node\'s devices cannot be reassigned either');
  assert.match(o.reason, /stopped heartbeating/i);
  assert.equal(o.recreatePlan.possible, true);
  assert.equal(o.recreatePlan.nodeId, 'fresh');
});

test('fleetStatus stale: failed health is down (not stale), disabled wins, never-seen is available, custom threshold honoured', () => {
  const reg = new NodeRegistry({ file: tmpFile() });
  reg.register({ id: 'failed', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23803', maxDevices: 1 });
  reg.register({ id: 'off', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23804', maxDevices: 1 });
  reg.register({ id: 'new', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23805', maxDevices: 1 });
  reg.recordHealth('failed', { ok: false, detail: 'docker unreachable' });
  reg.recordHealth('off', { ok: true, detail: 'ok' });
  reg.nodes.get('failed').lastSeen = new Date(Date.now() - 10 * 60000).toISOString(); // old AND failed
  reg.nodes.get('off').lastSeen = new Date(Date.now() - 10 * 60000).toISOString();
  reg.update('off', { enabled: false });
  const p = new FleetProvider({ registry: reg, staleMs: 60000 });
  assert.equal(p.staleMs, 60000, 'an explicit stale config is reused, not the default');
  const st = p.fleetStatus();
  assert.equal(st.nodes.find(n => n.id === 'failed').state, 'down', 'a health failure is down even when also old');
  assert.equal(st.nodes.find(n => n.id === 'failed').stale, false);
  assert.equal(st.nodes.find(n => n.id === 'off').state, 'disabled', 'disabled takes precedence over stale');
  assert.equal(st.nodes.find(n => n.id === 'new').state, 'available', 'never seen (lastSeen null) is unknown, not stale');
  assert.equal(st.nodes.find(n => n.id === 'new').stale, false);
});

test('fleetStatus stale: threshold boundary — a heartbeat just inside the window stays available', () => {
  const reg = new NodeRegistry({ file: tmpFile() });
  reg.register({ id: 'edge', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23806', maxDevices: 1 });
  reg.recordHealth('edge', { ok: true, detail: 'ok' });
  const seenAt = Date.now() - 100000; // 100 s ago
  reg.nodes.get('edge').lastSeen = new Date(seenAt).toISOString();
  const p = new FleetProvider({ registry: reg }); // 180 s threshold
  assert.equal(p.fleetStatus(seenAt + 179000).nodes[0].state, 'available', 'inside the window: available');
  assert.equal(p.fleetStatus(seenAt + 181000).nodes[0].state, 'stale', 'past the window: stale');
});

/* ---------------------------- agent backoff ------------------------------ */
function stubHub({ failHeartbeats = 0, revoke = false } = {}) {
  const state = { heartbeats: 0, registers: 0 };
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', c => { raw += c; });
    req.on('end', () => {
      const json = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
      if (req.url === '/fleet/agent/register') {
        state.registers++;
        return json(200, { nodeId: 'agent-node', nodeToken: 'tok-' + 'a'.repeat(10), capacity: { devices: 1 } });
      }
      if (req.url === '/fleet/agent/heartbeat') {
        state.heartbeats++;
        if (revoke) return json(403, { error: 'Invalid node token for fleet node agent-node' });
        if (state.heartbeats <= failHeartbeats) return json(500, { error: 'hub is having a moment' });
        return json(200, { ok: true, capacity: { devices: 1 } });
      }
      return json(404, { error: 'not found' });
    });
  });
  return { state, server };
}
const listen = server => new Promise(r => server.listen(0, '127.0.0.1', r));
const closeServer = server => new Promise(r => server.close(r));
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function waitFor(fn, timeoutMs = 20000) {
  const t = Date.now() + timeoutMs;
  for (;;) { if (fn()) return true; if (Date.now() > t) return false; await sleep(100); }
}

function runAgent(port, extraEnv = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-v5-agent-'));
  const tokenFile = path.join(dir, 'fleet-node-token.json');
  // Pre-seed an enrolment so the agent goes straight to heartbeats.
  fs.writeFileSync(tokenFile, JSON.stringify({ nodeId: 'agent-node', nodeToken: 'tok-' + 'a'.repeat(10), hubUrl: `http://127.0.0.1:${port}` }), { mode: 0o600 });
  const child = spawn(process.execPath, [AGENT], {
    env: {
      ...process.env,
      HUB_URL: `http://127.0.0.1:${port}`,
      NODE_ID: 'agent-node',
      NODE_TOKEN_FILE: tokenFile,
      AGENT_HEARTBEAT_MS: '60000', // long: retries must come from backoff, not the interval
      AGENT_BACKOFF_BASE_MS: '100',
      AGENT_BACKOFF_MAX_MS: '400',
      ...extraEnv,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let out = '';
  child.stdout.on('data', d => { out += d; });
  child.stderr.on('data', d => { out += d; });
  return { child, output: () => out };
}

test('node agent: transient heartbeat failures retry with backoff and the agent survives', async () => {
  const { state, server } = stubHub({ failHeartbeats: 2 });
  await listen(server);
  let child = null, output = () => '';
  try {
    ({ child, output } = runAgent(server.address().port));
    const ok = await waitFor(() => state.heartbeats >= 3);
    assert.ok(ok, `expected at least 3 heartbeat attempts (2 failures + success), saw ${state.heartbeats}. Agent output:\n${output()}`);
    assert.equal(child.exitCode, null, 'the agent is still running after transient failures');
    assert.match(output(), /heartbeat failed: .*HTTP 500/);
    assert.match(output(), /retrying heartbeat in 100 ms/, 'first retry uses the configured backoff base');
    assert.match(output(), /retrying heartbeat in 200 ms/, 'second retry doubles the backoff');
    assert.match(output(), /heartbeat ok/, 'a later heartbeat succeeds');
  } finally {
    if (child && child.exitCode === null) { child.kill('SIGTERM'); await waitFor(() => child.exitCode !== null, 5000); if (child.exitCode === null) child.kill('SIGKILL'); }
    await closeServer(server);
  }
});

test('node agent: a revocation response still stops the agent immediately', async () => {
  const { state, server } = stubHub({ revoke: true });
  await listen(server);
  let child = null, output = () => '';
  try {
    ({ child, output } = runAgent(server.address().port));
    const exited = await waitFor(() => child.exitCode !== null, 15000);
    assert.ok(exited, `agent should exit on revocation. Output:\n${output()}`);
    assert.equal(child.exitCode, 1);
    assert.equal(state.heartbeats, 1, 'no retry after revocation');
    assert.match(output(), /REVOKED/);
  } finally {
    if (child && child.exitCode === null) child.kill('SIGKILL');
    await closeServer(server);
  }
});
