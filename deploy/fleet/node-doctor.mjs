#!/usr/bin/env node
/**
 * Fleet node doctor — run this on YOUR OWN machine BEFORE enrolment to
 * find out, honestly, whether it can host Android for a Virtual Mobile
 * fleet hub, and if not, exactly why not.
 *
 * Zero dependencies, Node 18+. The doctor is a read-only audit:
 *   - It contacts NO hub and enrols nothing.
 *   - It installs nothing and changes no system settings.
 *   - It only probes: OS, architecture, virtualisation/container status,
 *     RAM, disk, Docker (CLI + daemon), binder, /dev/kvm, and whether you
 *     have root or passwordless sudo (which setup-android-node.sh needs).
 *
 * It then feeds the same host report the node agent would send into the
 * hub's own capacity estimator (ai-phone-hub/fleet-capacity.mjs — imported
 * directly, so the doctor can never disagree with the hub) and prints a
 * verdict:
 *   READY (redroid)    binder + Docker: Redroid containers can run here
 *   READY (emulator)   /dev/kvm + Docker: emulator/Cuttlefish-class fits
 *   NOT READY          with the exact blockers listed
 *
 * Exit code: 0 when an engine is ready, 1 otherwise.
 * Usage: node node-doctor.mjs [--json]
 */
import fs from 'node:fs';
import os from 'node:os';
import { execFile } from 'node:child_process';
import { estimateCapacity, CAPACITY_PROFILES } from '../../ai-phone-hub/fleet-capacity.mjs';

const JSON_OUT = process.argv.includes('--json');
const run = (cmd, args, timeoutMs = 5000) => new Promise(resolve => {
  execFile(cmd, args, { timeout: timeoutMs }, (err, stdout, stderr) => {
    resolve({ ok: !err, code: err && typeof err.code === 'number' ? err.code : null, stdout: String(stdout || ''), stderr: String(stderr || ''), missing: !!(err && err.code === 'ENOENT') });
  });
});
const readText = p => { try { return fs.readFileSync(p, 'utf8'); } catch { return null; } };
const exists = p => { try { fs.accessSync(p); return true; } catch { return false; } };

/* --------------------------------- probes -------------------------------- */
function probeOs() {
  const rel = readText('/etc/os-release') || '';
  const name = (rel.match(/^PRETTY_NAME="?([^"\n]+)"?/m) || rel.match(/^NAME="?([^"\n]+)"?/m) || [])[1] || null;
  return { name: name || `${os.platform()} ${os.release()}`, platform: os.platform(), release: os.release() };
}

// systemd-detect-virt values that mean "this machine is itself a
// container" (vs a hypervisor VM such as kvm/qemu/vmware, whose guest
// kernel CAN load binder_linux).
const CONTAINER_VIRTS = new Set(['docker', 'lxc', 'lxc-libvirt', 'openvz', 'systemd-nspawn', 'podman', 'container-other', 'proot', 'wsl']);

function probeVirtualisation(detectVirt) {
  const cpuinfo = readText('/proc/cpuinfo') || '';
  const cpuVirtFlags = /\bvmx\b/.test(cpuinfo) ? 'vmx (Intel VT-x)' : (/\bsvm\b/.test(cpuinfo) ? 'svm (AMD-V)' : null);
  const cgroup = readText('/proc/1/cgroup') || '';
  const pid1Env = readText('/proc/1/environ') || '';
  let container = null;
  if (/openvz/i.test(cgroup) || exists('/proc/vz')) container = 'openvz';
  else if (/lxc/i.test(cgroup) || /container=lxc/.test(pid1Env)) container = 'lxc';
  else if (exists('/.dockerenv') || exists('/run/.containerenv') || /(docker|kubepods|containerd)/i.test(cgroup)) container = 'container (docker/oci)';
  else if (detectVirt && CONTAINER_VIRTS.has(detectVirt)) container = `container (${detectVirt})`;
  const hypervisor = detectVirt && detectVirt !== 'none' && !CONTAINER_VIRTS.has(detectVirt) ? detectVirt : null;
  return { systemdDetectVirt: detectVirt, cpuVirtFlags, container, hypervisor, isContainer: !!container };
}

async function probeDocker() {
  const server = await run('docker', ['version', '--format', '{{.Server.Version}}']);
  if (server.ok && server.stdout.trim()) return { cli: true, daemon: true, serverVersion: server.stdout.trim() };
  if (server.missing) return { cli: false, daemon: false, serverVersion: null };
  const cli = await run('docker', ['--version']);
  return { cli: cli.ok, daemon: false, serverVersion: null };
}

function probeBinder() {
  const filesystems = readText('/proc/filesystems') || '';
  return filesystems.includes('binder') || exists('/dev/binder') || exists('/dev/binderfs');
}
function probeKvm() {
  try { fs.accessSync('/dev/kvm', fs.constants.R_OK | fs.constants.W_OK); return true; } catch { return false; }
}
async function probePrivileges() {
  const uid = typeof process.getuid === 'function' ? process.getuid() : null;
  const isRoot = uid === 0;
  let passwordlessSudo = false;
  if (!isRoot) {
    const s = await run('sudo', ['-n', 'true'], 5000);
    passwordlessSudo = s.ok;
  }
  return { uid, isRoot, passwordlessSudo };
}
function probeDiskMb() {
  try {
    const s = fs.statfsSync(process.cwd());
    return Math.floor((s.bavail * s.bsize) / (1024 * 1024));
  } catch { return 0; }
}

/* ---------------------------------- main --------------------------------- */
async function main() {
  const osInfo = probeOs();
  const detectVirtRun = await run('systemd-detect-virt', [], 3000);
  const detectVirt = detectVirtRun.stdout.trim() || (detectVirtRun.code === 1 ? 'none' : null);
  const virt = probeVirtualisation(detectVirt);
  const docker = await probeDocker();
  const binder = probeBinder();
  const kvm = probeKvm();
  const priv = await probePrivileges();

  const host = {
    totalRamMb: Math.floor(os.totalmem() / (1024 * 1024)),
    freeRamMb: Math.floor(os.freemem() / (1024 * 1024)),
    cpuCores: (os.cpus() || []).length,
    freeDiskMb: probeDiskMb(),
    arch: os.arch(),
    binder, kvm, docker: docker.daemon,
  };
  const estimate = estimateCapacity(host);

  // Hard blockers the estimator cannot see: a guest inside LXC/OpenVZ
  // shares the host kernel and cannot load binder_linux itself, whatever
  // /proc/filesystems happens to list — a fleet node needs a real VM or
  // bare metal.
  const hardBlockers = [];
  if (virt.container === 'lxc' || virt.container === 'openvz') {
    hardBlockers.push(`This machine is itself an ${virt.container.toUpperCase()} container: the guest cannot load binder_linux, so Redroid cannot run here even if binder appears present. A fleet node needs a real VM (KVM) or bare metal.`);
  }

  const checks = [];
  const check = (name, status, detail) => checks.push({ name, status, detail });
  check('Operating system', 'PASS', `${osInfo.name} (${osInfo.platform} ${osInfo.release})`);
  check('CPU architecture', 'PASS', `${host.arch}, ${host.cpuCores} core(s)${virt.cpuVirtFlags ? `, hardware virtualisation flags: ${virt.cpuVirtFlags}` : ''}`);
  if (virt.isContainer) check('Virtualisation', virt.container === 'container (docker/oci)' ? 'UNKNOWN' : 'FAIL',
    `running inside ${virt.container}${virt.hypervisor ? ` (systemd-detect-virt: ${virt.hypervisor})` : ''} — a container guest cannot provide binder/KVM to Android containers`);
  else check('Virtualisation', 'PASS', virt.hypervisor ? `hypervisor: ${virt.hypervisor} (this machine is a VM; a KVM VM can still load binder_linux)` : 'no container detected (bare metal or a VM without systemd-detect-virt)');
  check('RAM', host.totalRamMb > 0 ? 'PASS' : 'UNKNOWN', `${host.totalRamMb} MB total, ${host.freeRamMb} MB free`);
  check('Disk (current directory filesystem)', host.freeDiskMb > 0 ? 'PASS' : 'UNKNOWN', `${host.freeDiskMb} MB free`);
  check('Docker', docker.daemon ? 'PASS' : 'FAIL', docker.daemon ? `daemon answering, server ${docker.serverVersion}` : (docker.cli ? 'docker CLI present but the daemon does not answer (not running, or no permission)' : 'docker is not installed'));
  check('Binder (binderfs / binder_linux)', binder ? 'PASS' : 'FAIL', binder ? 'binder is present in the kernel' : 'no binder in /proc/filesystems and no /dev/binder — Redroid cannot run (setup-android-node.sh can load binder_linux on a real VM/bare metal)');
  check('/dev/kvm', kvm ? 'PASS' : 'FAIL', kvm ? 'read/write access to /dev/kvm' : 'no usable /dev/kvm — the Android Emulator/Cuttlefish cannot run');
  check('Privileges', (priv.isRoot || priv.passwordlessSudo) ? 'PASS' : 'UNKNOWN', priv.isRoot ? 'running as root' : (priv.passwordlessSudo ? 'passwordless sudo available' : 'not root and no passwordless sudo — setup-android-node.sh will need your sudo password interactively'));

  const ready = estimate.compatible && hardBlockers.length === 0;
  const blockers = [...hardBlockers, ...(ready ? [] : estimate.reasons)];
  const verdict = ready ? `READY (${estimate.engine})` : 'NOT READY';

  const report = {
    ready, verdict, engine: estimate.engine,
    os: osInfo, virtualisation: virt, privileges: priv, docker,
    host, estimate, checks, blockers,
    capacityByProfile: Object.fromEntries(Object.entries(CAPACITY_PROFILES).map(([k, v]) => [k, { perDevice: v, devices: estimate.byProfile[k] }])),
  };

  if (JSON_OUT) {
    console.log(JSON.stringify(report, null, 1));
  } else {
    console.log(`Fleet node doctor — auditing this machine for Android fleet duty\n`);
    for (const c of checks) console.log(`  [${c.status.padEnd(7)}] ${c.name}: ${c.detail}`);
    console.log(`\nEstimated capacity (hub estimator, host reserve ${estimate.reserveMb} MB kept for the OS):`);
    for (const [name, p] of Object.entries(CAPACITY_PROFILES)) {
      console.log(`  ${name.padEnd(9)} ${estimate.byProfile[name]} device(s)  (per device: ${p.ramMb} MB RAM, ${p.cpu} vCPU, ${p.diskMb} MB disk)`);
    }
    console.log(`\nVerdict: ${verdict}`);
    if (!ready) {
      console.log('Blockers:');
      for (const b of blockers) console.log(`  - ${b}`);
      console.log('\nNothing was changed on this machine. If the blockers are fixable (install Docker, load binder_linux on a real VM), deploy/fleet/setup-android-node.sh performs the setup with your consent — see deploy/fleet/CONTRIBUTOR_GUIDE.md.');
    } else {
      console.log(`Supported engine: ${estimate.engine}. Next step: run deploy/fleet/setup-android-node.sh, then enrol with deploy/fleet/node-agent.mjs (see deploy/fleet/CONTRIBUTOR_GUIDE.md).`);
    }
  }
  process.exit(ready ? 0 : 1);
}

main().catch(e => {
  if (JSON_OUT) console.log(JSON.stringify({ ready: false, verdict: 'NOT READY', error: String(e.message || e) }, null, 1));
  else console.error(`node-doctor failed: ${e.message}`);
  process.exit(1);
});
