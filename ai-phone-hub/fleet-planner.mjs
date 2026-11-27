/**
 * Fleet capacity planner — pure functions, no I/O.
 *
 * Answers "how many nodes of what kind do I need for N devices?" with the
 * SAME estimator the node agent and fleet_estimate use (fleet-capacity.mjs),
 * so a plan can never promise more than the estimator would grant a real
 * host. Two entry points:
 *
 *   planFleet({targetDevices, profile, nodeTypes})
 *     Plans against a built-in table of REAL, researched node types (owned
 *     hardware, FOSSVPS, Oracle A1, Pi 5) — or a caller-supplied table.
 *
 *   planWithFleet(currentNodes, targetDevices, profile, additionalType)
 *     Plans against the fleet's ACTUAL registered nodes (their agent-reported
 *     capacity estimates or operator caps), then computes the shortfall and
 *     how many additional nodes of one chosen type would close it.
 *
 * Flags are carried through, never hidden: the Oracle A1 type is marked
 * cardRequired (its signup needs a payment card even though the tier is
 * free), and the FOSSVPS type is marked binderUnverified (its hosts are KVM
 * VMs where binder_linux should load, but nobody has run the 10-minute
 * binder check on one yet — see MACHINE_DISCOVERY_ROUND3.md).
 */
import { estimateCapacity, CAPACITY_PROFILES } from './fleet-capacity.mjs';

/**
 * Built-in node types. Specs are the host's TOTAL resources; the estimator
 * subtracts the host reserve itself. binder/docker are assumed true for the
 * owned/Oracle types (the operator prepares them with
 * deploy/fleet/setup-android-node.sh); fossvps assumes binder too but is
 * flagged unverified.
 */
export const NODE_TYPES = {
  'owned-32gb': {
    label: 'Owned 32 GB node (mini-PC / old desktop, 16 cores)',
    host: { totalRamMb: 32768, cpuCores: 16, freeDiskMb: 512000, arch: 'x86_64', binder: true, kvm: false, docker: true },
  },
  'owned-16gb': {
    label: 'Owned 16 GB node (8 cores)',
    host: { totalRamMb: 16384, cpuCores: 8, freeDiskMb: 256000, arch: 'x86_64', binder: true, kvm: false, docker: true },
  },
  'owned-8gb': {
    label: 'Owned 8 GB node (4 cores)',
    host: { totalRamMb: 8192, cpuCores: 4, freeDiskMb: 128000, arch: 'x86_64', binder: true, kvm: false, docker: true },
  },
  'fossvps-4gb': {
    label: 'FOSSVPS free VPS (2 vCPU / 4 GiB, KVM)',
    host: { totalRamMb: 4096, cpuCores: 2, freeDiskMb: 64000, arch: 'x86_64', binder: true, kvm: false, docker: true },
    binderUnverified: true,
  },
  'oracle-a1-12gb': {
    label: 'Oracle Always Free Ampere A1 (2 OCPU / 12 GB, ARM)',
    host: { totalRamMb: 12288, cpuCores: 2, freeDiskMb: 100000, arch: 'arm64', binder: true, kvm: false, docker: true },
    cardRequired: true,
  },
  'pi5-16gb': {
    label: 'Raspberry Pi 5, 16 GB (4 cores, ARM)',
    host: { totalRamMb: 16384, cpuCores: 4, freeDiskMb: 128000, arch: 'arm64', binder: true, kvm: false, docker: true },
  },
};

function resolveNodeTypes(nodeTypes) {
  if (nodeTypes === undefined || nodeTypes === null) return NODE_TYPES;
  if (Array.isArray(nodeTypes)) {
    const out = {};
    for (const key of nodeTypes) {
      if (!NODE_TYPES[key]) throw new Error(`Unknown node type "${String(key)}" (expected one of: ${Object.keys(NODE_TYPES).join(' | ')})`);
      out[key] = NODE_TYPES[key];
    }
    return out;
  }
  if (typeof nodeTypes === 'object') {
    // Caller-supplied table: {typeName: {host:{...}, label?, cardRequired?, binderUnverified?}}
    const out = {};
    for (const [key, t] of Object.entries(nodeTypes)) {
      if (!t || typeof t !== 'object' || !t.host) throw new Error(`Node type "${key}" must provide a host spec`);
      out[key] = t;
    }
    return out;
  }
  throw new Error('nodeTypes must be an array of built-in type names or an object table');
}

function checkProfile(profile) {
  const p = profile === undefined || profile === null || profile === '' ? 'standard' : String(profile);
  if (!CAPACITY_PROFILES[p]) throw new Error(`Unknown capacity profile "${p}" (expected: ${Object.keys(CAPACITY_PROFILES).join(' | ')})`);
  return p;
}

function checkTarget(targetDevices) {
  const t = Number(targetDevices);
  if (!Number.isInteger(t) || t <= 0) throw new Error('targetDevices must be a positive integer');
  return t;
}

/** Devices one node of this type honestly runs under the profile. */
export function devicesPerNode(type, profile = 'standard') {
  const t = typeof type === 'string' ? NODE_TYPES[type] : type;
  if (!t || !t.host) throw new Error(`Unknown node type "${String(type)}" (expected one of: ${Object.keys(NODE_TYPES).join(' | ')})`);
  return estimateCapacity(t.host, checkProfile(profile)).byProfile[checkProfile(profile)];
}

/**
 * Plan a fleet of `targetDevices` under one resource profile, per node type.
 * @returns {{targetDevices, profile, perNodeType: Array<{type, label,
 *   devicesPerNode, nodesNeeded, totals:{ramMb, cpu, diskMb}, arch,
 *   cardRequired, binderUnverified, note}>}}
 * nodesNeeded is null when a node type cannot run even one device under the
 * profile — the plan says so instead of inventing a count.
 */
export function planFleet({ targetDevices, profile = 'standard', nodeTypes } = {}) {
  const target = checkTarget(targetDevices);
  const prof = checkProfile(profile);
  const table = resolveNodeTypes(nodeTypes);
  const perNodeType = [];
  for (const [type, t] of Object.entries(table)) {
    const est = estimateCapacity(t.host, prof);
    const perNode = est.byProfile[prof];
    const nodesNeeded = perNode > 0 ? Math.ceil(target / perNode) : null;
    perNodeType.push({
      type,
      label: t.label || type,
      devicesPerNode: perNode,
      nodesNeeded,
      totals: nodesNeeded === null ? null : {
        ramMb: nodesNeeded * Number(t.host.totalRamMb || 0),
        cpu: nodesNeeded * Number(t.host.cpuCores || 0),
        diskMb: nodesNeeded * Number(t.host.freeDiskMb || 0),
      },
      arch: t.host.arch || null,
      cardRequired: !!t.cardRequired,
      binderUnverified: !!t.binderUnverified,
      note: perNode > 0 ? null : `A ${type} node cannot run a single ${prof} device (${est.reasons.join(' ')})`,
    });
  }
  return { targetDevices: target, profile: prof, perNodeType };
}

/** One registered node's honest capacity under the profile, with its basis. */
function nodePlanCapacity(node, prof) {
  const reported = node.reportedCapacity;
  if (reported && reported.byProfile && Number.isFinite(reported.byProfile[prof])) {
    return { devices: reported.byProfile[prof], basis: 'agent-reported capacity estimate' };
  }
  if (node.maxDevices !== null && node.maxDevices !== undefined && node.maxDevices !== '') {
    return { devices: Number(node.maxDevices), basis: 'operator cap (maxDevices)' };
  }
  if (node.reportedHost && typeof node.reportedHost === 'object') {
    try {
      return { devices: estimateCapacity(node.reportedHost, prof).byProfile[prof], basis: 'estimated from the node\'s reported host' };
    } catch { /* fall through to unknown */ }
  }
  return { devices: 0, basis: 'unknown — the node has reported no resources and has no operator cap' };
}

/**
 * Plan against the fleet's actual registered nodes.
 * @param {Array} currentNodes registry node records (list() shape)
 * @param {number} targetDevices
 * @param {string} [profile]
 * @param {string} [additionalType] built-in node type used to close the gap
 * @returns {{targetDevices, profile, currentCapacity, perNode: Array<{id,
 *   devices, basis}>, shortfall, additionalType, additionalLabel,
 *   devicesPerAdditionalNode, additionalNodesNeeded,
 *   additionalFlags:{cardRequired, binderUnverified}}}
 */
export function planWithFleet(currentNodes, targetDevices, profile = 'standard', additionalType = 'owned-32gb') {
  const target = checkTarget(targetDevices);
  const prof = checkProfile(profile);
  const addType = NODE_TYPES[additionalType];
  if (!addType) throw new Error(`Unknown node type "${String(additionalType)}" (expected one of: ${Object.keys(NODE_TYPES).join(' | ')})`);
  const perNode = (Array.isArray(currentNodes) ? currentNodes : []).map(n => {
    const c = nodePlanCapacity(n, prof);
    return { id: n.id, devices: c.devices, basis: c.basis };
  });
  const currentCapacity = perNode.reduce((s, n) => s + n.devices, 0);
  const shortfall = Math.max(0, target - currentCapacity);
  const perAdditional = devicesPerNode(additionalType, prof);
  return {
    targetDevices: target,
    profile: prof,
    currentCapacity,
    perNode,
    shortfall,
    additionalType,
    additionalLabel: addType.label,
    devicesPerAdditionalNode: perAdditional,
    additionalNodesNeeded: shortfall === 0 ? 0 : (perAdditional > 0 ? Math.ceil(shortfall / perAdditional) : null),
    additionalFlags: { cardRequired: !!addType.cardRequired, binderUnverified: !!addType.binderUnverified },
  };
}
