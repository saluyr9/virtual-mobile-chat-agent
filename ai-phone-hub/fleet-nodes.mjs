/**
 * NodeRegistry — the persistent inventory of Android execution nodes for the
 * fleet provider (fleet-provider.mjs).
 *
 * A "node" is any host the operator legitimately controls that can run real
 * Android for the hub:
 *   - kind 'redroid'    → a Linux host running Redroid containers, reached via
 *                         its Docker API (dockerUrl). In production that URL is
 *                         a loopback address at the end of an SSH tunnel —
 *                         Docker 2375 must never be exposed publicly.
 *   - kind 'remote-adb' → a device/endpoint reachable with `adb connect`
 *                         (adbEndpoint, host:port) — e.g. a cloud phone's ADB
 *                         tunnel, a device-lab bridge, or a phone on the LAN.
 *
 * The registry owns four things:
 *   1. Node records (connection config, optional slot cap, per-device resource
 *      assumptions, enabled flag, last health/heartbeat).
 *   2. The device→node allocation map, so capacity accounting always reflects
 *      LIVE allocations and the fleet provider can route every operation.
 *   3. Allocation choice: the enabled, healthy node with the most free slots
 *      (deterministic tie-break on node id, so behaviour is reproducible).
 *   4. Reservations: short-lived capacity holds placed BEFORE a device is
 *      created on a backend, so two concurrent creates cannot both claim a
 *      node's last slot. A reservation counts against free capacity exactly
 *      like an allocation until it is converted (device created), released
 *      (creation failed), or expired (default TTL 10 minutes, swept lazily
 *      on every capacity computation and on reserve).
 *
 * Persistence: one JSON file (default ./data/fleet-nodes.json), written
 * atomically (temp file + rename) on every mutation. Records are plain data
 * in Maps — the inventory scales to thousands of nodes/devices without any
 * hardcoded fleet-size limit; caps come only from each node's own resources
 * (maxDevices) and the hub-wide MAX_DEVICES inventory setting.
 *
 * Health semantics: a node with NO recorded health yet is eligible (unknown ≠
 * down — it has simply never been probed). A node whose last recorded health
 * check failed is excluded from allocation until a later heartbeat succeeds.
 * A node whose heartbeat is older than `staleMs` (when configured) is also
 * excluded: it may have gone away silently.
 */
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { estimateCapacity, CAPACITY_PROFILES } from './fleet-capacity.mjs';

/** Default lifetime of a capacity reservation (see reserve()). */
export const DEFAULT_RESERVATION_TTL_MS = 10 * 60 * 1000;

export const NODE_KINDS = ['redroid', 'remote-adb'];
const NODE_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ENDPOINT = /^[A-Za-z0-9._-]+:\d{1,5}$/;

export const DEFAULT_PER_DEVICE_RAM_MB = 3072;
export const DEFAULT_PER_DEVICE_DISK_MB = 10240;

function cleanNode(input, existing = null) {
  if (!input || typeof input !== 'object') throw new Error('Fleet node must be an object');
  const n = { ...(existing || {}), ...input };
  const id = String(n.id || '').trim();
  if (!NODE_ID.test(id)) throw new Error(`Invalid fleet node id "${String(n.id).slice(0, 64)}" (letters, digits, dot, dash, underscore; max 64 chars; no colon — it is used inside device ids)`);
  const kind = String(n.kind || '');
  if (!NODE_KINDS.includes(kind)) throw new Error(`Invalid fleet node kind "${kind}" for node ${id} (expected: ${NODE_KINDS.join(' | ')})`);
  const out = {
    id, kind,
    label: String(n.label || id).slice(0, 120),
    enabled: n.enabled !== false,
    maxDevices: (n.maxDevices === null || n.maxDevices === undefined || n.maxDevices === '') ? null : Number(n.maxDevices),
    perDeviceRamMb: Number(n.perDeviceRamMb || DEFAULT_PER_DEVICE_RAM_MB),
    perDeviceDiskMb: Number(n.perDeviceDiskMb || DEFAULT_PER_DEVICE_DISK_MB),
  };
  if (out.maxDevices !== null && (!Number.isInteger(out.maxDevices) || out.maxDevices < 0)) throw new Error(`maxDevices for node ${id} must be a non-negative integer or null (uncapped)`);
  if (!(out.perDeviceRamMb > 0) || !(out.perDeviceDiskMb > 0)) throw new Error(`per-device resource assumptions for node ${id} must be positive numbers`);
  if (kind === 'redroid') {
    const dockerUrl = String(n.dockerUrl || '').replace(/\/+$/, '');
    if (!dockerUrl) throw new Error(`Fleet node ${id} (redroid) requires dockerUrl (the node's Docker API, normally an SSH-tunnel loopback URL such as http://127.0.0.1:23750)`);
    try { new URL(dockerUrl); } catch { throw new Error(`Fleet node ${id}: dockerUrl is not a valid URL`); }
    out.dockerUrl = dockerUrl;
    delete out.adbEndpoint;
  } else {
    const adbEndpoint = String(n.adbEndpoint || '').trim();
    if (!ENDPOINT.test(adbEndpoint) || +adbEndpoint.split(':').pop() < 1 || +adbEndpoint.split(':').pop() > 65535) throw new Error(`Fleet node ${id} (remote-adb) requires adbEndpoint as host:port`);
    out.adbEndpoint = adbEndpoint;
    delete out.dockerUrl;
  }
  // Optional pass-through provider configuration (e.g. adbPath/image for
  // redroid, bin/apkDir for remote-adb). Kept verbatim; providers validate it.
  if (n.providerConfig && typeof n.providerConfig === 'object' && !Array.isArray(n.providerConfig)) out.providerConfig = n.providerConfig;
  else if (existing?.providerConfig) out.providerConfig = existing.providerConfig;
  out.createdAt = existing?.createdAt || n.createdAt || new Date().toISOString();
  out.updatedAt = new Date().toISOString();
  out.lastSeen = existing?.lastSeen ?? n.lastSeen ?? null;
  out.health = existing?.health ?? n.health ?? null;
  // Agent credentials + reports (contributor-node protocol): only the
  // SHA-256 HASH of a node's token is ever stored — the plaintext is issued
  // once at enrolment and never persisted. Reported host/capacity come from
  // authenticated heartbeats (recordHeartbeat) or enrolment.
  const hash = n.credentialHash ?? existing?.credentialHash ?? null;
  if (typeof hash === 'string' && /^[0-9a-f]{64}$/.test(hash)) out.credentialHash = hash;
  const rh = n.reportedHost ?? existing?.reportedHost ?? null;
  if (rh && typeof rh === 'object' && !Array.isArray(rh)) out.reportedHost = rh;
  const rc = n.reportedCapacity ?? existing?.reportedCapacity ?? null;
  if (rc && typeof rc === 'object' && !Array.isArray(rc)) out.reportedCapacity = rc;
  // Engine classification (fleet v4): which Android engine fits this host —
  // 'redroid' (binder), 'emulator' (/dev/kvm), or 'none'. It is derived
  // ONLY from an agent host report (recordAgentReport copies
  // estimateCapacity's engine result onto the record). An operator-
  // registered node that has never reported gets null — unknown, never
  // guessed from the node kind.
  out.engine = ['redroid', 'emulator', 'none'].includes(n.engine) ? n.engine : null;
  return out;
}

/** SHA-256 hex of a node token (the only form ever stored). */
export function hashNodeToken(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function sanitizeHostReport(report) {
  if (!report || typeof report !== 'object' || Array.isArray(report)) return null;
  const out = {};
  for (const k of ['totalRamMb', 'freeRamMb', 'cpuCores', 'freeDiskMb']) {
    const v = Number(report[k]);
    if (Number.isFinite(v) && v >= 0) out[k] = v;
  }
  if (report.arch !== undefined) out.arch = String(report.arch).slice(0, 32);
  for (const k of ['binder', 'kvm', 'docker']) if (report[k] !== undefined) out[k] = !!report[k];
  return out;
}

export class NodeRegistry {
  constructor({ file = './data/fleet-nodes.json', staleMs = 0 } = {}) {
    this.file = file;
    this.staleMs = Number(staleMs || 0);
    this.nodes = new Map();        // id -> node record
    this.allocations = new Map();  // fleetDeviceId -> {nodeId, backendId, createdAt}
    this.reservations = new Map(); // reservationId -> {id, nodeId, deviceRef, profile, createdAt, expiresAt}
    this.load();
  }

  /* ---------------------------- persistence ---------------------------- */
  load() {
    let raw = null;
    try { raw = fs.readFileSync(this.file, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') throw e; }
    this.nodes.clear(); this.allocations.clear(); this.reservations.clear();
    if (!raw) return this;
    const data = JSON.parse(raw);
    for (const n of data.nodes || []) { const c = cleanNode(n); this.nodes.set(c.id, c); }
    for (const [deviceId, a] of Object.entries(data.allocations || {})) {
      if (a && typeof a === 'object' && a.nodeId && a.backendId) this.allocations.set(deviceId, { nodeId: a.nodeId, backendId: a.backendId, createdAt: a.createdAt || null });
    }
    // Reservations were added in fleet v3; stores written before that have
    // no `reservations` key and load fine with an empty set.
    for (const r of data.reservations || []) {
      if (r && typeof r === 'object' && r.id && r.nodeId && r.expiresAt) {
        this.reservations.set(String(r.id), {
          id: String(r.id), nodeId: String(r.nodeId),
          deviceRef: r.deviceRef ? String(r.deviceRef) : null,
          profile: r.profile ? String(r.profile) : null,
          createdAt: r.createdAt || null, expiresAt: String(r.expiresAt),
        });
      }
    }
    return this;
  }

  save() {
    const data = {
      version: 1,
      nodes: [...this.nodes.values()],
      allocations: Object.fromEntries(this.allocations),
      reservations: [...this.reservations.values()],
      savedAt: new Date().toISOString(),
    };
    fs.mkdirSync(path.dirname(path.resolve(this.file)), { recursive: true });
    const tmp = `${this.file}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 1), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    return this;
  }

  /* ------------------------------ nodes -------------------------------- */
  register(node) {
    const existing = this.nodes.get(String(node?.id || ''));
    const rec = cleanNode(node, existing || null);
    this.nodes.set(rec.id, rec);
    this.save();
    return { ...rec };
  }
  update(id, patch) {
    const existing = this.nodes.get(String(id));
    if (!existing) throw new Error(`Fleet node not found: ${id}`);
    return this.register({ ...patch, id: existing.id });
  }
  remove(id) {
    const used = this.usedSlots(id);
    if (used > 0) throw new Error(`Fleet node ${id} still has ${used} allocated device(s); delete those devices before removing the node`);
    const had = this.nodes.delete(String(id));
    if (had) this.save();
    return had;
  }
  get(id) { const n = this.nodes.get(String(id)); return n ? { ...n } : null; }
  list() { return [...this.nodes.values()].map(n => ({ ...n })); }

  /* --------------------------- health/heartbeat ------------------------- */
  recordHealth(id, { ok, detail } = {}) {
    const n = this.nodes.get(String(id));
    if (!n) throw new Error(`Fleet node not found: ${id}`);
    n.lastSeen = new Date().toISOString();
    n.health = { ok: !!ok, detail: detail ? String(detail).slice(0, 300) : null, at: n.lastSeen };
    this.save();
    return { ...n };
  }
  /* ----------------- agent credentials / heartbeat --------------------- */
  /**
   * Issue a fresh agent credential for a node: generates a random token,
   * stores ONLY its SHA-256 hash on the record, and returns the plaintext
   * ONCE — the caller must hand it to the node's agent immediately; it
   * cannot be recovered later (re-issue by registering again).
   */
  issueCredential(id) {
    const n = this.nodes.get(String(id));
    if (!n) throw new Error(`Fleet node not found: ${id}`);
    const token = crypto.randomBytes(32).toString('hex');
    n.credentialHash = hashNodeToken(token);
    this.save();
    return token;
  }
  /** Timing-safe check of a presented agent token against the stored hash. */
  verifyCredential(id, token) {
    const n = this.nodes.get(String(id));
    if (!n || !n.credentialHash || typeof token !== 'string' || !token) return false;
    const presented = Buffer.from(hashNodeToken(token), 'hex');
    const stored = Buffer.from(n.credentialHash, 'hex');
    if (presented.length !== stored.length) return false;
    return crypto.timingSafeEqual(presented, stored);
  }
  /**
   * Store an agent host report (resources + computed capacity) and mark the
   * node seen/healthy. Internal: callers must authenticate first (agent
   * enrolment or a verified heartbeat).
   */
  recordAgentReport(id, report) {
    const n = this.nodes.get(String(id));
    if (!n) throw new Error(`Fleet node not found: ${id}`);
    const host = sanitizeHostReport(report);
    n.lastSeen = new Date().toISOString();
    n.health = { ok: true, detail: 'agent heartbeat', at: n.lastSeen };
    if (host) {
      n.reportedHost = host;
      try {
        n.reportedCapacity = estimateCapacity(host);
        // Classify the node's Android engine from the same estimate the
        // capacity came from, so the two can never disagree.
        n.engine = n.reportedCapacity.engine;
      } catch { /* a malformed report never breaks the heartbeat */ }
    }
    this.save();
    return { ...n };
  }
  /**
   * Authenticated agent heartbeat: verifies the node's token against the
   * stored hash (timing-safe), then records the host report. A revoked node
   * (credential cleared) can no longer heartbeat.
   */
  recordHeartbeat(id, token, report) {
    const n = this.nodes.get(String(id));
    if (!n) throw new Error(`Fleet node not found: ${id}`);
    if (!n.credentialHash) throw new Error(`Fleet node ${id} has no agent credential (not enrolled, or revoked) — heartbeat refused`);
    if (!this.verifyCredential(id, token)) throw new Error(`Invalid node token for fleet node ${id}`);
    return this.recordAgentReport(id, report);
  }
  /**
   * Revoke a node: clear its agent credential and disable it. Existing
   * device allocations stay in place (their devices keep routing); new
   * allocations skip a disabled node, and heartbeats are refused.
   */
  revokeNode(id) {
    const n = this.nodes.get(String(id));
    if (!n) throw new Error(`Fleet node not found: ${id}`);
    delete n.credentialHash;
    n.enabled = false;
    n.health = { ok: false, detail: 'revoked by hub owner', at: new Date().toISOString() };
    this.save();
    return { ...n };
  }

  isHealthy(node, now = Date.now()) {
    if (!node.enabled) return false;
    if (node.health && node.health.ok === false) return false;
    if (this.staleMs > 0 && node.lastSeen && now - Date.parse(node.lastSeen) > this.staleMs) return false;
    return true;
  }

  /* ----------------------------- allocations ---------------------------- */
  recordAllocation(fleetDeviceId, nodeId, backendId) {
    if (!this.nodes.has(nodeId)) throw new Error(`Fleet node not found: ${nodeId}`);
    this.allocations.set(String(fleetDeviceId), { nodeId, backendId: String(backendId), createdAt: new Date().toISOString() });
    this.save();
  }
  releaseAllocation(fleetDeviceId) {
    const had = this.allocations.delete(String(fleetDeviceId));
    if (had) this.save();
    return had;
  }
  allocationFor(fleetDeviceId) { return this.allocations.get(String(fleetDeviceId)) || null; }
  usedSlots(nodeId) {
    let c = 0;
    for (const a of this.allocations.values()) if (a.nodeId === nodeId) c++;
    return c;
  }

  /* ---------------------------- reservations ---------------------------- */
  /**
   * Hold one slot of a node's capacity for a device that is about to be
   * created. The hold counts against free capacity exactly like an
   * allocation, so a second create racing for the same last slot is
   * refused. Throws when the node does not exist, or when a capped node has
   * no free slot left to hold (allocations + live reservations >= cap).
   *
   * @param {string} nodeId
   * @param {object} [opts] {deviceRef, profile, expiresAt, ttlMs}
   *   deviceRef — opaque caller reference (e.g. the hub phone id being
   *   provisioned); profile — a CAPACITY_PROFILES name the slot is held
   *   under; expiresAt — Date/ISO/ms override; ttlMs — lifetime override
   *   (default DEFAULT_RESERVATION_TTL_MS, 10 minutes).
   * @returns {{id, nodeId, deviceRef, profile, createdAt, expiresAt}}
   */
  reserve(nodeId, { deviceRef = null, profile = null, expiresAt = null, ttlMs = null } = {}) {
    const node = this.nodes.get(String(nodeId));
    if (!node) throw new Error(`Fleet node not found: ${nodeId}`);
    if (profile !== null && profile !== undefined && !CAPACITY_PROFILES[String(profile)]) {
      throw new Error(`Unknown capacity profile "${String(profile)}" for reservation on node ${node.id} (expected: ${Object.keys(CAPACITY_PROFILES).join(' | ')})`);
    }
    this.expireReservations();
    if (node.maxDevices !== null) {
      const held = this.usedSlots(node.id) + this.reservedSlots(node.id);
      if (held >= node.maxDevices) throw new Error(`Fleet node ${node.id} has no free slot to reserve (${held}/${node.maxDevices} used or reserved)`);
    }
    let exp;
    if (expiresAt !== null && expiresAt !== undefined) {
      exp = expiresAt instanceof Date ? expiresAt.getTime() : (typeof expiresAt === 'number' ? expiresAt : Date.parse(expiresAt));
      if (!Number.isFinite(exp)) throw new Error('Reservation expiresAt is not a valid time');
    } else {
      const ttl = ttlMs === null || ttlMs === undefined ? DEFAULT_RESERVATION_TTL_MS : Number(ttlMs);
      if (!Number.isFinite(ttl) || ttl <= 0) throw new Error('Reservation ttlMs must be a positive number of milliseconds');
      exp = Date.now() + ttl;
    }
    const rec = {
      id: `rsv-${crypto.randomBytes(8).toString('hex')}`,
      nodeId: node.id,
      deviceRef: deviceRef ? String(deviceRef).slice(0, 120) : null,
      profile: profile ? String(profile) : null,
      createdAt: new Date().toISOString(),
      expiresAt: new Date(exp).toISOString(),
    };
    this.reservations.set(rec.id, rec);
    this.save();
    return { ...rec };
  }
  /** Release a reservation (creation finished or failed). Returns true if one existed. */
  releaseReservation(reservationId) {
    const had = this.reservations.delete(String(reservationId));
    if (had) this.save();
    return had;
  }
  /** Drop every expired reservation. Returns how many were dropped. */
  expireReservations(now = Date.now()) {
    let dropped = 0;
    for (const [id, r] of this.reservations) {
      if (Date.parse(r.expiresAt) <= now) { this.reservations.delete(id); dropped++; }
    }
    if (dropped) this.save();
    return dropped;
  }
  /** Live (unexpired) reservations, optionally for one node. */
  listReservations(nodeId = null, now = Date.now()) {
    const out = [];
    for (const r of this.reservations.values()) {
      if (Date.parse(r.expiresAt) <= now) continue;
      if (nodeId !== null && nodeId !== undefined && r.nodeId !== String(nodeId)) continue;
      out.push({ ...r });
    }
    return out;
  }
  /** Live reservations held against a node (expired ones never count). */
  reservedSlots(nodeId, now = Date.now()) {
    let c = 0;
    for (const r of this.reservations.values()) {
      if (r.nodeId === nodeId && Date.parse(r.expiresAt) > now) c++;
    }
    return c;
  }

  /* ------------------------------ capacity ------------------------------ */
  nodeCapacity(node, now = Date.now()) {
    const used = this.usedSlots(node.id);
    const reserved = this.reservedSlots(node.id, now);
    const total = node.maxDevices; // null = no operator cap on this node
    return {
      id: node.id, label: node.label, kind: node.kind, enabled: node.enabled,
      engine: node.engine ?? null,
      healthy: this.isHealthy(node, now),
      health: node.health, lastSeen: node.lastSeen,
      totalSlots: total,
      usedSlots: used,
      reservedSlots: reserved,
      freeSlots: total === null ? null : Math.max(0, total - used - reserved),
      perDeviceRamMb: node.perDeviceRamMb, perDeviceDiskMb: node.perDeviceDiskMb,
      reportedCapacity: node.reportedCapacity ?? null,
    };
  }
  capacity(now = Date.now()) {
    this.expireReservations(now); // lazy sweep: expired holds never count below
    const perNode = this.list().map(n => this.nodeCapacity(n, now));
    const used = perNode.reduce((s, n) => s + n.usedSlots, 0);
    const reserved = perNode.reduce((s, n) => s + n.reservedSlots, 0);
    const capped = perNode.filter(n => n.totalSlots !== null);
    const total = capped.length === perNode.length ? capped.reduce((s, n) => s + n.totalSlots, 0) : null;
    return {
      nodes: perNode.length,
      enabledNodes: perNode.filter(n => n.enabled).length,
      healthyNodes: perNode.filter(n => n.healthy).length,
      totalSlots: total,           // null when any node is uncapped
      usedSlots: used,
      reservedSlots: reserved,
      freeSlots: total === null ? null : Math.max(0, total - used - reserved),
      perNode,
    };
  }

  /**
   * Allocation choice: enabled + healthy nodes with at least one free slot,
   * most free slots first (an uncapped node counts as infinite free slots),
   * ties broken by node id so the choice is deterministic.
   * Returns the ordered candidate list (possibly empty).
   */
  candidates(now = Date.now()) {
    const free = n => (n.totalSlots === null ? Infinity : n.freeSlots);
    return this.capacity(now).perNode
      .filter(n => n.healthy && (n.totalSlots === null || n.freeSlots > 0))
      .sort((a, b) => (free(b) - free(a)) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  }
  chooseNode(now = Date.now()) {
    const c = this.candidates(now);
    return c.length ? this.get(c[0].id) : null;
  }
}
