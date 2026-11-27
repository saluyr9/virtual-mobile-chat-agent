import {SqliteDatabase} from './db.mjs';import {PgDatabase} from './pg.mjs';import EventEmitter from 'node:events';import crypto from 'node:crypto';
const id=()=>crypto.randomUUID(),now=()=>Date.now(),sleep=ms=>new Promise(r=>setTimeout(r,ms));
export const redact=s=>String(s??'').replace(/(sk-[A-Za-z0-9_-]{8,}|Bearer\s+[\w.-]+|(?:password|passwd|token|api[_-]?key|secret)\s*[=:]\s*\S+)/gi,'[REDACTED]');
import {AndroidProvider,MockAndroidProvider,AndroidProviderFactory,VirtualDeviceManager,appIs} from './provider.mjs';export {AndroidProvider,MockAndroidProvider,AndroidProviderFactory,VirtualDeviceManager,appIs};
// ---- Strict action schema + fast mode
const SCHEMA={open_app:{app:'string'},close_app:{app:'string'},install_fdroid_app:{package:'string'},search_fdroid:{query:'string'},tap:{x:'number',y:'number'},tap_text:{text:'string'},swipe:{x1:'number',y1:'number',x2:'number',y2:'number'},type_text:{text:'string'},press_back:{},press_home:{},screenshot:{},read_screen:{},wifi_toggle:{enabled:'boolean'},wifi_status:{},wait:{seconds:'number'}};
export function validateActions(a){if(!Array.isArray(a)||!a.length||a.length>25)throw new Error('Invalid plan: expected 1-25 actions');
 return a.map(x=>{const s=x&&typeof x.type=='string'&&Object.hasOwn(SCHEMA,x.type)?SCHEMA[x.type]:null;if(!s)throw new Error('Invalid plan: unknown action');const o={type:x.type};
  for(const[k,t]of Object.entries(s)){if(typeof x[k]!==t||(t==='number'&&!Number.isFinite(x[k])))throw new Error(`Invalid plan: ${x.type}.${k}`);o[k]=x[k]}
  if(o.type=='wait'&&(o.seconds<0||o.seconds>60))throw new Error('Invalid plan: wait out of range');
  for(const k of ['x','y','x1','y1','x2','y2'])if(k in o&&!(Number.isInteger(o[k])&&o[k]>=0&&o[k]<=20000))throw new Error(`Invalid plan: ${o.type}.${k} out of range`);
  if('app' in o&&!/^[\w.\- ]{1,60}$/.test(o.app))throw new Error('Invalid plan: app name');if(o.type==='install_fdroid_app'&&!/^[A-Za-z0-9_.]{3,180}$/.test(o.package))throw new Error('Invalid plan: package name');if(o.type==='search_fdroid'&&(o.query.length<2||o.query.length>120))throw new Error('Invalid plan: F-Droid query length');if(o.type=='type_text'&&(o.text.length<1||o.text.length>500))throw new Error('Invalid plan: text length');if(o.type=='tap_text'&&(o.text.length<1||o.text.length>200))throw new Error('Invalid plan: text length');return o})}
const FAST=[[/^install fdroid ([A-Za-z0-9_.]{3,180})$/i,m=>({type:'install_fdroid_app',package:m[1]})],[/^find fdroid app (.{2,120})$/i,m=>({type:'search_fdroid',query:m[1].trim()})],[/^open (?:the )?(.+)$/i,m=>({type:'open_app',app:m[1].trim()})],[/^close (.+)$/i,m=>({type:'close_app',app:m[1].trim()})],[/^(?:press )?home$/i,()=>({type:'press_home'})],[/^(?:press )?back$/i,()=>({type:'press_back'})],[/^screenshot$/i,()=>({type:'screenshot'})],[/^read screen$/i,()=>({type:'read_screen'})],[/^tap text (.+)$/i,m=>({type:'tap_text',text:m[1].trim()})],[/^wifi (?:on|enable)$/i,()=>({type:'wifi_toggle',enabled:true})],[/^wifi (?:off|disable)$/i,()=>({type:'wifi_toggle',enabled:false})],[/^wifi status$/i,()=>({type:'wifi_status'})],[/^wait (\d+)\s*s?$/i,m=>({type:'wait',seconds:+m[1]})],[/^type (.+)$/i,m=>({type:'type_text',text:m[1]})],[/^tap (\d+)\s*,\s*(\d+)$/i,m=>({type:'tap',x:+m[1],y:+m[2]})],[/^swipe (\d+)\s*,\s*(\d+)\s*(?:to|->)\s*(\d+)\s*,\s*(\d+)$/i,m=>({type:'swipe',x1:+m[1],y1:+m[2],x2:+m[3],y2:+m[4]})]];
// Deterministic classifier: no model call. Every piece must be a known command, otherwise null (=> agent mode, or a clear error): ambiguous text is never guessed into a device action.
export function fastPlan(text){const out=[];for(const part of String(text).split(/\s*(?:,? then|;)\s*/i)){const f=FAST.find(([r])=>r.test(part.trim()));if(!f)return null;out.push(f[1](part.trim().match(f[0])))}try{return validateActions(out)}catch{return null}}
// AIProvider: no model is bundled. Complex tasks need an external AI that returns JSON actions (validated above).
export const MAXSTEPS=12; // AIProvider contract: async next({instruction,history,observation}) -> {actions:[...validated schema], done:boolean, summary?:string(<=200, user-facing, no reasoning), expect?:{foreground:string}}
export class AIProvider{configured=false;async next(){throw new Error('REQUIRES EXTERNAL AI PROVIDER: complex instructions need a configured model')}}
import fs from 'node:fs';const tick=(()=>{let l=0;return()=>l=Math.max(l+1,Date.now())})(); // strictly increasing ms: gives portable insertion ordering without relying on engine-specific row ids
const pw=(p,s=crypto.randomBytes(16))=>s.toString('hex')+':'+crypto.scryptSync(p,s,32).toString('hex');
const hash=t=>crypto.createHash('sha256').update(t).digest('hex');
// What the user sees: creating -> stopped -> starting -> running -> stopping -> stopped, or failed (with status_detail). 'online'/'busy' are stored states that both mean the Android system is booted and connected.
const LIFE={provisioning:'creating',starting:'starting',stopping:'stopping',online:'running',busy:'running',stopped:'stopped',failed:'failed',deleted:'deleted'};
export class Hub{
 constructor({file=':memory:',provider='mock',ai=new AIProvider(),maxConcurrent=10,maxDevices=100,idleMs=0,databaseUrl,workerId=id(),leaseMs=20000,providerConfig,aiCallsPerHour=600,intelligenceRunner=null}={}){this.db=Hub.makeDb({file,databaseUrl});this.migrate();this.p=provider instanceof VirtualDeviceManager?provider:new VirtualDeviceManager(typeof provider=='string'?AndroidProviderFactory.create(provider,providerConfig):provider);this.ai=ai;this.intelligenceRunner=intelligenceRunner;this.aiCalls=new Map();this.aiLimit=aiCallsPerHour;this.asyncLife=!!(this.p.capabilities().asyncLifecycle);this.bg=new Set();this.max=maxConcurrent;this.maxDevices=maxDevices;this.idleMs=idleMs;this.workerId=workerId;this.leaseMs=leaseMs;
  this.bus=new EventEmitter();this.bus.setMaxListeners(0);this.running=new Map();this.lost=new Set();this.paused=false;this.shuttingDown=false;this.pumping=false;this.beatTimer=null;this.wakeTimer=null;this.workerTimer=null;this.recover()}
 q(sql,...a){return this.db.all(sql,...a)}run(sql,...a){return this.db.run(sql,...a)}
 notify(u,e){this.bus.emit('e:'+u,e)}
 audit(u,a,d=''){this.run('INSERT INTO audit(user_id,action,detail,at)VALUES(?,?,?,?)',u,a,redact(d),now())}
 log(u,ph,t,kind,line){this.run('INSERT INTO logs(user_id,phone_id,task_id,kind,line,at)VALUES(?,?,?,?,?,?)',u,ph,t,kind,redact(line),now())}
 static makeDb({file,databaseUrl}){const u=databaseUrl??process.env.DATABASE_URL;return u&&/^postgres(ql)?:/.test(u)?new PgDatabase(u):new SqliteDatabase(file)}
 backup(to){return this.db.backup(to)}close(){this.shuttingDown=true;for(const k of ['beatTimer','wakeTimer','workerTimer','healthMonitorTimer']){clearTimeout(this[k]);clearInterval(this[k])}try{this.db.close&&this.db.close()}catch{}}integrityCheck(){return this.db.integrityCheck()}
 migrate(){const dir=new URL(this.db.dialect=='postgres'?'./migrations/postgres/':'./migrations/',import.meta.url);this.db.exec('CREATE TABLE IF NOT EXISTS schema_migrations(version TEXT PRIMARY KEY,applied BIGINT)');for(const f of fs.readdirSync(dir).filter(f=>f.endsWith('.sql')).sort()){if(this.q('SELECT 1 FROM schema_migrations WHERE version=?',f).length)continue;this.db.exec('BEGIN');try{this.db.exec(fs.readFileSync(new URL(f,dir),'utf8'));this.run('INSERT INTO schema_migrations VALUES(?,?)',f,now());this.db.exec('COMMIT')}catch(e){this.db.exec('ROLLBACK');throw e}}}
 // Durable-queue recovery. Queue, pauses, approvals, STOP ALL and cooldowns live in the database, so they simply persist.
 // What cannot persist is an EXECUTION that was in flight when its worker died: it is failed (never silently re-run or reported as done) and can be retried.
 // Provider devices of a non-persistent provider (the simulator) die with the process, so their phones are marked stopped.
 recover(){this.reap();if(!this.p.persistent)this.run("UPDATE phones SET status='stopped' WHERE status='online'");for(const r of this.q("SELECT id FROM tasks WHERE status IN('queued','running')"))this.finish(r.id);this.pump()}
 // auth
 register(email,pass,role=null){try{return this.#register(email,pass,role)}catch(e){if(/unique|duplicate/i.test(e.message)||e.code==='23505')throw new Error('Email already registered');throw e}}
 #register(email,pass,role=null){if(!/^\S+@\S+\.\S+$/.test(email||'')||String(pass||'').length<10)throw new Error('Invalid email or password (min 10 chars)');const u=id();const isFirst=this.q('SELECT COUNT(*) n FROM users')[0]?.n===0;const finalRole=role||(isFirst?'owner':'operator');this.run('INSERT INTO users(id,email,pw,created,role) VALUES(?,?,?,?,?)',u,email.toLowerCase(),pw(pass),now(),finalRole);return u}
 login(email,pass){const k=String(email).toLowerCase().slice(0,254),f=this.q('SELECT fails AS n,locked_until AS until FROM login_attempts WHERE email=?',k)[0];if(f&&f.n>=5&&now()<f.until)throw new Error('Too many attempts. Try again later.');try{const t=this.#login(email,pass);this.run('DELETE FROM login_attempts WHERE email=?',k);this.run('DELETE FROM sessions WHERE exp<?',now());return t}catch(e){const n=(f&&now()<f.until?f.n:0)+1;this.run('DELETE FROM login_attempts WHERE email=?',k);this.run('INSERT INTO login_attempts VALUES(?,?,?)',k,n,now()+9e5);throw e}} // lockout state is persistent (survives restarts)
 #login(email,pass){const r=this.q('SELECT * FROM users WHERE email=?',String(email).toLowerCase())[0];if(!r)throw new Error('Invalid credentials');const[s,h]=r.pw.split(':');if(!crypto.timingSafeEqual(Buffer.from(pw(pass,Buffer.from(s,'hex')).split(':')[1],'hex'),Buffer.from(h,'hex')))throw new Error('Invalid credentials');const t=crypto.randomBytes(32).toString('hex');this.run('INSERT INTO sessions VALUES(?,?,?)',hash(t),r.id,now()+12*36e5);this.audit(r.id,'login');return t}
 changePassword(u,old,nw){const r=this.q('SELECT pw FROM users WHERE id=?',u)[0];const[s,h]=r.pw.split(':');let ok=false;try{ok=crypto.timingSafeEqual(Buffer.from(pw(String(old),Buffer.from(s,'hex')).split(':')[1],'hex'),Buffer.from(h,'hex'))}catch{}if(!ok)throw new Error('Invalid credentials');if(String(nw||'').length<10)throw new Error('Invalid email or password (min 10 chars)');this.run('UPDATE users SET pw=? WHERE id=?',pw(nw),u);this.run('DELETE FROM sessions WHERE user_id=?',u);this.audit(u,'password.change')}
 logoutAll(u){this.run('DELETE FROM sessions WHERE user_id=?',u);this.audit(u,'logout_all')}
 logout(t){this.run('DELETE FROM sessions WHERE h=?',hash(String(t)))}
 auth(t){const s=this.q('SELECT * FROM sessions WHERE h=? AND exp>?',hash(String(t)),now())[0];if(!s)throw new Error('Unauthorized');return s.user_id}
 authUser(t){const s=this.q("SELECT s.user_id,u.email,COALESCE(u.role,'operator') role FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.h=? AND s.exp>?",hash(String(t)),now())[0];if(!s)throw new Error('Unauthorized');return{userId:s.user_id,email:s.email,role:s.role}}
 getUser(u){const r=this.q("SELECT id,email,created,COALESCE(role,'operator') role FROM users WHERE id=?",u)[0];return r||null}
 getUserRole(u){const r=this.q("SELECT COALESCE(role,'operator') r FROM users WHERE id=?",u)[0];return r?r.r:'viewer'}
 listUsers(){return this.q("SELECT id,email,created,COALESCE(role,'operator') role FROM users ORDER BY created ASC")}
 updateUserRole(targetId,role){if(!['owner','admin','operator','viewer'].includes(role))throw new Error('Invalid role');this.run('UPDATE users SET role=? WHERE id=?',role,targetId)}
 // phones (every query scoped by user_id AND id)
 pub(r){const{provider_device_id,storage_ns,config_ns,...o}=r;return{...o,lifecycle:LIFE[r.status]||r.status,simulated:this.p.simulated,providerLabel:this.p.label}}
 async createPhone(u,{name,provider=this.p.name,network=null}){if(!name||name.length>80)throw new Error('Invalid name');if(provider!==this.p.name)throw new Error('Unknown provider');if(this.q('SELECT COUNT(*)n FROM phones WHERE user_id=? AND deleted_at IS NULL',u)[0].n>=this.maxDevices)throw new Error(`Device limit reached (MAX_DEVICES=${this.maxDevices})`);
  const pid=id(),t=tick();this.run('INSERT INTO phones(id,user_id,name,status,provider,provider_device_id,android_env_id,storage_ns,config_ns,network,created,updated,deleted_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',pid,u,name,'provisioning',provider,null,'env-'+pid.slice(0,8),'store-'+pid,'cfg-'+pid,JSON.stringify(network),t,t,null);
  this.run('INSERT INTO conversations VALUES(?,?,?)',id(),pid,u);
  if(this.asyncLife)this.job(()=>this.provision(u,pid));else await this.provision(u,pid);
  this.audit(u,'phone.create',pid);return this.getPhone(u,pid)}
 // Provision the provider device. Success is reported only after the provider returns a device id; any failure is stored on the phone (status_detail) and logged.
 async provision(u,pid){let dev=null;try{dev=await this.p.create({userId:u,phoneId:pid,inUse:this.q('SELECT provider_device_id d FROM phones WHERE provider_device_id IS NOT NULL').map(r=>r.d)});this.run("UPDATE phones SET provider_device_id=?,status='stopped',status_detail=NULL,updated=? WHERE id=? AND deleted_at IS NULL",dev,now(),pid);
   if(this.q('SELECT 1 FROM phones WHERE id=? AND deleted_at IS NULL',pid).length)this.notify(u,{type:'phone',id:pid});else{await this.p.destroy(dev);dev=null}}
  catch(e){this.run("UPDATE phones SET status='failed',status_detail=?,updated=? WHERE id=? AND deleted_at IS NULL",String(e.message).slice(0,500),now(),pid);this.notify(u,{type:'phone',id:pid});this.log(u,pid,null,'provider',/unique|duplicate/i.test(e.message)?'Provider returned a device that is already assigned to another phone':e.message);if(dev)try{await this.p.destroy(dev)}catch{}}}
 job(fn){const p=Promise.resolve().then(fn).catch(()=>{}).finally(()=>this.bg.delete(p));this.bg.add(p);return p}
 phoneGone(pid){return !this.q('SELECT 1 FROM phones WHERE id=? AND deleted_at IS NULL',pid).length}
 // Long-running provider lifecycle (real emulators boot in tens of seconds): the API call returns at once with status starting/stopping and these jobs finish the work.
 async startJob(u,pid){const r=this.q('SELECT provider_device_id d FROM phones WHERE id=? AND user_id=? AND deleted_at IS NULL',pid,u)[0];if(!r||!r.d)return;
  try{await this.p.start(r.d);const o=await this.p.observe(r.d);if(!o.on)throw new Error(o.detail||'Provider did not confirm start');if(this.phoneGone(pid))return;this.set(pid,'online');this.run('UPDATE phones SET last_active=? WHERE id=?',now(),pid)}
  catch(e){if(/Start cancelled/.test(e.message)||this.phoneGone(pid))return;this.set(pid,'failed',e.message);this.log(u,pid,null,'provider',e.message)}}
 async stopJob(u,pid,then){const r=this.q('SELECT provider_device_id d FROM phones WHERE id=? AND user_id=? AND deleted_at IS NULL',pid,u)[0];if(!r||!r.d)return;
  try{await this.p.stop(r.d);if((await this.p.observe(r.d)).on)throw new Error('Provider did not confirm stop');if(this.phoneGone(pid))return;if(then==='start'){this.set(pid,'starting');return this.startJob(u,pid)}if(then==='reset'){await this.p.reset(r.d);if((await this.p.observe(r.d)).on)throw new Error('Provider did not confirm reset')}this.set(pid,'stopped')}
  catch(e){if(this.phoneGone(pid))return;this.set(pid,'failed',e.message);this.log(u,pid,null,'provider',e.message)}}
 async powerAsync(u,r,op){const pid=r.id;
  if(r.status==='starting'||r.status==='stopping'){if((op==='start'&&r.status==='starting')||(op==='stop'&&r.status==='stopping'))return this.getPhone(u,pid);if(!(op==='stop'&&r.status==='starting'))throw new Error(`Phone is ${r.status}; wait until it finishes`)} // stop during a boot is allowed: it cancels the boot
  if(op==='start'&&(r.status==='online'||r.status==='busy'))return this.getPhone(u,pid);if(op==='stop'&&r.status==='stopped')return this.getPhone(u,pid);
  if(op==='reset')this.cancelPhone(u,pid);this.set(pid,op==='start'?'starting':'stopping');this.audit(u,'phone.'+op,pid);
  this.job(()=>op==='start'?this.startJob(u,pid):this.stopJob(u,pid,op==='restart'?'start':op==='reset'?'reset':undefined));return this.getPhone(u,pid)}
 raw(u,pid){const r=this.q('SELECT * FROM phones WHERE id=? AND user_id=? AND deleted_at IS NULL',pid,u)[0];if(!r)throw new Error('Not found');return r}
 getPhone(u,pid){return this.pub(this.raw(u,pid))}
 listPhones(u,{status,q,limit=50,offset=0}={}){return this.q('SELECT * FROM phones WHERE user_id=? AND deleted_at IS NULL'+(status?' AND status=?':'')+(q?" AND name LIKE ? ESCAPE '\\'":'')+' ORDER BY created,id LIMIT ? OFFSET ?',...[u,...(status?[status]:[]),...(q?['%'+String(q).replace(/[%_\\]/g,'\\$&')+'%']:[]),Math.min(limit,200),Math.max(0,offset)]).map(r=>this.pub(r))}
 updatePhone(u,pid,{name}){this.raw(u,pid);if(!name||name.length>80)throw new Error('Invalid name');this.run('UPDATE phones SET name=?,updated=? WHERE id=? AND user_id=?',name,now(),pid,u);return this.getPhone(u,pid)}
 async power(u,pid,op){const r=this.raw(u,pid);if(r.status=='provisioning'||!r.provider_device_id||(r.status=='failed'&&!this.asyncLife))throw new Error('Phone is not ready');if(this.asyncLife)return this.powerAsync(u,r,op);
  try{if(op=='start'||op=='restart'){if(op=='restart')await this.p.stop(r.provider_device_id);await this.p.start(r.provider_device_id);const o=await this.p.observe(r.provider_device_id);if(!o.on)throw new Error('Provider did not confirm start');this.set(pid,'online');this.run('UPDATE phones SET last_active=? WHERE id=?',now(),pid)}
  else if(op=='stop'){await this.p.stop(r.provider_device_id);if((await this.p.observe(r.provider_device_id)).on)throw new Error('Provider did not confirm stop');this.set(pid,'stopped')}else if(op=='reset'){this.cancelPhone(u,pid);await this.p.stop(r.provider_device_id);await this.p.reset(r.provider_device_id);const o=await this.p.observe(r.provider_device_id);if(o.on||o.foreground!=='launcher')throw new Error('Provider did not confirm reset');this.set(pid,'stopped')}}
  catch(e){this.set(pid,'failed');this.log(u,pid,null,'provider',e.message);throw e}this.audit(u,'phone.'+op,pid);return this.getPhone(u,pid)}
 set(pid,s,detail=null){this.run('UPDATE phones SET status=?,status_detail=?,updated=? WHERE id=? AND deleted_at IS NULL',s,detail?String(detail).slice(0,500):null,now(),pid);const r=this.q('SELECT user_id FROM phones WHERE id=?',pid)[0];if(r)this.notify(r.user_id,{type:'phone',id:pid})}
 // A RUNNING target keeps its row (and its slot) until its in-flight provider call really ends; exec() removes it afterwards.
 async deletePhone(u,pid){const r=this.raw(u,pid);this.cancelPhone(u,pid);let cleaned=true;try{await this.p.destroy(r.provider_device_id)}catch(e){cleaned=false;this.audit(u,'phone.device_cleanup_pending',pid+': '+e.message)}
  this.run('DELETE FROM messages WHERE conv_id IN(SELECT id FROM conversations WHERE phone_id=?)',pid);this.run('DELETE FROM conversations WHERE phone_id=?',pid);const tids=this.q('SELECT DISTINCT task_id FROM targets WHERE phone_id=?',pid).map(r=>r.task_id);this.run("DELETE FROM targets WHERE phone_id=? AND status!='running'",pid);this.run("UPDATE targets SET cancel_requested=1 WHERE phone_id=? AND status='running'",pid);tids.forEach(t=>this.finish(t));this.run('DELETE FROM logs WHERE phone_id=?',pid);this.run('DELETE FROM account_phones WHERE phone_id=?',pid);this.run('UPDATE networks SET phone_id=NULL WHERE phone_id=?',pid);
  this.run('UPDATE phones SET deleted_at=?,status=?,provider_device_id=?,network=NULL WHERE id=? AND user_id=?',now(),'deleted',cleaned?null:r.provider_device_id,pid,u);this.audit(u,'phone.delete',pid)}
 // chat
 conv(u,pid){this.raw(u,pid);return this.q('SELECT id FROM conversations WHERE phone_id=? AND user_id=?',pid,u)[0].id}
 messages(u,pid){return this.q('SELECT role,body,task_id,created FROM messages WHERE conv_id=? ORDER BY created,id',this.conv(u,pid))}
 say(c,role,body,task=null){if(!c)return;try{this.run('INSERT INTO messages VALUES(?,?,?,?,?,?)',id(),c,task,role,redact(body),tick())}catch(e){if(!/foreign key/i.test(e.message)&&e.code!=='23503')throw e}} // the phone (and its conversation) may have been deleted while a task was running
 clearChat(u,pid){this.run('DELETE FROM messages WHERE conv_id=?',this.conv(u,pid))}
  // tasks
  async createTask(u,{instruction,phoneIds,concurrency,intervalMs=0,timeoutMs=60000,cooldownMs=0,approval='automatic',forceAgent=false}){
   if(this.shuttingDown)throw new Error('Server is shutting down');if(this.flags(u).stopped)throw new Error('Scheduler is stopped (STOP ALL active)');if(!instruction||instruction.length>2000)throw new Error('Invalid instruction');
   if(![intervalMs,cooldownMs].every(x=>x>=0&&x<=36e5)||!(timeoutMs>0&&timeoutMs<=36e5)||!['automatic','manual'].includes(approval)||(concurrency!=null&&!(Number.isInteger(concurrency)&&concurrency>=1&&concurrency<=1000)))throw new Error('Invalid scheduler parameters');
   if(!Array.isArray(phoneIds)||!phoneIds.length||phoneIds.length>1000||new Set(phoneIds).size!=phoneIds.length)throw new Error('Explicit phoneIds required');
   for(const p of phoneIds)this.raw(u,p); // ownership check for EVERY target; throws if any isn't theirs (the claim query re-checks user_id = task.user_id = phone.user_id)
   let plan=fastPlan(instruction);const mode=forceAgent?'agent':(plan?'fast':'agent');if(forceAgent)plan=[];if(!plan&&mode==='agent'){if(!this.ai.configured)throw new Error('REQUIRES EXTERNAL AI PROVIDER: configure a local AI (Ollama) or AI provider; use a direct command for free built-in mode.');plan=[]}
   const tid=id(),t0=now(),manual=approval=='manual';
   this.tx(()=>{this.run('INSERT INTO tasks(id,user_id,instruction,status,params,created,finished,paused,concurrency) VALUES(?,?,?,?,?,?,NULL,?,?)',tid,u,instruction,manual?'waiting':'queued',JSON.stringify({plan,mode,concurrency:concurrency??null,intervalMs,timeoutMs,cooldownMs,approval}),tick(),manual?1:0,concurrency??null);
    phoneIds.forEach((p,i)=>{this.run("INSERT INTO targets(id,task_id,phone_id,status,queued_at,not_before,cancel_requested) VALUES(?,?,?,'queued',?,?,0)",id(),tid,p,tick(),t0+i*intervalMs);this.say(this.conv(u,p),'user',instruction,tid)})});
   this.audit(u,'task.create',`${tid} x${phoneIds.length}`);this.notify(u,{type:'task',id:tid});this.pump();return tid}
  timed(p,dl,what){const ms=dl-now();Promise.resolve(p).catch(()=>{});if(ms<=0)throw new Error('Task timed out');let t;return Promise.race([p,new Promise((_,rej)=>{t=setTimeout(()=>rej(new Error(`Task timed out (${what} did not respond)`)),ms)})]).finally(()=>clearTimeout(t))} // a hung provider call must not hold a phone's lease forever
 tx(fn){this.db.exec(this.db.dialect=='sqlite'?'BEGIN IMMEDIATE':'BEGIN');try{const r=fn();this.db.exec('COMMIT');return r}catch(e){try{this.db.exec('ROLLBACK')}catch{}throw e}}
  flags(u){return this.q('SELECT paused,stopped FROM user_flags WHERE user_id=?',u)[0]||{paused:0,stopped:0}}
  setFlag(u,col,v){if(col!=='paused'&&col!=='stopped')throw new Error('bad flag');this.run('INSERT INTO user_flags(user_id,paused,stopped) VALUES(?,0,0) ON CONFLICT DO NOTHING',u);this.run(`UPDATE user_flags SET ${col}=? WHERE user_id=?`,v,u)}
  // ---- DevicePool: claim = compare-and-set on the target row. A partial UNIQUE index (one 'running' target per phone) makes phone exclusivity a DATABASE guarantee across any number of workers.
  pump(){if(this.paused||this.shuttingDown||this.pumping)return;this.pumping=true;try{this.reap();const t=now(),live=()=>this.q("SELECT COUNT(*)n FROM targets WHERE status='running' AND lease_until>?",now())[0].n;let cap=this.max-live();
    if(cap>0){const cands=this.q("SELECT t.id,t.task_id,t.phone_id,k.user_id u,COALESCE(k.concurrency,?) lim FROM targets t JOIN tasks k ON k.id=t.task_id JOIN phones p ON p.id=t.phone_id AND p.user_id=k.user_id AND p.deleted_at IS NULL LEFT JOIN user_flags f ON f.user_id=k.user_id WHERE t.status='queued' AND COALESCE(t.not_before,0)<=? AND COALESCE(k.paused,0)=0 AND COALESCE(f.paused,0)=0 AND COALESCE(f.stopped,0)=0 AND COALESCE(p.cooldown_until,0)<=? AND NOT EXISTS(SELECT 1 FROM targets r WHERE r.phone_id=t.phone_id AND r.status='running') AND (SELECT COUNT(*) FROM targets r2 WHERE r2.task_id=t.task_id AND r2.status='running')<COALESCE(k.concurrency,?) ORDER BY COALESCE(t.queued_at,0),t.id LIMIT ?",this.max,t,t,this.max,cap*4+10);
     for(const c of cands){if(cap<=0)break;if(this.q("SELECT COUNT(*)n FROM targets WHERE task_id=? AND status='running'",c.task_id)[0].n>=c.lim)continue;if(this.claim(c))cap--}}
    this.scheduleWake()}finally{this.pumping=false}}
  claim(c){const t=now(),tok=id();try{if(this.run("UPDATE targets SET status='running',started=?,lease_owner=?,lease_token=?,lease_until=?,cancel_requested=0 WHERE id=? AND status='queued'",t,this.workerId,tok,t+this.leaseMs,c.id).changes!==1)return false}catch(e){if(/unique|duplicate/i.test(String(e.message))||e.code==='23505')return false;throw e} // lost the race for this phone/target
   const lose=()=>{this.run("UPDATE targets SET status='queued',started=NULL,lease_owner=NULL,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=? AND status='running'",c.id,tok);return false};
   if(this.q("SELECT COUNT(*)n FROM targets WHERE status='running' AND lease_until>?",t)[0].n>this.max)return lose(); // optimistic re-check: another worker may have claimed at the same moment
   if(this.q("SELECT COUNT(*)n FROM targets WHERE task_id=? AND status='running'",c.task_id)[0].n>c.lim)return lose();
   c.tok=tok;this.running.set(c.id,{p:c.phone_id,tid:c.task_id,u:c.u,tok});this.startBeat();
   this.exec(c).catch(e=>this.run("UPDATE targets SET status='failed',finished=?,error=?,lease_owner=NULL,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=? AND status='running'",now(),redact('Internal error: '+e.message),c.id,tok)).finally(()=>{this.running.delete(c.id);this.lost.delete(c.id);if(!this.running.size)this.stopBeat();this.run('DELETE FROM targets WHERE id=? AND phone_id IN(SELECT id FROM phones WHERE deleted_at IS NOT NULL)',c.id);this.finish(c.task_id);this.pump()});return true}
  startBeat(){if(this.beatTimer)return;this.beatTimer=setInterval(()=>this.beat(),Math.max(10,Math.floor(this.leaseMs/3)));this.beatTimer.unref?.()}
  stopBeat(){if(this.beatTimer){clearInterval(this.beatTimer);this.beatTimer=null}}
  beat(){for(const[t,r]of this.running)if(this.run("UPDATE targets SET lease_until=? WHERE id=? AND lease_token=? AND status='running'",now()+this.leaseMs,t,r.tok).changes!==1)this.lost.add(t);this.reap()}
  // A 'running' target whose lease expired (worker died/hung) or that was left by a previous incarnation of THIS worker id is failed, never re-run: its device actions may already have happened.
  reap(){if(this.shuttingDown)return 0;const rows=this.q("SELECT t.id,t.task_id,k.user_id u FROM targets t JOIN tasks k ON k.id=t.task_id WHERE t.status='running' AND t.lease_until<?",now());let n=0;
   // ONLY expired leases are reclaimed (never earlier): until a lease lapses, the owner's provider calls may still be in flight, so the phone and the capacity stay reserved.
   // A cleanly stopped worker releases its own work explicitly (abandonRunning), so only a hard crash waits out the lease.
   for(const r of rows){if(this.running.has(r.id))continue;if(this.run("UPDATE targets SET status='failed',finished=?,error='Interrupted: the worker running this task stopped (it can be retried)',lease_owner=NULL,lease_token=NULL,lease_until=NULL WHERE id=? AND status='running' AND lease_until<?",now(),r.id,now()).changes===1){n++;this.finish(r.task_id);this.notify(r.u,{type:'task',id:r.task_id})}}return n}
  scheduleWake(){clearTimeout(this.wakeTimer);this.wakeTimer=null;const t=now(),a=this.q("SELECT MIN(not_before) m FROM targets WHERE status='queued' AND not_before>?",t)[0].m,b=this.q("SELECT MIN(p.cooldown_until) m FROM phones p WHERE p.cooldown_until>? AND EXISTS(SELECT 1 FROM targets x WHERE x.phone_id=p.id AND x.status='queued')",t)[0].m;const w=Math.min(a??Infinity,b??Infinity);if(w!==Infinity){this.wakeTimer=setTimeout(()=>this.pump(),Math.max(1,w-t+1));this.wakeTimer.unref?.()}}
  startWorker({tickMs=1000}={}){if(this.workerTimer)return;this.workerTimer=setInterval(()=>{this.reap();this.pump()},tickMs);this.workerTimer.unref?.()} // picks up work created/resumed by OTHER processes
  async exec({id:t,task_id:tid,phone_id:p,u,tok}){const meta=this.q('SELECT params,instruction FROM tasks WHERE id=?',tid)[0];const{plan,timeoutMs,mode,cooldownMs}=JSON.parse(meta.params);const row=this.q('SELECT * FROM phones WHERE id=? AND user_id=? AND deleted_at IS NULL',p,u)[0];
   this.notify(u,{type:'task',id:tid});this.run("UPDATE tasks SET status='running' WHERE id=? AND status='queued'",tid);
   let c=null;try{c=this.conv(u,p)}catch{}const dl=now()+timeoutMs;let end='completed',err=null,verified=true,gone=false;
   const check=()=>{if(this.lost.has(t))return'lost';const r=this.q("SELECT cancel_requested FROM targets WHERE id=? AND lease_token=? AND status='running'",t,tok)[0];return!r?'lost':r.cancel_requested?'cancel':null}; // durable cancel + deletion/lease-loss detection
   try{if(!row||row.status!='online')throw new Error('Phone is not online');const d=row.provider_device_id;
    const run=async(acts,off=0,tot=acts.length)=>{const results=[];for(const [i,a] of acts.entries()){const s=check();if(s=='cancel'){end='cancelled';return false}if(s=='lost'){gone=true;return false}if(now()>dl)throw new Error('Task timed out');
      this.run('UPDATE targets SET step=? WHERE id=? AND lease_token=?',`${off+i+1}${tot?'/'+tot:''} ${a.type}`,t,tok);const actionResult=await this.timed(this.p.execute(d,a,{userId:u,phoneId:p,taskId:tid}),dl,'the provider');results.push({type:a.type,result:actionResult});
      // verify REAL state after the action, never just that it was requested
      if(a.type=='open_app'){const o=await this.timed(this.p.observe(d),dl,'the provider status check');if(!appIs(o.foreground,a.app))throw new Error(`Verification failed: ${a.app} is not in the foreground`)}
      else if(a.type=='press_home'){const o=await this.timed(this.p.observe(d),dl,'the provider status check');if(o.foreground!=='launcher')throw new Error('Verification failed: the home screen is not showing')}
      else if(a.type=='close_app'){const o=await this.timed(this.p.observe(d),dl,'the provider status check');if(appIs(o.foreground,a.app))throw new Error(`Verification failed: ${a.app} is still in the foreground`)}
      else if(a.type==='read_screen'){const result=await this.timed(this.p.readScreen(d),dl,'screen verification');verified=!!result&&typeof result.text==='string'}
      else if(a.type==='install_fdroid_app'){const apps=await this.timed(this.p.listApplications(d),dl,'installation verification');verified=Array.isArray(apps)&&apps.includes(a.package);if(!verified)throw new Error(`Verification failed: ${a.package} is not installed`)}
      else if(a.type==='search_fdroid'){verified=Array.isArray(actionResult?.apps)&&actionResult.apps.length>=0}
      else verified=false; // tap/type_text/press_back/wait/screenshot: action executed; no independent state assertion
      this.log(u,p,tid,'task',`${a.type} executed`)}return {ok:true,results}};
    if(mode==='agent'&&this.intelligenceRunner){
     const controller=new AbortController();
     const poll=setInterval(()=>{const state=check();if(state)controller.abort()},100);poll.unref?.();
     try{
      const report=await this.intelligenceRunner({hub:this,providerDeviceId:d,instruction:meta.instruction,userId:u,phoneId:p,taskId:tid,deadlineAt:dl,abortSignal:controller.signal,
       onActionStart:(action,index,total)=>{this.run('UPDATE targets SET step=? WHERE id=? AND lease_token=?',`${index+1}/${total} ${action.type}`,t,tok);this.notify(u,{type:'task',id:tid})},
       onActionResult:(result)=>{this.log(u,p,tid,'task',`${result.actionType}: ${result.verification?.status||'no verification'} — ${result.verification?.reason||''}`)}
      });
      const state=check();if(state==='cancel')end='cancelled';else if(state==='lost')gone=true;
      else if(!report?.success)throw new Error(report?.summary||'Intelligence Engine did not verify task completion');
      else{verified=Array.isArray(report.results)&&report.results.length>0&&report.results.every(x=>x.success&&x.verification?.status==='SUCCESS');if(report.summary)this.say(c,'assistant',String(report.summary).slice(0,500),tid)}
     }finally{clearInterval(poll)}
    }
    else if(mode!='agent')await run(plan);
    else{let hist=[],obs=await this.screenObs(d,await this.timed(this.p.observe(d),dl,'the provider status check'),dl),n=0,done=false; // legacy Hub agent path
     for(let st=0;st<MAXSTEPS&&!done;st++){const s=check();if(s=='cancel'){end='cancelled';break}if(s=='lost'){gone=true;break}if(now()>dl)throw new Error('Task timed out');
      this.aiBudget(u);const r=await this.ai.next({instruction:meta.instruction,history:hist,observation:obs});if(!r||typeof r!='object')throw new Error('Invalid plan: no response');
      const acts=r.done&&!(r.actions||[]).length?[]:validateActions(r.actions);
      const execution=await run(acts,n,0);if(!execution)break;n+=acts.length;obs=await this.screenObs(d,await this.timed(this.p.observe(d),dl,'the provider status check'),dl);obs={...obs,actionResults:execution.results};hist.push({actions:acts,observation:obs});
      if(typeof r.summary=='string'&&r.summary)this.say(c,'assistant',r.summary.slice(0,200),tid);
      if(r.done){done=true;const ex=r.expect;if(ex!==undefined){if(!ex||typeof ex.foreground!='string')throw new Error('Invalid plan: expect');if(!appIs(obs.foreground,ex.foreground))throw new Error(`Verification failed: expected ${ex.foreground} in the foreground`)}else verified=false}}
     if(end=='completed'&&!gone&&!done)throw new Error('Step limit reached without completing')}
   }catch(e){end='failed';err=e.message}
   if(gone)return; // the target was deleted or its lease was lost: someone else owns the outcome; report nothing
   const sim=this.p.simulated?' in SIMULATOR (no real Android action)':'';
   const res=this.run("UPDATE targets SET status=?,finished=?,error=?,result=?,lease_owner=NULL,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=? AND status='running'",end,now(),redact(err),end=='completed'?('Completed'+(verified?' and verified':' (not independently verified)')+sim):null,t,tok);
   this.run('UPDATE phones SET last_active=?,cooldown_until=? WHERE id=?',now(),cooldownMs?now()+cooldownMs:0,p);
   if(res.changes!==1)return; // outcome already decided by a reaper/cancel; do not overwrite or announce
   this.notify(u,{type:'task',id:tid});
   this.say(c,'assistant',end=='completed'?`Done${verified?' and verified':' (not independently verified)'}${this.p.simulated?' (simulated device)':''}.`:end=='cancelled'?'Cancelled.':`Failed: ${err}`,tid)}
  // Screen text (when the provider can read it) is passed to the AI as UNTRUSTED DATA, redacted and truncated. Verification never uses it, only provider-reported foreground state.
  async screenObs(d,obs,dl){if(!obs.on||!this.p.capabilities().readScreen)return obs;try{const s=await this.timed(this.p.readScreen(d),dl,'the provider screen read');return{...obs,screen:redact(String(s&&s.text||'')).slice(0,2000)}}catch{return obs}}
  aiBudget(u){const t=now(),w=this.aiCalls.get(u)||[];while(w.length&&w[0]<t-36e5)w.shift();if(w.length>=this.aiLimit)throw new Error('AI call budget exhausted (AI_CALLS_PER_HOUR); try again later');w.push(t);this.aiCalls.set(u,w)} // per process, in memory
  phoneIds(u){return this.q('SELECT id FROM phones WHERE user_id=? AND deleted_at IS NULL ORDER BY created,id',u).map(r=>r.id)} // uncapped (listPhones caps at 200 per page)
  // Direct manual control of ONE phone's device (same validated action set as the AI; refused while a task is running on that phone).
  async control(u,pid,action){const r=this.raw(u,pid);if(r.status!=='online')throw new Error('Phone is not online');const[a]=validateActions([action]);if(this.q("SELECT 1 FROM targets WHERE phone_id=? AND status='running'",pid).length)throw new Error('Phone is busy running a task');
   await this.timed(this.p.execute(r.provider_device_id,a,{userId:u,phoneId:pid,taskId:null}),now()+30000,'the provider');this.run('UPDATE phones SET last_active=? WHERE id=?',now(),pid);this.log(u,pid,null,'provider',`manual ${a.type} executed`);this.audit(u,'phone.control',`${pid}: ${a.type}`);this.notify(u,{type:'phone',id:pid});return{ok:true,verified:false,simulated:this.p.simulated}}
  async readPhoneScreen(u,pid){const r=this.raw(u,pid);if(r.status!=='online'||!r.provider_device_id)throw new Error('Phone is not online');if(!this.p.capabilities().readScreen)throw new Error('Screen reading is not supported by this provider');if(this.q("SELECT 1 FROM targets WHERE phone_id=? AND status='running'",pid).length)throw new Error('Phone is busy running a task');const result=await this.timed(this.p.readScreen(r.provider_device_id),now()+20000,'the provider screen read');const elements=(Array.isArray(result?.elements)?result.elements:[]).slice(0,150).map(e=>({text:redact(String(e.text||'')).slice(0,250),desc:redact(String(e.desc||'')).slice(0,250),bounds:Array.isArray(e.bounds)?e.bounds.slice(0,4):null,clickable:!!e.clickable}));const text=redact(String(result?.text||'')).slice(0,4000);this.log(u,pid,null,'provider','screen read');this.audit(u,'phone.screen_read',pid);return{text,elements,simulated:this.p.simulated}}
  // App inventory and lifecycle are provider-gated; installation accepts only a provider-validated HTTPS source.
  async appOp(u,pid,op='list',app='',sha256=null){
    const r=this.raw(u,pid);if(r.status!=='online'||!r.provider_device_id)throw new Error('Phone is not online');
    if(this.q("SELECT 1 FROM targets WHERE phone_id=? AND status='running'",pid).length)throw new Error('Phone is busy running a task');
    if(op==='list'){
      if(typeof this.p.listApplications!=='function')throw new Error('Application listing is not supported by this provider');
      const apps=await this.timed(this.p.listApplications(r.provider_device_id),now()+30000,'application listing');
      this.audit(u,'phone.apps.list',pid);return {apps:Array.isArray(apps)?apps:[],simulated:this.p.simulated};
    }
    if(op==='install'){
      if(typeof app!=='string'||app.length>2048||!/^https:\//i.test(app))throw new Error('Install requires a valid HTTPS APK URL');
      if(typeof this.p.installApplication!=='function')throw new Error('APK installation is not supported by this provider');
      const result=await this.timed(this.p.installApplication(r.provider_device_id,app,sha256),now()+180000,'APK installation');
      this.audit(u,'phone.apps.install',pid);this.log(u,pid,null,'provider','APK installation verified');this.notify(u,{type:'phone',id:pid});return {...result,simulated:this.p.simulated};
    }
    if(op==='launch'){
      if(typeof app!=='string'||app.length>180||!app.trim())throw new Error('Launch requires an app name or package');
      const action=validateActions([{type:'open_app',app:app.trim()}])[0];
      await this.timed(this.p.execute(r.provider_device_id,action,{userId:u,phoneId:pid,taskId:null}),now()+30000,'app launch');
      const obs=await this.timed(this.p.observe(r.provider_device_id),now()+30000,'app launch verification');
      if(!appIs(obs.foreground,app))throw new Error(`Launch verification failed: ${app} is not in the foreground`);
      this.audit(u,'phone.apps.launch',pid);this.log(u,pid,null,'provider',`launched ${app}`);this.notify(u,{type:'phone',id:pid});return{ok:true,verified:true,foreground:obs.foreground,simulated:this.p.simulated};
    }
    if(op==='uninstall'){
      if(typeof app!=='string'||! /^[A-Za-z0-9_.]{1,255}$/.test(app))throw new Error('Uninstall requires a valid Android package name');
      if(typeof this.p.uninstallApplication!=='function')throw new Error('Uninstall is not supported by this provider');
      const result=await this.timed(this.p.uninstallApplication(r.provider_device_id,app),now()+60000,'application uninstall');
      this.audit(u,'phone.apps.uninstall',pid);this.log(u,pid,null,'provider',`uninstalled ${app}`);this.notify(u,{type:'phone',id:pid});return {ok:true,simulated:this.p.simulated};
    }
    throw new Error('Unsupported app operation; use list, install, or uninstall');
  }
  async deviceInfo(u,pid){const r=this.raw(u,pid);if(!r.provider_device_id)throw new Error('Phone is not ready');return{...await this.p.info(r.provider_device_id),simulated:this.p.simulated,providerLabel:this.p.label}}
  async providerHealth(){return{...await this.p.health(),name:this.p.name,label:this.p.label,simulated:this.p.simulated,capabilities:this.p.capabilities()}}
  finish(tid){const s=this.q('SELECT status FROM targets WHERE task_id=?',tid).map(r=>r.status);if(s.some(x=>x=='queued'||x=='running'))return;const st=s.includes('failed')?'failed':s.every(x=>x=='cancelled')?'cancelled':'completed';this.run('UPDATE tasks SET status=?,finished=?,paused=0 WHERE id=?',st,now(),tid);const k=this.q('SELECT user_id FROM tasks WHERE id=?',tid)[0];if(k)this.notify(k.user_id,{type:'task',id:tid})}
  summary(u,tid){if(!this.q('SELECT 1 FROM tasks WHERE id=? AND user_id=?',tid,u).length)throw new Error('Not found');const o={total:0,queued:0,running:0,completed:0,failed:0,cancelled:0};for(const r of this.q('SELECT status,COUNT(*)n FROM targets WHERE task_id=? GROUP BY status',tid)){o[r.status]=r.n;o.total+=r.n}return o}
  targets(u,tid){this.summary(u,tid);return this.q('SELECT phone_id,status,step,started,finished,result,error FROM targets WHERE task_id=?',tid)}
  // ---- cancellation is durable: queued targets are cancelled in place; running ones get cancel_requested, which the owning worker checks before every action
  #cancelWhere(where,params){const tids=[...new Set(this.q(`SELECT task_id FROM targets WHERE status IN('queued','running') AND ${where}`,...params).map(r=>r.task_id))];const q=this.run(`UPDATE targets SET status='cancelled',finished=? WHERE status='queued' AND ${where}`,now(),...params).changes,r=this.run(`UPDATE targets SET cancel_requested=1 WHERE status='running' AND ${where}`,...params).changes;for(const t of tids){this.finish(t);const k=this.q('SELECT user_id FROM tasks WHERE id=?',t)[0];if(k)this.notify(k.user_id,{type:'task',id:t})}return q+r}
  cancelTask(u,tid){this.summary(u,tid);this.#cancelWhere('task_id=?',[tid]);this.audit(u,'task.cancel',tid)}
  cancelPhone(u,pid){return this.#cancelWhere('phone_id=? AND task_id IN(SELECT id FROM tasks WHERE user_id=?)',[pid,u])}
  stopAll(u){this.setFlag(u,'stopped',1);const n=this.#cancelWhere('task_id IN(SELECT id FROM tasks WHERE user_id=?)',[u]);this.audit(u,'stop_all',`${n} targets`);return n}
  resumeAccepting(u){this.setFlag(u,'stopped',0);this.audit(u,'accept_resume');this.pump()}
  pauseTask(u,t){this.summary(u,t);this.run('UPDATE tasks SET paused=1 WHERE id=?',t);this.audit(u,'task.pause',t)}
  resumeTask(u,t){this.summary(u,t);if(this.q('SELECT status FROM tasks WHERE id=?',t)[0].status=='waiting')throw new Error('Task is waiting for approval');this.run('UPDATE tasks SET paused=0 WHERE id=?',t);this.audit(u,'task.resume',t);this.pump()}
  approveTask(u,t){this.summary(u,t);if(this.q('SELECT status FROM tasks WHERE id=?',t)[0].status!='waiting')throw new Error('Task is not waiting for approval');this.run("UPDATE tasks SET status='queued',paused=0 WHERE id=?",t);this.audit(u,'task.approve',t);this.pump()}
  pauseUser(u){this.setFlag(u,'paused',1);this.audit(u,'scheduler.pause')}resumeUser(u){this.setFlag(u,'paused',0);this.audit(u,'scheduler.resume');this.pump()}
  retryTask(u,t){this.summary(u,t);if(this.flags(u).stopped)throw new Error('Scheduler is stopped (STOP ALL active)');const rows=this.q("SELECT id FROM targets WHERE task_id=? AND status IN('failed','cancelled')",t);if(!rows.length)throw new Error('Nothing to retry');
   this.tx(()=>{for(const r of rows)this.run("UPDATE targets SET status='queued',queued_at=?,not_before=0,step=NULL,started=NULL,finished=NULL,result=NULL,error=NULL,lease_owner=NULL,lease_token=NULL,lease_until=NULL,cancel_requested=0 WHERE id=? AND status IN('failed','cancelled')",tick(),r.id);this.run("UPDATE tasks SET status='queued',finished=NULL WHERE id=?",t)});this.audit(u,'task.retry',t);this.pump();return rows.length}
  async sweepIdle(){if(!this.idleMs)return 0;let n=0;for(const r of this.q("SELECT id,user_id,provider_device_id d,updated,last_active FROM phones WHERE status='online' AND deleted_at IS NULL AND NOT EXISTS(SELECT 1 FROM targets x WHERE x.phone_id=phones.id AND x.status IN('queued','running'))")){if(Math.max(r.last_active||0,r.updated)+this.idleMs>now())continue;try{await this.p.stop(r.d);if((await this.p.observe(r.d)).on)throw new Error('Provider did not confirm stop');this.set(r.id,'stopped');this.log(r.user_id,r.id,null,'provider','stopped after idle timeout');this.audit(r.user_id,'phone.idle_stop',r.id);n++}catch(e){this.log(r.user_id,r.id,null,'provider','idle stop failed: '+e.message)}}return n}
  // test/ops helpers
  pause(){this.paused=true}resume(){this.paused=false;this.pump()} // this WORKER only stops/starts claiming
  async drained(){for(;;){if(!this.bg.size&&!this.q("SELECT COUNT(*)n FROM targets WHERE status IN('queued','running')")[0].n)return;await new Promise(r=>setTimeout(r,5))}}
  abandonRunning(reason='Interrupted by shutdown'){const ids=[...this.running.entries()];for(const[t,r]of ids){this.lost.add(t);const k=this.q('SELECT task_id FROM targets WHERE id=?',t)[0];if(this.run("UPDATE targets SET status='failed',finished=?,error=?,lease_owner=NULL,lease_token=NULL,lease_until=NULL WHERE id=? AND lease_token=? AND status='running'",now(),reason,t,r.tok).changes===1&&k)this.finish(k.task_id)}return ids.length}
}
