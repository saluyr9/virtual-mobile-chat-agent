// AdbProvider: drives REAL Android devices and emulators through the standard `adb` command-line tool (Android SDK platform-tools).
// STATUS: implemented against documented adb/Android shell behaviour and TESTED ONLY against a FAKE adb (test-support/fake-adb.mjs).
// It has not been run against a real device or emulator in this repository's environment (no adb, no device). First live run may need tuning
// (dumpsys output differs between Android versions). Everything the app reports still goes through getDeviceStatus verification.
//
// Honest semantics (see PROVIDER.md):
//  - A "device" is an adb serial the operator already has attached (USB, network adb, or a running emulator). This provider does NOT create
//    emulators or phones; createDevice() ALLOCATES a free attached serial. deleteDevice() RELEASES it (it never wipes a device).
//  - "stopped" = screen asleep, "running" = screen awake. Power-off/boot of hardware is not an adb capability.
//  - resetDevice() uninstalls third-party apps and returns to the home screen. It is NOT a factory reset.
//  - Apps are addressed by package id or by an alias (chrome, youtube, telegram, whatsapp, settings, gmail, maps + ADB_ALIASES).
//  - Nothing here accepts a shell command from the AI: every adb argument is built from validated fields.
import {execFile} from 'node:child_process';import fs from 'node:fs';import path from 'node:path';
import {AndroidProvider,AndroidProviderFactory} from './provider.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export const DEFAULT_ALIASES={chrome:'com.android.chrome',youtube:'com.google.android.youtube',telegram:'org.telegram.messenger',whatsapp:'com.whatsapp',settings:'com.android.settings',gmail:'com.google.android.gm',maps:'com.google.android.apps.maps'};
const SERIAL=/^[A-Za-z0-9._:-]{1,64}$/,PKG=/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/,APPNAME=/^[A-Za-z0-9_.-]{1,60}$/;
/** Real adb runner. args are passed as an argv array (no local shell). Binary mode returns a Buffer. */
export function adbRunner(bin='adb',defaultTimeout=15000){return(args,{timeoutMs=defaultTimeout,binary=false}={})=>new Promise((res,rej)=>execFile(bin,args,{timeout:timeoutMs,maxBuffer:32*1024*1024,encoding:binary?'buffer':'utf8',windowsHide:true},(e,out,err)=>e?rej(new Error('adb command failed: '+String(e.killed?'timed out':(err&&err.toString()||e.message)).slice(0,200))):res(out)))}
/** Quote text for the DEVICE shell (adb joins argv with spaces and the device shell re-parses it). ASCII only: `input text` cannot type other characters. */
export function quoteForDeviceShell(text){const t=String(text);if(t.length>500)throw new Error('Text too long (max 500 characters)');if(/[^\x20-\x7e]/.test(t))throw new Error('type_text supports printable ASCII only on this provider');return "'"+t.replace(/ /g,'%s').replace(/'/g,"'\\''")+"'"}
const xmlDec=s=>s.replace(/&quot;/g,'"').replace(/&apos;/g,"'").replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&amp;/g,'&');
/** Parse `uiautomator dump` XML into flat elements (regex based: the dump is machine-generated and flat enough for this). */
export function parseUiDump(xml){const els=[];for(const m of String(xml).matchAll(/<node\b([^>]*)>/g)){const a=attr=>{const r=new RegExp(attr+'="([^"]*)"').exec(m[1]);return r?xmlDec(r[1]):''};const b=/\[(\d+),(\d+)\]\[(\d+),(\d+)\]/.exec(a('bounds'));const text=a('text'),desc=a('content-desc');if(!text&&!desc&&a('clickable')!=='true')continue;els.push({text,desc,bounds:b?b.slice(1,5).map(Number):null,clickable:a('clickable')==='true'})}return{elements:els.slice(0,300),text:els.map(e=>e.text||e.desc).filter(Boolean).join('\n').slice(0,4000)}}
export class AdbProvider extends AndroidProvider{
 name='adb';simulated=false;persistent=true;
 constructor({run,bin=process.env.ADB_BIN||'adb',serials=null,apkDir=process.env.ADB_APK_DIR||null,aliases={},timeoutMs=15000,bootTimeoutMs=60000,launcherPattern=/launcher|\.home\b|systemui/i}={}){super();this.run=run||adbRunner(bin,timeoutMs);this.configured=serials&&serials.length?serials.slice():null;for(const s of this.configured||[])if(!SERIAL.test(s))throw new Error('Invalid adb serial in configuration');
  this.apkDir=apkDir;this.alias={...DEFAULT_ALIASES,...aliases};for(const[k,v]of Object.entries(this.alias))if(!APPNAME.test(k)||!PKG.test(v))throw new Error('Invalid app alias in configuration');this.rev=Object.fromEntries(Object.entries(this.alias).map(([k,v])=>[v,k]));this.bootMs=bootTimeoutMs;this.launcher=launcherPattern;this.alloc=new Set();this.released=new Set();
  this.label=`REAL PROVIDER — ADB (${this.configured?this.configured.length+' configured device(s)':'auto-discover'})`}
 // ---- plumbing
 // Subclasses (EmulatorProvider) override knows() and adbSerial(): the stable device id handed to the Hub need not be the adb serial of the moment.
 knows(id){return !this.released.has(id)&&(this.alloc.has(id)||!!(this.configured&&this.configured.includes(id)))}
 async adbSerial(id){return id}
 #serial(id){if(!SERIAL.test(String(id)))throw new Error('Android provider unavailable: invalid device id');if(!this.knows(id))throw new Error('Android provider unavailable: device not found');return id}
 async shell(id,...cmd){return this.#sh(id,...cmd)} // internal/test helper: NOT reachable from the AI or the HTTP API
 async adb(args,o){return this.#adb(args,o)}
 async attached(){return this.#attached()}
 async #adb(args,o){return this.run(args,o)}
 async #sh(id,...cmd){this.#serial(id);return String(await this.#adb(['-s',await this.adbSerial(id),'shell',...cmd]))}
 async #attached(){const out=String(await this.#adb(['devices']));return out.split('\n').slice(1).map(l=>l.trim().split(/\s+/)).filter(x=>x.length>=2&&SERIAL.test(x[0])).map(([s,st])=>({serial:s,state:st}))}
 pkgOf(app){const a=String(app??'');if(PKG.test(a))return a;const k=a.toLowerCase();if(this.alias[k])return this.alias[k];throw new Error(`Unknown app "${a.slice(0,60)}": use a package id (com.example.app) or add an alias (ADB_ALIASES)`)}
 nameOf(pkg){return this.rev[pkg]||pkg}
 // ---- lifecycle
 async createDevice(o={}){const att=await this.#attached();const used=new Set([...this.alloc,...(o.inUse||[])]);/* computed AFTER the await and followed by a synchronous alloc.add: concurrent calls cannot pick the same serial */const pool=this.configured||att.map(d=>d.serial);const pick=pool.find(s=>!used.has(s)&&att.some(d=>d.serial===s&&d.state==='device'));if(!pick)throw new Error('Android provider unavailable: no free attached adb device (attach a device/emulator, or authorise USB debugging)');this.alloc.add(pick);this.released.delete(pick);return{deviceId:pick}}
 async startDevice(id){this.#serial(id);const t=Date.now()+this.bootMs;await this.#adb(['-s',id,'wait-for-device'],{timeoutMs:this.bootMs});for(;;){const b=(await this.#sh(id,'getprop','sys.boot_completed')).trim();if(b==='1')break;if(Date.now()>t)throw new Error('Device did not finish booting in time');await sleep(500)}await this.#sh(id,'input','keyevent','224')}
 async stopDevice(id){await this.#sh(id,'input','keyevent','223')} // screen off; adb cannot power hardware down
 async deleteDevice(id){if(!SERIAL.test(String(id)))return;if(this.alloc.has(id)||(this.configured&&this.configured.includes(id))){try{await this.stopDevice(id)}catch{}}this.alloc.delete(id);this.released.add(id)} // releases the serial; never wipes the device
 async getDeviceStatus(id){this.#serial(id);const att=await this.#attached();const d=att.find(x=>x.serial===id);if(!d||d.state!=='device')return{state:'unknown',foreground:null};
  const pw=await this.#sh(id,'dumpsys','power'),awake=/mWakefulness=Awake/i.test(pw);if(!awake)return{state:'stopped',foreground:null};
  const w=await this.#sh(id,'dumpsys','window'),m=/mCurrentFocus=Window\{[^ ]+ [^ ]+ ([A-Za-z0-9_.]+)[\/}]/.exec(w);const pkg=m?m[1]:null;
  return{state:'running',foreground:pkg?(this.launcher.test(pkg)?'launcher':this.nameOf(pkg)):null}}
 async resetDevice(id){this.#serial(id);const out=await this.#sh(id,'pm','list','packages','-3');for(const l of out.split('\n')){const p=l.trim().replace(/^package:/,'');if(PKG.test(p)){const r=await this.#sh(id,'pm','uninstall',p);if(!/Success/i.test(r))throw new Error('Could not uninstall '+p)}}await this.#sh(id,'input','keyevent','3');await this.stopDevice(id)}
 // ---- observation
 async #requireRunning(id){const s=await this.getDeviceStatus(id);if(s.state!=='running')throw new Error('Device is not running');return s}
 async getScreenshot(id){await this.#requireRunning(id);const buf=await this.#adb(['-s',await this.adbSerial(id),'exec-out','screencap','-p'],{binary:true,timeoutMs:20000});const b=Buffer.isBuffer(buf)?buf:Buffer.from(buf,'binary');if(b.length<8||b.readUInt32BE(0)!==0x89504e47)throw new Error('Screenshot failed: device did not return a PNG');return{mime:'image/png',data:b.toString('base64')}}
 async readScreen(id){await this.#requireRunning(id);const out=await this.#adb(['-s',await this.adbSerial(id),'exec-out','uiautomator','dump','/dev/tty'],{timeoutMs:20000});const s=String(out);if(!/<hierarchy/.test(s))throw new Error('Screen read failed: no UI hierarchy returned');return parseUiDump(s)}
 async findUiElement(id,{text,desc}={}){if(!text&&!desc)throw new Error('findUiElement needs text or desc');const{elements}=await this.readScreen(id);const t=String(text||'').toLowerCase(),d=String(desc||'').toLowerCase();const e=elements.find(x=>x.bounds&&((t&&x.text.toLowerCase().includes(t))||(d&&x.desc.toLowerCase().includes(d))));return e?{found:true,bounds:e.bounds,center:{x:Math.round((e.bounds[0]+e.bounds[2])/2),y:Math.round((e.bounds[1]+e.bounds[3])/2)}}:{found:false}}
 async getDeviceInfo(id){this.#serial(id);const g=async k=>(await this.#sh(id,'getprop',k)).trim();const sz=/(\d+)x(\d+)/.exec(await this.#sh(id,'wm','size'));return{manufacturer:await g('ro.product.manufacturer'),model:await g('ro.product.model'),androidVersion:await g('ro.build.version.release'),screen:sz?{w:+sz[1],h:+sz[2]}:null}}
 async healthCheck(){try{const v=String(await this.#adb(['version'])).split('\n')[0].trim().slice(0,80);const att=await this.#attached();const online=att.filter(d=>d.state==='device').map(d=>d.serial);const missing=(this.configured||[]).filter(s=>!online.includes(s));return{ok:online.length>0&&!missing.length,detail:`${v}; ${online.length} device(s) online${missing.length?'; offline/unauthorised: '+missing.length:''}`}}catch(e){return{ok:false,detail:e.message}}}
 // ---- actions (fixed set; the argument list is always built here)
 async executeAction(id,a,ctx){const s=await this.#requireRunning(id),i=n=>{if(!Number.isInteger(n)||n<0||n>20000)throw new Error('Invalid coordinate');return String(n)};
  switch(a&&a.type){
   case 'open_app':{const pkg=this.pkgOf(a.app);if(!(await this.listApplications(id)).includes(this.nameOf(pkg)))throw new Error('App is not installed');const o=await this.#sh(id,'monkey','-p',pkg,'-c','android.intent.category.LAUNCHER','1');if(/No activities found|monkey aborted/i.test(o))throw new Error('Could not launch '+this.nameOf(pkg));return}
   case 'close_app':await this.#sh(id,'am','force-stop',this.pkgOf(a.app));return;
   case 'tap':await this.#sh(id,'input','tap',i(a.x),i(a.y));return;
   case 'swipe':await this.#sh(id,'input','swipe',i(a.x1),i(a.y1),i(a.x2),i(a.y2),'300');return;
   case 'type_text':await this.#sh(id,'input','text',quoteForDeviceShell(a.text));return;
   case 'press_back':await this.#sh(id,'input','keyevent','4');return;
   case 'press_home':await this.#sh(id,'input','keyevent','3');return;
   case 'wait':await sleep(Math.max(0,Math.min(60,Number(a.seconds)||0))*1000);return;
   case 'screenshot':await this.getScreenshot(id);return;
   case 'read_screen':await this.readScreen(id);return;
   default:throw new Error('Unsupported action')}}
 // ---- apps
 async listApplications(id){const o=await this.#sh(id,'pm','list','packages');return o.split('\n').map(l=>l.trim().replace(/^package:/,'')).filter(p=>PKG.test(p)).map(p=>this.nameOf(p).toLowerCase())}
 async installApplication(id,app){this.#serial(id);if(!this.apkDir)throw new Error('App installation needs APK files: set ADB_APK_DIR (adb cannot install from an app store)');const pkg=this.pkgOf(app),key=this.nameOf(pkg);const file=[key,pkg].map(n=>path.join(this.apkDir,n+'.apk')).find(f=>/^[\w./-]+$/.test(f)&&fs.existsSync(f));if(!file)throw new Error(`No APK for ${key} in ADB_APK_DIR (expected ${key}.apk or ${pkg}.apk)`);const o=await this.#adb(['-s',await this.adbSerial(id),'install','-r',file],{timeoutMs:120000});if(!/Success/i.test(String(o)))throw new Error('adb install did not report Success')}
 async uninstallApplication(id,app){const o=await this.#sh(id,'pm','uninstall',this.pkgOf(app));if(!/Success/i.test(o))throw new Error('Uninstall failed (system apps cannot be removed)')}
 capabilities(){return{screenshots:true,accounts:false,networks:false,swipe:true,readScreen:true,findUiElement:true,deviceInfo:true,install:!!this.apkDir,factoryReset:false,destroysDevice:false}}
}
AndroidProviderFactory.register('adb',cfg=>new AdbProvider(cfg||{}));
/** Build provider configuration from the environment (used by server.mjs). */
export function adbConfigFromEnv(env=process.env){const split=s=>String(s||'').split(',').map(x=>x.trim()).filter(Boolean);const aliases={};for(const kv of split(env.ADB_ALIASES)){const[k,v]=kv.split('=');if(k&&v)aliases[k.toLowerCase()]=v}return{bin:env.ADB_BIN||'adb',serials:split(env.ADB_SERIALS),apkDir:env.ADB_APK_DIR||null,aliases,timeoutMs:+env.ADB_TIMEOUT_MS||15000}}
