/**
 * Fleet provider tests (fleet-nodes.mjs + fleet-provider.mjs).
 *
 * - Registry: persistence/reload, validation, capacity maths, allocation
 *   choice (most free slots, deterministic tie-break, health/enabled gating).
 * - Provider: full device lifecycle through the REAL RedroidProvider code
 *   path against fake Docker HTTP APIs + a fake adb binary (the pattern from
 *   oci.test.mjs), allocation across two nodes, device→node routing,
 *   capacity refusal, runtime node registration, health aggregation.
 *
 * Nothing here is a live fleet node — no real node is registered yet. The
 * fake Docker servers are per-node, so routing assertions prove which node
 * actually received each operation.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { NodeRegistry } from './fleet-nodes.mjs';
import { FleetProvider, parseFleetDeviceId, fleetConfigFromEnv } from './fleet-provider.mjs';
import { FakeAdb } from './test-support/fake-adb.mjs';

const tmpFile = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-test-')), 'fleet-nodes.json');

/* ------------------------------ fake hosts ------------------------------- */
// A per-node fake Docker API (tracks its own containers; /json 404s for
// unknown ids so deletion is verifiable, unlike a blanket-200 fake).
function fakeDockerServer() {
  const state = { created: 0, containers: new Map() };
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x');
    const json = (code, obj) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    const empty = (code) => { res.writeHead(code); res.end(); };
    if (u.pathname === '/v1.43/_ping') { res.writeHead(200, { 'content-type': 'text/plain' }); return res.end('OK'); }
    if (u.pathname.startsWith('/v1.43/images/')) return json(200, {});
    if (u.pathname === '/v1.43/volumes/create') return json(200, { Name: 'fake-vol' });
    if (u.pathname === '/v1.43/containers/create') {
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

const FAKE_ADB = `#!/bin/sh
if [ "$1" = "connect" ]; then echo "connected to $2"; exit 0; fi
if [ "$1" = "disconnect" ]; then echo "disconnected $2"; exit 0; fi
if [ "$1" = "devices" ]; then printf 'List of devices attached\\n127.0.0.1:16001\\tdevice\\n'; exit 0; fi
if [ "$1" = "-s" ]; then
  shift 2
  case "$*" in
    "exec-out screencap -p") printf '\\211PNG\\r\\n\\032\\nFAKE' ;;
    "shell getprop sys.boot_completed") echo 1 ;;
    "shell getprop ro.product.model") echo "Fleet Test Phone" ;;
    "shell getprop ro.build.version.release") echo 13 ;;
    "shell dumpsys window") echo "mCurrentFocus=Window{abc com.android.launcher3/com.android.launcher3.Launcher}" ;;
    "shell pm list packages") printf 'package:com.android.settings\\npackage:com.android.chrome\\n' ;;
    "shell uiautomator dump"*) exit 0 ;;
    "shell cat /sdcard/window.xml") echo '<hierarchy><node text="Settings" content-desc="" bounds="[0,0][100,100]" clickable="true"/></hierarchy>' ;;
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
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-adb-'));
  const p = path.join(dir, 'fake-adb');
  fs.writeFileSync(p, FAKE_ADB, { mode: 0o755 });
  return p;
}
const redroidNode = (id, url, adbPath, extra = {}) => ({
  id, kind: 'redroid', label: `Node ${id}`, dockerUrl: url,
  providerConfig: { adbPath, allowHttpLoopback: true }, ...extra,
});

/* ------------------------------- registry -------------------------------- */
test('registry: validation fails closed with named gaps', () => {
  const reg = new NodeRegistry({ file: tmpFile() });
  assert.throws(() => reg.register({ id: 'bad:id', kind: 'redroid', dockerUrl: 'http://127.0.0.1:2375' }), /Invalid fleet node id/);
  assert.throws(() => reg.register({ id: 'n1', kind: 'carrier-pigeon' }), /Invalid fleet node kind/);
  assert.throws(() => reg.register({ id: 'n1', kind: 'redroid' }), /requires dockerUrl/);
  assert.throws(() => reg.register({ id: 'n1', kind: 'remote-adb', adbEndpoint: 'no-port' }), /requires adbEndpoint as host:port/);
  assert.throws(() => reg.register({ id: 'n1', kind: 'redroid', dockerUrl: 'http://127.0.0.1:2375', maxDevices: -2 }), /maxDevices/);
});

test('registry: persistence + reload keeps nodes, allocations and health', () => {
  const file = tmpFile();
  const reg = new NodeRegistry({ file });
  reg.register({ id: 'alpha', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23750', maxDevices: 3 });
  reg.register({ id: 'beta', kind: 'remote-adb', adbEndpoint: '127.0.0.1:16099' });
  reg.recordAllocation('fleet:alpha:dev-1', 'alpha', 'dev-1');
  reg.recordHealth('alpha', { ok: true, detail: 'Docker reachable' });
  assert.ok(fs.existsSync(file), 'registry file written');

  const reloaded = new NodeRegistry({ file });
  assert.deepEqual(reloaded.list().map(n => n.id).sort(), ['alpha', 'beta']);
  assert.equal(reloaded.get('alpha').dockerUrl, 'http://127.0.0.1:23750');
  assert.equal(reloaded.get('alpha').health.ok, true);
  assert.deepEqual(reloaded.allocationFor('fleet:alpha:dev-1'), { nodeId: 'alpha', backendId: 'dev-1', createdAt: reloaded.allocationFor('fleet:alpha:dev-1').createdAt });
  assert.equal(reloaded.usedSlots('alpha'), 1);
  // Atomic write leaves no temp files behind.
  assert.deepEqual(fs.readdirSync(path.dirname(file)).filter(f => f.includes('.tmp-')), []);
});

test('registry: capacity maths — capped, uncapped, used and free slots', () => {
  const reg = new NodeRegistry({ file: tmpFile() });
  reg.register({ id: 'a', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23751', maxDevices: 2 });
  reg.register({ id: 'b', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23752', maxDevices: 3 });
  reg.recordAllocation('fleet:a:d1', 'a', 'd1');
  let cap = reg.capacity();
  assert.equal(cap.totalSlots, 5);
  assert.equal(cap.usedSlots, 1);
  assert.equal(cap.freeSlots, 4);
  assert.equal(cap.perNode.find(n => n.id === 'a').freeSlots, 1);

  reg.register({ id: 'c', kind: 'remote-adb', adbEndpoint: '127.0.0.1:16100' }); // uncapped
  cap = reg.capacity();
  assert.equal(cap.totalSlots, null, 'any uncapped node makes the fleet total uncapped');
  assert.equal(cap.freeSlots, null);
  assert.equal(cap.usedSlots, 1);
});

test('registry: allocation choice — most free slots, deterministic tie-break, health/enabled gating', () => {
  const reg = new NodeRegistry({ file: tmpFile() });
  reg.register({ id: 'zeta', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23753', maxDevices: 2 });
  reg.register({ id: 'alpha', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23754', maxDevices: 2 });
  assert.equal(reg.chooseNode().id, 'alpha', 'equal free slots → lowest id wins (deterministic)');
  reg.recordAllocation('fleet:alpha:d1', 'alpha', 'd1');
  assert.equal(reg.chooseNode().id, 'zeta', 'node with more free slots wins');
  reg.recordHealth('zeta', { ok: false, detail: 'down' });
  assert.equal(reg.chooseNode().id, 'alpha', 'a node whose last health check failed is excluded');
  reg.recordHealth('zeta', { ok: true, detail: 'back' });
  reg.update('zeta', { enabled: false });
  assert.equal(reg.chooseNode().id, 'alpha', 'a disabled node is excluded');
  reg.recordAllocation('fleet:alpha:d2', 'alpha', 'd2'); // alpha now full (2/2)
  assert.equal(reg.chooseNode(), null, 'no eligible node → null (caller raises the capacity error)');
  assert.throws(() => reg.remove('alpha'), /still has 2 allocated device/);
});

test('fleetConfigFromEnv: file path + JSON seed parsing, invalid JSON rejected', () => {
  const cfg = fleetConfigFromEnv({ FLEET_NODES_FILE: '/tmp/x/nodes.json', FLEET_NODES: '[{"id":"a","kind":"remote-adb","adbEndpoint":"127.0.0.1:5555"}]' });
  assert.equal(cfg.nodesFile, '/tmp/x/nodes.json');
  assert.equal(cfg.nodes.length, 1);
  assert.throws(() => fleetConfigFromEnv({ FLEET_NODES: '{nope' }), /FLEET_NODES is not valid JSON/);
  assert.deepEqual(parseFleetDeviceId('fleet:node-1:127.0.0.1:16001'), { nodeId: 'node-1', backendId: '127.0.0.1:16001' });
  assert.equal(parseFleetDeviceId('sim-123'), null);
});

/* ------------------------------- provider -------------------------------- */
test('fleet lifecycle through the real Redroid path on a fake-Docker node', async () => {
  const node = await startFakeDocker();
  const adbPath = fakeAdbPath();
  const p = new FleetProvider({ registry: new NodeRegistry({ file: tmpFile() }) });
  p.registerNode(redroidNode('node-a', node.url, adbPath, { maxDevices: 2 }));
  try {
    const { deviceId } = await p.createDevice({ phoneId: 'phone-1' });
    assert.equal(deviceId, 'fleet:node-a:fake-container-1');
    assert.equal(p.registry.usedSlots('node-a'), 1, 'allocation recorded for capacity accounting');

    assert.equal((await p.getDeviceStatus(deviceId)).state, 'running');
    const shot = await p.getScreenshot(deviceId);
    assert.equal(shot.mime, 'image/png');
    assert.ok(Buffer.from(shot.data, 'base64').subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])), 'real PNG magic from the backend');
    assert.deepEqual(await p.listApplications(deviceId), ['com.android.settings', 'com.android.chrome']);
    await p.executeAction(deviceId, { type: 'open_app', app: 'com.android.settings' });
    await p.executeAction(deviceId, { type: 'tap', x: 5, y: 6 });
    const screen = await p.readScreen(deviceId);
    assert.match(screen.text, /Settings/);
    const info = await p.getDeviceInfo(deviceId);
    assert.equal(info.model, 'Fleet Test Phone');
    assert.equal(info.fleetNode, 'node-a');

    await p.deleteDevice(deviceId);
    assert.equal(node.state.containers.size, 0, 'container destroyed on the owning node');
    assert.equal(p.registry.usedSlots('node-a'), 0, 'allocation released');
    await assert.rejects(p.getDeviceStatus(deviceId), /404|not found/i);
  } finally { node.server.close(); }
});

test('fleet: allocation across 2 nodes, per-device routing, capacity refusal', async () => {
  const a = await startFakeDocker();
  const b = await startFakeDocker();
  const adbPath = fakeAdbPath();
  const p = new FleetProvider({ registry: new NodeRegistry({ file: tmpFile() }) });
  p.registerNode(redroidNode('node-a', a.url, adbPath, { maxDevices: 1 }));
  p.registerNode(redroidNode('node-b', b.url, adbPath, { maxDevices: 1 }));
  try {
    const d1 = (await p.createDevice({})).deviceId;
    const d2 = (await p.createDevice({})).deviceId;
    assert.ok(d1.startsWith('fleet:node-a:'), `first device on node-a, got ${d1}`);
    assert.ok(d2.startsWith('fleet:node-b:'), `second device overflows to node-b, got ${d2}`);
    assert.equal(a.state.containers.size, 1);
    assert.equal(b.state.containers.size, 1);

    // Routing: deleting the node-b device must touch node-b only.
    await p.deleteDevice(d2);
    assert.equal(b.state.containers.size, 0, 'delete routed to node-b');
    assert.equal(a.state.containers.size, 1, 'node-a device untouched');
    assert.equal((await p.getDeviceStatus(d1)).state, 'running');

    // One free slot again (node-b); fill it, then the next create is refused
    // with an error naming the real totals — never a fake device.
    const d3 = (await p.createDevice({})).deviceId;
    assert.ok(d3.startsWith('fleet:node-b:'));
    await assert.rejects(p.createDevice({}), /Fleet capacity reached.*2\/2 fleet slot\(s\) used across 2 registered node\(s\)/);
    const cap = p.fleetCapacity();
    assert.equal(cap.totalSlots, 2); assert.equal(cap.usedSlots, 2); assert.equal(cap.freeSlots, 0);
  } finally { a.server.close(); b.server.close(); }
});

test('fleet: registerNode at runtime adds capacity without restart', async () => {
  const a = await startFakeDocker();
  const b = await startFakeDocker();
  const adbPath = fakeAdbPath();
  const p = new FleetProvider({ registry: new NodeRegistry({ file: tmpFile() }) });
  p.registerNode(redroidNode('node-a', a.url, adbPath, { maxDevices: 1 }));
  try {
    await p.createDevice({});
    await assert.rejects(p.createDevice({}), /Fleet capacity reached/);
    const rec = p.registerNode(redroidNode('node-b', b.url, adbPath, { maxDevices: 4 }));
    assert.equal(rec.id, 'node-b');
    const d = (await p.createDevice({})).deviceId;
    assert.ok(d.startsWith('fleet:node-b:'), 'new device lands on the runtime-registered node');
    assert.deepEqual(p.listNodes().map(n => n.id).sort(), ['node-a', 'node-b']);
  } finally { a.server.close(); b.server.close(); }
});

test('fleet: remote-adb node lifecycle via the fake adb (endpoint allocation)', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-radb-'));
  fs.writeFileSync(path.join(dir, 'maps.apk'), 'fake apk bytes');
  const fake = new FakeAdb([]);
  const p = new FleetProvider({ registry: new NodeRegistry({ file: tmpFile() }) });
  p.registerNode({ id: 'lab-1', kind: 'remote-adb', label: 'Device lab', adbEndpoint: '172.16.0.20:5555', maxDevices: 1, providerConfig: { run: fake.run, apkDir: dir } });
  const { deviceId } = await p.createDevice({});
  assert.equal(deviceId, 'fleet:lab-1:172.16.0.20:5555');
  await p.startDevice(deviceId);
  assert.equal((await p.getDeviceStatus(deviceId)).state, 'running');
  await p.executeAction(deviceId, { type: 'open_app', app: 'Chrome' });
  assert.equal(String((await p.getDeviceStatus(deviceId)).foreground).toLowerCase(), 'chrome');
  await p.deleteDevice(deviceId);
  assert.equal(p.registry.usedSlots('lab-1'), 0);
});

test('fleet: healthCheck aggregates per-node health + capacity and never throws', async () => {
  const a = await startFakeDocker();
  const adbPath = fakeAdbPath();
  const p = new FleetProvider({ registry: new NodeRegistry({ file: tmpFile() }) });
  // Empty fleet: honest not-ok, no throw.
  const empty = await p.healthCheck();
  assert.equal(empty.ok, false);
  assert.match(empty.detail, /no nodes registered/);

  p.registerNode(redroidNode('node-a', a.url, adbPath, { maxDevices: 2 }));
  p.registerNode(redroidNode('node-down', 'http://127.0.0.1:1', adbPath, { maxDevices: 2 }));
  try {
    const h = await p.healthCheck();
    assert.equal(h.ok, true, 'one healthy node makes the fleet healthy');
    assert.match(h.detail, /1\/2 node\(s\) healthy/);
    assert.match(h.detail, /capacity 0\/4/);
    assert.equal(h.nodes.find(n => n.id === 'node-a').ok, true);
    assert.equal(h.nodes.find(n => n.id === 'node-down').ok, false);
    assert.equal(p.registry.get('node-down').health.ok, false, 'health outcome recorded as heartbeat');
    // The down node is now excluded from allocation; the healthy one is used.
    const d = (await p.createDevice({})).deviceId;
    assert.ok(d.startsWith('fleet:node-a:'));
  } finally { a.server.close(); }
});

test('fleet: seed nodes from config are registered once; persisted registry wins afterwards', async () => {
  const file = tmpFile();
  const seed = [{ id: 'seed-1', kind: 'remote-adb', adbEndpoint: '127.0.0.1:17001', label: 'Seed node' }];
  const p1 = new FleetProvider({ registry: new NodeRegistry({ file }), nodes: seed });
  assert.equal(p1.registry.list().length, 1);
  p1.registerNode({ id: 'seed-1', kind: 'remote-adb', adbEndpoint: '127.0.0.1:17001', label: 'Renamed by operator' });
  const p2 = new FleetProvider({ registry: new NodeRegistry({ file }), nodes: seed });
  assert.equal(p2.registry.get('seed-1').label, 'Renamed by operator', 'persisted record is not overwritten by the seed');
});
