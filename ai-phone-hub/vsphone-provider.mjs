// VsphoneProvider: drives REAL persistent VSPhone cloud phones through the VSPhone Server OpenAPI
// (https://api.vsphone.com/vsphone/api/padApi/...), signed with their documented HMAC-SHA256 scheme
// (see vsphoneSign below, transcribed from the official User Guide's Java reference implementation).
// The same padApi family is published by VMOS Cloud, so VSPHONE_API_BASE can point at a compatible host.
//
// Honest semantics (see PROVIDER.md):
//  - A "device" is a cloud phone (padCode) the operator has ALREADY rented in the VSPhone console.
//    createDevice() ALLOCATES one; it never buys or rents anything (createMoneyOrder is a purchase
//    and is deliberately not called). deleteDevice() only releases the allocation — the rented
//    phone, its data and its billing are untouched.
//  - Cloud phones are always on; there is no power-off API. startDevice() waits until the pad
//    reports normal status; stopDevice() ends this hub's session with it (dissolveRoom + local
//    stopped state, mirroring how AdbProvider maps "stopped" to screen-off on hardware it cannot
//    power down). restartDevice() uses the real restart endpoint; resetDevice() uses the real
//    reset endpoint and DOES wipe the phone's data.
//  - Screenshots come from getLongGenerateUrl (a signed, expiring image URL fetched server-side).
//  - readScreen/findUiElement are NOT offered over this REST API (capabilities say so): the API has
//    no UI-hierarchy call. For full UI reading on a VSPhone phone, open its ADB tunnel and use the
//    remote-adb provider instead.
//  - Apps install from local APK files (VSPHONE_APK_DIR): uploadFile -> uploadFileV3(autoInstall).
//
// STATUS: implemented from the official OpenAPI documentation (endpoints, request fields and the
// signing algorithm were read from cloud.vsphone.com docs on 2026-11-26) and TESTED ONLY against a
// stub fetch implementing those documented endpoints (vsphone.test.mjs). It has NOT been run
// against a live VSPhone account — no credentials were available in the development environment.
// Response-shape parsing is defensive; the first live run may need tuning.
import crypto from 'node:crypto';import fs from 'node:fs';import path from 'node:path';
import {AndroidProvider,AndroidProviderFactory} from './provider.mjs';
import {DEFAULT_ALIASES,adbConfigFromEnv} from './adb-provider.mjs';
const sha256hex=d=>crypto.createHash('sha256').update(d).digest('hex');
const hmac=(key,data)=>crypto.createHmac('sha256',key).update(data).digest();
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const PKG=/^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z][A-Za-z0-9_]*)+$/,PAD=/^[A-Za-z0-9_-]{1,64}$/;
/** VSPhone V4 signing, transcribed from the official User Guide (example.html, PaasSignUtils):
 * canonical = host/x-date/content-type/signedHeaders/x-content-sha256 lines; StringToSign =
 * HMAC-SHA256 + xDate + scope + sha256(canonical); key = HMAC(HMAC(HMAC(SK, shortDate), service), "request"). */
export function vsphoneSign({accessKey,secretKey,host,body='',date=new Date(),contentType='application/json;charset=UTF-8'}){if(!accessKey||!secretKey)throw new Error('VSPhone signing needs an access key and a secret key');
 const xDate=date.toISOString().replace(/[-:]/g,'').replace(/\.\d{3}/,'');const shortDate=xDate.slice(0,8);const service='armcloud-paas';const signedHeaders='content-type;host;x-content-sha256;x-date';
 const canonical=['host:'+host,'x-date:'+xDate,'content-type:'+contentType,'signedHeaders:'+signedHeaders,'x-content-sha256:'+sha256hex(body||'')].join('\n');
 const stringToSign=['HMAC-SHA256',xDate,shortDate+'/'+service+'/request',sha256hex(canonical)].join('\n');
 const signingKey=hmac(hmac(hmac(Buffer.from(String(secretKey),'utf8'),shortDate),service),'request');
 const signature=crypto.createHmac('sha256',signingKey).update(stringToSign).digest('hex');
 return{authorization:`HMAC-SHA256 Credential=${accessKey}, SignedHeaders=${signedHeaders}, Signature=${signature}`,xDate,contentType}}
export class VsphoneProvider extends AndroidProvider{
 name='vsphone';simulated=false;persistent=true;
 constructor({accessKey,secretKey,baseUrl='https://api.vsphone.com',padCodes=[],fetchImpl=null,apkDir=null,aliases={},screen={w:1080,h:2400},pollMs=3000,readyTimeoutMs=120000,installTimeoutMs=180000}={}){super();
  if(!accessKey||!secretKey)throw new Error('VSPhone provider is not configured: set VSPHONE_ACCESS_KEY and VSPHONE_SECRET_KEY (VSPhone console -> Developer -> API)');
  this.ak=accessKey;this.sk=secretKey;this.base=String(baseUrl).replace(/\/+$/,'');this.host=new URL(this.base).host;
  this.pool=(padCodes||[]).slice();for(const p of this.pool)if(!PAD.test(p))throw new Error('Invalid VSPhone pad code in configuration');
  this.fetch=fetchImpl||globalThis.fetch;this.apkDir=apkDir;this.screen=screen;this.pollMs=pollMs;this.readyMs=readyTimeoutMs;this.installMs=installTimeoutMs;
  this.alias={...DEFAULT_ALIASES,...aliases};this.rev=Object.fromEntries(Object.entries(this.alias).map(([k,v])=>[v,k]));
  this.alloc=new Set();this.released=new Set();this.stopped=new Set();this.fg=new Map();
  this.label=`REAL PROVIDER — VSPhone cloud phones (${this.pool.length?this.pool.length+' configured':'auto-discover from account'})`}
 // ---- plumbing
 async #call(endpoint,bodyObj){const body=JSON.stringify(bodyObj||{});const s=vsphoneSign({accessKey:this.ak,secretKey:this.sk,host:this.host,body});
  const r=await this.fetch(this.base+'/vsphone/api/padApi/'+endpoint,{method:'POST',headers:{'content-type':s.contentType,'x-host':this.host,'x-date':s.xDate,'authorization':s.authorization},body});
  const j=await r.json().catch(()=>null);if(!j)throw new Error(`VSPhone API ${endpoint}: HTTP ${r.status} with no JSON response`);
  if(j.code!==200)throw new Error(`VSPhone API ${endpoint} failed: code ${j.code} ${String(j.msg||'').slice(0,120)}`);return j.data}
 #pad(id){if(!PAD.test(String(id)))throw new Error('Android provider unavailable: invalid device id');if(this.released.has(id)||!(this.alloc.has(id)||this.pool.includes(id)))throw new Error('Android provider unavailable: device not found');return id}
 async #pads(){const d=await this.#call('userPadList',{});return Array.isArray(d)?d:[]}
 async #padRow(id){return(await this.#pads()).find(p=>p&&p.padCode===id)||null}
 pkgOf(app){const a=String(app??'');if(PKG.test(a))return a;const p=this.alias[a.toLowerCase()];if(p)return p;throw new Error(`Unknown app "${a.slice(0,60)}": use a package id (com.example.app) or add an alias (ADB_ALIASES)`)}
 nameOf(pkg){return this.rev[pkg]||pkg}
 async #waitReady(id){const t=Date.now()+this.readyMs;for(;;){const row=await this.#padRow(id);if(row&&row.cvmStatus===100)return row;if(Date.now()>t)throw new Error('Cloud phone did not reach normal status in time (cvmStatus='+(row?row.cvmStatus:'missing')+')');await sleep(this.pollMs)}}
 // ---- lifecycle
 async createDevice(o={}){let pool=this.pool;if(!pool.length)pool=(await this.#pads()).map(p=>p.padCode);
  const used=new Set([...this.alloc,...(o.inUse||[])]);const pick=pool.find(p=>!used.has(p)&&!this.released.has(p));
  if(!pick)throw new Error('Android provider unavailable: no free VSPhone cloud phone (rent one in the VSPhone console, or list its pad code in VSPHONE_PAD_CODES)');
  this.alloc.add(pick);this.stopped.add(pick);return{deviceId:pick}}
 async startDevice(id){this.#pad(id);await this.#waitReady(id);this.stopped.delete(id)}
 async stopDevice(id){this.#pad(id);this.stopped.add(id);try{await this.#call('dissolveRoom',{padCodes:[id]})}catch{}}
 async restartDevice(id){this.#pad(id);await this.#call('restart',{padCodes:[id]});this.stopped.delete(id);await this.#waitReady(id)}
 async deleteDevice(id){if(!PAD.test(String(id)))return;this.alloc.delete(id);this.stopped.delete(id);this.fg.delete(id);this.released.add(id)} // releases the allocation only; the rented phone is untouched
 async getDeviceStatus(id){this.#pad(id);const row=await this.#padRow(id);if(!row)return{state:'unknown',foreground:null};
  if(this.stopped.has(id))return{state:'stopped',foreground:null};
  if(row.cvmStatus===100)return{state:'running',foreground:this.fg.get(id)??null};
  return{state:'unknown',foreground:null,detail:'cvmStatus='+row.cvmStatus}}
 async resetDevice(id){this.#pad(id);await this.#call('reset',{padCodes:[id]});await this.#waitReady(id);this.fg.delete(id);this.stopped.add(id)} // real wipe; ends stopped like the other providers
 async getDeviceInfo(id){this.#pad(id);const d=await this.#call('padInfo',{padCode:id});return{model:(d&&(d.padType||d.padName))||'VSPhone cloud phone',androidVersion:d&&d.androidVersion?String(d.androidVersion):undefined,screen:this.screen}}
 async healthCheck(){try{const pads=await this.#pads();return{ok:true,detail:`VSPhone API reachable; ${pads.length} cloud phone(s) on the account`}}catch(e){return{ok:false,detail:e.message}}}
 // ---- observation
 async #requireRunning(id){const s=await this.getDeviceStatus(id);if(s.state!=='running')throw new Error('Device is not running');return s}
 async getScreenshot(id){await this.#requireRunning(id);const d=await this.#call('getLongGenerateUrl',{padCodes:[id],format:'png'});
  const item=(Array.isArray(d)?d.find(x=>x&&x.padCode===id)||d[0]:d)||{};let url=item.url||item.screenshotLink||'';
  if(!url){const row=await this.#padRow(id);url=(row&&row.screenshotLink)||''}
  if(!url)throw new Error('Screenshot failed: VSPhone returned no image URL');
  const r=await this.fetch(url);if(!r.ok)throw new Error('Screenshot failed: image URL returned HTTP '+r.status);
  const buf=Buffer.from(await r.arrayBuffer());if(buf.length<8)throw new Error('Screenshot failed: empty image');
  const mime=r.headers.get('content-type')||(buf.readUInt32BE(0)===0x89504e47?'image/png':'image/jpeg');
  return{mime,data:buf.toString('base64')}}
 // ---- actions (fixed set; every request body is built here from validated fields)
 async executeAction(id,a){await this.#requireRunning(id);const i=n=>{if(!Number.isInteger(n)||n<0||n>20000)throw new Error('Invalid coordinate');return n};
  switch(a&&a.type){
   case 'open_app':{const pkg=this.pkgOf(a.app);await this.#call('startApp',{pkgName:pkg,padCodes:[id]});this.fg.set(id,this.nameOf(pkg).toLowerCase());return}
   case 'close_app':{const pkg=this.pkgOf(a.app);await this.#call('stopApp',{pkgName:pkg,padCodes:[id]});if(this.fg.get(id)===this.nameOf(pkg).toLowerCase())this.fg.set(id,'launcher');return}
   case 'tap':{const x=i(a.x),y=i(a.y);await this.#call('simulateTouch',{padCodes:[id],width:this.screen.w,height:this.screen.h,pointCount:1,positions:[{actionType:0,x,y,nextPositionWaitTime:30},{actionType:1,x,y}]});return}
   case 'swipe':{const x1=i(a.x1),y1=i(a.y1),x2=i(a.x2),y2=i(a.y2);await this.#call('simulateTouch',{padCodes:[id],width:this.screen.w,height:this.screen.h,pointCount:1,positions:[{actionType:0,x:x1,y:y1,nextPositionWaitTime:30},{actionType:2,x:x2,y:y2,nextPositionWaitTime:30},{actionType:1,x:x2,y:y2}]});return}
   case 'type_text':{const t=String(a.text??'');if(!t||t.length>500)throw new Error('type_text needs 1-500 characters');await this.#call('inputText',{padCodes:[id],text:t});return}
   case 'press_back':await this.#call('asyncCmd',{padCodes:[id],scriptContent:'input keyevent 4'});return;
   case 'press_home':await this.#call('asyncCmd',{padCodes:[id],scriptContent:'input keyevent 3'});this.fg.set(id,'launcher');return;
   case 'wait':await sleep(Math.max(0,Math.min(60,Number(a.seconds)||0))*1000);return;
   case 'screenshot':await this.getScreenshot(id);return;
   default:throw new Error('Unsupported action')}}
 // ---- apps
 async listApplications(id){this.#pad(id);const d=await this.#call('listInstalledApp',{padCodes:[id]});const out=new Set();
  const walk=x=>{if(!x)return;if(typeof x==='string'){if(PKG.test(x))out.add(x);return}if(Array.isArray(x)){for(const y of x)walk(y);return}if(typeof x==='object'){for(const k of['packageName','pkgName','pkg','package','appPackage'])if(typeof x[k]==='string')walk(x[k]);for(const k of['appList','apps','list','data'])if(x[k])walk(x[k])}};
  walk(d);return[...out].map(p=>this.nameOf(p).toLowerCase())}
 async installApplication(id,app){this.#pad(id);if(!this.apkDir)throw new Error('App installation needs APK files: set VSPHONE_APK_DIR (apps are uploaded from local APK files)');
  const pkg=this.pkgOf(app),key=this.nameOf(pkg);const file=[key,pkg].map(n=>path.join(this.apkDir,n+'.apk')).find(f=>/^[\w./-]+$/.test(f)&&fs.existsSync(f));
  if(!file)throw new Error(`No APK for ${key} in VSPHONE_APK_DIR (expected ${key}.apk or ${pkg}.apk)`);
  const form=new FormData();form.append('file',new Blob([fs.readFileSync(file)],{type:'application/vnd.android.package-archive'}),path.basename(file));
  const s=vsphoneSign({accessKey:this.ak,secretKey:this.sk,host:this.host,body:'',contentType:'multipart/form-data'});
  const up=await this.fetch(this.base+'/vsphone/api/padApi/uploadFile',{method:'POST',headers:{'x-host':this.host,'x-date':s.xDate,'authorization':s.authorization},body:form});
  const uj=await up.json().catch(()=>null);if(!uj||uj.code!==200)throw new Error('VSPhone uploadFile failed: '+((uj&&(uj.code+' '+uj.msg))||('HTTP '+up.status)));
  const ud=uj.data||{};const fileUniqueId=ud.fileUniqueId||ud.uniqueId||ud.fileId||ud.id;if(!fileUniqueId)throw new Error('VSPhone uploadFile did not return a fileUniqueId');
  await this.#call('uploadFileV3',{padCodes:[id],fileUniqueId,autoInstall:true});
  const t=Date.now()+this.installMs;for(;;){if((await this.listApplications(id)).includes(key.toLowerCase()))return;if(Date.now()>t)throw new Error('Install did not complete in time (VSPhone task still running?)');await sleep(this.pollMs)}}
 async uninstallApplication(id,app){this.#pad(id);const pkg=this.pkgOf(app);await this.#call('uninstallApp',{apkPackageList:[pkg],padCodeList:[id]});
  const t=Date.now()+30000;for(;;){if(!(await this.listApplications(id)).includes(this.nameOf(pkg).toLowerCase()))return;if(Date.now()>t)throw new Error('Uninstall did not complete in time');await sleep(this.pollMs)}}
 capabilities(){return{screenshots:true,accounts:false,networks:false,swipe:true,readScreen:false,findUiElement:false,deviceInfo:true,install:!!this.apkDir,factoryReset:true,destroysDevice:false}}
}
AndroidProviderFactory.register('vsphone',cfg=>new VsphoneProvider(cfg||{}));
/** Build provider configuration from the environment (used by server.mjs). Credentials come only from the environment. */
export function vsphoneConfigFromEnv(env=process.env){const split=s=>String(s||'').split(',').map(x=>x.trim()).filter(Boolean);return{accessKey:env.VSPHONE_ACCESS_KEY||'',secretKey:env.VSPHONE_SECRET_KEY||'',baseUrl:env.VSPHONE_API_BASE||'https://api.vsphone.com',padCodes:split(env.VSPHONE_PAD_CODES),apkDir:env.VSPHONE_APK_DIR||env.ADB_APK_DIR||null,aliases:adbConfigFromEnv(env).aliases,screen:{w:+env.VSPHONE_SCREEN_W||1080,h:+env.VSPHONE_SCREEN_H||2400}}}
