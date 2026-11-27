// EmulatorProvider: REAL Android virtual devices using the official Android SDK Emulator (QEMU-based) and avdmanager.
//
// STATUS (read this): this code drives the documented avdmanager / emulator / adb command lines. It has been tested ONLY against a FAKE
// TOOLCHAIN (test-support/fake-emulator-host.mjs) because the development host has no hardware virtualization, no Android SDK and no network.
// It has NOT booted a real Android system. `npm run emulator:doctor` checks a host; `npm run test:real-emulator` runs the real lifecycle
// tests on a compatible host. Until that passes on your hardware, treat boot/shutdown/storage behaviour as unverified.
//
// Model
//  - one phone = one AVD (name aph-<phone id hex>), created from an SDK system image, in a private ANDROID_AVD_HOME owned by this app.
//    The AVD directory holds that device's own userdata image, so Android data/storage is per device and persists across stop/start.
//  - the stable device id is the AVD name. The adb serial (emulator-<port>) changes between boots, so it is re-discovered and verified
//    (`adb emu avd name`) every time: a port that now belongs to another AVD is never mistaken for this device.
//  - emulators run as detached OS processes: they survive a Hub restart. Runtime facts live in <home>/devices/<name>/state.json.
//  - "running" means ALL of: emulator process alive, adb state `device`, sys.boot_completed=1, bootanim stopped, package manager answering.
//  - no snapshots (-no-snapshot): every start is a cold boot, so persisted data is the real userdata image, not a saved RAM snapshot.
//  - stop = `adb emu kill` (clean shutdown) then SIGTERM/SIGKILL only if the process refuses and its command line proves it is our emulator.
//  - reset = the next start uses the official `-wipe-data`. delete = `avdmanager delete avd` + verified removal of every file we created.
import {spawn,execFile} from 'node:child_process';import fs from 'node:fs';import os from 'node:os';import path from 'node:path';import crypto from 'node:crypto';import net from 'node:net';
import {AdbProvider,adbRunner} from './adb-provider.mjs';import {AndroidProviderFactory} from './provider.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const NAME=/^aph-[a-f0-9]{8,32}$/;
const win=process.platform==='win32',exe=n=>win?n+'.exe':n,bat=n=>win?n+'.bat':n;
const archFor=()=>process.arch==='arm64'?'arm64-v8a':'x86_64';
export const EMU_STATES=['creating','starting','running','stopped','failed'];
/** Run a command, optionally feeding stdin. Rejects with a message that includes stderr. */
export function execRunner(){return(cmd,args,{input,env,timeoutMs=120000}={})=>new Promise((res,rej)=>{const c=execFile(cmd,args,{env,timeout:timeoutMs,maxBuffer:16*1024*1024,windowsHide:true},(e,out,err)=>e?rej(new Error(`${path.basename(cmd)} ${args[0]||''} failed: ${String(err||out||e.message).trim().slice(0,400)}`)):res({stdout:String(out),stderr:String(err)}));if(input!==undefined){c.stdin.on('error',()=>{});c.stdin.end(input)}})}
const defaultSpawn=(cmd,args,o)=>spawn(cmd,args,o);
const defaultInspectPid=async pid=>{if(win)return null;try{const r=await execRunner()('ps',['-p',String(pid),'-o','args='],{timeoutMs:5000});return r.stdout.trim()||null}catch{return null}};
const defaultKill=(pid,sig)=>{try{process.kill(pid,sig);return true}catch{return false}};
const tailOf=file=>{try{return fs.readFileSync(file,'utf8').split('\n').filter(Boolean).slice(-12).join(' | ').slice(-900)}catch{return ''}};
const setIni=(text,kv)=>{let t=text;for(const[k,v]of Object.entries(kv)){const re=new RegExp('^'+k.replace(/\./g,'\\.')+'=.*$','m');t=re.test(t)?t.replace(re,`${k}=${v}`):t.replace(/\n?$/,`\n${k}=${v}\n`)}return t};
export class EmulatorProvider extends AdbProvider{
 name='emulator';simulated=false;persistent=true;
 constructor(cfg={}){const sdk=cfg.sdkRoot||process.env.ANDROID_SDK_ROOT||process.env.ANDROID_HOME||'';const adbBin=cfg.adbBin||(sdk?path.join(sdk,'platform-tools',exe('adb')):'adb');
  super({run:cfg.run||adbRunner(adbBin,cfg.adbTimeoutMs||15000),apkDir:cfg.apkDir??process.env.ADB_APK_DIR??null,aliases:cfg.aliases||{},timeoutMs:cfg.adbTimeoutMs||15000});
  this.sdk=sdk;this.adbBin=adbBin;this.emuBin=cfg.emulatorBin||path.join(sdk,'emulator',exe('emulator'));this.avdBin=cfg.avdmanagerBin||this.#findAvdmanager(sdk);
  this.home=path.resolve(cfg.home||process.env.EMULATOR_HOME||path.join(process.cwd(),'data','emulators'));this.avdHome=path.join(this.home,'avd');this.devDir=path.join(this.home,'devices');
  this.image=cfg.systemImage||process.env.EMULATOR_SYSTEM_IMAGE||`system-images;android-34;google_apis;${archFor()}`;this.profile=cfg.deviceProfile||'pixel_6';
  this.ramMb=+cfg.ramMb||2048;this.dataSize=cfg.dataPartition||'6G';this.cores=+cfg.cores||2;this.gpu=cfg.gpu||'swiftshader_indirect';this.headless=cfg.headless!==false;
  this.basePort=+cfg.basePort||5554;this.portCount=+cfg.portCount||15;this.bootMs=+cfg.bootTimeoutMs||300000;this.stopMs=+cfg.stopTimeoutMs||60000;this.pollMs=+cfg.pollMs||2000;this.createMs=+cfg.createTimeoutMs||180000;
  this.exec=cfg.exec||execRunner();this.spawnFn=cfg.spawnFn||defaultSpawn;this.inspectPid=cfg.inspectPid||defaultInspectPid;this.killFn=cfg.killFn||defaultKill;this.platform=cfg.platform||process.platform;this.hostInfo=cfg.hostInfo||(()=>({cpus:os.cpus().length,freeMemMb:Math.floor(os.freemem()/1048576),totalMemMb:Math.floor(os.totalmem()/1048576)}));
  const h=this.hostInfo();this.maxRunning=+cfg.maxRunning||Math.max(1,Math.min(Math.floor(h.cpus/this.cores),Math.floor(h.totalMemMb/(this.ramMb+768))));
  this.label=`REAL PROVIDER — Android Emulator (AVD, ${this.image.split(';').slice(1,3).join(' ')})`;this.locks=new Map();this.inflight=new Map();this.allocLock=Promise.resolve();
  fs.mkdirSync(this.avdHome,{recursive:true});fs.mkdirSync(this.devDir,{recursive:true})}
 #findAvdmanager(sdk){if(!sdk)return bat('avdmanager');const c=[path.join(sdk,'cmdline-tools','latest','bin',bat('avdmanager'))];try{for(const v of fs.readdirSync(path.join(sdk,'cmdline-tools')))c.push(path.join(sdk,'cmdline-tools',v,'bin',bat('avdmanager')))}catch{}c.push(path.join(sdk,'tools','bin',bat('avdmanager')));return c.find(f=>fs.existsSync(f))||c[0]}
 env(){return{...process.env,ANDROID_SDK_ROOT:this.sdk,ANDROID_HOME:this.sdk,ANDROID_AVD_HOME:this.avdHome,ANDROID_EMULATOR_HOME:path.join(this.home,'emu-home')}}
 // ---- identity & state files
 dir(id){if(!NAME.test(String(id)))throw new Error('Android provider unavailable: invalid device id');return path.join(this.devDir,id)}
 knows(id){return NAME.test(String(id))&&fs.existsSync(path.join(this.dir(id),'identity.json'))}
 identity(id){try{return JSON.parse(fs.readFileSync(path.join(this.dir(id),'identity.json'),'utf8'))}catch{return null}}
 state(id){try{return JSON.parse(fs.readFileSync(path.join(this.dir(id),'state.json'),'utf8'))}catch{return{phase:'stopped'}}}
 save(id,patch){const s={...this.state(id),...patch,updated:Date.now()};const f=path.join(this.dir(id),'state.json');fs.writeFileSync(f+'.tmp',JSON.stringify(s));fs.renameSync(f+'.tmp',f);return s}
 log(id){return path.join(this.dir(id),'emulator.log')}
 avdDir(id){return path.join(this.avdHome,id+'.avd')}
 listDevices(){try{return fs.readdirSync(this.devDir).filter(n=>NAME.test(n)).map(n=>({id:n,created:(this.identity(n)||{}).created||0}))}catch{return[]}}
 async lock(id,fn){const prev=this.locks.get(id)||Promise.resolve();let done;const next=new Promise(r=>done=r);this.locks.set(id,next);await prev;try{return await fn()}finally{done();if(this.locks.get(id)===next)this.locks.delete(id)}} // strictly serialises start/stop/reset/delete per device
 // ---- host
 /** Real, runnable host check. Never throws. Every failing check carries the exact fix. */
 async checkHost(){const checks=[],add=(name,ok,detail,fix)=>checks.push({name,ok:!!ok,detail,fix:ok?undefined:fix});const ex=f=>{try{return fs.existsSync(f)}catch{return false}};
  add('ANDROID_SDK_ROOT set and present',this.sdk&&ex(this.sdk),this.sdk||'not set','Install the Android command-line tools and set ANDROID_SDK_ROOT (see EMULATOR_SETUP.md).');
  add('emulator binary',ex(this.emuBin),this.emuBin,'sdkmanager "emulator"');
  let adbOk=ex(this.adbBin);if(!adbOk&&!path.isAbsolute(this.adbBin)){try{await this.exec(this.adbBin,['version'],{timeoutMs:8000});adbOk=true}catch{}} // bare "adb": it must really run, not merely be named
  add('adb binary',adbOk,this.adbBin,'sdkmanager "platform-tools"  (or put adb on PATH)');add('avdmanager binary',ex(this.avdBin),this.avdBin,'sdkmanager "cmdline-tools;latest"');
  const [,api,tag,abi]=this.image.split(';');const imgDir=path.join(this.sdk||'.','system-images',api||'',tag||'',abi||'');add(`system image ${this.image}`,ex(path.join(imgDir,'system.img')),imgDir,`sdkmanager "${this.image}"`);
  add('image ABI matches host CPU',abi===archFor(),`image ${abi}, host ${process.arch}`,`Use an ${archFor()} image: EMULATOR_SYSTEM_IMAGE="system-images;android-34;google_apis;${archFor()}" (cross-architecture emulation is far too slow to use).`);
  let accel={ok:false,detail:'not checked'};
  if(this.platform==='linux'){let kvm=false,why='';try{fs.accessSync('/dev/kvm',fs.constants.R_OK|fs.constants.W_OK);kvm=true;why='/dev/kvm is readable and writable'}catch(e){why=fs.existsSync('/dev/kvm')?'/dev/kvm exists but this user cannot read/write it':'/dev/kvm does not exist (no hardware virtualization exposed to this machine)'}accel={ok:kvm,detail:why}}
  if(ex(this.emuBin)&&(this.platform!=='linux'||accel.ok)){try{const r=await this.exec(this.emuBin,['-accel-check'],{env:this.env(),timeoutMs:20000});accel={ok:true,detail:String(r.stdout||r.stderr).trim().split('\n').pop().slice(0,160)}}catch(e){accel={ok:false,detail:e.message}}}
  add('hardware acceleration (KVM / HVF / WHPX / AEHD)',accel.ok,accel.detail,this.platform==='linux'?'Run on a host with VT-x/AMD-V enabled (bare metal or a VM with nested virtualization), then: sudo apt install qemu-kvm; sudo usermod -aG kvm $USER; log out and in.':this.platform==='darwin'?'Use macOS with Hypervisor.framework (Apple silicon or Intel with VT-x).':'Enable Windows Hypervisor Platform (or install the Android Emulator hypervisor driver) and enable virtualization in firmware.');
  const h=this.hostInfo();add(`memory for one emulator (${this.ramMb} MB + headroom)`,h.freeMemMb>=this.ramMb+512,`${h.freeMemMb} MB free of ${h.totalMemMb} MB`,'Free memory or lower EMULATOR_RAM_MB.');
  let disk=null;try{const s=fs.statfsSync(this.home);disk=Math.floor(s.bavail*s.bsize/1073741824)}catch{}add('free disk for AVD data (>= 8 GB)',disk===null||disk>=8,disk===null?'unknown':`${disk} GB free`,`Free disk space under ${this.home}.`);
  return{ok:checks.every(c=>c.ok),checks,capacity:{maxRunning:this.maxRunning,cpus:h.cpus,ramMbPerDevice:this.ramMb}}}
 async healthCheck(){const h=await this.checkHost();const bad=h.checks.filter(c=>!c.ok).map(c=>c.name);return{ok:h.ok,detail:h.ok?`emulator host ready; up to ${h.capacity.maxRunning} concurrent device(s)`:`host not ready: ${bad.slice(0,4).join('; ')}${bad.length>4?` (+${bad.length-4} more)`:''}`}}
 // ---- lifecycle
 async createDevice(o={}){const hex=(String(o.phoneId||'').replace(/[^a-f0-9]/gi,'').toLowerCase().slice(0,20)||crypto.randomBytes(8).toString('hex')).padEnd(8,'0'),name='aph-'+hex;
  if(fs.existsSync(this.dir(name)))throw new Error('Android provider unavailable: a device with this identity already exists');
  for(const need of[this.avdBin,this.emuBin])if(!fs.existsSync(need))throw new Error(`Android provider unavailable: ${path.basename(need)} not found (run \`npm run emulator:doctor\`)`);
  fs.mkdirSync(this.dir(name),{recursive:true});fs.writeFileSync(path.join(this.dir(name),'identity.json'),JSON.stringify({deviceId:name,phoneId:o.phoneId||null,created:Date.now(),systemImage:this.image,profile:this.profile,schema:1}));this.save(name,{phase:'creating'});
  try{await this.exec(this.avdBin,['create','avd','-n',name,'-k',this.image,'-d',this.profile,'--force'],{input:'no\n',env:this.env(),timeoutMs:this.createMs});
   const cfg=path.join(this.avdDir(name),'config.ini');if(!fs.existsSync(cfg))throw new Error('avdmanager reported success but no AVD config was created');
   fs.writeFileSync(cfg,setIni(fs.readFileSync(cfg,'utf8'),{'hw.ramSize':this.ramMb,'disk.dataPartition.size':this.dataSize,'hw.cpu.ncore':this.cores,'showDeviceFrame':'no'}));
   this.save(name,{phase:'stopped'});return{deviceId:name}}
  catch(e){await this.#removeFiles(name).catch(()=>{});throw new Error('Could not create the virtual device: '+e.message)}}
 async pidIsOurs(id,pid){if(!pid)return false;const cmd=await this.inspectPid(pid);return !!cmd&&cmd.includes('-avd')&&cmd.includes(id)}
 async alive(id){const st=this.state(id);return {st,alive:await this.pidIsOurs(id,st.pid)}}
 async #serialOf(id){const st=this.state(id);if(!st.port)return null;const serial='emulator-'+st.port;const att=await this.attached();const d=att.find(x=>x.serial===serial);if(!d)return{serial,state:null};
  if(d.state!=='device')return{serial,state:d.state};try{const out=String(await this.adb(['-s',serial,'emu','avd','name'],{timeoutMs:8000}));if(out.split('\n')[0].trim()!==id)return{serial,state:'foreign'}}catch{return{serial,state:'unreachable'}}return{serial,state:'device'}}
 async adbSerial(id){const s=await this.#serialOf(id);if(!s||s.state!=='device')throw new Error('Device is not running');return s.serial}
 async #probe(serial){const sh=(...c)=>this.adb(['-s',serial,'shell',...c],{timeoutMs:8000}).then(String);const boot=(await sh('getprop','sys.boot_completed')).trim()==='1';if(!boot)return{ready:false,why:'Android is still booting'};const anim=(await sh('getprop','init.svc.bootanim')).trim()==='stopped';if(!anim)return{ready:false,why:'boot animation still running'};let pm=false;try{pm=/package:/.test(await sh('pm','path','android'))}catch{}return pm?{ready:true}:{ready:false,why:'package manager not ready'}}
 async getDeviceStatus(id){if(!this.knows(id))throw new Error('Android provider unavailable: device not found');const{st,alive}=await this.alive(id);
  if(st.phase==='starting'&&!st.pid&&Date.now()-(st.startedAt||0)<20000)return{state:'starting',foreground:null,detail:'launching the emulator'};
  if(st.phase==='creating')return{state:'creating',foreground:null,detail:'creating the virtual device'};
  if(!alive){if(st.phase==='failed')return{state:'failed',foreground:null,detail:st.error||'start failed'};if(st.phase==='starting'||st.phase==='running'){const s=this.save(id,{phase:'failed',pid:null,error:'The emulator process exited unexpectedly'+(tailOf(this.log(id))?': '+tailOf(this.log(id)):'')});return{state:'failed',foreground:null,detail:s.error}}return{state:'stopped',foreground:null}}
  const s=await this.#serialOf(id);if(!s||s.state!=='device')return{state:'starting',foreground:null,detail:s&&s.state==='foreign'?'adb port belongs to another device':'waiting for the emulator to connect to adb'};
  const p=await this.#probe(s.serial).catch(e=>({ready:false,why:'adb: '+e.message.slice(0,80)}));if(!p.ready)return{state:'starting',foreground:null,detail:p.why};
  if(st.phase!=='running')this.save(id,{phase:'running',error:null});
  let fg=null;try{const w=await this.shell(id,'dumpsys','window'),m=/mCurrentFocus=Window\{[^ ]+ [^ ]+ ([A-Za-z0-9_.]+)[\/}]/.exec(w);if(m)fg=this.launcher.test(m[1])?'launcher':this.nameOf(m[1])}catch{}
  return{state:'running',foreground:fg}}
 async #pickPort(id){const used=new Set();for(const d of this.listDevices()){if(d.id===id)continue;const{st,alive}=await this.alive(d.id);if(alive&&st.port)used.add(st.port)}for(const a of await this.attached())if(/^emulator-\d+$/.test(a.serial))used.add(+a.serial.slice(9));
  for(let i=0;i<this.portCount;i++){const p=this.basePort+2*i;if(used.has(p))continue;if(await this.#portFree(p)&&await this.#portFree(p+1))return p}throw new Error(`No free emulator port in ${this.basePort}-${this.basePort+2*this.portCount-1}`)}
 #portFree(p){return new Promise(r=>{const s=net.createServer();s.once('error',()=>r(false));s.listen(p,'127.0.0.1',()=>s.close(()=>r(true)))})}
 async startDevice(id){if(!this.knows(id))throw new Error('Android provider unavailable: device not found');const ac=new AbortController();this.inflight.get(id)?.abort();this.inflight.set(id,ac);
  try{return await this.lock(id,()=>this.#start(id,ac.signal))}finally{if(this.inflight.get(id)===ac)this.inflight.delete(id)}}
 async #start(id,signal){let{st,alive}=await this.alive(id);const cancelled=()=>{if(signal.aborted)throw new Error('Start cancelled')};cancelled();
  if(alive){const cur=await this.getDeviceStatus(id);if(cur.state==='running'){return}}
  else{ // capacity + port allocation are serialised across devices so two starts never pick the same port or exceed the host's capacity
   const run=this.allocLock.then(async()=>{let n=0;for(const d of this.listDevices()){if(d.id!==id&&(await this.alive(d.id)).alive)n++}if(n>=this.maxRunning)throw new Error(`Host capacity reached: ${n} emulator(s) already running (limit ${this.maxRunning}; raise EMULATOR_MAX_RUNNING only if the host has the CPU and RAM)`);
    const port=await this.#pickPort(id);const wipe=fs.existsSync(path.join(this.dir(id),'wipe-on-next-start'));
    fs.writeFileSync(this.log(id),'');const fd=fs.openSync(this.log(id),'a');
    const args=['-avd',id,'-port',String(port),'-no-snapshot','-no-boot-anim','-no-audio','-gpu',this.gpu,'-memory',String(this.ramMb),'-cores',String(this.cores),...(this.headless?['-no-window']:[]),...(wipe?['-wipe-data']:[])];
    this.save(id,{phase:'starting',port,pid:null,error:null,startedAt:Date.now(),wipe});
    let child;try{child=this.spawnFn(this.emuBin,args,{detached:true,stdio:['ignore',fd,fd],env:this.env(),windowsHide:true})}finally{fs.closeSync(fd)}
    child.on?.('error',e=>{this.save(id,{phase:'failed',pid:null,error:'Could not launch the emulator: '+e.message})});child.unref?.();
    if(!child.pid){const e=this.state(id).error||'emulator did not start (no process id)';this.save(id,{phase:'failed',error:e});throw new Error(e)}this.save(id,{pid:child.pid})});this.allocLock=run.catch(()=>{});await run}
  const deadline=Date.now()+this.bootMs;
  for(;;){cancelled();const cur=await this.getDeviceStatus(id);
   if(cur.state==='running'){const s=this.state(id);if(s.wipe){try{fs.rmSync(path.join(this.dir(id),'wipe-on-next-start'),{force:true})}catch{}this.save(id,{wipe:false})}try{await this.shell(id,'input','keyevent','224')}catch{}return}
   if(cur.state==='failed'){const e=`The emulator exited before Android finished booting: ${tailOf(this.log(id))||cur.detail||'no output'}`;this.save(id,{phase:'failed',error:e});throw new Error(e)}
   if(Date.now()>deadline){await this.#terminate(id).catch(()=>{});const e=`Android did not become ready within ${Math.round(this.bootMs/1000)}s (last status: ${cur.detail||cur.state}). Emulator log: ${tailOf(this.log(id))||'empty'}`;this.save(id,{phase:'failed',pid:null,error:e});throw new Error(e)}
   await sleep(this.pollMs)}}
 /** Graceful shutdown first; escalate only when the process is provably our emulator. Throws if it is still alive afterwards. */
 async #terminate(id){const{st,alive}=await this.alive(id);if(!alive)return;const s=await this.#serialOf(id);
  if(s&&s.state==='device'){try{await this.adb(['-s',s.serial,'emu','kill'],{timeoutMs:15000})}catch{}}
  const gone=async ms=>{const t=Date.now()+ms;while(Date.now()<t){if(!(await this.pidIsOurs(id,st.pid)))return true;await sleep(Math.min(this.pollMs,250))}return !(await this.pidIsOurs(id,st.pid))};
  if(await gone(this.stopMs))return;
  if(await this.pidIsOurs(id,st.pid)){this.killFn(st.pid,'SIGTERM');if(await gone(15000))return}
  if(await this.pidIsOurs(id,st.pid)){this.killFn(st.pid,'SIGKILL');if(await gone(10000))return}
  throw new Error('The emulator process did not exit')}
 async stopDevice(id){if(!this.knows(id))throw new Error('Android provider unavailable: device not found');this.inflight.get(id)?.abort();
  return this.lock(id,async()=>{await this.#terminate(id);this.save(id,{phase:'stopped',pid:null,error:null})})}
 async resetDevice(id){if(!this.knows(id))throw new Error('Android provider unavailable: device not found');await this.stopDevice(id);fs.writeFileSync(path.join(this.dir(id),'wipe-on-next-start'),String(Date.now()))} // the OFFICIAL -wipe-data flag is applied at the next start
 async #removeFiles(id){if(!NAME.test(id))return;const inside=(base,p)=>{const r=path.resolve(p);return r.startsWith(path.resolve(base)+path.sep)};for(const p of[this.avdDir(id),path.join(this.avdHome,id+'.ini'),this.dir(id)]){if(!inside(p.startsWith(this.avdHome)?this.avdHome:this.devDir,p))throw new Error('Refusing to delete outside the emulator home');fs.rmSync(p,{recursive:true,force:true})}}
 async deleteDevice(id){if(!NAME.test(String(id))||!this.knows(id))return; // idempotent
  this.inflight.get(id)?.abort();
  await this.lock(id,async()=>{await this.#terminate(id); // if it cannot be stopped we must NOT remove its files: the Hub keeps the reference and retries
   try{if(fs.existsSync(this.avdBin))await this.exec(this.avdBin,['delete','avd','-n',id],{env:this.env(),timeoutMs:60000})}catch{/* removal below is verified instead */}
   await this.#removeFiles(id);if(fs.existsSync(this.avdDir(id))||fs.existsSync(this.dir(id)))throw new Error('Virtual device files could not be removed')})}
 async getDeviceInfo(id){const s=await this.getDeviceStatus(id);if(s.state!=='running')return{state:s.state,emulator:true,image:this.image.split(';').slice(1,4).join(' ')}; // nothing to ask a device that is not booted
  const base=await super.getDeviceInfo(id);const g=async k=>(await this.shell(id,'getprop',k)).trim();return{...base,apiLevel:await g('ro.build.version.sdk'),abi:await g('ro.product.cpu.abi'),emulator:true}}
 capabilities(){return{...super.capabilities(),asyncLifecycle:true,factoryReset:true,destroysDevice:true,maxRunning:this.maxRunning}}
}
AndroidProviderFactory.register('emulator',cfg=>new EmulatorProvider(cfg||{}));
export function emulatorConfigFromEnv(env=process.env){const n=k=>env[k]?+env[k]:undefined;return{sdkRoot:env.ANDROID_SDK_ROOT||env.ANDROID_HOME,home:env.EMULATOR_HOME,systemImage:env.EMULATOR_SYSTEM_IMAGE,deviceProfile:env.EMULATOR_DEVICE_PROFILE,ramMb:n('EMULATOR_RAM_MB'),dataPartition:env.EMULATOR_DATA_SIZE,cores:n('EMULATOR_CORES'),gpu:env.EMULATOR_GPU,headless:env.EMULATOR_HEADLESS!=='0',maxRunning:n('EMULATOR_MAX_RUNNING'),bootTimeoutMs:n('EMULATOR_BOOT_TIMEOUT_MS'),apkDir:env.ADB_APK_DIR||null}}
