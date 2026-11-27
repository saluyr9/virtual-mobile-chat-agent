/**
 * AI Phone Hub ↔ Redroid / Docker Engine provider.
 *
 * One isolated Redroid container per AI Phone Hub phone record.
 * Docker API must be reachable only on a private network and authenticated.
 * ADB is reached through the mapped host port; never expose ADB to the public Internet.
 */
import crypto from 'node:crypto';
import dns from 'node:dns/promises';
import net from 'node:net';
import https from 'node:https';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {searchFdroidApps} from './fdroid.mjs';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { AndroidProvider, AndroidProviderFactory } from './provider.mjs';
import { CAPACITY_PROFILES } from './fleet-capacity.mjs';

/**
 * Display geometry per capacity profile (profiles themselves — RAM/CPU/disk
 * per device — live in fleet-capacity.mjs CAPACITY_PROFILES). Redroid takes
 * the geometry as androidboot.redroid_width / redroid_height / redroid_dpi
 * boot args, the same prop mechanism createDevice already used for its
 * built-in default of 1080x2400@420 (which is exactly the 'heavy' geometry).
 * A smaller display is a real density optimisation: fewer pixels for the
 * software renderer to draw, every frame, per instance.
 */
export const REDROID_PROFILE_DISPLAY = {
  light:    { width: 540,  height: 960,  dpi: 240 },
  standard: { width: 720,  height: 1280, dpi: 320 },
  heavy:    { width: 1080, height: 2400, dpi: 420 },
};

/**
 * Resolve an optional capacity-profile name for createDevice. Returns null
 * when no profile was requested (caller keeps today's exact behaviour);
 * throws on an unknown name so a typo can never silently create an
 * unbounded device.
 */
export function redroidProfile(name) {
  if (name === undefined || name === null || name === '') return null;
  const key = String(name);
  const p = CAPACITY_PROFILES[key];
  if (!p) throw new Error(`Unknown Android capacity profile "${key}" (expected: ${Object.keys(CAPACITY_PROFILES).join(' | ')})`);
  return { name: key, ramMb: p.ramMb, cpu: p.cpu, diskMb: p.diskMb, ...REDROID_PROFILE_DISPLAY[key] };
}

const execFileAsync = promisify(execFile);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
function isPublicAddress(address) {
  if (net.isIP(address) === 4) {
    const [a,b,c,d] = address.split('.').map(Number);
    return !(a===0 || a===10 || a===127 || a>=224 || (a===169&&b===254) || (a===172&&b>=16&&b<=31) || (a===192&&b===168) || (a===100&&b>=64&&b<=127) || (a===192&&b===0) || (a===198&&(b===18||b===19)) || (a===198&&b===51&&c===100) || (a===203&&b===0&&c===113));
  }
  if (net.isIP(address) === 6) {
    const v=address.toLowerCase();
    return !(v==='::'||v==='::1'||v.startsWith('::ffff:')||v.startsWith('fc')||v.startsWith('fd')||v.startsWith('fe8')||v.startsWith('fe9')||v.startsWith('fea')||v.startsWith('feb')||v.startsWith('2001:db8'));
  }
  return false;
}
export async function downloadPublicHttpsPinned(url, {lookupImpl=dns.lookup, requestImpl=https.request, maxBytes=200*1024*1024, timeoutMs=60000}={}) {
  const u=url instanceof URL?url:new URL(url);
  if(u.protocol!=='https:'||u.port&&u.port!=='443'||u.username||u.password||u.hash)throw new Error('APK URL must be clean HTTPS on the standard port');
  const addresses=net.isIP(u.hostname)?[{address:u.hostname,family:net.isIP(u.hostname)}]:await lookupImpl(u.hostname,{all:true});
  if(!addresses.length||addresses.some(a=>!isPublicAddress(a.address)))throw new Error('Private/local APK URLs are blocked');
  const chosen=addresses[0];
  return await new Promise((resolve,reject)=>{
    let settled=false,total=0,chunks=[];
    const done=(err,val)=>{if(settled)return;settled=true;err?reject(err):resolve(val)};
    const req=requestImpl(u,{method:'GET',servername:u.hostname,lookup:(_host,_opts,cb)=>cb(null,chosen.address,chosen.family)} ,res=>{
      if(res.statusCode!==200){res.resume();done(new Error(`APK download failed: HTTP ${res.statusCode}`));return}
      const length=Number(res.headers['content-length']||0);if(length>maxBytes){res.resume();done(new Error('APK exceeds 200 MB limit'));return}
      res.on('data',chunk=>{total+=chunk.length;if(total>maxBytes){req.destroy(new Error('APK exceeds 200 MB limit'));return}chunks.push(Buffer.from(chunk))});
      res.on('end',()=>done(null,Buffer.concat(chunks,total)));res.on('error',e=>done(e));
    });
    req.setTimeout(timeoutMs,()=>req.destroy(new Error('APK download timed out')));req.on('error',e=>done(e));req.end();
  });
}
const timeout = Number(process.env.REDROID_COMMAND_TIMEOUT_MS || 12000);
const decodeXml = value => String(value||'').replace(/&quot;/g,'\"').replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
export function parseRedroidUiXml(xml) {
  const elements=[...String(xml||'').matchAll(/<node\b[^>]*>/g)].map(m=>{
    const n=m[0],get=k=>decodeXml(n.match(new RegExp(`${k}="([^"]*)"`))?.[1]||'');
    const b=get('bounds').match(/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/);
    return {text:get('text'),desc:get('content-desc'),bounds:b?b.slice(1).map(Number):null,clickable:get('clickable')==='true'};
  }).filter(e=>e.text||e.desc||e.bounds);
  return {text:elements.map(e=>[e.text,e.desc].filter(Boolean).join(' ')).filter(Boolean).join('\n'),elements};
}

class RedroidProvider extends AndroidProvider {
  name = 'redroid';
  simulated = false;
  persistent = true;
  label = 'CLOUD REDROID ANDROID';

  constructor(config = {}) {
    super();
    this.dockerUrl = String(config.dockerUrl || process.env.REDROID_DOCKER_URL || '').replace(/\/+$/, '');
    this.token = config.token || process.env.REDROID_DOCKER_TOKEN || '';
    this.adbHost = config.adbHost || process.env.REDROID_ADB_HOST || '';
    this.bindIp = process.env.REDROID_BIND_IP || '127.0.0.1';
    // ADB is an unauthenticated control channel: never publish mapped ports beyond loopback.
    if (!['127.0.0.1', '::1', 'localhost'].includes(this.bindIp)) {
      throw new Error('REDROID_BIND_IP must be loopback-only (127.0.0.1, ::1, or localhost) to protect ADB');
    }
    // Select the native image variant by host CPU; allow explicit override (config first:
    // a remote host's architecture can differ from the hub's own).
    this.image = config.image || process.env.REDROID_IMAGE || (process.arch === 'arm64' ? 'redroid/redroid:13.0.0-arm64' : 'redroid/redroid:13.0.0-latest');
    this.adbPath = config.adbPath || process.env.ADB_PATH || 'adb';
    // Optional hook awaited with the adb target ("host:port") before every connect —
    // remote wrappers (e.g. the Oracle provider) use it to open an SSH tunnel on demand.
    this.onAdbTarget = typeof config.onAdbTarget === 'function' ? config.onAdbTarget : null;
    // Extra androidboot args for hosts that need them (config.extraBootArgs or
    // REDROID_EXTRA_BOOT_ARGS, space/comma separated) — e.g. kernels >= 5.18 have
    // no ashmem, so Oracle/Ubuntu hosts pass 'androidboot.use_memfd=true'.
    this.extraBootArgs = String(config.extraBootArgs || process.env.REDROID_EXTRA_BOOT_ARGS || '').split(/[\s,]+/).filter(Boolean);
    this.devices = new Map();
    this.fdroidSearch = config.fdroidSearch || searchFdroidApps;
    this.allowHttpLoopback = config.allowHttpLoopback !== undefined ? !!config.allowHttpLoopback : process.env.REDROID_ALLOW_HTTP_LOOPBACK === '1';
    if (this.dockerUrl) {
      const u = new URL(this.dockerUrl);
      if (u.protocol !== 'https:' && !(this.allowHttpLoopback && ['127.0.0.1','localhost','::1'].includes(u.hostname))) {
        throw new Error('REDROID_DOCKER_URL must use HTTPS. HTTP is allowed only for loopback development.');
      }
    }
  }

  capabilities() {
    return { screenshots:true, accounts:false, networks:true, swipe:true, readScreen:true,
      findUiElement:true, deviceInfo:true, asyncLifecycle:true };
  }

  #headers(extra = {}) {
    return { ...(this.token ? { Authorization:`Bearer ${this.token}` } : {}), ...extra };
  }

  async #docker(path, options = {}) {
    if (!this.dockerUrl) throw new Error('REDROID_DOCKER_URL is not configured');
    let response;
    try {
      response = await fetch(`${this.dockerUrl}/v1.43${path}`, {
        ...options, headers:this.#headers(options.headers || {}),
        signal:AbortSignal.timeout(timeout)
      });
    } catch (e) {
      const cause = e?.cause?.code || e?.cause?.message || e?.message || 'network error';
      throw new Error(`Docker API at ${this.dockerUrl} unreachable (${cause}). Start Docker/Redroid host services or fix REDROID_DOCKER_URL.`);
    }
    if (!response.ok && response.status !== 304) {
      const detail = (await response.text()).slice(0,400);
      throw new Error(`Docker API ${response.status}: ${detail || response.statusText}`);
    }
    if (response.status === 204 || response.status === 304) return null;
    const type = response.headers.get('content-type') || '';
    return type.includes('application/json') ? response.json() : response.text();
  }

  async #adb(id, args, opts = {}) {
    const target = await this.#target(id);
    await this.#connect(target);
    const { stdout } = await execFileAsync(this.adbPath, ['-s', target, ...args], {
      timeout: opts.timeout || timeout, maxBuffer: 8 * 1024 * 1024
    });
    return stdout;
  }

  async #target(id) {
    const d = await this.#inspect(id);
    const binding = d.NetworkSettings?.Ports?.['5555/tcp']?.[0];
    const host = this.adbHost || new URL(this.dockerUrl).hostname;
    const port = binding?.HostPort;
    if (!port) throw new Error('Redroid container has no mapped ADB port');
    return `${host}:${port}`;
  }

  async #connect(target) {
    if (this.onAdbTarget) await this.onAdbTarget(target);
    await execFileAsync(this.adbPath, ['connect', target], { timeout });
    const { stdout } = await execFileAsync(this.adbPath, ['devices'], { timeout });
    if (!stdout.split('\n').some(line => line.startsWith(target) && /(?:^|\s)device(?:\s|$)/.test(line))) {
      throw new Error(`ADB did not confirm device ${target}`);
    }
  }

  async #inspect(id) {
    return this.#docker(`/containers/${encodeURIComponent(id)}/json`);
  }

  /** The adb target ("host:port") for a container — public so remote wrappers can
   *  arrange connectivity (tunnels) before delegating adb-backed operations. */
  async adbTarget(id) { return this.#target(id); }

  async #ensureImage() {
    try { await this.#docker(`/images/${this.image}/json`); return; }
    catch (error) {
      if (!/Docker API 404/.test(error.message)) throw error;
    }
    const pull = await fetch(`${this.dockerUrl}/v1.43/images/create?fromImage=${encodeURIComponent(this.image)}`, {
      method:'POST', headers:this.#headers(), signal:AbortSignal.timeout(180000)
    });
    if (!pull.ok) throw new Error(`Redroid image pull failed (${pull.status}): ${(await pull.text()).slice(0,300)}`);
    const body = await pull.text();
    if (body.includes('"error"')) throw new Error(`Redroid image pull reported an error: ${body.slice(-500)}`);
  }

  async createDevice(opts = {}) {
    // Optional capacity profile (opts.profile: 'light'|'standard'|'heavy',
    // from fleet-capacity.mjs). Absent → the payload is byte-for-byte what
    // it has always been (no resource limits, 1080x2400@420). Present →
    // the container is honestly bounded to the profile: a hard memory cap
    // with no swap growth, a CPU cap, and the profile's smaller display
    // geometry (see REDROID_PROFILE_DISPLAY). The fleet provider passes
    // the profile it reserved the slot under, so the hold and the device
    // always agree.
    const profile = redroidProfile(opts.profile);
    const display = profile || REDROID_PROFILE_DISPLAY.heavy;
    await this.#ensureImage();
    const suffix = crypto.randomUUID().slice(0,12);
    const name = `ai-phone-hub-${suffix}`;
    const volume = `ai-phone-hub-data-${suffix}`;
    await this.#docker('/volumes/create', { method:'POST', headers:{'content-type':'application/json'},
      body:JSON.stringify({Name:volume,Labels:{'ai-phone-hub.managed':'true'}}) });
    const payload = {
      Image:this.image,
      Cmd:[
        'androidboot.hardware=mt6885',
        'ro.boot.hwc=drm_minigbm',
        'ro.opengles.version=196610',
        `androidboot.redroid_width=${display.width}`,
        `androidboot.redroid_height=${display.height}`,
        `androidboot.redroid_dpi=${display.dpi}`,
        ...this.extraBootArgs
      ],
      Hostname:name,
      Labels:{'ai-phone-hub.managed':'true','ai-phone-hub.workspace':String(opts.phoneId || 'unassigned')},
      ExposedPorts:{'5555/tcp':{}},
      HostConfig:{
        Privileged:true,
        Binds:[`${volume}:/data`],
        RestartPolicy:{Name:'unless-stopped'},
        PortBindings:{'5555/tcp':[{HostIp:this.bindIp,HostPort:''}]},
        ShmSize:268435456,
        SecurityOpt:['no-new-privileges:false'],
        ...(profile ? {
          Memory: profile.ramMb * 1024 * 1024,
          NanoCpus: Math.round(profile.cpu * 1e9),
          MemorySwap: profile.ramMb * 1024 * 1024
        } : {})
      }
    };
    let created;
    try {
      created = await this.#docker(`/containers/create?name=${encodeURIComponent(name)}`, {
        method:'POST', headers:{'content-type':'application/json'}, body:JSON.stringify(payload)
      });
    } catch (error) {
      // Docker volume creation precedes container creation; reclaim the orphan on failure.
      try { await this.#docker(`/volumes/${encodeURIComponent(volume)}`, { method:'DELETE' }); } catch {}
      throw new Error(`Redroid container creation failed; cleaned up its data volume: ${error.message}`);
    }
    if (!created?.Id) {
      try { await this.#docker(`/volumes/${encodeURIComponent(volume)}`, { method:'DELETE' }); } catch {}
      throw new Error('Docker did not return a container ID; cleaned up the data volume');
    }
    this.devices.set(created.Id, { name });
    try {
      await this.#docker(`/containers/${created.Id}/start`, { method:'POST' });
      await this.#waitBoot(created.Id);
      return { deviceId:created.Id };
    } catch (error) {
      // Provisioning failed: remove the unregistered container and its private data volume.
      try { await this.deleteDevice(created.Id); } catch {}
      throw new Error(`Redroid container ${created.Id.slice(0,12)} did not become ready: ${error.message}`);
    }
  }

  async #waitBoot(id) {
    const deadline = Date.now() + Number(process.env.REDROID_BOOT_TIMEOUT_MS || 180000);
    let last = '';
    while (Date.now() < deadline) {
      try {
        const target = await this.#target(id);
        await this.#connect(target);
        const { stdout } = await execFileAsync(this.adbPath, ['-s',target,'shell','getprop','sys.boot_completed'], { timeout:5000 });
        last = stdout.trim();
        if (last === '1') return;
      } catch (error) { last = error.message; }
      await sleep(2500);
    }
    throw new Error(`Android boot was not verified before timeout (${last.slice(0,180)})`);
  }

  async startDevice(id) {
    await this.#docker(`/containers/${encodeURIComponent(id)}/start`, { method:'POST' });
    await this.#waitBoot(id);
  }
  async stopDevice(id) {
    try { await this.#docker(`/containers/${encodeURIComponent(id)}/stop?t=10`, { method:'POST' }); }
    catch (e) { if (!/404/.test(e.message)) throw e; }
  }
  async restartDevice(id) {
    await this.#docker(`/containers/${encodeURIComponent(id)}/restart?t=10`, { method:'POST' });
    await this.#waitBoot(id);
  }
  async deleteDevice(id) {
    let volume = null;
    try {
      const inspect = await this.#inspect(id);
      volume = inspect.Mounts?.find(m => m.Destination === '/data')?.Name || null;
    } catch (error) { if (!/Docker API 404/.test(error.message)) throw error; }
    try { await this.#docker(`/containers/${encodeURIComponent(id)}?force=true&v=false`, { method:'DELETE' }); }
    catch (error) { if (!/Docker API 404/.test(error.message)) throw error; }
    if (volume) {
      try { await this.#docker(`/volumes/${encodeURIComponent(volume)}`, { method:'DELETE' }); }
      catch (error) { if (!/Docker API 404/.test(error.message)) throw error; }
    }
    this.devices.delete(id);
  }
  async getDeviceStatus(id) {
    const d = await this.#inspect(id);
    const running = !!d.State?.Running;
    if (!running) return { state:'stopped', foreground:null };
    const target = await this.#target(id);
    await this.#connect(target);
    const { stdout } = await execFileAsync(this.adbPath, ['-s',target,'shell','dumpsys','window'], { timeout });
    const match = stdout.match(/mCurrentFocus=Window\{[^ ]+\s+([^/]+)\//);
    return { state:'running', foreground:match?.[1]?.trim() || null };
  }
  async getScreenshot(id) {
    const target = await this.#target(id);
    await this.#connect(target);
    const { stdout } = await execFileAsync(this.adbPath, ['-s',target,'exec-out','screencap','-p'], {
      timeout, encoding:'buffer', maxBuffer:16*1024*1024
    });
    return { mime:'image/png', data:Buffer.from(stdout).toString('base64') };
  }
  async findUiElement(id, query) {
    const q=String(query||'').trim().toLocaleLowerCase(); if(!q||q.length>200) throw new Error('Invalid element search');
    const {elements}=await this.readScreen(id);
    return elements.find(e=>e.clickable&&[e.text,e.desc].some(v=>String(v||'').toLocaleLowerCase().includes(q)))||null;
  }
  async readScreen(id) {
    const target = await this.#target(id);
    await this.#connect(target);
    await execFileAsync(this.adbPath,['-s',target,'shell','uiautomator','dump','/sdcard/window.xml'],{timeout});
    try {
      const xml=(await this.#adb(id,['shell','cat','/sdcard/window.xml'])).slice(0,500000);
      return parseRedroidUiXml(xml);
    } finally { try { await this.#adb(id,['shell','rm','-f','/sdcard/window.xml']); } catch {} }
  }
  async executeAction(id, action) {
    if (action.type === 'search_fdroid') {
      const query=String(action.query||'').trim();if(query.length<2||query.length>120)throw new Error('Invalid F-Droid search query');
      const apps=await this.fdroidSearch(query);return{source:'F-Droid official repository',apps:apps.slice(0,15).map(x=>({name:x.name,packageName:x.packageName,version:x.version,summary:x.summary,apkUrl:x.apkUrl,sha256:x.sha256}))};
    }
    if (action.type === 'install_fdroid_app') {
      const pkg=String(action.package||''); if(!/^[A-Za-z0-9_.]{3,180}$/.test(pkg)) throw new Error('Invalid F-Droid package name');
      const results=await this.fdroidSearch(pkg); const entry=results.find(x=>x.packageName===pkg);
      if(!entry) throw new Error(`Package ${pkg} was not found in the F-Droid repository index`);
      const before=await this.listApplications(id); if(before.includes(pkg)) return {installed:true,alreadyInstalled:true,package:pkg};
      const result=await this.installApplication(id,entry.apkUrl,entry.sha256); const after=await this.listApplications(id);
      if(!after.includes(pkg)) throw new Error(`Installation verification failed for ${pkg}`); return {...result,package:pkg,verified:true};
    }
    const target = await this.#target(id);
    await this.#connect(target);
    const shell = async (...args) => execFileAsync(this.adbPath,['-s',target,'shell',...args],{timeout});
    switch (action.type) {
      case 'open_app': {
        let pkg = String(action.app).trim();
        if (!/^[A-Za-z0-9_.]+$/.test(pkg)) {
          const installed=await this.listApplications(id), q=pkg.toLowerCase().replace(/[^a-z0-9]/g,'');
          const matches=installed.filter(x=>x.toLowerCase().replace(/[^a-z0-9]/g,'').includes(q));
          if(matches.length!==1) throw new Error(`App name '${pkg}' matched ${matches.length} installed packages; use an exact package name`); pkg=matches[0];
        }
        await shell('monkey','-p',pkg,'-c','android.intent.category.LAUNCHER','1'); break;
      }
      case 'close_app': {
        const pkg = String(action.app).trim();
        if (!/^[A-Za-z0-9_.]+$/.test(pkg)) throw new Error('close_app requires an Android package name');
        await shell('am','force-stop',pkg); break;
      }
      case 'tap':
        await shell('input','tap',String(action.x),String(action.y)); break;
      case 'tap_text': {
        const element=await this.findUiElement(id,action.text); if(!element||!element.bounds) throw new Error(`No clickable screen element matching: ${action.text}`);
        const [x1,y1,x2,y2]=element.bounds; await shell('input','tap',String(Math.round((x1+x2)/2)),String(Math.round((y1+y2)/2))); break;
      }
      case 'swipe':
        await shell('input','swipe',String(action.x1),String(action.y1),String(action.x2),String(action.y2)); break;
      case 'type_text': {
        // ADB input text has a restricted escaping model; reject control chars and escape spaces.
        const text = String(action.text);
        if (!text || text.length > 500 || /[\u0000-\u001f\u007f]/.test(text)) throw new Error('Text contains unsupported control characters');
        await shell('input','text',text.replace(/%/g,'%25').replace(/ /g,'%s')); break;
      }
      case 'press_back': await shell('input','keyevent','4'); break;
      case 'press_home': await shell('input','keyevent','3'); break;
      case 'wait': await sleep(Math.min(30000,Math.max(0,Number(action.seconds)||0)*1000)); break;
      case 'screenshot': await this.getScreenshot(id); break;
      case 'read_screen': { return await this.readScreen(id); }
      case 'wifi_toggle': { const enabled=!!action.enabled; await shell('svc','wifi',enabled?'enable':'disable'); const {stdout}=await execFileAsync(this.adbPath,['-s',target,'shell','dumpsys','wifi'],{timeout}); return {requestedEnabled:enabled,statusText:stdout.slice(0,5000)}; }
      case 'wifi_status': { const {stdout}=await execFileAsync(this.adbPath,['-s',target,'shell','dumpsys','wifi'],{timeout}); return {text:stdout.slice(0,5000)}; }
      default: throw new Error(`Unsupported Android action: ${action.type}`);
    }
  }
  async listApplications(id) {
    const out = await this.#adb(id,['shell','pm','list','packages']);
    return out.split('\n').map(x=>x.trim().replace(/^package:/,'')).filter(Boolean);
  }
  async installApplication(id, app, expectedSha256=null) {
    if (typeof app !== 'string' || !/^https:\//i.test(app)) throw new Error('APK installation requires an HTTPS URL');
    const url = new URL(app);
    const host = url.hostname.toLowerCase();
    if (url.protocol !== 'https:' || url.port && url.port !== '443' || url.username || url.password || host === 'localhost' || host.endsWith('.local') || url.hash)
      throw new Error('APK URL must be a clean HTTPS URL on the standard port');
    const buf=await downloadPublicHttpsPinned(url);
    const tmp = path.join(os.tmpdir(), `vmh-${crypto.randomUUID()}.apk`);
    let target;
    try {
      if(expectedSha256!==null&&!/^[a-fA-F0-9]{64}$/.test(String(expectedSha256)))throw new Error('Expected APK SHA-256 must be a 64-character hex digest');
      if(expectedSha256&&crypto.createHash('sha256').update(buf).digest('hex').toLowerCase()!==String(expectedSha256).toLowerCase())throw new Error('APK SHA-256 verification failed');
      if (buf.length < 8 || buf[0] !== 0x50 || buf[1] !== 0x4b) throw new Error('Downloaded file is not a ZIP/APK');
      await fs.writeFile(tmp, buf, {mode:0o600});
      target = await this.#target(id); await this.#connect(target);
      await execFileAsync(this.adbPath, ['-s',target,'push',tmp,'/data/local/tmp/install.apk'], {timeout:60000});
      const {stdout,stderr} = await execFileAsync(this.adbPath, ['-s',target,'shell','pm','install','-r','/data/local/tmp/install.apk'], {timeout:120000});
      if (!/success/i.test(stdout+stderr)) throw new Error(`APK install not verified: ${(stdout+stderr).trim()}`);
      return {installed:true, detail:(stdout+stderr).trim()};
    } finally {
      if (target) { try { await execFileAsync(this.adbPath,['-s',target,'shell','rm','-f','/data/local/tmp/install.apk'],{timeout}); } catch {} }
      await fs.rm(tmp,{force:true});
    }
  }
  async uninstallApplication(id, app) {
    if (!/^[A-Za-z0-9_.]+$/.test(app)) throw new Error('Invalid Android package name');
    await this.#adb(id,['shell','pm','uninstall',app]);
  }
  async resetDevice(id) {
    throw new Error('Factory reset is intentionally disabled until persistent-volume lifecycle is configured');
  }
  async getDeviceInfo(id) {
    const target = await this.#target(id);
    await this.#connect(target);
    const read = async key => (await execFileAsync(this.adbPath,['-s',target,'shell','getprop',key],{timeout})).stdout.trim();
    return { model:await read('ro.product.model'), androidVersion:await read('ro.build.version.release'), screen:{w:1080,h:2400} };
  }
  async healthCheck() {
    try { await this.#docker('/_ping'); return { ok:true, detail:'Docker Engine reachable; Android devices are checked individually.' }; }
    catch (e) { return { ok:false, detail:e.message }; }
  }
}
AndroidProviderFactory.register('redroid', config => new RedroidProvider(config));
export { RedroidProvider };
