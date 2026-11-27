/**
 * Oracle provider tests.
 *
 * - OCI API signing is verified CRYPTOGRAPHICALLY: requests are captured by a
 *   stub fetch and the RSA-SHA256 signature is checked with the public key
 *   against the documented signing string.
 * - Capacity/resource management runs against a fake SSH runner with scripted
 *   host stats.
 * - The full device lifecycle runs the REAL RedroidProvider code path against
 *   a fake Docker HTTP API + a fake adb binary, with the OCI provider's SSH
 *   tunnels stubbed at spawn level (the fake Docker API is already local, so
 *   the "tunnel" port is the server port). Nothing here is a live Oracle
 *   account — no such account exists yet; live behaviour is pending the
 *   account holder's signup.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { EventEmitter } from 'node:events';
import { OciProvider, OciApi, ociSign, ociConfigFromEnv } from './oci-provider.mjs';

/* ------------------------------ OCI signing ------------------------------ */
const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const KEY_ID = 'ocid1.tenancy.oc1..t/ocid1.user.oc1..u/aa:bb:cc';

function verifySignature(captured) {
  const auth = captured.headers.authorization;
  const m = auth.match(/headers="([^"]+)",signature="([^"]+)"/);
  assert.ok(m, 'authorization header carries headers + signature');
  const names = m[1].split(' ');
  const lines = names.map(n => n === '(request-target)'
    ? `(request-target): ${captured.method.toLowerCase()} ${captured.path}`
    : `${n}: ${captured.headers[n]}`);
  return crypto.verify('RSA-SHA256', Buffer.from(lines.join('\n')), publicKey, Buffer.from(m[2], 'base64'));
}

test('OCI API: signed GET instance + POST action verify against the public key', async () => {
  const calls = [];
  const fetchImpl = async (url, opts) => {
    const u = new URL(url);
    calls.push({ url, method: opts.method, headers: opts.headers, path: u.pathname + u.search });
    return { ok: true, status: 200, text: async () => opts.method === 'GET' ? JSON.stringify({ lifecycleState: 'RUNNING' }) : '{}' };
  };
  const api = new OciApi({ tenancyOcid: 'ocid1.tenancy.oc1..t', userOcid: 'ocid1.user.oc1..u', fingerprint: 'aa:bb:cc', privateKeyPem: pem, region: 'eu-frankfurt-1', fetchImpl });
  assert.equal(await api.instanceState('ocid1.instance.oc1..x'), 'RUNNING');
  await api.instanceAction('ocid1.instance.oc1..x', 'START');
  assert.equal(calls.length, 2);
  assert.match(calls[0].url, /^https:\/\/iaas\.eu-frankfurt-1\.oraclecloud\.com\/20160918\/instances\//);
  assert.ok(verifySignature(calls[0]), 'GET signature verifies');
  assert.match(calls[1].path, /\?action=START$/);
  assert.ok(verifySignature(calls[1]), 'POST signature verifies (body headers signed)');
  assert.ok(calls[1].headers['x-content-sha256'], 'body hash header present on POST');
});

test('ociSign: deterministic header set for bodyless requests', () => {
  const h = ociSign({ method: 'GET', url: 'https://iaas.eu-frankfurt-1.oraclecloud.com/20160918/instances/ocid1.x', keyId: KEY_ID, privateKeyPem: pem });
  assert.match(h.authorization, /headers="\(request-target\) host date"/);
  assert.equal(h['x-content-sha256'], undefined);
});

/* --------------------------- config validation --------------------------- */
test('Oracle provider: configuration fails closed with named gaps', () => {
  assert.throws(() => new OciProvider({}), /OCI_SSH_HOST/);
  assert.throws(() => new OciProvider({ sshHost: '203.0.113.5' }), /OCI_SSH_KEY_FILE/);
  assert.throws(() => new OciProvider({ sshHost: '203.0.113.5', sshKeyFile: '/k', tenancyOcid: 't' }), /missing userOcid, fingerprint, privateKeyPem, region/);
  assert.throws(() => ociConfigFromEnv({ OCI_KEY_FILE: '/nonexistent/key.pem', OCI_TENANCY_OCID: 't' }), /Cannot read OCI API private key/);
});

/* ------------------------------ fake host -------------------------------- */
function fakeSsh(statsText) {
  return async (command) => {
    if (command === 'true') return '';
    if (command.includes('free -m')) return statsText;
    throw new Error(`unexpected ssh command: ${command}`);
  };
}
const STATS_ROOMY = '12288 9000\n2\n100000\n0\n';   // total/avail MB, cpus, disk avail MB, running
const STATS_TIGHT = '12288 800\n2\n100000\n3\n';    // 3 already running, little RAM available

test('capacity: computed from real host stats, refuses over-allocation', async () => {
  const roomy = new OciProvider({ sshHost: '203.0.113.5', sshKeyFile: '/k', sshRun: fakeSsh(STATS_ROOMY), tunnelSpawnFn: () => new EventEmitter() });
  const cap = await roomy.capacity();
  assert.equal(cap.max, 3);            // floor((12288-2048)/3072)=3, disk allows 9, cap 4
  assert.equal(cap.canCreate, true);
  assert.match(cap.detail, /capacity 3, running 0/);

  const tight = new OciProvider({ sshHost: '203.0.113.5', sshKeyFile: '/k', sshRun: fakeSsh(STATS_TIGHT), tunnelSpawnFn: () => new EventEmitter() });
  const cap2 = await tight.capacity();
  assert.equal(cap2.canCreate, false); // running == max AND available RAM below one device
  await assert.rejects(tight.createDevice({ phoneId: 'p1' }), /capacity reached/);
});

test('healthCheck never throws: unreachable host reports not-ok', async () => {
  const p = new OciProvider({ sshHost: '203.0.113.5', sshKeyFile: '/k', sshRun: async () => { throw new Error('ssh: connect timeout'); }, tunnelSpawnFn: () => new EventEmitter() });
  const h = await p.healthCheck();
  assert.equal(h.ok, false);
  assert.match(h.detail, /not reachable/);
});

/* --------------------- fake Docker API + fake adb ------------------------ */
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
    if (im && req.method === 'GET') return json(200, { Id: im[1], State: { Running: true }, NetworkSettings: { Ports: { '5555/tcp': [{ HostIp: '127.0.0.1', HostPort: '16001' }] } }, Mounts: [{ Destination: '/data', Name: 'fake-vol' }] });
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
    "shell getprop ro.product.model") echo "OCI Test Phone" ;;
    "shell getprop ro.build.version.release") echo 13 ;;
    "shell dumpsys window") echo "mCurrentFocus=Window{abc com.android.launcher3/com.android.launcher3.Launcher}" ;;
    "shell dumpsys wifi") echo "Wi-Fi is enabled" ;;
    "shell pm list packages") printf 'package:com.android.settings\\npackage:com.android.chrome\\n' ;;
    "shell pm install"*) echo Success ;;
    "shell pm uninstall"*) echo Success ;;
    "shell uiautomator dump"*) exit 0 ;;
    "shell cat /sdcard/window.xml") echo '<hierarchy><node text="Settings" content-desc="" bounds="[0,0][100,100]" clickable="true"/></hierarchy>' ;;
    *) exit 0 ;;
  esac
  exit 0
fi
exit 0
`;

test('lifecycle through the real Redroid path: create → status → screenshot → screen → apps → actions → delete', async () => {
  const { server, state } = fakeDockerServer();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oci-test-'));
  const adbPath = path.join(dir, 'fake-adb');
  fs.writeFileSync(adbPath, FAKE_ADB, { mode: 0o755 });
  const spawned = [];
  const spawnFn = (args) => { spawned.push(args.join(' ')); const e = new EventEmitter(); e.kill = () => {}; return e; };
  try {
    const p = new OciProvider({
      sshHost: '203.0.113.5', sshKeyFile: '/k', dockerTunnelPort: port, adbPath,
      sshRun: fakeSsh(STATS_ROOMY), tunnelSpawnFn: spawnFn,
    });
    const { deviceId } = await p.createDevice({ phoneId: 'phone-1' });
    assert.equal(deviceId, 'fake-container-1');
    assert.ok(spawned.some(a => a.includes(`-L ${port}:127.0.0.1:2375`)), 'docker tunnel opened');
    assert.ok(spawned.some(a => a.includes('-L 16001:127.0.0.1:16001')), 'adb tunnel opened on demand via the hook');

    const status = await p.getDeviceStatus(deviceId);
    assert.equal(status.state, 'running');

    const shot = await p.getScreenshot(deviceId);
    assert.equal(shot.mime, 'image/png');
    assert.ok(Buffer.from(shot.data, 'base64').subarray(0, 4).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47])));

    const screen = await p.readScreen(deviceId);
    assert.match(screen.text, /Settings/);

    assert.deepEqual(await p.listApplications(deviceId), ['com.android.settings', 'com.android.chrome']);
    await p.executeAction(deviceId, { type: 'open_app', app: 'com.android.settings' });
    await p.executeAction(deviceId, { type: 'tap', x: 10, y: 20 });
    const info = await p.getDeviceInfo(deviceId);
    assert.equal(info.model, 'OCI Test Phone');

    const health = await p.healthCheck();
    assert.equal(health.ok, true);
    assert.match(health.detail, /capacity 0\/3/);

    await p.deleteDevice(deviceId);
    assert.equal(state.containers.size, 0);
    assert.equal(p.tunnels.size, 1, 'adb tunnel dropped on delete; docker tunnel remains');
  } finally {
    server.close();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
