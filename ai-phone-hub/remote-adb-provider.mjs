// RemoteAdbProvider: drives REAL Android devices that live SOMEWHERE ELSE and are reached over the
// network with `adb connect` — cloud phones, hosted emulators, device-lab bridges and SSH tunnels.
// It extends AdbProvider, so screenshots, UI reading, control, app operations and task execution are
// exactly the ADB behaviour the hub already has; this class only adds endpoint lifecycle:
//   createDevice()  = `adb connect` the next free configured endpoint and allocate it
//   startDevice()   = reconnect first if the connection dropped, then the normal ADB start
//   deleteDevice()  = release the allocation and `adb disconnect` (the remote phone itself is untouched)
//   healthCheck()   = ok when at least one configured endpoint is reachable
//
// Which real services this covers (researched 2026-11-26, see PROVIDER.md "Remote providers"):
//   - Genymotion SaaS: run `gmsaas instances adbconnect <uuid>` on this host, put the printed
//     localhost:<port> endpoint in REMOTE_ADB_ENDPOINTS.
//   - Samsung Remote Test Lab: start a session in the web UI, run their `rdb` bridge on this host,
//     put its localhost endpoint in REMOTE_ADB_ENDPOINTS.
//   - Sauce Labs private devices: their access-api bridge exposes `adb connect localhost:7001`.
//   - VSPhone / VMOS cloud phones: open the ADB tunnel their API/console gives you (SSH -L ...),
//     put the resulting localhost endpoint in REMOTE_ADB_ENDPOINTS (or use PROVIDER=vsphone for
//     their native REST API instead).
//   - Your own Redroid/Android on a rented KVM VPS: forward its adb port over SSH, use localhost.
//
// STATUS: implemented against documented adb behaviour and TESTED ONLY against a FAKE adb
// (test-support/fake-adb.mjs), the same standard as AdbProvider. No live cloud endpoint was
// available in the development environment; the first live run may need tuning.
import {AdbProvider,adbConfigFromEnv} from './adb-provider.mjs';
import {AndroidProviderFactory} from './provider.mjs';
const EP=/^[A-Za-z0-9._-]+:\d{1,5}$/;
export class RemoteAdbProvider extends AdbProvider{
 name='remote-adb';
 constructor({endpoints=[],connectTimeoutMs=20000,...rest}={}){super({serials:endpoints,...rest});
  this.endpoints=endpoints.slice();
  for(const e of this.endpoints){if(!EP.test(e)||+e.split(':').pop()<1||+e.split(':').pop()>65535)throw new Error('Invalid remote adb endpoint "'+String(e).slice(0,64)+'" (expected host:port)')}
  this.connectMs=connectTimeoutMs;
  this.label=`REAL PROVIDER — REMOTE ADB (${this.endpoints.length} configured endpoint(s))`}
 async #connect(ep){const out=String(await this.adb(['connect',ep],{timeoutMs:this.connectMs}));if(!/connected to/i.test(out))throw new Error('adb connect '+ep+' failed: '+out.trim().slice(0,120))}
 async #online(ep){const att=await this.attached();const d=att.find(x=>x.serial===ep);return !!d&&d.state==='device'}
 async createDevice(o={}){const used=new Set([...this.alloc,...(o.inUse||[])]);const errs=[];
  for(const ep of this.endpoints){if(used.has(ep)||this.released.has(ep))continue;this.alloc.add(ep);/* reserve synchronously, before any await, so concurrent creates cannot pick the same endpoint */
   try{await this.#connect(ep);if(!await this.#online(ep))throw new Error('endpoint did not appear as an online device');return{deviceId:ep}}
   catch(e){this.alloc.delete(ep);errs.push(ep+': '+e.message)}}
  throw new Error('Android provider unavailable: no reachable remote adb endpoint'+(errs.length?' ('+errs.join('; ').slice(0,240)+')':''))}
 async startDevice(id){if(!this.knows(id))throw new Error('Android provider unavailable: device not found');if(!await this.#online(id))await this.#connect(id);await super.startDevice(id)}
 async deleteDevice(id){await super.deleteDevice(id);try{await this.adb(['disconnect',String(id)],{timeoutMs:5000})}catch{}}
 async healthCheck(){let v='';try{v=String(await this.adb(['version'])).split('\n')[0].trim().slice(0,80)}catch(e){return{ok:false,detail:e.message}}
  let online=0;const down=[];for(const ep of this.endpoints){try{if(!await this.#online(ep))await this.#connect(ep);if(await this.#online(ep))online++;else down.push(ep)}catch{down.push(ep)}}
  return{ok:online>0,detail:`${v}; ${online}/${this.endpoints.length} remote endpoint(s) reachable${down.length?'; unreachable: '+down.join(', ').slice(0,120):''}`}}
}
AndroidProviderFactory.register('remote-adb',cfg=>new RemoteAdbProvider(cfg||{}));
/** Build provider configuration from the environment (used by server.mjs). REMOTE_ADB_ENDPOINTS is a
 * comma-separated host:port list; ADB_BIN / ADB_APK_DIR / ADB_ALIASES / ADB_TIMEOUT_MS are shared with the adb provider. */
export function remoteAdbConfigFromEnv(env=process.env){const base=adbConfigFromEnv(env);return{bin:base.bin,endpoints:String(env.REMOTE_ADB_ENDPOINTS||'').split(',').map(x=>x.trim()).filter(Boolean),apkDir:base.apkDir,aliases:base.aliases,timeoutMs:base.timeoutMs,connectTimeoutMs:+env.REMOTE_ADB_CONNECT_TIMEOUT_MS||20000}}
