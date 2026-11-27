/**
 * Fleet v3 tests: capacity reservations, failure/orphan assessment, the
 * capacity planner, and the account-test workflow engine.
 *
 * - Reservations run against the real NodeRegistry/FleetProvider, with the
 *   fake-Docker pattern from fleet.test.mjs (per-node fake Docker HTTP API
 *   + fake adb) for the backend success/failure paths.
 * - The planner is checked against the estimator itself plus hand-computed
 *   values for the built-in node types.
 * - The workflow engine runs against stub providers with scripted screens —
 *   no real device exists yet, and nothing here claims one does.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NodeRegistry } from './fleet-nodes.mjs';
import { FleetProvider } from './fleet-provider.mjs';
import { estimateCapacity } from './fleet-capacity.mjs';
import { NODE_TYPES, devicesPerNode, planFleet, planWithFleet } from './fleet-planner.mjs';
import { AndroidProvider } from './provider.mjs';
import { runAccountTestWorkflow, TestDataStore, findHandoffMarker } from './workflows/account-test.mjs';

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-v3-')), 'fleet-nodes.json');
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ------------------------------ fake hosts ------------------------------- */
// Per-node fake Docker API (pattern from fleet.test.mjs / oci.test.mjs).
// failCreate makes POST /containers/create return 500, to prove the fleet
// provider releases its reservation when the backend refuses.
function fakeDockerServer({ failCreate = false } = {}) {
  const state = { created: 0, containers: new Map() };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const empty = (code) => { res.writeHead(code); res.end(); };
    if (u.pathname === '/v1.43/_ping') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('OK'); }
    if (u.pathname.startsWith('/v1.43/images/')) return json(200, {});
    if (u.pathname === '/v1.43/volumes/create') return json(200, { Name: 'fake-vol' });
    if (u.pathname === '/v1.43/containers/create') {
      if (failCreate) return json(500, { message: 'fake docker: create refused' });
      const id = `fake-container-${++state.created}`;
      state.containers.set(id, true);
      return json(201, { Id: id });
    }
    const im = u.pathname.match(/^\/v1\.43\/containers\/([^/]+)\/json$/);
    if (im && req.method === 'GET') {
      if (!state.containers.has(im[1])) return json(404, { message: 'No such container' });
      return json(200, { Id: im[1], State: { Running: true }, NetworkSettings: { Ports: { '5555/tcp': [{ HostIp: '127.0.0.1', HostPort: '16001' }] } }, Mounts: [{ Destination: '/data', Name: 'fake-vol' }] });
    }
    const cm = u.pathname.match(/^\/v1\.43\/containers\/([^/]+)(?:\/(start|stop|restart))?$/);
    if (cm && req.method === 'POST') return empty(204);
    if (cm && req.method === 'DELETE') { state.containers.delete(cm[1]); return empty(204); }
    if (u.pathname.startsWith('/v1.43/volumes/') && req.method === 'DELETE') return empty(204);
    res.writeHead(404); res.end('{}');
  });
  return { server, state };
}
async function startFakeDocker(opts) {
  const { server, state } = fakeDockerServer(opts);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, state, url: `http://127.0.0.1:${server.address().port}` };
}
const FAKE_ADB = `#!/bin/sh
if [ "$1" = "connect" ]; then echo "connected to $2"; exit 0; fi
if [ "$1" = "disconnect" ]; then echo "disconnected $2"; exit 0; fi
if [ "$1" = "devices" ]; then printf 'List of devices attached\\n127.0.0.1:16001\\tdevice\\n'; exit 0; fi
if [ "$1" = "-s" ]; then
  shift 2
  case "$*" in
    "exec-out screencap -p") printf '\\211PNG\\r\\n\\032\\nFAKE' ;;
    "shell getprop sys.boot_completed") echo 1 ;;
    *) exit 0 ;;
  esac
  exit 0
fi
exit 0
`;
function fakeAdbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-v3-adb-'));
  const p = path.join(dir, 'fake-adb');
  fs.writeFileSync(p, FAKE_ADB, { mode: 0o755 });
  return p;
}
const redroidNode = (id, url, adbPath, extra = {}) => ({
  id, kind: 'redroid', label: `Node ${id}`, dockerUrl: url,
  providerConfig: { adbPath, allowHttpLoopback: true }, ...extra,
});

/* ----------------------------- reservations ------------------------------ */
test('reservations: a hold counts against capacity and blocks a second claim', async () => {
  const reg = new NodeRegistry({ file: tmpFile() });
  reg.register({ id: 'n1', kind: 'redroid', dockerUrl: 'http://127.0.0.1:2375', maxDevices: 1 });
  const hold = reg.reserve('n1', { deviceRef: 'phone-x', profile: 'standard' });
  assert.ok(hold.id.startsWith('rsv-'));
  let cap = reg.capacity();
  assert.equal(cap.perNode[0].reservedSlots, 1);
  assert.equal(cap.perNode[0].freeSlots, 0, 'the held slot is no longer free');
  assert.equal(cap.reservedSlots, 1, 'fleet totals gain the reserved count');
  assert.equal(cap.freeSlots, 0);
  assert.equal(reg.candidates().length, 0, 'a fully-held node is not a candidate');
  assert.throws(() => reg.reserve('n1', {}), /no free slot to reserve/, 'a second hold on the last slot is refused');
  const p = new FleetProvider({ registry: reg });
  await assert.rejects(p.createDevice({}), /Fleet capacity reached/, 'provider create is refused while the slot is held');
  reg.releaseReservation(hold.id);
  cap = reg.capacity();
  assert.equal(cap.reservedSlots, 0);
  assert.equal(cap.freeSlots, 1, 'releasing the hold frees the slot');
});

test('reservations: expiry frees capacity; holds persist across reload', () => {
  const file = tmpFile();
  const reg = new NodeRegistry({ file });
  reg.register({ id: 'n1', kind: 'redroid', dockerUrl: 'http://127.0.0.1:2375', maxDevices: 1 });
  reg.reserve('n1', { deviceRef: 'phone-live' });
  const reloaded = new NodeRegistry({ file });
  assert.equal(reloaded.listReservations().length, 1, 'a live reservation survives a registry reload');
  assert.equal(reloaded.reservedSlots('n1'), 1);

  const reg2 = new NodeRegistry({ file: tmpFile() });
  reg2.register({ id: 'n1', kind: 'redroid', dockerUrl: 'http://127.0.0.1:2375', maxDevices: 1 });
  reg2.reserve('n1', { expiresAt: Date.now() - 1000 }); // already expired
  assert.equal(reg2.reservedSlots('n1'), 0, 'an expired hold never counts');
  assert.equal(reg2.expireReservations(), 1, 'the sweep drops the expired hold');
  assert.equal(reg2.capacity().perNode[0].freeSlots, 1, 'capacity is free again (capacity() also sweeps lazily)');
  assert.equal(reg2.listReservations().length, 0);
});

test('reservations: released when the backend create fails (fake Docker refuses)', async () => {
  const node = await startFakeDocker({ failCreate: true });
  const adbPath = fakeAdbPath();
  const reg = new NodeRegistry({ file: tmpFile() });
  const p = new FleetProvider({ registry: reg });
  p.registerNode(redroidNode('node-a', node.url, adbPath, { maxDevices: 1 }));
  try {
    await assert.rejects(p.createDevice({}), /every candidate node failed/);
    const cap = reg.capacity();
    assert.equal(cap.reservedSlots, 0, 'no reservation leaks after a failed create');
    assert.equal(cap.usedSlots, 0);
    assert.equal(reg.listReservations().length, 0);
  } finally { node.server.close(); }
});

test('reservations: converted into the allocation on a successful create', async () => {
  const node = await startFakeDocker();
  const adbPath = fakeAdbPath();
  const reg = new NodeRegistry({ file: tmpFile() });
  const p = new FleetProvider({ registry: reg });
  p.registerNode(redroidNode('node-a', node.url, adbPath, { maxDevices: 1 }));
  try {
    const { deviceId } = await p.createDevice({});
    assert.ok(deviceId.startsWith('fleet:node-a:'));
    const cap = reg.capacity();
    assert.equal(cap.usedSlots, 1, 'the device is allocated');
    assert.equal(cap.reservedSlots, 0, 'the hold was converted, not left dangling');
    assert.equal(reg.listReservations().length, 0);
    await p.deleteDevice(deviceId);
    assert.equal(reg.capacity().usedSlots, 0);
  } finally { node.server.close(); }
});

test('reservations: two concurrent creates cannot both claim the last slot', async () => {
  const reg = new NodeRegistry({ file: tmpFile() });
  reg.register({ id: 'solo', kind: 'redroid', dockerUrl: 'http://127.0.0.1:2375', maxDevices: 1 });
  const slowBackend = {
    async createDevice() { await sleep(50); return { deviceId: 'stub-dev-1' }; },
    async healthCheck() { return { ok: true }; },
  };
  const p = new FleetProvider({ registry: reg, backendFactory: () => slowBackend });
  const results = await Promise.allSettled([p.createDevice({}), p.createDevice({})]);
  assert.equal(results.filter(r => r.status === 'fulfilled').length, 1, 'exactly one create wins the slot');
  assert.equal(results.filter(r => r.status === 'rejected').length, 1, 'the racing create is refused');
  assert.equal(reg.usedSlots('solo'), 1);
  assert.equal(reg.capacity().reservedSlots, 0, 'no reservation is left behind by either racer');
});

test('reservations: an old-format store without reservations loads fine', () => {
  const file = tmpFile();
  fs.writeFileSync(file, JSON.stringify({
    version: 1,
    nodes: [{ id: 'old-1', kind: 'redroid', dockerUrl: 'http://127.0.0.1:2375', maxDevices: 2 }],
    allocations: {},
    savedAt: new Date().toISOString(),
  }));
  const reg = new NodeRegistry({ file });
  assert.equal(reg.list().length, 1);
  assert.deepEqual(reg.listReservations(), []);
  assert.equal(reg.capacity().totalSlots, 2);
  const hold = reg.reserve('old-1', {});
  assert.ok(hold.id, 'reservations work on an upgraded old store');
});

/* ------------------------- failure / orphan status ------------------------ */
test('fleetStatus: a heartbeat-stale node is reported stale (fleet v5 state) and its devices are orphaned, honestly', () => {
  const reg = new NodeRegistry({ file: tmpFile(), staleMs: 60000 });
  reg.register({ id: 'good', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23751', maxDevices: 2 });
  reg.register({ id: 'stale', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23752', maxDevices: 2 });
  reg.recordAllocation('fleet:stale:dev-1', 'stale', 'dev-1');
  reg.recordHealth('good', { ok: true, detail: 'ok' });
  reg.recordHealth('stale', { ok: true, detail: 'was ok' });
  reg.nodes.get('stale').lastSeen = new Date(Date.now() - 10 * 60000).toISOString(); // heartbeat long gone
  const p = new FleetProvider({ registry: reg });
  const st = p.fleetStatus();
  assert.equal(st.nodes.find(n => n.id === 'good').state, 'available');
  // Fleet v5: heartbeat-staleness is its own state, distinct from 'down'
  // (a failed health check). This node never failed a health check — it
  // simply went quiet — so it is 'stale', and its devices are orphaned
  // exactly as a down node's are.
  assert.equal(st.nodes.find(n => n.id === 'stale').state, 'stale');
  assert.equal(st.nodes.find(n => n.id === 'stale').stale, true);
  assert.deepEqual(st.nodes.find(n => n.id === 'stale').devices, ['fleet:stale:dev-1']);
  assert.equal(st.orphans.length, 1);
  const o = st.orphans[0];
  assert.equal(o.deviceId, 'fleet:stale:dev-1');
  assert.equal(o.nodeId, 'stale');
  assert.equal(o.state, 'orphaned');
  assert.equal(o.canReassign, false, 'migration is NOT faked');
  assert.match(o.reason, /stopped heartbeating/i);
  assert.match(o.reason, /can only be recreated/i);
  assert.equal(o.recreatePlan.possible, true);
  assert.equal(o.recreatePlan.nodeId, 'good', 'the healthy node with room is named for recreation');
});

test('fleetStatus: a disabled node is reported disabled, not orphaned', () => {
  const reg = new NodeRegistry({ file: tmpFile() });
  reg.register({ id: 'off', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23753', maxDevices: 1 });
  reg.recordAllocation('fleet:off:dev-1', 'off', 'dev-1');
  reg.update('off', { enabled: false });
  const p = new FleetProvider({ registry: reg });
  const st = p.fleetStatus();
  assert.equal(st.nodes[0].state, 'disabled');
  assert.equal(st.orphans.length, 0, 'operator-disabled nodes keep routing their devices; they are not orphans');
});

/* -------------------------------- planner -------------------------------- */
test('planner: devicesPerNode matches the estimator for every built-in type and profile', () => {
  for (const [key, t] of Object.entries(NODE_TYPES)) {
    for (const profile of ['light', 'standard', 'heavy']) {
      assert.equal(devicesPerNode(key, profile), estimateCapacity(t.host, profile).byProfile[profile], `${key}/${profile}`);
    }
  }
  // Hand-computed anchors (estimator: host reserve max(2048, 20%), scarcest bound wins).
  assert.equal(devicesPerNode('owned-32gb', 'standard'), 8);
  assert.equal(devicesPerNode('owned-16gb', 'standard'), 4);
  assert.equal(devicesPerNode('owned-8gb', 'standard'), 2);
  assert.equal(devicesPerNode('fossvps-4gb', 'standard'), 0, 'a 4 GB VPS cannot run a standard device after the host reserve');
  assert.equal(devicesPerNode('fossvps-4gb', 'light'), 1);
  assert.equal(devicesPerNode('oracle-a1-12gb', 'standard'), 1, 'CPU-bound: 2 OCPU / 2 per standard device');
  assert.equal(devicesPerNode('pi5-16gb', 'standard'), 2, 'CPU-bound: 4 cores / 2 per standard device');
});

test('planner: planFleet nodes-needed and totals for targets 10/25/50/100', () => {
  for (const target of [10, 25, 50, 100]) {
    const plan = planFleet({ targetDevices: target, profile: 'standard' });
    assert.equal(plan.targetDevices, target);
    const owned = plan.perNodeType.find(t => t.type === 'owned-32gb');
    assert.equal(owned.devicesPerNode, 8);
    assert.equal(owned.nodesNeeded, Math.ceil(target / 8), `target ${target}`);
    assert.equal(owned.totals.ramMb, owned.nodesNeeded * 32768);
    assert.equal(owned.totals.cpu, owned.nodesNeeded * 16);
    const foss = plan.perNodeType.find(t => t.type === 'fossvps-4gb');
    assert.equal(foss.nodesNeeded, null, 'a type that runs 0 devices gets no invented node count');
    assert.equal(foss.binderUnverified, true, 'the FOSSVPS binder caveat is carried into the plan');
    const oracle = plan.perNodeType.find(t => t.type === 'oracle-a1-12gb');
    assert.equal(oracle.cardRequired, true, 'the Oracle card requirement is carried into the plan');
  }
  assert.throws(() => planFleet({ targetDevices: 0 }), /positive integer/);
  assert.throws(() => planFleet({ targetDevices: 10, profile: 'enormous' }), /Unknown capacity profile/);
});

test('planner: planWithFleet computes current capacity and the shortfall', () => {
  const host16 = { totalRamMb: 16384, cpuCores: 8, freeDiskMb: 256000, arch: 'x86_64', binder: true, kvm: false, docker: true };
  const nodes = [
    { id: 'n1', maxDevices: null, reportedHost: host16, reportedCapacity: estimateCapacity(host16) },
    { id: 'n2', maxDevices: 2, reportedHost: null, reportedCapacity: null },
    { id: 'n3', maxDevices: null, reportedHost: null, reportedCapacity: null },
  ];
  const plan = planWithFleet(nodes, 50, 'standard', 'owned-32gb');
  assert.equal(plan.perNode.find(n => n.id === 'n1').devices, 4, 'agent-reported estimate is used');
  assert.equal(plan.perNode.find(n => n.id === 'n2').devices, 2, 'operator cap is used when nothing was reported');
  assert.equal(plan.perNode.find(n => n.id === 'n3').devices, 0, 'an unreported, uncapped node honestly counts as 0');
  assert.equal(plan.currentCapacity, 6);
  assert.equal(plan.shortfall, 44);
  assert.equal(plan.devicesPerAdditionalNode, 8);
  assert.equal(plan.additionalNodesNeeded, 6, 'ceil(44 / 8)');
  const done = planWithFleet(nodes, 6, 'standard', 'owned-32gb');
  assert.equal(done.shortfall, 0);
  assert.equal(done.additionalNodesNeeded, 0);
});

/* --------------------------- account workflows ---------------------------- */
// Stub provider with a scripted two-screen app: a registration form whose
// "Sign up" button leads to a welcome screen. Records every action so tests
// can prove exactly what the engine did (and did not) do.
class ScriptedAppProvider extends AndroidProvider {
  name = 'scripted-app'; simulated = true;
  constructor() {
    super();
    this.actions = [];
    this.screen = { text: 'Launcher', elements: [] };
  }
  async executeAction(id, a) {
    this.actions.push(a);
    if (a.type === 'open_app') {
      this.screen = {
        text: 'Create your account — email, name, then Sign up',
        elements: [
          { text: 'Email', desc: '', bounds: [0, 0, 400, 60], clickable: false },
          { text: 'Sign up', desc: 'Create account', bounds: [0, 100, 200, 160], clickable: true },
        ],
      };
    } else if (a.type === 'tap') {
      this.screen = { text: 'Welcome! Your account is ready', elements: [] };
    }
  }
  async readScreen() { return this.screen; }
  async getScreenshot() { return { mime: 'image/png', data: Buffer.from([0x89, 0x50, 0x4e, 0x47]).toString('base64') }; }
  capabilities() { return { screenshots: true, accounts: false, networks: false, swipe: true, readScreen: true, findUiElement: false, deviceInfo: true }; }
}

test('workflow: a full registration-form pass with test-data substitution', async () => {
  const provider = new ScriptedAppProvider();
  const store = new TestDataStore();
  const result = await runAccountTestWorkflow(provider, 'dev-1', {
    appPackage: 'com.example.ownapp',
    steps: [
      { do: 'open_app' },
      { do: 'type', text: '{{email}}' },
      { do: 'type', text: '{{name}}' },
      { do: 'tap_text', text: 'Sign up' },
      { do: 'expect_text', text: 'Welcome' },
      { do: 'wait', ms: 5 },
      { do: 'screenshot', label: 'done' },
      { do: 'home' },
    ],
  }, store);
  assert.equal(result.status, 'passed');
  assert.ok(result.steps.every(s => s.ok), 'every step ok');
  assert.deepEqual(result.screenshots, ['done']);
  assert.ok(/@example\.invalid$/.test(result.testData.email), 'test identity uses the unroutable example.invalid domain');
  assert.ok(result.testData.name.startsWith('Fleet Test'), 'test identity is clearly labelled');
  const typed = provider.actions.filter(a => a.type === 'type_text').map(a => a.text);
  assert.equal(typed[0], result.testData.email, '{{email}} was substituted with the record email before typing');
  assert.equal(typed[1], result.testData.name);
  const tap = provider.actions.find(a => a.type === 'tap');
  assert.deepEqual([tap.x, tap.y], [100, 130], 'tap_text tapped the centre of the Sign up element');
  assert.equal(store.list().length, 1, 'the identity is kept in the store for reuse');
});

test('workflow: expect_text failure fails the workflow and captures a screenshot', async () => {
  const provider = new ScriptedAppProvider();
  const result = await runAccountTestWorkflow(provider, 'dev-1', {
    appPackage: 'com.example.ownapp',
    steps: [
      { do: 'open_app' },
      { do: 'expect_text', text: 'Definitely not on this screen' },
      { do: 'screenshot', label: 'never-reached' },
    ],
  }, new TestDataStore());
  assert.equal(result.status, 'failed');
  assert.equal(result.steps.length, 2, 'execution stops at the failed step');
  assert.equal(result.steps[1].ok, false);
  assert.deepEqual(result.screenshots, ['expect-failed-1'], 'the failure screenshot is recorded under its label');
});

test('workflow: a CAPTCHA on screen stops everything for human handoff', async () => {
  const provider = new ScriptedAppProvider();
  const baseOpen = provider.executeAction.bind(provider);
  provider.executeAction = async (id, a) => {
    await baseOpen(id, a);
    if (a.type === 'open_app') provider.screen = { text: 'Please solve the CAPTCHA to continue', elements: [] };
  };
  const result = await runAccountTestWorkflow(provider, 'dev-1', {
    appPackage: 'com.example.ownapp',
    steps: [
      { do: 'open_app' },
      { do: 'expect_text', text: 'Welcome' },
      { do: 'type', text: '{{email}}' },
    ],
  }, new TestDataStore());
  assert.equal(result.status, 'human_handoff_required');
  assert.equal(result.marker, 'captcha');
  assert.equal(result.steps.length, 2, 'no step runs after the challenge is detected');
  assert.ok(!provider.actions.some(a => a.type === 'type_text'), 'nothing was typed into a challenged screen');
  assert.equal(findHandoffMarker({ text: 'Enter the verification code we sent', elements: [] }), 'verification code');
  assert.equal(findHandoffMarker({ text: 'Your OTP is ready', elements: [] }), 'otp');
  assert.equal(findHandoffMarker({ text: 'A perfectly ordinary settings screen', elements: [] }), null);
});

test('workflow: tap_text on a provider without screen reading fails honestly', async () => {
  class NoScreenProvider extends AndroidProvider {
    name = 'no-screen';
    async executeAction() { /* accepts actions but cannot read screens */ }
    async getScreenshot() { return { mime: null, data: null, description: 'no screen' }; }
  }
  const provider = new NoScreenProvider(); // base capabilities: readScreen false
  const result = await runAccountTestWorkflow(provider, 'dev-1', {
    appPackage: 'com.example.ownapp',
    steps: [{ do: 'tap_text', text: 'Sign up' }],
  }, new TestDataStore());
  assert.equal(result.status, 'failed');
  assert.equal(result.steps[0].ok, false);
  assert.match(result.steps[0].detail, /not supported/i, 'the failure names the missing capability instead of guessing coordinates');
});
