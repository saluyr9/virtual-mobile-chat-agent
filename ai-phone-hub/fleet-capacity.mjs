/**
 * Fleet capacity estimator — pure functions, no I/O.
 *
 * Given a host report (from the node agent's probe, or typed into the
 * fleet_estimate MCP tool), estimate how many Android devices the host can
 * HONESTLY run under each resource profile. The estimator never reports
 * devices a host cannot run:
 *
 *   - Android needs an engine: Redroid needs a privileged Docker host with
 *     binder (binderfs / binder_linux); the Android Emulator and Cuttlefish
 *     need /dev/kvm. No Docker → no container engine at all; neither binder
 *     nor KVM → no Android engine fits.
 *   - The host OS always keeps a reserve: the greater of 2048 MB or 20% of
 *     RAM is subtracted before any device is counted.
 *   - A profile's device count is the MINIMUM of the RAM, CPU and disk
 *     bounds — the scarcest resource decides.
 *
 * Profiles (per-device planning figures, aligned with the numbers used
 * across this project — see FLEET.md):
 *   light    1536 MB RAM, 1 vCPU,  6144 MB disk — background/messaging apps
 *   standard 3072 MB RAM, 2 vCPU, 10240 MB disk — general apps
 *   heavy    6144 MB RAM, 4 vCPU, 20480 MB disk — games / GPU-class apps
 */

export const CAPACITY_PROFILES = {
  light:    { ramMb: 1536, cpu: 1, diskMb: 6144,  description: 'Background / messaging-class apps' },
  standard: { ramMb: 3072, cpu: 2, diskMb: 10240, description: 'General apps' },
  heavy:    { ramMb: 6144, cpu: 4, diskMb: 20480, description: 'Games / GPU-class apps' },
};

export const HOST_RESERVE_MIN_MB = 2048;
export const HOST_RESERVE_FRACTION = 0.2;

const num = (v) => { const n = Number(v); return Number.isFinite(n) && n > 0 ? n : 0; };

/**
 * @param {object} host {totalRamMb, freeRamMb?, cpuCores, freeDiskMb, arch,
 *   binder:boolean, kvm:boolean, docker:boolean}
 * @param {string} [profileName] profile used for the recommendation
 *   (default 'standard').
 * @returns {{compatible:boolean, engine:string, reasons:string[],
 *   reserveMb:number, usableRamMb:number,
 *   byProfile:{light:number, standard:number, heavy:number},
 *   recommended:{profile:string, devices:number}}}
 */
export function estimateCapacity(host = {}, profileName) {
  const profile = profileName === undefined || profileName === null || profileName === '' ? 'standard' : String(profileName);
  if (!CAPACITY_PROFILES[profile]) throw new Error(`Unknown capacity profile "${profile}" (expected: ${Object.keys(CAPACITY_PROFILES).join(' | ')})`);
  const h = host && typeof host === 'object' ? host : {};
  const totalRamMb = num(h.totalRamMb);
  const freeRamMb = h.freeRamMb === undefined || h.freeRamMb === null ? null : num(h.freeRamMb);
  const cpuCores = num(h.cpuCores);
  const freeDiskMb = num(h.freeDiskMb);
  const binder = !!h.binder, kvm = !!h.kvm, docker = !!h.docker;

  const reasons = [];
  // Engine selection: Redroid (binder) first, emulator/Cuttlefish (KVM)
  // second, nothing otherwise.
  const engine = binder ? 'redroid' : (kvm ? 'emulator' : 'none');
  if (!docker) reasons.push('Docker is not available on this host — Redroid runs as a privileged Docker container, so no containerised Android engine can run.');
  if (!binder && !kvm) reasons.push('No Android engine fits: Redroid needs binder (binderfs/binder_linux) and the Android Emulator/Cuttlefish need /dev/kvm — this host has neither.');
  else if (binder) reasons.push('Redroid fits: binder is present (with Docker + privileged containers it runs Android without KVM).');
  else reasons.push('Emulator/Cuttlefish fits: /dev/kvm is present (binder is absent, so Redroid does not fit).');
  const compatible = docker && engine !== 'none';
  if (compatible) reasons.push(`Host is Android-compatible via ${engine}.`);
  if (!totalRamMb) reasons.push('Host reported no RAM (totalRamMb missing or zero) — capacity is 0 until real resources are reported.');

  const reserveMb = Math.max(HOST_RESERVE_MIN_MB, Math.ceil(totalRamMb * HOST_RESERVE_FRACTION));
  // Free RAM is a subset of total RAM by definition; clamp an inconsistent
  // report (free > total) so a buggy or dishonest report cannot inflate
  // the estimate beyond what the host physically has.
  const baseRamMb = freeRamMb !== null ? (totalRamMb > 0 ? Math.min(freeRamMb, totalRamMb) : freeRamMb) : totalRamMb;
  const usableRamMb = Math.max(0, baseRamMb - reserveMb);

  const byProfile = {};
  for (const [name, p] of Object.entries(CAPACITY_PROFILES)) {
    if (!compatible) { byProfile[name] = 0; continue; }
    const byRam = Math.floor(usableRamMb / p.ramMb);
    const byCpu = Math.floor(cpuCores / p.cpu);
    const byDisk = Math.floor(freeDiskMb / p.diskMb);
    byProfile[name] = Math.max(0, Math.min(byRam, byCpu, byDisk));
  }

  return {
    compatible,
    engine,
    reasons,
    reserveMb,
    usableRamMb,
    byProfile,
    recommended: { profile, devices: byProfile[profile] },
  };
}
