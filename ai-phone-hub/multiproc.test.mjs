// REAL multi-process tests: several OS processes run scheduler workers against ONE database; the "devices" are a shared-file test provider
// whose execution log (written by the workers themselves) is the independent record we analyse. One test kills a worker with SIGKILL.
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {spawn} from 'node:child_process';
import {Hub} from './ext.mjs';import {SharedFileProvider,analyzeLog,closeDangling} from './test-support/shared-provider.mjs';
const SKIP_MP=process.env.HUB_TEST_DIALECT==='postgres'?'worker processes use SQLite directly; covered by the default run':false;
const sleep=ms=>new Promise(r=>setTimeout(r,ms));const WORKER=new URL('./test-support/worker-proc.mjs',import.meta.url).pathname;
const fresh=f=>{for(const x of [f,f+'-wal',f+'-shm'])fs.rmSync(x,{force:true})};
const procs=[];
const spawnWorker=env=>new Promise((res,rej)=>{const p=spawn(process.execPath,[WORKER],{env:{...process.env,...env},stdio:['ignore','pipe','pipe']});procs.push(p);let out='',err='';p.stdout.on('data',d=>{out+=d;if(out.includes('ready'))res(p)});p.stderr.on('data',d=>err+=d);p.once('exit',c=>rej(new Error(`worker ${env.WORKER_ID} exited early (${c}) ${err.slice(0,300)}`)))});
const exited=p=>new Promise(r=>p.exitCode!==null||p.signalCode?r():p.once('exit',r));
async function stopAll(){for(const p of procs){if(p.exitCode===null&&!p.signalCode)p.kill('SIGTERM')}await Promise.all(procs.map(exited));procs.length=0}
async function world(tag,n,{delay=25}={}){const hubF=`/tmp/mp-${tag}-hub.db`,provF=`/tmp/mp-${tag}-prov.db`;fresh(hubF);fresh(provF);
 const h=new Hub({file:hubF,provider:new SharedFileProvider(provF,1),workerId:'parent',maxConcurrent:1000});h.pause(); // the parent only creates data; it never claims work
 const a=h.register('a@x.io','password-aaaa');const A=[];for(let i=0;i<n;i++){const p=await h.createPhone(a,{name:'p'+i});await h.power(a,p.id,'start');A.push(p.id)}
 const env=id=>({DB_FILE:hubF,PROVIDER_STATE_FILE:provF,PROVIDER_DELAY_MS:String(delay),WORKER_ID:id,MAX_CONCURRENT:'6',LEASE_MS:'2000',TICK_MS:'5'});return{h,a,A,hubF,provF,env}}
const within=(p,ms,what)=>Promise.race([p,sleep(ms).then(()=>{throw new Error('timed out: '+what)})]);
const dev=(h,id)=>h.q('SELECT provider_device_id d FROM phones WHERE id=?',id)[0].d;

test('3 worker PROCESSES, one database: global cap, per-phone exclusivity, exactly-once execution, work really distributed',{skip:SKIP_MP},async()=>{
 const{h,a,A,provF,env}=await world('par',60);try{
  const ws=await Promise.all(['w1','w2','w3'].map(id=>spawnWorker(env(id))));
  const t=await h.createTask(a,{instruction:'open Chrome',phoneIds:A});await within(h.drained(),30000,'drain');
  assert.equal(h.summary(a,t).completed,60);const r=analyzeLog(provF);
  assert.ok(r.maxGlobal<=6,'global cap of 6 exceeded: '+r.maxGlobal);assert.equal(r.maxPerDevice,1,'a device ran two actions at once');for(const ph of A)assert.equal(r.runs.get(dev(h,ph)),1,'each device executed exactly once');
  assert.ok([...r.pids].length>=2,'work was spread across processes: '+[...r.pids]);assert.equal(h.q("SELECT COUNT(*)n FROM targets WHERE lease_owner IS NOT NULL")[0].n,0);
 }finally{await stopAll();h.close()}});

test('SIGKILL a worker mid-run: its in-flight targets are failed (not re-run), the survivor finishes the rest, retry completes everything',{skip:SKIP_MP},async()=>{
 const{h,a,A,provF,env}=await world('kill',24,{delay:300});try{
  const e=id=>({...env(id),MAX_CONCURRENT:'4',LEASE_MS:'400'});const wA=await spawnWorker(e('wA')),wB=await spawnWorker(e('wB'));
  const t=await h.createTask(a,{instruction:'open Chrome',phoneIds:A});
  await within((async()=>{while(h.q("SELECT COUNT(*)n FROM targets WHERE status='running' AND lease_owner='wA'")[0].n===0)await sleep(5)})(),10000,'wA to start work');
  wA.kill('SIGKILL');await exited(wA); // a real crash: no cleanup runs
  closeDangling(provF,wA.pid);
  const orphans=h.q("SELECT phone_id FROM targets WHERE status='running' AND lease_owner='wA'").map(r=>r.phone_id);assert.ok(orphans.length>=1);
  await within(h.drained(),30000,'drain after crash');const s=h.summary(a,t);
  assert.deepEqual(h.q("SELECT phone_id FROM targets WHERE status='failed'").map(r=>r.phone_id).sort(),[...orphans].sort(),'exactly the crashed worker\'s in-flight targets failed');
  for(const x of h.q("SELECT error FROM targets WHERE status='failed'"))assert.match(x.error,/Interrupted/);assert.equal(s.completed,24-orphans.length);assert.equal(s.queued+s.running,0);
  let r=analyzeLog(provF);const before=new Map();for(const ph of A){const n=r.runs.get(dev(h,ph))||0;before.set(ph,n);if(orphans.includes(ph))assert.ok(n<=1,'an orphaned device must not be re-run automatically (ran '+n+')');else assert.equal(n,1,'every other device ran exactly once')}
  assert.equal(h.retryTask(a,t),orphans.length);await within(h.drained(),30000,'retry');assert.equal(h.summary(a,t).completed,24);assert.equal(h.q('SELECT status FROM tasks WHERE id=?',t)[0].status,'completed');
  r=analyzeLog(provF);for(const ph of A)assert.equal(r.runs.get(dev(h,ph))||0,before.get(ph)+(orphans.includes(ph)?1:0),'only an explicit retry re-runs an orphan');assert.ok(r.maxGlobal<=4,'cap '+r.maxGlobal);assert.equal(r.maxPerDevice,1);
 }finally{await stopAll();h.close()}});

test('STOP ALL issued by one process cancels running targets owned by OTHER worker processes',{skip:SKIP_MP},async()=>{
 const{h,a,A,env}=await world('stop',30,{delay:60});try{
  await Promise.all(['s1','s2'].map(id=>spawnWorker(env(id))));
  const t=await h.createTask(a,{instruction:'open Chrome then wait 0 then wait 0 then wait 0 then home',phoneIds:A});
  await within((async()=>{while(h.q("SELECT COUNT(*)n FROM targets WHERE status='running'")[0].n<4)await sleep(5)})(),10000,'workers busy');
  const running=h.q("SELECT phone_id,lease_owner o FROM targets WHERE status='running'");const n=h.stopAll(a);await within(h.drained(),30000,'drain after STOP ALL');
  const s=h.summary(a,t);assert.equal(s.queued+s.running,0);assert.ok(s.cancelled>=running.length+1);assert.ok(n>=running.length);
  for(const r of running)assert.equal(h.q('SELECT status FROM targets WHERE phone_id=?',r.phone_id)[0].status,'cancelled','a RUNNING target (owner '+r.o+') was cancelled across processes');
  assert.equal(h.q('SELECT status FROM tasks WHERE id=?',t)[0].status,h.summary(a,t).completed?'completed':'cancelled');
  await assert.rejects(h.createTask(a,{instruction:'home',phoneIds:A}),/STOP ALL/);
 }finally{await stopAll();h.close()}});
