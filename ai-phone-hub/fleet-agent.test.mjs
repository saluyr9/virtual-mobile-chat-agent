/**
 * Contributor-node layer tests (fleet-capacity.mjs, the agent protocol in
 * fleet-nodes.mjs / fleet-provider.mjs, resource-catalog, and the HTTP
 * agent endpoints in server.mjs).
 *
 * - Estimator: pure maths — host reserve, per-profile minima, engine
 *   selection, incompatible hosts.
 * - Agent protocol: enrolment fail-closed, token issued once + hash-only
 *   storage (the registry file must NOT contain the plaintext token),
 *   heartbeat auth, capacity updates, revocation.
 * - HTTP: register + heartbeat + wrong-token end-to-end on a throwaway
 *   server (PROVIDER=fleet, temp DB + temp nodes file), and the 503 path
 *   on a mock-provider server in a child process.
 *
 * No live node, no real Android: host reports are fixtures, exactly like
 * the fake Docker/adb hosts in fleet.test.mjs.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { estimateCapacity, CAPACITY_PROFILES } from './fleet-capacity.mjs';
import { NodeRegistry, hashNodeToken } from './fleet-nodes.mjs';
import { FleetProvider, fleetConfigFromEnv } from './fleet-provider.mjs';
import { loadCatalog, catalogSummary, CATALOG_CATEGORIES } from './resource-catalog.mjs';

const tmpDir = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fleet-agent-test-'));
const tmpFile = () => path.join(tmpDir(), 'fleet-nodes.json');
// Built from parts on purpose (see the service-token note in
// mcp.integration.test.mjs): token-shaped literals in test files have been
// mangled by tooling before.
const ENROLL = ['enroll', 'test', 'secret'].join('-');
const HOST = { totalRamMb: 16384, cpuCores: 4, freeDiskMb: 100000, arch: 'x86_64', binder: true, kvm: false, docker: true };

/* ------------------------------ estimator -------------------------------- */
test('estimator: profiles, host reserve and per-resource minima', () => {
  const est = estimateCapacity(HOST);
  assert.equal(est.compatible, true);
  assert.equal(est.engine, 'redroid');
  assert.equal(est.reserveMb, 3277, 'reserve is the greater of 2048 MB or 20% of RAM');
  assert.equal(est.usableRamMb, 16384 - 3277);
  // light: min(ram 8, cpu 4, disk 16) = 4 · standard: min(4, 2, 9) = 2 · heavy: min(2, 1, 4) = 1
  assert.deepEqual(est.byProfile, { light: 4, standard: 2, heavy: 1 });
  assert.deepEqual(est.recommended, { profile: 'standard', devices: 2 });
  assert.equal(estimateCapacity(HOST, 'light').recommended.devices, 4);
  assert.deepEqual(Object.keys(CAPACITY_PROFILES), ['light', 'standard', 'heavy']);
  assert.throws(() => estimateCapacity(HOST, 'enormous'), /Unknown capacity profile/);
});

test('estimator: reserve floor, freeRam basis, and zero-device honesty', () => {
  const small = estimateCapacity({ totalRamMb: 4096, cpuCores: 8, freeDiskMb: 500000, binder: true, docker: true });
  assert.equal(small.reserveMb, 2048, 'reserve never drops below 2048 MB');
  assert.equal(small.usableRamMb, 2048);
  assert.equal(small.byProfile.standard, 0, 'a 4 GB host cannot run a standard device after reserve');
  assert.equal(small.compatible, true, 'compatible engine, just no room — reported honestly as 0');

  const busy = estimateCapacity({ totalRamMb: 32768, freeRamMb: 8192, cpuCores: 8, freeDiskMb: 500000, binder: true, docker: true });
  assert.equal(busy.reserveMb, 6554, 'reserve is computed on total RAM');
  assert.equal(busy.usableRamMb, 8192 - 6554, 'when freeRamMb is reported, it is the basis');
});

test('estimator: a freeRamMb report greater than totalRamMb is clamped to total (regression)', () => {
  // Free RAM is a subset of total RAM; an inconsistent report must not
  // inflate capacity beyond the host's physical memory.
  const est = estimateCapacity({ totalRamMb: 4096, freeRamMb: 999999, cpuCores: 64, freeDiskMb: 10000000, binder: true, docker: true });
  assert.equal(est.usableRamMb, 4096 - 2048, 'basis is clamped to total RAM before the reserve');
  assert.equal(est.byProfile.light, 1, 'capacity is bounded by total RAM, not by the inflated free figure');
});

test('estimator: incompatible hosts and engine selection', () => {
  const noDocker = estimateCapacity({ ...HOST, docker: false });
  assert.equal(noDocker.compatible, false);
  assert.deepEqual(noDocker.byProfile, { light: 0, standard: 0, heavy: 0 });
  assert.match(noDocker.reasons.join(' '), /Docker is not available/);

  const kvmOnly = estimateCapacity({ ...HOST, binder: false, kvm: true });
  assert.equal(kvmOnly.compatible, true);
  assert.equal(kvmOnly.engine, 'emulator', 'KVM without binder → emulator/Cuttlefish, not Redroid');
  assert.equal(kvmOnly.byProfile.standard, 2);

  const neither = estimateCapacity({ ...HOST, binder: false, kvm: false });
  assert.equal(neither.compatible, false);
  assert.equal(neither.engine, 'none');
  assert.match(neither.reasons.join(' '), /No Android engine fits/);
});

/* ---------------------------- agent protocol ----------------------------- */
test('agent enrolment: fail-closed when no enrolment token is configured', () => {
  const p = new FleetProvider({ registry: new NodeRegistry({ file: tmpFile() }) });
  assert.equal(p.enrollmentToken, null);
  assert.throws(
    () => p.agentRegister(ENROLL, { id: 'n1', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23750' }, HOST),
    /enrolment is refused.*not configured.*fail closed/i,
  );
  assert.equal(fleetConfigFromEnv({}).enrollmentToken, null);
  assert.equal(fleetConfigFromEnv({ FLEET_ENROLLMENT_TOKEN: ENROLL }).enrollmentToken, ENROLL);
});

test('agent enrolment: wrong token refused; node fields validated like registerNode', () => {
  const p = new FleetProvider({ registry: new NodeRegistry({ file: tmpFile() }), enrollmentToken: ENROLL });
  assert.throws(() => p.agentRegister('wrong-token', { id: 'n1', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23750' }, HOST), /Invalid fleet enrolment token/);
  assert.throws(() => p.agentRegister(ENROLL, { id: 'n1', kind: 'carrier-pigeon' }, HOST), /Invalid fleet node kind/);
  assert.throws(() => p.agentRegister(ENROLL, { id: 'n1', kind: 'redroid' }, HOST), /requires dockerUrl/);
  assert.equal(p.registry.list().length, 0, 'failed enrolments register nothing');
});

test('agent enrolment: non-string token values are refused, never coerced (regression)', () => {
  const p = new FleetProvider({ registry: new NodeRegistry({ file: tmpFile() }), enrollmentToken: ENROLL });
  const node = { id: 'typed', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23750' };
  // An object whose toString() returns the secret must NOT enrol: the
  // presented token is compared as a string or not at all.
  assert.throws(() => p.agentRegister({ toString: () => ENROLL }, node, HOST), /Invalid fleet enrolment token/);
  assert.throws(() => p.agentRegister(12345, node, HOST), /Invalid fleet enrolment token/);
  assert.throws(() => p.agentRegister(null, node, HOST), /Invalid fleet enrolment token/);
  assert.throws(() => p.agentRegister(undefined, node, HOST), /Invalid fleet enrolment token/);
  assert.equal(p.registry.list().length, 0, 'refused enrolments register nothing');
});

test('agent enrolment: capacity derived from the host report; explicit maxDevices respected', () => {
  const p = new FleetProvider({ registry: new NodeRegistry({ file: tmpFile() }), enrollmentToken: ENROLL });
  const r = p.agentRegister(ENROLL, { id: 'derived', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23750' }, HOST);
  assert.equal(r.nodeId, 'derived');
  assert.equal(p.registry.get('derived').maxDevices, 2, 'no explicit cap → estimator standard-profile count');
  assert.equal(r.capacity.byProfile.standard, 2);

  const r2 = p.agentRegister(ENROLL, { id: 'explicit', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23751', maxDevices: 7 }, HOST);
  assert.equal(p.registry.get('explicit').maxDevices, 7, 'an explicit operator cap is never overridden by the estimate');
  assert.ok(r2.nodeToken);

  assert.throws(
    () => p.agentRegister(ENROLL, { id: 'weak', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23752' }, { ...HOST, docker: false }),
    /not Android-compatible/,
  );
});

test('agent credentials: token issued once, only its SHA-256 hash is stored', () => {
  const file = tmpFile();
  const p = new FleetProvider({ registry: new NodeRegistry({ file }), enrollmentToken: ENROLL });
  const { nodeToken } = p.agentRegister(ENROLL, { id: 'hashed', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23750' }, HOST);
  assert.match(nodeToken, /^[0-9a-f]{64}$/, 'token is 32 random bytes as hex');
  const rec = p.registry.get('hashed');
  assert.equal(rec.credentialHash, hashNodeToken(nodeToken), 'stored value is exactly the token hash');
  const raw = fs.readFileSync(file, 'utf8');
  assert.ok(!raw.includes(nodeToken), 'the registry file must NOT contain the plaintext token');
  assert.ok(raw.includes(rec.credentialHash), 'the hash is what persists');
  // Public views never carry the hash.
  assert.equal(p.listNodes()[0].credentialHash, undefined);
  assert.equal(p.listNodes()[0].agentEnrolled, true);
  // Reload: the credential survives a restart and still verifies.
  const reg2 = new NodeRegistry({ file });
  assert.equal(reg2.verifyCredential('hashed', nodeToken), true);
  assert.equal(reg2.verifyCredential('hashed', 'nope'), false);
});

test('agent heartbeat: auth, capacity updates; revocation blocks heartbeat + allocation', () => {
  const p = new FleetProvider({ registry: new NodeRegistry({ file: tmpFile() }), enrollmentToken: ENROLL });
  const { nodeId, nodeToken } = p.agentRegister(ENROLL, { id: 'beater', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23750' }, HOST);
  assert.equal(p.registry.chooseNode().id, 'beater');

  assert.throws(() => p.agentHeartbeat(nodeId, 'wrong-token', HOST), /Invalid node token/);
  const bigger = { totalRamMb: 32768, cpuCores: 8, freeDiskMb: 100000, arch: 'x86_64', binder: true, kvm: false, docker: true };
  const hb = p.agentHeartbeat(nodeId, nodeToken, bigger);
  assert.equal(hb.ok, true);
  assert.equal(hb.capacity.byProfile.standard, 4, 'heartbeat recomputes capacity from the fresh host report');
  const rec = p.registry.get(nodeId);
  assert.equal(rec.reportedHost.totalRamMb, 32768);
  assert.equal(rec.health.ok, true);
  assert.ok(rec.lastSeen);

  const revoked = p.revokeNode(nodeId);
  assert.equal(revoked.agentEnrolled, false);
  const after = p.registry.get(nodeId);
  assert.equal(after.enabled, false, 'revoked node is disabled');
  assert.equal(after.credentialHash, undefined, 'revoked node credential is cleared');
  assert.throws(() => p.agentHeartbeat(nodeId, nodeToken, HOST), /no agent credential/);
  assert.equal(p.registry.chooseNode(), null, 'a revoked node receives no new allocations');
});

/* ------------------------------- catalog --------------------------------- */
test('resource catalog: valid structure, researched statuses, summary counts', () => {
  const cat = loadCatalog();
  assert.equal(cat.generated, '2026-11-27');
  assert.ok(cat.entries.length >= 15);
  const required = ['name', 'url', 'type', 'freeStatus', 'cardRequired', 'limits', 'androidCompatible', 'persistence', 'verification', 'integration'];
  for (const e of cat.entries) {
    for (const k of required) assert.ok(k in e, `${e.name || '?'} missing ${k}`);
    assert.ok(['verified-usable', 'potential', 'unsuitable'].includes(e.freeStatus), `${e.name} freeStatus`);
  }
  const byName = (re) => cat.entries.find(e => re.test(e.name));
  assert.equal(byName(/Samsung Remote Test Lab/).freeStatus, 'verified-usable');
  assert.equal(byName(/Samsung Remote Test Lab/).cardRequired, false);
  assert.equal(byName(/Oracle/).freeStatus, 'potential');
  assert.equal(byName(/Oracle/).cardRequired, true, 'Oracle is potential precisely because signup needs a card');
  assert.equal(byName(/Colab/).freeStatus, 'unsuitable');
  assert.equal(byName(/MyAndroid/).freeStatus, 'unsuitable');
  const sum = catalogSummary(cat);
  assert.equal(sum.total, cat.entries.length);
  assert.equal(sum.byStatus['verified-usable'] + sum.byStatus.potential + sum.byStatus.unsuitable, cat.entries.length);
});

test('resource catalog: round-3 category taxonomy is valid and consistent', () => {
  const cat = loadCatalog();
  for (const e of cat.entries) {
    assert.ok(CATALOG_CATEGORIES.includes(e.category), `${e.name} category "${e.category}" is not in the allowed taxonomy`);
  }
  const byName = (re) => cat.entries.find(e => re.test(e.name));
  // The verified-usable four are real but limited to test runs/sessions/CI —
  // none is a compatible persistent fleet node.
  assert.equal(byName(/Samsung Remote Test Lab/).category, 'FREE BUT LIMITED');
  assert.equal(byName(/Firebase Test Lab/).category, 'FREE BUT LIMITED');
  assert.equal(byName(/GitHub Actions/).category, 'FREE BUT LIMITED');
  assert.equal(byName(/Codespaces/).category, 'FREE BUT LIMITED');
  // Only user-owned hardware nodes are verified free AND compatible.
  assert.equal(byName(/User-owned hardware nodes/).category, 'VERIFIED FREE AND COMPATIBLE');
  assert.equal(byName(/Oracle/).category, 'CARD REQUIRED');
  assert.equal(byName(/Azure for Students/).category, 'FREE BUT NOT YET TECHNICALLY VERIFIED');
  assert.equal(byName(/NSF ACCESS/).category, 'FREE BUT NOT YET TECHNICALLY VERIFIED');
  for (const re of [/Genymotion/, /VSPhone/, /Redfinger/, /AWS Device Farm/, /Appetize/]) {
    assert.equal(byName(re).category, 'PAID', `${re} is a paid service`);
  }
  assert.equal(byName(/Google Cloud Free Tier/).category, 'UNSUITABLE');
  assert.equal(byName(/Colab/).category, 'UNSUITABLE');
  assert.equal(byName(/MyAndroid/).category, 'UNSUITABLE');
  // freeStatus is untouched by the taxonomy extension.
  assert.equal(byName(/Oracle/).freeStatus, 'potential');
  assert.equal(byName(/User-owned hardware nodes/).freeStatus, 'potential');
  // The summary's byCategory counts cover every entry exactly once — this is
  // the same catalogSummary() the fleet_catalog MCP tool serves.
  const sum = catalogSummary(cat);
  assert.equal(Object.values(sum.byCategory).reduce((a, b) => a + b, 0), cat.entries.length, 'byCategory counts add up to the entry total');
  assert.equal(sum.byCategory['VERIFIED FREE AND COMPATIBLE'], 2);
  assert.equal(sum.byCategory['FREE BUT LIMITED'], 14);
  assert.equal(sum.byCategory['CARD REQUIRED'], 6);
  assert.equal(sum.byCategory['FREE BUT NOT YET TECHNICALLY VERIFIED'], 8);
  assert.equal(sum.byCategory.PAID, 5);
  assert.equal(sum.byCategory.UNSUITABLE, 16);
  assert.equal(sum.byCategory['SHUTDOWN OR NO LONGER AVAILABLE'], 7);
});

/* --------------------------- HTTP agent endpoints ------------------------ */
test('HTTP agent endpoints: register, heartbeat, wrong-token, revocation (throwaway fleet server)', async () => {
  const dir = tmpDir();
  process.env.PROVIDER = 'fleet';
  process.env.DB_FILE = path.join(dir, 'hub.sqlite');
  process.env.FLEET_NODES_FILE = path.join(dir, 'fleet-nodes.json');
  process.env.FLEET_ENROLLMENT_TOKEN = ENROLL;
  const { server, hub } = await import('./server.mjs');
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const post = (route, body) => fetch(base + route, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  try {
    let res = await post('/fleet/agent/register', { enrollmentToken: 'wrong', node: { id: 'http-1', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23750' }, host: HOST });
    assert.equal(res.status, 403, 'wrong enrolment token → 403');
    assert.match((await res.json()).error, /Invalid fleet enrolment token/);

    res = await post('/fleet/agent/register', { enrollmentToken: ENROLL, node: { id: 'http-1', kind: 'redroid', dockerUrl: 'http://127.0.0.1:23750' }, host: HOST });
    assert.equal(res.status, 200);
    const reg = await res.json();
    assert.equal(reg.nodeId, 'http-1');
    assert.match(reg.nodeToken, /^[0-9a-f]{64}$/);
    assert.equal(reg.capacity.byProfile.standard, 2);
    assert.ok(!fs.readFileSync(process.env.FLEET_NODES_FILE, 'utf8').includes(reg.nodeToken), 'plaintext token is never persisted');

    res = await post('/fleet/agent/heartbeat', { nodeId: 'http-1', nodeToken: 'wrong', host: HOST });
    assert.equal(res.status, 403, 'wrong node token → 403');
    res = await post('/fleet/agent/heartbeat', { nodeId: 'http-1', nodeToken: reg.nodeToken, host: HOST });
    assert.equal(res.status, 200);
    assert.equal((await res.json()).ok, true);

    hub.p.provider.revokeNode('http-1');
    res = await post('/fleet/agent/heartbeat', { nodeId: 'http-1', nodeToken: reg.nodeToken, host: HOST });
    assert.equal(res.status, 403, 'a revoked node can no longer heartbeat');
  } finally {
    server.close();
    try { hub.close?.(); } catch { /* best effort */ }
    delete process.env.FLEET_ENROLLMENT_TOKEN;
  }
});

test('HTTP agent endpoints: 503 when the fleet provider is not active (child process, mock provider)', () => {
  const dir = tmpDir();
  // NB: the entry file must NOT be named *server.mjs — server.mjs
  // auto-listens when argv[1] ends with 'server.mjs'.
  const script = path.join(dir, 'mock-hub-entry.mjs');
  const hubDir = path.dirname(new URL(import.meta.url).pathname);
  fs.writeFileSync(script, `
process.env.PROVIDER='mock';
process.env.DB_FILE=${JSON.stringify(path.join(dir, 'hub.sqlite'))};
const {server}=await import(${JSON.stringify('file://' + path.join(hubDir, 'server.mjs'))});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base='http://127.0.0.1:'+server.address().port;
const res=await fetch(base+'/fleet/agent/register',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({enrollmentToken:'x',node:{id:'n1',kind:'redroid',dockerUrl:'http://127.0.0.1:2375'},host:{}})});
console.log('STATUS='+res.status);
console.log('BODY='+(await res.text()).slice(0,200));
server.close();process.exit(0);
`);
  const out = execFileSync(process.execPath, [script], { encoding: 'utf8', timeout: 60000 });
  assert.match(out, /STATUS=503/);
  assert.match(out, /fleet provider not active/);
});
