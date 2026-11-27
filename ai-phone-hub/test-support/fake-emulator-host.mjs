// TEST DOUBLE — NOT ANDROID, NOT A REAL EMULATOR. A stateful fake of avdmanager + the emulator process + adb attach/boot behaviour, so the
// provider's control logic (states, readiness, identity, storage separation bookkeeping, shutdown escalation, failure paths) can be tested
// on a host that cannot run Android. Every test that uses it must say "[FAKE TOOLCHAIN]". It proves nothing about real Android booting.
import fs from 'node:fs';import path from 'node:path';import os from 'node:os';import {FakeAdb} from './fake-adb.mjs';
export class FakeEmulatorHost{
 constructor(o={}){this.adb=new FakeAdb([]);this.procs=new Map();this.disks=new Map();this.foreign=new Map();this.pid=41000;this.bootMs=o.bootMs??50;this.attachMs=o.attachMs??25;this.accel=o.accel??true;this.cpus=o.cpus??8;this.freeMemMb=o.freeMemMb??16000;this.images=o.images||null;
  Object.assign(this,{createFails:false,failBoot:false,hang:false,ignoreEmuKill:false,ignoreSigterm:false,killDelay:20});this.spawned=[];this.killed=[];this.execs=[];this.timers=new Set();
  for(const k of['run','exec','spawnFn','inspectPid','killFn','hostInfo'])this[k]=this[k].bind(this)}
 later(ms,fn){const t=setTimeout(()=>{this.timers.delete(t);fn()},ms);t.unref?.();this.timers.add(t)}
 stopTimers(){for(const t of this.timers)clearTimeout(t);this.timers.clear()}
 hostInfo(){return{cpus:this.cpus,freeMemMb:this.freeMemMb,totalMemMb:this.freeMemMb*2}}
 async run(args,o){return this.adb.run(args,o)}
 async exec(cmd,args,{input,env={}}={}){const b=path.basename(cmd).replace(/\.(bat|exe)$/,'');this.execs.push([b,...args]);
  if(b==='emulator'&&args[0]==='-accel-check'){if(!this.accel)throw new Error('emulator -accel-check failed: KVM is not installed or not usable');return{stdout:'accel:\n0\nKVM (version 12) is installed and usable.\naccel\n',stderr:''}}
  if(b==='avdmanager'){const avdHome=env.ANDROID_AVD_HOME,name=args[args.indexOf('-n')+1];
   if(args[0]==='create'){if(this.createFails)throw new Error('avdmanager create failed: Package path is not valid. Valid system image paths are: null');const img=args[args.indexOf('-k')+1];if(this.images&&!this.images.includes(img))throw new Error(`avdmanager create failed: Package path is not valid ('${img}')`);if(input!=='no\n')throw new Error('avdmanager would have blocked waiting for the hardware-profile prompt');
    fs.mkdirSync(path.join(avdHome,name+'.avd'),{recursive:true});fs.writeFileSync(path.join(avdHome,name+'.avd','config.ini'),'AvdId='+name+'\nhw.ramSize=1536\ndisk.dataPartition.size=800M\n');fs.writeFileSync(path.join(avdHome,name+'.ini'),'avd.ini.encoding=UTF-8\npath='+path.join(avdHome,name+'.avd')+'\n');this.disks.set(name,{files:new Set(),marker:Math.random().toString(36).slice(2)});return{stdout:'',stderr:''}}
   if(args[0]==='delete'){fs.rmSync(path.join(avdHome,name+'.avd'),{recursive:true,force:true});fs.rmSync(path.join(avdHome,name+'.ini'),{force:true});this.disks.delete(name);return{stdout:'',stderr:''}}}
  throw new Error('fake toolchain: unsupported '+b+' '+args.join(' '))}
 spawnFn(cmd,args,opts){const name=args[args.indexOf('-avd')+1],port=+args[args.indexOf('-port')+1],avdHome=opts.env.ANDROID_AVD_HOME,fd=opts.stdio[1];let logPath=null;try{logPath=fs.readlinkSync('/proc/self/fd/'+fd)}catch{} /* a real child keeps its own copy of the fd; the fake re-opens the path because the provider closes its copy */ const say=t=>{try{fs.appendFileSync(logPath,t+'\n')}catch{}};this.spawned.push({cmd,args:args.slice(),env:opts.env});
  const proc={pid:++this.pid,avd:name,port,args:args.slice(),alive:true};this.procs.set(proc.pid,proc);const child={pid:proc.pid,on(){},unref(){}};
  const dir=path.join(avdHome,name+'.avd');
  if(!fs.existsSync(dir)){say(`PANIC: Unknown AVD name [${name}]`);proc.alive=false;return child}
  if([...this.procs.values()].some(p=>p!==proc&&p.alive&&p.port===port)){say('emulator: ERROR: port '+port+' already in use');proc.alive=false;return child}
  if([...this.procs.values()].some(p=>p!==proc&&p.alive&&p.avd===name)){say('emulator: ERROR: another emulator instance is running with this AVD');proc.alive=false;return child}
  const disk=this.disks.get(name);const img=path.join(dir,'userdata-qemu.img');
  if(args.includes('-wipe-data')){disk.files.clear();fs.rmSync(img,{force:true});say('emulator: wiping user data')}
  if(!fs.existsSync(img))fs.writeFileSync(img,'userdata:'+name+':'+Math.random());
  say('emulator: starting '+name+' on port '+port);
  if(this.failBoot){this.later(10,()=>{say('FATAL: could not boot the guest');proc.alive=false});return child}
  if(this.hang)return child;
  const serial='emulator-'+port;
  this.later(this.attachMs,()=>{if(!proc.alive)return;this.adb.devs.set(serial,{state:'offline',awake:true,fg:'com.fake.launcher',sys:new Set(['com.android.chrome','com.android.settings','com.fake.launcher']),user:new Set(),booted:'',bootanim:'running',avd:name,files:disk.files,ui:'<hierarchy></hierarchy>',onKill:()=>{if(!this.ignoreEmuKill)this.later(this.killDelay,()=>this.die(proc))}});
   this.later(this.bootMs,()=>{const d=this.adb.devs.get(serial);if(!proc.alive||!d)return;d.state='device';this.later(this.bootMs,()=>{if(!proc.alive||!this.adb.devs.get(serial))return;d.booted='1';this.later(this.bootMs/2,()=>{if(proc.alive)d.bootanim='stopped'})})})});
  return child}
 die(proc){if(!proc.alive)return;proc.alive=false;this.adb.devs.delete('emulator-'+proc.port)}
 inspectPid(pid){const p=this.procs.get(pid);if(p&&p.alive)return `/fake/sdk/emulator/emulator ${p.args.join(' ')}`;return this.foreign.get(pid)||null}
 killFn(pid,sig){this.killed.push([pid,sig]);const p=this.procs.get(pid);if(!p||!p.alive)return false;if(sig==='SIGKILL'||!this.ignoreSigterm)this.die(p);return true}
 get running(){return[...this.procs.values()].filter(p=>p.alive)}
}
// Lay out a fake SDK on disk so checkHost() finds binaries and the system image, and return a provider config wired to the fake host.
export function fakeSdk(root=fs.mkdtempSync(path.join(os.tmpdir(),'fake-sdk-')),arch=process.arch==='arm64'?'arm64-v8a':'x86_64'){const touch=f=>{fs.mkdirSync(path.dirname(f),{recursive:true});fs.writeFileSync(f,'')};touch(path.join(root,'emulator','emulator'));touch(path.join(root,'platform-tools','adb'));touch(path.join(root,'cmdline-tools','latest','bin','avdmanager'));touch(path.join(root,'system-images','android-34','google_apis',arch,'system.img'));return root}
export function fakeConfig(host,o={}){return{sdkRoot:o.sdk||fakeSdk(),home:o.home||fs.mkdtempSync(path.join(os.tmpdir(),'emu-home-')),run:host.run,exec:host.exec,spawnFn:host.spawnFn,inspectPid:host.inspectPid,killFn:host.killFn,hostInfo:host.hostInfo,platform:'fake',pollMs:10,bootTimeoutMs:3000,stopTimeoutMs:600,maxRunning:o.maxRunning??4,apkDir:o.apkDir??null,...o.cfg}}
