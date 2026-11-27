/**
 * FleetProvider — REAL provider that turns the hub into a multi-node Android
 * fleet: many independent execution nodes (Redroid hosts and remote ADB
 * endpoints the operator legitimately controls), one hub, one device
 * inventory. See FLEET.md for the architecture and PROVIDER.md for the
 * provider contract.
 *
 *   hub ──▶ FleetProvider ──▶ NodeRegistry (nodes + allocations, persisted)
 *                        ├──▶ RedroidProvider   (per 'redroid' node)
 *                        └──▶ RemoteAdbProvider (per 'remote-adb' node)
 *
 * Device ids are namespaced `fleet:<nodeId>:<backendDeviceId>` so routing
 * survives restarts even before the persisted allocation map is consulted;
 * the allocation map (same JSON store as the registry) is the source of
 * truth for capacity accounting and is cross-checked on every call.
 *
 * Honesty rules, same as every provider in this repo:
 *   - createDevice NEVER invents a device: with no node capacity it throws a
 *     capacity error naming the real totals; a device id is returned only
 *     after the owning node's backend confirmed creation. Since v3 it
 *     reserves the slot in the registry BEFORE creating (see
 *     fleet-nodes.mjs reservations), so concurrent creates cannot both
 *     claim a node's last slot; the hold converts to the allocation on
 *     success and is released on any failure.
 *   - healthCheck never throws; it aggregates per-node health + capacity.
 *   - Nodes can be registered/updated at runtime (registerNode) — the hub
 *     and MCP pick them up without a restart.
 *
 * STATUS: implemented 2026-11-27. Tested in fleet.test.mjs against fake
 * Docker/adb hosts running the REAL Redroid/ADB code paths. Not yet run
 * against live fleet nodes — none are registered yet.
 */
import crypto from 'node:crypto';
import { AndroidProvider, AndroidProviderFactory } from './provider.mjs';
import { RedroidProvider } from './redroid-provider.mjs';
import { RemoteAdbProvider } from './remote-adb-provider.mjs';
import { NodeRegistry } from './fleet-nodes.mjs';
import { estimateCapacity, CAPACITY_PROFILES } from './fleet-capacity.mjs';

/** The capacity profile a node's per-device RAM assumption maps to: the
 * richest profile whose per-device RAM fits inside the node's assumption
 * (nodes default to 3072 MB → 'standard'). Used to label reservations. */
function profileForNode(node) {
  const byRam = Object.entries(CAPACITY_PROFILES).sort((a, b) => a[1].ramMb - b[1].ramMb);
  let chosen = byRam[0][0];
  for (const [name, p] of byRam) if (node.perDeviceRamMb >= p.ramMb) chosen = name;
  return chosen;
}

const PREFIX = 'fleet:';

export function parseFleetDeviceId(id) {
  const s = String(id || '');
  if (!s.startsWith(PREFIX)) return null;
  const rest = s.slice(PREFIX.length);
  const sep = rest.indexOf(':');
  if (sep < 1) return null;
  return { nodeId: rest.slice(0, sep), backendId: rest.slice(sep + 1) };
}

export class FleetProvider extends AndroidProvider {
  name = 'fleet';
  simulated = false;
  persistent = true;
  label = 'REAL PROVIDER — FLEET (multi-node Redroid / remote ADB)';

  constructor(config = {}) {
    super();
    this.registry = config.registry || new NodeRegistry({
      file: config.nodesFile || './data/fleet-nodes.json',
      staleMs: config.staleMs || 0,
    });
    this.backendFactory = config.backendFactory || null; // tests inject fakes here
    this.backends = new Map(); // nodeId -> provider instance (lazy)
    // Staleness threshold for fleetStatus(): a node whose last heartbeat /
    // health record is older than this is 'stale' — distinct from 'down'
    // (a health check actually failed) and from 'available'. Reuses the
    // FLEET_NODE_STALE_MS configuration (fleetConfigFromEnv → config.staleMs,
    // which also drives the registry's allocation exclusion); when unset
    // (0) the status view falls back to 180000 ms (3 minutes ≈ 3 missed
    // 60-second agent heartbeats).
    const cfgStaleMs = Number(config.staleMs || 0);
    this.staleMs = cfgStaleMs > 0 ? cfgStaleMs : 180000;
    // Shared enrolment secret for the contributor-node agent protocol
    // (FLEET_ENROLLMENT_TOKEN). When unset, agent enrolment is REFUSED —
    // fail closed; operator registration via MCP is unaffected.
    this.enrollmentToken = config.enrollmentToken || null;
    // Optional JSON seed (FLEET_NODES): register nodes that are not already
    // persisted; the persisted registry always wins for existing ids.
    for (const seed of config.nodes || []) {
      if (seed && seed.id && !this.registry.get(seed.id)) this.registry.register(seed);
    }
  }

  /* ------------------------------ backends ------------------------------ */
  backendFor(node) {
    let b = this.backends.get(node.id);
    if (b) return b;
    if (this.backendFactory) { b = this.backendFactory(node); }
    else if (node.kind === 'redroid') {
      b = new RedroidProvider({
        dockerUrl: node.dockerUrl,
        allowHttpLoopback: true, // fleet nodes are reached via SSH-tunnel loopback or a private network
        ...(node.providerConfig || {}),
      });
    } else {
      b = new RemoteAdbProvider({
        endpoints: [node.adbEndpoint],
        ...(node.providerConfig || {}),
      });
    }
    this.backends.set(node.id, b);
    return b;
  }
  #dropBackend(nodeId) { this.backends.delete(nodeId); }

  /* --------------------------- node management -------------------------- */
  // Node records handed back to callers never carry the credential hash;
  // `agentEnrolled` says whether the node holds an agent credential.
  #publicNode(rec) {
    if (!rec) return rec;
    const { credentialHash, ...rest } = rec;
    return { ...rest, agentEnrolled: !!credentialHash };
  }
  registerNode(node) {
    const rec = this.registry.register(node);
    this.#dropBackend(rec.id); // config may have changed; rebuild lazily
    return this.#publicNode(rec);
  }
  updateNode(id, patch) {
    const rec = this.registry.update(id, patch);
    this.#dropBackend(rec.id);
    return this.#publicNode(rec);
  }
  removeNode(id) {
    const had = this.registry.remove(id);
    if (had) this.#dropBackend(id);
    return had;
  }
  revokeNode(id) {
    const rec = this.registry.revokeNode(id);
    return this.#publicNode(rec);
  }
  listNodes() {
    const cap = this.registry.capacity();
    const byId = new Map(cap.perNode.map(n => [n.id, n]));
    return this.registry.list().map(n => ({ ...this.#publicNode(n), capacity: byId.get(n.id) }));
  }

  /* --------------------- contributor agent protocol --------------------- */
  /**
   * Enrol a contributor node (node-agent.mjs → POST /fleet/agent/register).
   * Validates the shared enrolment token (timing-safe; REFUSED when the hub
   * has no FLEET_ENROLLMENT_TOKEN configured — fail closed), validates the
   * node fields exactly like registerNode, derives maxDevices from the host
   * report via the capacity estimator when the node declares none, and
   * issues the node's own credential: the plaintext token is returned ONCE
   * here; only its SHA-256 hash is stored.
   */
  agentRegister(enrollmentToken, nodeInfo, hostReport) {
    if (!this.enrollmentToken) throw new Error('Fleet agent enrolment is refused: FLEET_ENROLLMENT_TOKEN is not configured on this hub (fail closed). The hub owner must set it before any node can enrol.');
    // The presented token must be a string: String() coercion would invoke a
    // caller-supplied toString() on non-string values (type confusion).
    const given = typeof enrollmentToken === 'string' ? enrollmentToken : '';
    let match = false;
    try { match = given.length === this.enrollmentToken.length && crypto.timingSafeEqual(Buffer.from(given), Buffer.from(this.enrollmentToken)); } catch { match = false; }
    if (!match) throw new Error('Invalid fleet enrolment token');
    const node = { ...(nodeInfo || {}) };
    let estimate = null;
    if (hostReport && typeof hostReport === 'object') estimate = estimateCapacity(hostReport);
    if ((node.maxDevices === undefined || node.maxDevices === null || node.maxDevices === '') && estimate) {
      if (!estimate.compatible) throw new Error(`Fleet agent enrolment refused: the reported host is not Android-compatible (${estimate.reasons.join(' ')})`);
      node.maxDevices = estimate.recommended.devices;
    }
    const rec = this.registry.register(node); // validates kind/connection like registerNode
    this.#dropBackend(rec.id);
    if (hostReport) this.registry.recordAgentReport(rec.id, hostReport);
    const nodeToken = this.registry.issueCredential(rec.id);
    const stored = this.registry.get(rec.id);
    return { nodeId: rec.id, nodeToken, capacity: stored.reportedCapacity || estimate || this.registry.nodeCapacity(stored) };
  }
  /**
   * Authenticated agent heartbeat (node-agent.mjs → POST
   * /fleet/agent/heartbeat): the registry verifies the node token, records
   * the host report and recomputes the node's capacity from it.
   */
  agentHeartbeat(nodeId, token, report) {
    const rec = this.registry.recordHeartbeat(nodeId, token, report);
    return { ok: true, capacity: rec.reportedCapacity || this.registry.nodeCapacity(rec) };
  }
  fleetCapacity() {
    // Allocation-based accounting: a slot is "used" while a device allocation
    // exists on the node. (Whether each allocated device is currently booted
    // is per-device state — see getDeviceStatus / phones_list — not capacity.)
    const cap = this.registry.capacity();
    return { ...cap, allocatedDevices: cap.usedSlots };
  }

  /**
   * Fleet status + failure assessment (synchronous; reads recorded health
   * and heartbeats — it does not probe backends; healthCheck() does that).
   *
   * Per node: state 'available' (enabled, healthy, seen recently),
   * 'stale' (enabled and never failed a health check, but its last
   * heartbeat/health record is older than this.staleMs — it may have gone
   * away silently), 'down' (enabled but its last health check failed), or
   * 'disabled'. A node that has never been seen (no heartbeat yet) is NOT
   * stale — unknown is not stale.
   * Devices allocated on a DOWN or STALE node are reported as orphaned
   * with an honest recovery assessment: a Redroid device's data volume
   * lives on its node, so the device CANNOT be migrated or reassigned to
   * another node — it can only be recreated from scratch. The
   * recreatePlan names an available node with free capacity when one
   * exists; nothing here fakes a migration.
   */
  fleetStatus(now = Date.now()) {
    const cap = this.registry.capacity(now);
    const capById = new Map(cap.perNode.map(n => [n.id, n]));
    const devicesByNode = new Map();
    for (const [fleetId, a] of this.registry.allocations) {
      if (!devicesByNode.has(a.nodeId)) devicesByNode.set(a.nodeId, []);
      devicesByNode.get(a.nodeId).push(fleetId);
    }
    const nodes = this.registry.list().map(node => {
      const c = capById.get(node.id);
      const lastSeenMs = node.lastSeen ? Date.parse(node.lastSeen) : null;
      // "Down" is judged on the recorded health RESULT (health.ok ===
      // false), not on capacity.healthy — the registry folds staleness
      // into `healthy` when FLEET_NODE_STALE_MS is configured, which would
      // mislabel every stale node as down. A node that failed a health
      // check is down even if it is also old; staleness applies only to
      // nodes that never failed one.
      const downByHealth = !!(node.health && node.health.ok === false);
      const stale = !!node.enabled && !downByHealth && lastSeenMs !== null && (now - lastSeenMs) > this.staleMs;
      const state = !node.enabled ? 'disabled' : (downByHealth ? 'down' : (stale ? 'stale' : 'available'));
      return {
        id: node.id, label: node.label, kind: node.kind, state,
        engine: node.engine ?? null,
        enabled: node.enabled, healthy: c.healthy, stale,
        health: node.health, lastSeen: node.lastSeen,
        capacity: c, devices: devicesByNode.get(node.id) || [],
      };
    });
    const orphans = [];
    for (const node of nodes) {
      if (node.state !== 'down' && node.state !== 'stale') continue;
      for (const deviceId of node.devices) {
        const target = nodes.find(n => n.id !== node.id && n.state === 'available'
          && (n.capacity.freeSlots === null || n.capacity.freeSlots > 0));
        orphans.push({
          deviceId, nodeId: node.id, state: 'orphaned',
          canReassign: false,
          reason: node.state === 'stale'
            ? 'The node has stopped heartbeating and its devices cannot be reached or migrated: device data lives on the node itself (its local data volume), so a device can only be recreated from scratch on a healthy node, without its data.'
            : 'Device data lives on the failed node (its local data volume); the device cannot be migrated or reassigned to another node — it can only be recreated from scratch, without its data.',
          recreatePlan: target
            ? { possible: true, nodeId: target.id, note: `A new device can be created on healthy node ${target.id}; the orphaned device's data is not transferred.` }
            : { possible: false, nodeId: null, note: 'No healthy node with free capacity is currently available to recreate this device.' },
        });
      }
    }
    return { generatedAt: new Date(now).toISOString(), staleMs: this.staleMs, nodes, orphans, capacity: cap };
  }

  /* ------------------------------ routing ------------------------------- */
  #route(id) {
    const parsed = parseFleetDeviceId(id);
    if (!parsed) throw new Error('Android provider unavailable: device not found');
    const alloc = this.registry.allocationFor(id);
    const nodeId = alloc?.nodeId || parsed.nodeId;
    const backendId = alloc?.backendId || parsed.backendId;
    const node = this.registry.get(nodeId);
    if (!node) throw new Error('Android provider unavailable: device not found (its fleet node is no longer registered)');
    return { node, backend: this.backendFor(node), backendId };
  }

  capabilities() {
    return { screenshots: true, accounts: false, networks: true, swipe: true, readScreen: true,
      findUiElement: true, deviceInfo: true, asyncLifecycle: true, install: true, factoryReset: false, destroysDevice: true };
  }

  /* --------------------------- device lifecycle -------------------------- */
  async createDevice(opts = {}) {
    // Capacity profile for this device. A caller may request one
    // (opts.profile, validated against CAPACITY_PROFILES); the hub's
    // phone_create has no profile channel, so normally the profile is
    // derived from the chosen node's per-device RAM assumption
    // (profileForNode — the same derivation reservations have always
    // used). Either way, ONE effective profile is used for both the
    // reservation and the backend create, so the slot held is exactly
    // the slot consumed, and a Redroid backend bounds the container to
    // that profile (memory/CPU caps + display geometry).
    let requestedProfile = null;
    if (opts.profile !== undefined && opts.profile !== null && opts.profile !== '') {
      if (!CAPACITY_PROFILES[String(opts.profile)]) {
        throw new Error(`Unknown capacity profile "${String(opts.profile)}" (expected: ${Object.keys(CAPACITY_PROFILES).join(' | ')})`);
      }
      requestedProfile = String(opts.profile);
    }
    const candidates = this.registry.candidates();
    if (!candidates.length) {
      const cap = this.registry.capacity();
      throw new Error(`Fleet capacity reached — no new Android device created. ${cap.usedSlots}/${cap.totalSlots === null ? 'uncapped' : cap.totalSlots} fleet slot(s) used across ${cap.nodes} registered node(s), ${cap.healthyNodes} healthy. Register another node (fleet_register_node) or raise a node's maxDevices; this fleet cannot honestly run more right now.`);
    }
    const errors = [];
    for (const cand of candidates) {
      const node = this.registry.get(cand.id);
      const backend = this.backendFor(node);
      const profile = requestedProfile || profileForNode(node);
      // Reserve the slot BEFORE asking the backend to create anything: the
      // reservation counts against the node's free capacity immediately, so
      // a concurrent createDevice cannot also claim this node's last slot.
      // The reservation is converted into the allocation on success and
      // released on ANY failure (including the backend refusing).
      let reservation;
      try {
        reservation = this.registry.reserve(node.id, { deviceRef: opts.phoneId || null, profile });
      } catch (e) {
        errors.push(`${node.id}: ${e.message}`);
        continue;
      }
      try {
        const { deviceId: backendId } = await backend.createDevice({ ...opts, profile });
        const fleetId = `${PREFIX}${node.id}:${backendId}`;
        this.registry.recordAllocation(fleetId, node.id, backendId);
        this.registry.releaseReservation(reservation.id); // hold converted into the allocation above
        return { deviceId: fleetId };
      } catch (e) {
        this.registry.releaseReservation(reservation.id);
        // Fail over to the next candidate. Node health is NOT marked down
        // here: a failed create can be transient (image pull, boot timeout);
        // health is established by healthCheck(), which re-probes every node.
        errors.push(`${node.id}: ${e.message}`);
      }
    }
    throw new Error(`Fleet: every candidate node failed to create a device (${errors.join('; ').slice(0, 400)})`);
  }
  async startDevice(id) { const r = this.#route(id); return r.backend.startDevice(r.backendId); }
  async stopDevice(id) { const r = this.#route(id); return r.backend.stopDevice(r.backendId); }
  async restartDevice(id) { const r = this.#route(id); return r.backend.restartDevice(r.backendId); }
  async deleteDevice(id) {
    const r = this.#route(id);
    try { return await r.backend.deleteDevice(r.backendId); }
    finally { this.registry.releaseAllocation(id); }
  }
  async getDeviceStatus(id) { const r = this.#route(id); return r.backend.getDeviceStatus(r.backendId); }
  async getScreenshot(id) { const r = this.#route(id); return r.backend.getScreenshot(r.backendId); }
  async executeAction(id, action, ctx) { const r = this.#route(id); return r.backend.executeAction(r.backendId, action, ctx); }
  async listApplications(id) { const r = this.#route(id); return r.backend.listApplications(r.backendId); }
  async installApplication(id, app, sha) { const r = this.#route(id); return r.backend.installApplication(r.backendId, app, sha); }
  async uninstallApplication(id, app) { const r = this.#route(id); return r.backend.uninstallApplication(r.backendId, app); }
  async resetDevice(id) { const r = this.#route(id); return r.backend.resetDevice(r.backendId); }
  async readScreen(id) { const r = this.#route(id); if (!r.backend.readScreen) throw new Error('Screen reading is not supported by this provider'); return r.backend.readScreen(r.backendId); }
  async findUiElement(id, query) { const r = this.#route(id); if (!r.backend.findUiElement) throw new Error('UI element lookup is not supported by this provider'); return r.backend.findUiElement(r.backendId, query); }
  async getDeviceInfo(id) { const r = this.#route(id); const info = r.backend.getDeviceInfo ? await r.backend.getDeviceInfo(r.backendId) : {}; return { ...info, fleetNode: r.node.id }; }

  /* -------------------------------- health ------------------------------- */
  async healthCheck() {
    const nodes = this.registry.list();
    if (!nodes.length) return { ok: false, detail: 'Fleet: no nodes registered. Register a node with the fleet_register_node MCP tool (or FLEET_NODES) — the fleet has no Android capacity yet.' };
    const results = [];
    for (const node of nodes) {
      if (!node.enabled) { results.push({ id: node.id, ok: false, detail: 'disabled' }); continue; }
      let h;
      try { h = await this.backendFor(node).healthCheck(); } catch (e) { h = { ok: false, detail: e.message }; }
      this.registry.recordHealth(node.id, h);
      results.push({ id: node.id, ok: !!h.ok, detail: h.detail || '' });
    }
    const okCount = results.filter(r => r.ok).length;
    const cap = this.registry.capacity();
    const per = results.map(r => `${r.id}: ${r.ok ? 'ok' : 'NOT OK'}`).join('; ');
    return {
      ok: okCount > 0,
      detail: `Fleet: ${okCount}/${results.length} node(s) healthy (${per}); capacity ${cap.usedSlots}/${cap.totalSlots === null ? 'uncapped' : cap.totalSlots} slot(s) used`,
      nodes: results, capacity: cap,
    };
  }
}

/** Build provider configuration from the environment (used by server.mjs).
 * FLEET_NODES_FILE: path of the persisted registry JSON.
 * FLEET_NODES: optional JSON array of seed node records (registered on first
 * boot only; afterwards the persisted registry is authoritative).
 * FLEET_ENROLLMENT_TOKEN: shared secret contributor node agents present to
 * enrol (agentRegister); unset = agent enrolment refused (fail closed). */
export function fleetConfigFromEnv(env = process.env) {
  let nodes = [];
  if (env.FLEET_NODES) {
    try { const parsed = JSON.parse(env.FLEET_NODES); if (Array.isArray(parsed)) nodes = parsed; }
    catch (e) { throw new Error(`FLEET_NODES is not valid JSON: ${e.message}`); }
  }
  return {
    nodesFile: env.FLEET_NODES_FILE || './data/fleet-nodes.json',
    nodes,
    staleMs: Number(env.FLEET_NODE_STALE_MS || 0),
    // Shared enrolment secret for contributor node agents. Never hardcode
    // one; when unset, agent enrolment is refused (fail closed).
    enrollmentToken: env.FLEET_ENROLLMENT_TOKEN || null,
  };
}

AndroidProviderFactory.register('fleet', config => new FleetProvider(config || {}));
export { NodeRegistry };
