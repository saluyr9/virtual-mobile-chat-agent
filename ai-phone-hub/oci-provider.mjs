/**
 * AI Phone Hub ↔ Oracle Cloud Infrastructure (OCI) provider — REAL remote provider.
 *
 * Runs real Android (Redroid containers) on ONE Oracle Cloud compute instance the
 * user owns (Always Free Ampere A1 is the target: VM.Standard.A1.Flex, Ubuntu
 * 24.04 ARM64) and drives it from this hub without exposing anything publicly:
 *
 *   hub ──OCI REST API (signed)──▶ host power: instance state / START / STOP / RESET
 *   hub ──SSH tunnel─────────────▶ host Docker API on 127.0.0.1:2375 (loopback-only
 *                                  on the host; see deploy/oracle/setup-android-host.sh)
 *   hub ──SSH tunnel per device──▶ container ADB on 127.0.0.1:<hostPort> (loopback-only)
 *
 * Device lifecycle, screenshots, screen reading, UI control and app operations are
 * delegated to the project's RedroidProvider pointed at the tunnelled Docker API;
 * its onAdbTarget hook opens the per-device ADB tunnel on demand. A resource
 * manager reads the host's real RAM/CPU/disk over SSH before every create and
 * refuses to over-allocate — capacity numbers come from the host, never from a
 * brochure. Free-tier planning numbers (Nov 2026): Always Free A1 = 2 OCPU /
 * 12 GB RAM total, 200 GB block storage — realistically 2 active Redroid
 * instances; this provider reports whatever the host actually has.
 *
 * SECURITY: SSH key auth only; Docker and ADB stay on host loopback and are only
 * ever reached through the tunnels; the OCI API key is used solely to sign
 * requests. No paid resource is ever created: this provider manages ONE existing
 * instance (OCI_INSTANCE_OCID) and containers on it — provisioning the instance
 * itself is a one-time console step for the account holder (free tier).
 *
 * STATUS: implemented 2026-11-26. Tested against a stub OCI API (with real RSA
 * signature verification), a fake SSH runner and a fake Docker/adb host
 * (oci.test.mjs). NOT yet run against a live Oracle account — none exists yet.
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import { AndroidProvider, AndroidProviderFactory } from './provider.mjs';
import { RedroidProvider } from './redroid-provider.mjs';

const execFileAsync = promisify(execFile);
const sleep = ms => new Promise(r => setTimeout(r, ms));

/* ------------------------------------------------------------------ *
 * OCI REST API signing (Signature v1, RSA-SHA256) — per Oracle docs:
 * sign "(request-target)", "host", "date" for GET; body-bearing
 * requests add "content-type", "content-length", "x-content-sha256".
 * ------------------------------------------------------------------ */
export function ociSign({ method, url, keyId, privateKeyPem, body = '' }) {
  const u = new URL(url);
  const date = new Date().toUTCString();
  const path = u.pathname + u.search;
  const headers = { host: u.host, date };
  const signed = ['(request-target)', 'host', 'date'];
  let signing = `(request-target): ${method.toLowerCase()} ${path}\nhost: ${u.host}\ndate: ${date}`;
  if (body) {
    const sha = crypto.createHash('sha256').update(body).digest('base64');
    const len = Buffer.byteLength(body);
    headers['content-type'] = 'application/json';
    headers['content-length'] = String(len);
    headers['x-content-sha256'] = sha;
    signed.push('content-type', 'content-length', 'x-content-sha256');
    signing += `\ncontent-type: application/json\ncontent-length: ${len}\nx-content-sha256: ${sha}`;
  }
  const signature = crypto.createSign('RSA-SHA256').update(signing).sign(privateKeyPem, 'base64');
  headers.authorization = `Signature version="1",keyId="${keyId}",algorithm="rsa-sha256",headers="${signed.join(' ')}",signature="${signature}"`;
  return headers;
}

export class OciApi {
  constructor({ tenancyOcid, userOcid, fingerprint, privateKeyPem, region, fetchImpl }) {
    this.keyId = `${tenancyOcid}/${userOcid}/${fingerprint}`;
    this.privateKeyPem = privateKeyPem;
    this.base = `https://iaas.${region}.oraclecloud.com/20160918`;
    this.fetch = fetchImpl || fetch;
  }
  async #call(method, path, body = '') {
    const url = this.base + path;
    const headers = ociSign({ method, url, keyId: this.keyId, privateKeyPem: this.privateKeyPem, body });
    const res = await this.fetch(url, { method, headers, body: body || undefined, signal: AbortSignal.timeout(30000) });
    const text = await res.text();
    if (!res.ok) throw new Error(`OCI API ${method} ${path.split('?')[0]} failed (${res.status}): ${text.slice(0, 300)}`);
    return text ? JSON.parse(text) : {};
  }
  getInstance(id) { return this.#call('GET', `/instances/${encodeURIComponent(id)}`); }
  async instanceState(id) { const i = await this.getInstance(id); return i.lifecycleState || 'UNKNOWN'; }
  /** action: START | STOP | RESET | SOFTRESET — power actions on an EXISTING instance only. */
  instanceAction(id, action) { return this.#call('POST', `/instances/${encodeURIComponent(id)}?action=${encodeURIComponent(action)}`, '{}'); }
}

/* ------------------------- SSH tunnel manager ------------------------- */
export class TunnelManager {
  constructor({ spawnFn, sshArgs }) {
    this.spawnFn = spawnFn || ((args) => spawn('ssh', args, { stdio: 'ignore' }));
    this.sshArgs = sshArgs; // (forwardSpec) => full ssh arg list
    this.tunnels = new Map();
  }
  ensure(key, forwardSpec) {
    const existing = this.tunnels.get(key);
    if (existing) return existing;
    const child = this.spawnFn(this.sshArgs(forwardSpec));
    const entry = { key, child };
    this.tunnels.set(key, entry);
    const cleanup = () => { if (this.tunnels.get(key) === entry) this.tunnels.delete(key); };
    if (child && typeof child.on === 'function') { child.on('exit', cleanup); child.on('error', cleanup); }
    return entry;
  }
  drop(key) {
    const entry = this.tunnels.get(key);
    if (!entry) return;
    this.tunnels.delete(key);
    try { entry.child.kill('SIGTERM'); } catch { /* already gone */ }
  }
  get size() { return this.tunnels.size; }
}

/* ------------------------------ provider ------------------------------ */
export class OciProvider extends AndroidProvider {
  name = 'oracle';
  simulated = false;
  persistent = true;
  label = 'REAL PROVIDER — ORACLE CLOUD (Redroid on OCI host, via SSH)';

  constructor(config = {}) {
    super();
    this.sshHost = String(config.sshHost || '');
    this.sshUser = String(config.sshUser || 'ubuntu');
    this.sshKeyFile = String(config.sshKeyFile || '');
    this.sshPort = Number(config.sshPort || 22);
    if (!this.sshHost) throw new Error('Oracle provider is not configured: OCI_SSH_HOST (the cloud host public IP) is required');
    if (!this.sshKeyFile) throw new Error('Oracle provider is not configured: OCI_SSH_KEY_FILE (SSH private key for the cloud host) is required');
    this.dockerTunnelPort = Number(config.dockerTunnelPort || 23750);
    this.perDeviceRamMb = Number(config.perDeviceRamMb || 3072);
    this.reserveRamMb = Number(config.reserveRamMb || 2048);
    this.perDeviceDiskMb = Number(config.perDeviceDiskMb || 10240);
    this.maxDevicesCap = Number(config.maxDevices ?? 4);
    this.hostBootTimeoutMs = Number(config.hostBootTimeoutMs || 300000);
    this.instanceOcid = String(config.instanceOcid || '');
    this.api = null;
    if (config.tenancyOcid || config.userOcid || config.fingerprint || config.privateKeyPem || config.region) {
      const missing = ['tenancyOcid', 'userOcid', 'fingerprint', 'privateKeyPem', 'region'].filter(k => !config[k]);
      if (missing.length) throw new Error(`Oracle provider API config is incomplete: missing ${missing.join(', ')} (needed to manage the host instance power state)`);
      if (!this.instanceOcid) throw new Error('Oracle provider API config is incomplete: OCI_INSTANCE_OCID is required when API credentials are given');
      this.api = config.api || new OciApi(config);
    }
    this.sshRun = config.sshRun || (async (command) => {
      const { stdout } = await execFileAsync('ssh', this.#sshBaseArgs().concat([command]), { timeout: 30000, maxBuffer: 4 * 1024 * 1024 });
      return stdout;
    });
    this.tunnels = config.tunnelManager || new TunnelManager({
      spawnFn: config.tunnelSpawnFn,
      sshArgs: (spec) => ['-N', '-L', spec, '-o', 'BatchMode=yes', '-o', 'ExitOnForwardFailure=yes',
        '-o', 'ServerAliveInterval=30', '-o', 'ServerAliveCountMax=3', ...this.#sshBaseArgs()],
    });
    this.inner = config.inner || new RedroidProvider({
      dockerUrl: `http://127.0.0.1:${this.dockerTunnelPort}`,
      allowHttpLoopback: true,
      adbHost: '127.0.0.1',
      image: config.image || 'redroid/redroid:13.0.0_64only-latest',
      adbPath: config.adbPath || process.env.ADB_PATH || 'adb',
      // OCI Ubuntu kernels (>= 5.18) have no ashmem — Redroid must use memfd.
      extraBootArgs: config.extraBootArgs || 'androidboot.use_memfd=true',
      onAdbTarget: async (target) => {
        const port = Number(String(target).split(':').pop());
        if (port) this.tunnels.ensure(`adb:${port}`, `${port}:127.0.0.1:${port}`);
      },
    });
    this._dockerReady = false;
  }

  #sshBaseArgs() {
    return ['-i', this.sshKeyFile, '-p', String(this.sshPort), '-o', 'BatchMode=yes',
      '-o', 'ConnectTimeout=15', '-o', 'StrictHostKeyChecking=accept-new', `${this.sshUser}@${this.sshHost}`];
  }

  capabilities() { return this.inner.capabilities(); }

  /* ------------------------- host + capacity ------------------------- */
  async hostStats() {
    const out = await this.sshRun("free -m | awk '/^Mem:/{print $2, $7}'; nproc; df -m --output=avail / | tail -1; docker ps -q --filter label=ai-phone-hub.managed=true 2>/dev/null | wc -l");
    const lines = String(out).split('\n').map(s => s.trim()).filter(Boolean);
    const [totalMb, availMb] = (lines[0] || '').split(/\s+/).map(Number);
    const cpus = Number(lines[1]);
    const diskAvailMb = Number(lines[2]);
    const running = Number(lines[3]);
    if (!totalMb || !cpus) throw new Error(`Could not parse host stats from ${this.sshHost}: ${String(out).slice(0, 200)}`);
    return { totalMb, availMb: availMb || 0, cpus, diskAvailMb: diskAvailMb || 0, running: running || 0 };
  }

  /** Honest capacity from the host's actual resources — never a brochure number. */
  capacityFrom(stats) {
    const byRam = Math.max(0, Math.floor((stats.totalMb - this.reserveRamMb) / this.perDeviceRamMb));
    const byDisk = Math.max(0, Math.floor(stats.diskAvailMb / this.perDeviceDiskMb));
    const max = Math.max(0, Math.min(byRam, byDisk, this.maxDevicesCap));
    return { max, running: stats.running, canCreate: stats.running < max && stats.availMb >= this.perDeviceRamMb, stats,
      detail: `host ${stats.totalMb} MB RAM (${stats.availMb} MB available, ${this.reserveRamMb} MB reserved for the host OS), ${stats.cpus} CPU(s), ${stats.diskAvailMb} MB disk free; per-device estimate ${this.perDeviceRamMb} MB RAM / ${this.perDeviceDiskMb} MB disk → capacity ${max}, running ${stats.running}` };
  }
  async capacity() { return this.capacityFrom(await this.hostStats()); }

  /** Power state of the OCI instance (null when API credentials are not configured). */
  async hostState() { return this.api ? this.api.instanceState(this.instanceOcid) : null; }

  async hostPower(action) {
    if (!this.api) throw new Error('Host power control needs the OCI API credentials (OCI_TENANCY_OCID, OCI_USER_OCID, OCI_FINGERPRINT, OCI_KEY_FILE, OCI_REGION, OCI_INSTANCE_OCID); without them, start/stop the instance in the Oracle console');
    const a = String(action || '').toUpperCase();
    if (!['START', 'STOP', 'RESET'].includes(a)) throw new Error('hostPower action must be START, STOP or RESET');
    return this.api.instanceAction(this.instanceOcid, a);
  }

  async #waitSsh() {
    const deadline = Date.now() + this.hostBootTimeoutMs;
    let last = '';
    while (Date.now() < deadline) {
      try { await this.sshRun('true'); return; } catch (e) { last = e.message; }
      await sleep(5000);
    }
    throw new Error(`OCI host ${this.sshHost} did not answer SSH within ${Math.round(this.hostBootTimeoutMs / 1000)}s (${last.slice(0, 160)})`);
  }

  /** Make sure the instance is running and SSH answers; starts it via the OCI API when configured. */
  async ensureHost() {
    try { await this.sshRun('true'); return; } catch { /* not reachable — try power */ }
    if (this.api) {
      const state = await this.hostState().catch(() => null);
      if (state && state !== 'RUNNING') {
        await this.api.instanceAction(this.instanceOcid, 'START');
      }
    }
    await this.#waitSsh();
  }

  async #ensureDocker() {
    this.tunnels.ensure('docker', `${this.dockerTunnelPort}:127.0.0.1:2375`);
    if (this._dockerReady) return;
    const deadline = Date.now() + 60000;
    let last = '';
    while (Date.now() < deadline) {
      const h = await this.inner.healthCheck().catch(e => ({ ok: false, detail: e.message }));
      if (h.ok) { this._dockerReady = true; return; }
      last = h.detail || '';
      await sleep(2000);
    }
    throw new Error(`Docker on the OCI host is not reachable through the SSH tunnel (${last.slice(0, 200)}). Run deploy/oracle/setup-android-host.sh on the host to install/configure it.`);
  }

  async #ready() { await this.ensureHost(); await this.#ensureDocker(); }

  /* ------------------------- device operations ------------------------ */
  async createDevice(opts = {}) {
    await this.ensureHost();
    const cap = await this.capacity();
    if (!cap.canCreate) {
      throw new Error(`Oracle host capacity reached — no new Android device created. ${cap.detail}. Stop or delete a device first; this host cannot honestly run more.`);
    }
    await this.#ensureDocker();
    return this.inner.createDevice(opts);
  }
  async startDevice(id) { await this.#ready(); return this.inner.startDevice(id); }
  async stopDevice(id) { await this.#ready(); return this.inner.stopDevice(id); }
  async restartDevice(id) { await this.#ready(); return this.inner.restartDevice(id); }
  async deleteDevice(id) {
    await this.#ready();
    let port = null;
    try { port = Number(String(await this.inner.adbTarget(id)).split(':').pop()) || null; } catch { /* container may already be gone */ }
    try { return await this.inner.deleteDevice(id); }
    finally { if (port) this.tunnels.drop(`adb:${port}`); }
  }
  async getDeviceStatus(id) { await this.#ready(); return this.inner.getDeviceStatus(id); }
  async getScreenshot(id) { await this.#ready(); return this.inner.getScreenshot(id); }
  async executeAction(id, action, ctx) { await this.#ready(); return this.inner.executeAction(id, action, ctx); }
  async listApplications(id) { await this.#ready(); return this.inner.listApplications(id); }
  async installApplication(id, app, sha) { await this.#ready(); return this.inner.installApplication(id, app, sha); }
  async uninstallApplication(id, app) { await this.#ready(); return this.inner.uninstallApplication(id, app); }
  async resetDevice(id) { await this.#ready(); return this.inner.resetDevice(id); }
  async readScreen(id) { await this.#ready(); return this.inner.readScreen(id); }
  async findUiElement(id, query) { await this.#ready(); return this.inner.findUiElement(id, query); }
  async getDeviceInfo(id) { await this.#ready(); return this.inner.getDeviceInfo(id); }

  async healthCheck() {
    try {
      const stats = await this.hostStats();
      const cap = this.capacityFrom(stats);
      let hostState = null;
      if (this.api) { try { hostState = await this.hostState(); } catch { hostState = 'unknown (OCI API error)'; } }
      let dockerOk = false;
      try { await this.#ensureDocker(); dockerOk = true; } catch { /* reported below */ }
      return { ok: dockerOk, detail: `OCI host ${this.sshHost} reachable over SSH${hostState ? `, instance state ${hostState}` : ''}; Docker ${dockerOk ? 'reachable via tunnel' : 'NOT reachable'}; Android capacity ${cap.running}/${cap.max} (${cap.detail})` };
    } catch (e) {
      return { ok: false, detail: `OCI host ${this.sshHost} not reachable: ${e.message.slice(0, 220)}` };
    }
  }
}

export function ociConfigFromEnv(env = process.env) {
  const cfg = {
    sshHost: env.OCI_SSH_HOST || '',
    sshUser: env.OCI_SSH_USER || 'ubuntu',
    sshKeyFile: env.OCI_SSH_KEY_FILE || '',
    sshPort: Number(env.OCI_SSH_PORT || 22),
    dockerTunnelPort: Number(env.OCI_DOCKER_TUNNEL_PORT || 23750),
    perDeviceRamMb: Number(env.OCI_PER_DEVICE_RAM_MB || 3072),
    reserveRamMb: Number(env.OCI_RESERVE_RAM_MB || 2048),
    perDeviceDiskMb: Number(env.OCI_PER_DEVICE_DISK_MB || 10240),
    maxDevices: env.OCI_MAX_DEVICES ? Number(env.OCI_MAX_DEVICES) : 4,
    hostBootTimeoutMs: Number(env.OCI_HOST_BOOT_TIMEOUT_MS || 300000),
    image: env.OCI_REDROID_IMAGE || undefined,
  };
  if (env.OCI_TENANCY_OCID || env.OCI_USER_OCID || env.OCI_FINGERPRINT || env.OCI_KEY_FILE || env.OCI_REGION || env.OCI_INSTANCE_OCID) {
    cfg.tenancyOcid = env.OCI_TENANCY_OCID || '';
    cfg.userOcid = env.OCI_USER_OCID || '';
    cfg.fingerprint = env.OCI_FINGERPRINT || '';
    cfg.region = env.OCI_REGION || '';
    cfg.instanceOcid = env.OCI_INSTANCE_OCID || '';
    if (env.OCI_KEY_FILE) {
      try { cfg.privateKeyPem = fs.readFileSync(env.OCI_KEY_FILE, 'utf8'); }
      catch (e) { throw new Error(`Cannot read OCI API private key at OCI_KEY_FILE (${e.message})`); }
    }
  }
  return cfg;
}

AndroidProviderFactory.register('oracle', config => new OciProvider(config));
