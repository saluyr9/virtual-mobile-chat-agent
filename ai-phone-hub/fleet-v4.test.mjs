/**
 * Fleet v4 tests: profile-aware Redroid creation, node engine
 * classification, workflow recording + replay, and the node doctor CLI.
 *
 * - Profile payloads are asserted against the REAL RedroidProvider code
 *   path running on a fake Docker HTTP API (pattern from fleet.test.mjs)
 *   that captures the exact container-create body.
 * - Fleet profile flow uses a stub backend (via the provider's
 *   backendFactory hook) to prove the reservation and the backend create
 *   receive the SAME effective profile.
 * - Recording/replay runs against a stub provider with scripted screens —
 *   no real Android device exists yet, and nothing here claims one does.
 * - The node doctor is executed as a child process on THIS machine; the
 *   NOT READY expectation is skipped (honestly) if the host actually has
 *   an Android engine.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { NodeRegistry } from './fleet-nodes.mjs';
import { FleetProvider } from './fleet-provider.mjs';
import { RedroidProvider } from './redroid-provider.mjs';
import { AndroidProvider } from './provider.mjs';
import { runAccountTestWorkflow, replayWorkflow, TestDataStore } from './workflows/account-test.mjs';

const execFileAsync = promisify(execFile);
const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-v4-')), 'fleet-nodes.json');
const MIB = 1024 * 1024;

/* ------------------------------ fake hosts ------------------------------- */
// Per-node fake Docker API (pattern from fleet.test.mjs) that also
// captures every container-create payload for assertion.
function fakeDockerServer() {
  const state = { created: 0, containers: new Map(), payloads: [] };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const empty = (code) => { res.writeHead(code); res.end(); };
    if (u.pathname === '/v1.43/_ping') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('OK'); }
    if (u.pathname.startsWith('/v1.43/images/')) return json(200, {});
    if (u.pathname === '/v1.43/volumes/create') return json(200, { Name: 'fake-vol' });
    if (u.pathname === '/v1.43/containers/create') {
      let body = '';
      req.on('data', c => { body += c; });
      req.on('end', () => {
        const id = `fake-container-${++state.created}`;
        state.containers.set(id, true);
        state.payloads.push(JSON.parse(body || '{}'));
        json(201, { Id: id });
      });
      return;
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

const FAKE_ADB = `#!/bin/sh
if [ "$1" = "connect" ]; then echo "connected to $2"; exit 0; fi
if [ "$1" = "disconnect" ]; then echo "disconnected $2"; exit 0; fi
if [ "$1" = "devices" ]; then printf 'List of devices attached\\n127.0.0.1:16001\\tdevice\\n'; exit 0; fi
if [ "$1" = "-s" ]; then
  shift 2
  case "$*" in
    "shell getprop sys.boot_completed") echo 1 ;;
    *) exit 0 ;;
  esac
  exit 0
fi
exit 0
`;

async function startFakeDocker() {
  const { server, state } = fakeDockerServer();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  return { server, state, url: `http://127.0.0.1:${server.address().port}` };
}
function fakeAdbPath() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-v4-adb-'));
  const p = path.join(dir, 'fake-adb');
  fs.writeFileSync(p, FAKE_ADB, { mode: 0o755 });
  return p;
}
async function redroidCreatePayload(opts) {
  const node = await startFakeDocker();
  const p = new RedroidProvider({ dockerUrl: node.url, allowHttpLoopback: true, adbPath: fakeAdbPath() });
  try {
    await p.createDevice(opts);
    assert.equal(node.state.payloads.length, 1, 'exactly one container was created');
    return node.state.payloads[0];
  } finally { node.server.close(); }
}

/* --------------------- 1. profile-aware Redroid creation ------------------ */
test('redroid: no profile → payload unchanged (no limits, default 1080x2400@420)', async () => {
  const payload = await redroidCreatePayload({});
  assert.equal(payload.HostConfig.Memory, undefined, 'no Memory cap without a profile');
  assert.equal(payload.HostConfig.NanoCpus, undefined, 'no NanoCpus cap without a profile');
  assert.equal(payload.HostConfig.MemorySwap, undefined, 'no MemorySwap without a profile');
  assert.ok(payload.Cmd.includes('androidboot.redroid_width=1080'));
  assert.ok(payload.Cmd.includes('androidboot.redroid_height=2400'));
  assert.ok(payload.Cmd.includes('androidboot.redroid_dpi=420'));
});

test('redroid: light profile → 1536 MB / 1 CPU caps and 540x960@240 geometry', async () => {
  const payload = await redroidCreatePayload({ profile: 'light' });
  assert.equal(payload.HostConfig.Memory, 1536 * MIB);
  assert.equal(payload.HostConfig.NanoCpus, 1e9);
  assert.equal(payload.HostConfig.MemorySwap, 1536 * MIB, 'swap capped at the memory limit (no swap growth)');
  assert.ok(payload.Cmd.includes('androidboot.redroid_width=540'));
  assert.ok(payload.Cmd.includes('androidboot.redroid_height=960'));
  assert.ok(payload.Cmd.includes('androidboot.redroid_dpi=240'));
  assert.ok(!payload.Cmd.some(a => a === 'androidboot.redroid_width=1080'), 'default geometry fully replaced');
});

test('redroid: standard profile → 3072 MB / 2 CPU caps and 720x1280@320 geometry', async () => {
  const payload = await redroidCreatePayload({ profile: 'standard' });
  assert.equal(payload.HostConfig.Memory, 3072 * MIB);
  assert.equal(payload.HostConfig.NanoCpus, 2e9);
  assert.equal(payload.HostConfig.MemorySwap, 3072 * MIB);
  assert.ok(payload.Cmd.includes('androidboot.redroid_width=720'));
  assert.ok(payload.Cmd.includes('androidboot.redroid_height=1280'));
  assert.ok(payload.Cmd.includes('androidboot.redroid_dpi=320'));
});

test('redroid: heavy profile → 6144 MB / 4 CPU caps; geometry matches the old default but limits apply', async () => {
  const payload = await redroidCreatePayload({ profile: 'heavy' });
  assert.equal(payload.HostConfig.Memory, 6144 * MIB);
  assert.equal(payload.HostConfig.NanoCpus, 4e9);
  assert.equal(payload.HostConfig.MemorySwap, 6144 * MIB);
  assert.ok(payload.Cmd.includes('androidboot.redroid_width=1080'));
  assert.ok(payload.Cmd.includes('androidboot.redroid_height=2400'));
  assert.ok(payload.Cmd.includes('androidboot.redroid_dpi=420'));
});

test('redroid: an unknown profile is refused before anything is created', async () => {
  const node = await startFakeDocker();
  const p = new RedroidProvider({ dockerUrl: node.url, allowHttpLoopback: true, adbPath: fakeAdbPath() });
  try {
    await assert.rejects(p.createDevice({ profile: 'enormous' }), /Unknown Android capacity profile "enormous"/);
    assert.equal(node.state.payloads.length, 0, 'no container create was attempted');
    assert.equal(node.state.containers.size, 0);
  } finally { node.server.close(); }
});

/* ------------------- 1b. fleet passes one effective profile ---------------- */
function stubFleet() {
  const p = new FleetProvider({ registry: new NodeRegistry({ file: tmpFile() }) });
  const seen = [];
  p.backendFactory = (node) => ({
    name: 'stub-backend',
    async createDevice(opts) {
      seen.push({ nodeId: node.id, opts, reservationProfiles: p.registry.listReservations(node.id).map(r => r.profile) });
      return { deviceId: `stub-${seen.length}` };
    },
    async healthCheck() { return { ok: true, detail: 'stub ok' }; },
  });
  return { p, seen };
}

test('fleet: derived profile (node per-device RAM) drives BOTH the reservation and the backend create', async () => {
  const { p, seen } = stubFleet();
  p.registerNode({ id: 'std-node', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23750', maxDevices: 3 }); // default 3072 MB/device
  p.registerNode({ id: 'light-node', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23751', maxDevices: 3, perDeviceRamMb: 1536 });
  p.registerNode({ id: 'heavy-node', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23752', maxDevices: 3, perDeviceRamMb: 6144 });
  // Candidates are ordered most-free-first with an id tie-break, so the
  // three creates land one per node in id order: heavy, light, std.
  await p.createDevice({ phoneId: 'ph-1' });
  await p.createDevice({ phoneId: 'ph-2' });
  await p.createDevice({ phoneId: 'ph-3' });
  const byNode = Object.fromEntries(seen.map(s => [s.nodeId, s]));
  assert.equal(byNode['std-node'].opts.profile, 'standard', 'default 3072 MB/device → standard');
  assert.deepEqual(byNode['std-node'].reservationProfiles, ['standard'], 'reservation used the same profile');
  assert.equal(byNode['light-node'].opts.profile, 'light', '1536 MB/device → light');
  assert.deepEqual(byNode['light-node'].reservationProfiles, ['light']);
  assert.equal(byNode['heavy-node'].opts.profile, 'heavy', '6144 MB/device → heavy');
  assert.deepEqual(byNode['heavy-node'].reservationProfiles, ['heavy']);
  assert.equal(p.registry.listReservations().length, 0, 'all reservations converted/released after creation');
});

test('fleet: an explicitly requested profile overrides the node derivation, for reservation and create alike', async () => {
  const { p, seen } = stubFleet();
  p.registerNode({ id: 'std-node', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23750', maxDevices: 3 });
  await p.createDevice({ phoneId: 'ph-1', profile: 'light' });
  assert.equal(seen[0].opts.profile, 'light', 'backend create received the requested profile, not the derived standard');
  assert.deepEqual(seen[0].reservationProfiles, ['light'], 'reservation held under the requested profile');
});

test('fleet: an unknown requested profile is refused before any reservation or backend call', async () => {
  const { p, seen } = stubFleet();
  p.registerNode({ id: 'std-node', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23750', maxDevices: 3 });
  await assert.rejects(p.createDevice({ profile: 'enormous' }), /Unknown capacity profile "enormous"/);
  assert.equal(seen.length, 0, 'backend never called');
  assert.equal(p.registry.listReservations().length, 0, 'no reservation left behind');
});

test('fleet: end-to-end — a light node produces a light-bounded Redroid container', async () => {
  const node = await startFakeDocker();
  const adbPath = fakeAdbPath();
  const p = new FleetProvider({ registry: new NodeRegistry({ file: tmpFile() }) });
  p.registerNode({
    id: 'node-a', kind: 'redroid', label: 'Node A', dockerUrl: node.url, maxDevices: 2, perDeviceRamMb: 1536,
    providerConfig: { adbPath, allowHttpLoopback: true },
  });
  try {
    const { deviceId } = await p.createDevice({ phoneId: 'phone-1' });
    assert.ok(deviceId.startsWith('fleet:node-a:'));
    assert.equal(node.state.payloads.length, 1);
    const payload = node.state.payloads[0];
    assert.equal(payload.HostConfig.Memory, 1536 * MIB, 'fleet-derived light profile bounded the container');
    assert.equal(payload.HostConfig.NanoCpus, 1e9);
    assert.ok(payload.Cmd.includes('androidboot.redroid_width=540'));
  } finally { node.server.close(); }
});

/* ----------------------- 2. engine classification ------------------------- */
const BINDER_HOST = { totalRamMb: 16384, freeRamMb: 12000, cpuCores: 4, freeDiskMb: 100000, arch: 'x64', binder: true, kvm: false, docker: true };
const KVM_HOST = { totalRamMb: 16384, freeRamMb: 12000, cpuCores: 4, freeDiskMb: 100000, arch: 'x64', binder: false, kvm: true, docker: true };
const NO_ENGINE_HOST = { totalRamMb: 16384, freeRamMb: 12000, cpuCores: 4, freeDiskMb: 100000, arch: 'x64', binder: false, kvm: false, docker: true };

test('engine: operator-registered nodes are unknown (null) until an agent report classifies them', () => {
  const reg = new NodeRegistry({ file: tmpFile() });
  reg.register({ id: 'op-1', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23750' });
  assert.equal(reg.get('op-1').engine, null, 'no report → engine unknown, never guessed from kind');
  assert.equal(reg.nodeCapacity(reg.get('op-1')).engine, null);
  reg.recordAgentReport('op-1', BINDER_HOST);
  assert.equal(reg.get('op-1').engine, 'redroid', 'binder report → redroid');
  assert.equal(reg.get('op-1').engine, reg.get('op-1').reportedCapacity.engine, 'engine and reported capacity never disagree');
});

test('engine: kvm-only → emulator, neither → none; classification persists across reload', () => {
  const file = tmpFile();
  const reg = new NodeRegistry({ file });
  reg.register({ id: 'kvm-1', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23751' });
  reg.register({ id: 'bare-1', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23752' });
  reg.recordAgentReport('kvm-1', KVM_HOST);
  reg.recordAgentReport('bare-1', NO_ENGINE_HOST);
  assert.equal(reg.get('kvm-1').engine, 'emulator');
  assert.equal(reg.get('bare-1').engine, 'none');
  const reloaded = new NodeRegistry({ file });
  assert.equal(reloaded.get('kvm-1').engine, 'emulator', 'engine survives a registry reload');
  assert.equal(reloaded.get('bare-1').engine, 'none');
});

test('engine: an authenticated agent heartbeat classifies the node', () => {
  const reg = new NodeRegistry({ file: tmpFile() });
  reg.register({ id: 'hb-1', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23753' });
  const token = reg.issueCredential('hb-1');
  reg.recordHeartbeat('hb-1', token, BINDER_HOST);
  assert.equal(reg.get('hb-1').engine, 'redroid');
});

test('engine: fleetCapacity, fleet_nodes and fleetStatus all surface the classification', () => {
  const p = new FleetProvider({ registry: new NodeRegistry({ file: tmpFile() }) });
  p.registerNode({ id: 'node-a', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23750', maxDevices: 2 });
  p.registry.recordAgentReport('node-a', BINDER_HOST);
  assert.equal(p.fleetCapacity().perNode.find(n => n.id === 'node-a').engine, 'redroid');
  const listed = p.listNodes().find(n => n.id === 'node-a');
  assert.equal(listed.engine, 'redroid', 'fleet_nodes node record carries engine');
  assert.equal(listed.capacity.engine, 'redroid', 'fleet_nodes capacity carries engine');
  assert.equal(p.fleetStatus().nodes.find(n => n.id === 'node-a').engine, 'redroid', 'fleetStatus carries engine');
});

/* ------------------------- 4. recording + replay --------------------------- */
// Stub provider with a scripted registration form (pattern from
// fleet-v3.test.mjs): open_app shows the form, a tap lands on Welcome.
class RecordingAppProvider extends AndroidProvider {
  name = 'recording-app'; simulated = true;
  constructor() {
    super();
    this.actions = [];
    this.screen = { text: 'Launcher', elements: [] };
  }
  async executeAction(id, a) {
    this.actions.push(a);
    if (a.type === 'open_app') {
      this.screen = {
        text: 'Create your account — email, password, then Sign up',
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

const RECORD_STEPS = [
  { do: 'open_app' },
  { do: 'type', text: '{{email}}' },
  { do: 'type', text: '{{password}}' },
  { do: 'tap_text', text: 'Sign up' },
  { do: 'expect_text', text: 'Welcome' },
  { do: 'screenshot', label: 'done' },
];

test('recording: executed steps are normalised — resolved taps, placeholder types, no secret values', async () => {
  const provider = new RecordingAppProvider();
  const store = new TestDataStore();
  const result = await runAccountTestWorkflow(provider, 'dev-1', { appPackage: 'com.example.ownapp', steps: RECORD_STEPS }, store, { record: true });
  assert.equal(result.status, 'passed');
  assert.ok(result.recording, 'recording present when record:true');
  assert.equal(result.recording.appPackage, 'com.example.ownapp');
  assert.equal(result.recording.steps.length, RECORD_STEPS.length, 'every executed step recorded');
  const [open, typeEmail, typePassword, tapText, expect, shot] = result.recording.steps;
  assert.deepEqual(open, { do: 'open_app', app: 'com.example.ownapp' });
  assert.equal(typeEmail.text, '{{email}}', 'type step keeps its placeholder');
  assert.deepEqual(typeEmail.fields, ['email']);
  assert.equal(typePassword.text, '{{password}}');
  assert.deepEqual(typePassword.fields, ['password']);
  assert.equal(tapText.text, 'Sign up');
  assert.equal(tapText.x, 100, 'tap_text recorded the x it actually tapped (centre of [0,100,200,160])');
  assert.equal(tapText.y, 130, 'tap_text recorded the y it actually tapped');
  assert.deepEqual(expect, { do: 'expect_text', text: 'Welcome' });
  assert.deepEqual(shot, { do: 'screenshot', label: 'done' });
  const recJson = JSON.stringify(result.recording);
  const record = store.get(result.testData.id);
  assert.ok(!recJson.includes(record.password), 'the recording must NOT contain the test password value');
  assert.ok(!recJson.includes(record.email), 'the recording must NOT contain the substituted email value');
});

test('recording: without {record:true} there is no recording on the result', async () => {
  const provider = new RecordingAppProvider();
  const result = await runAccountTestWorkflow(provider, 'dev-1', { appPackage: 'com.example.ownapp', steps: RECORD_STEPS }, new TestDataStore());
  assert.equal(result.status, 'passed');
  assert.equal(result.recording, undefined);
});

test('replay: a recording replays against FRESH test data and passes', async () => {
  const provider1 = new RecordingAppProvider();
  const store1 = new TestDataStore();
  const first = await runAccountTestWorkflow(provider1, 'dev-1', { appPackage: 'com.example.ownapp', steps: RECORD_STEPS }, store1, { record: true });
  assert.equal(first.status, 'passed');

  const provider2 = new RecordingAppProvider();
  const store2 = new TestDataStore();
  const replay = await replayWorkflow(provider2, 'dev-1', first.recording, store2);
  assert.equal(replay.status, 'passed');
  assert.notEqual(replay.testData.id, first.testData.id, 'replay created a fresh test identity');
  const typed = provider2.actions.filter(a => a.type === 'type_text').map(a => a.text);
  assert.equal(typed[0], replay.testData.email, 'replay typed the NEW record email');
  assert.notEqual(typed[0], first.testData.email, 'replay did not reuse the recorded run’s email');
  assert.equal(typed[1], store2.get(replay.testData.id).password, 'replay typed the NEW record password');
  const tap = provider2.actions.find(a => a.type === 'tap');
  assert.deepEqual([tap.x, tap.y], [100, 130], 'replay tapped the coordinates resolved at record time');
});

test('replay: a CAPTCHA screen during replay stops it for human handoff', async () => {
  class CaptchaAppProvider extends RecordingAppProvider {
    async executeAction(id, a) {
      await super.executeAction(id, a);
      if (a.type === 'open_app') this.screen = { text: 'Security check — please solve the CAPTCHA to continue', elements: [] };
    }
  }
  const provider = new CaptchaAppProvider();
  const recording = {
    appPackage: 'com.example.ownapp',
    steps: [
      { do: 'open_app', app: 'com.example.ownapp' },
      { do: 'expect_text', text: 'Welcome' },
      { do: 'type', text: '{{email}}' },
    ],
  };
  const result = await replayWorkflow(provider, 'dev-1', recording, new TestDataStore());
  assert.equal(result.status, 'human_handoff_required');
  assert.equal(result.marker, 'captcha');
  assert.ok(!provider.actions.some(a => a.type === 'type_text'), 'nothing was typed into the challenged screen');
});

test('replay: a tap_text step without recorded coordinates replays as a live tap_text', async () => {
  const provider = new RecordingAppProvider();
  const recording = {
    appPackage: 'com.example.ownapp',
    steps: [
      { do: 'open_app', app: 'com.example.ownapp' },
      { do: 'tap_text', text: 'Sign up' },
      { do: 'expect_text', text: 'Welcome' },
    ],
  };
  const result = await replayWorkflow(provider, 'dev-1', recording, new TestDataStore());
  assert.equal(result.status, 'passed');
  const tap = provider.actions.find(a => a.type === 'tap');
  assert.deepEqual([tap.x, tap.y], [100, 130], 'live tap_text resolved the element centre at replay time');
});

/* ------------------------------ 3. node doctor ----------------------------- */
const DOCTOR = fileURLToPath(new URL('../deploy/fleet/node-doctor.mjs', import.meta.url));

test('node-doctor: NOT READY + exit 1 on a host with no Android engine (this VM)', async (t) => {
  // Probe this host the same way the doctor does. If an engine actually
  // fits here, the NOT READY expectation does not apply — skip honestly
  // rather than assert against a capable host.
  let docker = false;
  try { await execFileAsync('docker', ['version', '--format', '{{.Server.Version}}'], { timeout: 5000 }); docker = true; } catch { /* no daemon */ }
  let binder = false;
  try { binder = (fs.readFileSync('/proc/filesystems', 'utf8').includes('binder')) || fs.existsSync('/dev/binder') || fs.existsSync('/dev/binderfs'); } catch { /* non-Linux */ }
  let kvm = false;
  try { fs.accessSync('/dev/kvm', fs.constants.R_OK | fs.constants.W_OK); kvm = true; } catch { /* no kvm */ }
  if (docker && (binder || kvm)) { t.skip('this host has an Android engine — the NOT READY assertion does not apply'); return; }

  let humanErr = null;
  try { await execFileAsync(process.execPath, [DOCTOR], { timeout: 30000 }); } catch (e) { humanErr = e; }
  assert.ok(humanErr, 'doctor must exit non-zero on an incapable host');
  assert.equal(humanErr.code, 1);
  assert.match(humanErr.stdout, /Verdict: NOT READY/);

  let jsonErr = null;
  try { await execFileAsync(process.execPath, [DOCTOR, '--json'], { timeout: 30000 }); } catch (e) { jsonErr = e; }
  assert.ok(jsonErr, 'doctor --json must exit non-zero on an incapable host');
  assert.equal(jsonErr.code, 1);
  const report = JSON.parse(jsonErr.stdout);
  assert.equal(report.ready, false);
  assert.equal(report.verdict, 'NOT READY');
  assert.equal(report.estimate.compatible, false, 'the hub estimator agrees: this host fits no Android engine');
  assert.ok(Array.isArray(report.blockers) && report.blockers.length > 0, 'blockers are named');
});
