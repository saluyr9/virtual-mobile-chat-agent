// Randomized stress with TWO schedulers on one database, random operations through either, and random worker "crashes" + restarts
// (a crashed worker stops claiming and stops heartbeating but its in-flight provider calls keep running, like a hung/zombie process).
import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';import {Hub} from './ext.mjs';import {MockAndroidProvider} from './provider.mjs';
const rng=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const FROM=+process.env.STRESS_FROM||1,N=+process.env.STRESS_SEEDS||4;
for(const seed of Array.from({length:N},(_,i)=>FROM+i)) test(`multi-worker stress seed ${seed}: crashes, restarts and random operations keep every invariant`,async()=>{
 const R=rng(seed*7919),pick=a=>a[Math.floor(R()*a.length)],unh=[];const onU=e=>unh.push(e);process.on('unhandledRejection',onU);
 const file=`/tmp/sm-${seed}.db`;for(const x of [file,file+'-wal',file+'-shm'])fs.rmSync(x,{force:true});
 try{
 const prov=new MockAndroidProvider();prov.persistent=true;prov.delay=3;let cur=0,maxG=0,maxD=0;const per=new Map(),orig=prov.executeAction.bind(prov);
 prov.executeAction=async(d,x)=>{cur++;per.set(d,(per.get(d)||0)+1);maxG=Math.max(maxG,cur);maxD=Math.max(maxD,per.get(d));try{return await orig(d,x)}finally{cur--;per.set(d,per.get(d)-1)}};
 const mk=id=>{const h=new Hub({file,provider:prov,workerId:id,maxConcurrent:8,leaseMs:+process.env.STRESS_LEASE||400});h.startWorker({tickMs:4});return h};
 const hubs=[mk('wA'),mk('wB')],zombies=[];const H=()=>pick(hubs);
 const a=hubs[0].register('a@x.io','password-aaaa');let A=[];for(let i=0;i<30;i++){const p=await hubs[0].createPhone(a,{name:'p'+i});await hubs[0].power(a,p.id,'start');A.push(p.id)}
 const deleted=new Set(),tasks=[],ok=async f=>{try{await f()}catch(e){if(!(e instanceof Error))throw e}},alive=()=>A.filter(x=>!deleted.has(x)),INS=['home','open Chrome','open Chrome then wait 0','open Settings then press home'];
 for(let i=0;i<110;i++){const r=R();
  if(r<.30)await ok(async()=>{const ids=[...new Set(Array.from({length:1+Math.floor(R()*12)},()=>pick(alive())))];tasks.push(await H().createTask(a,{instruction:pick(INS),phoneIds:ids,concurrency:R()<.3?1+Math.floor(R()*3):undefined,intervalMs:R()<.2?Math.floor(R()*10):0,cooldownMs:R()<.15?Math.floor(R()*6):0,approval:R()<.08?'manual':'automatic'}))});
  else if(r<.37&&tasks.length)await ok(()=>H().cancelTask(a,pick(tasks)));
  else if(r<.43&&tasks.length)await ok(()=>H().pauseTask(a,pick(tasks)));
  else if(r<.49&&tasks.length)await ok(()=>H().resumeTask(a,pick(tasks)));
  else if(r<.53&&tasks.length)await ok(()=>H().approveTask(a,pick(tasks)));
  else if(r<.57&&tasks.length)await ok(()=>H().retryTask(a,pick(tasks)));
  else if(r<.60){H().stopAll(a);await sleep(Math.floor(R()*8));H().resumeAccepting(a)}
  else if(r<.64)await ok(async()=>{const d=pick(alive());deleted.add(d);await H().deletePhone(a,d);A.push((await H().createPhone(a,{name:'n'+i})).id);await H().power(a,A.at(-1),'start')});
  else if(r<.70)await ok(()=>H().power(a,pick(alive()),pick(['stop','start','restart','reset'])));
  else if(r<.74){H().pauseUser(a);await sleep(Math.floor(R()*8));H().resumeUser(a)}
  else if(r<.80){const i2=Math.floor(R()*2),old=hubs[i2];old.pause();old.stopBeat();clearInterval(old.workerTimer);zombies.push(old);hubs[i2]=mk(old.workerId)} // crash + restart of a worker
  else if(r<.83)await ok(()=>H().bulk(a,pick(['start','stop']),[...new Set(Array.from({length:4},()=>pick(alive())))]));
  await sleep(Math.floor(R()*6))}
 // settle
 for(const h of hubs){h.resumeUser(a);h.resumeAccepting(a)}for(const t of tasks){await ok(()=>hubs[0].resumeTask(a,t));await ok(()=>hubs[0].approveTask(a,t))}
 for(const p of alive())await ok(()=>hubs[0].power(a,p,'start')); // targets claimed while a phone was stopped fail honestly; retry what failed for a fuller end state
 await Promise.race([hubs[0].drained(),sleep(25000).then(()=>{throw new Error('did not drain (stuck work): '+JSON.stringify(hubs[0].q("SELECT status,COUNT(*)n FROM targets GROUP BY status")))})]);
 for(let i=0;i<200&&zombies.some(z=>z.running.size);i++)await sleep(10);
 const q=(s,...p)=>hubs[0].q(s,...p);
 assert.deepEqual(unh,[],'no unhandled rejections: '+unh.map(e=>e&&e.message));
 assert.ok(maxG<=8,'global cap '+maxG);assert.equal(maxD,1,'a phone ran two actions at once');
 assert.equal(q("SELECT COUNT(*)n FROM targets WHERE status IN('queued','running')")[0].n,0,'stuck non-terminal targets');assert.equal(q("SELECT COUNT(*)n FROM targets WHERE lease_token IS NOT NULL OR lease_owner IS NOT NULL")[0].n,0,'lease leak');
 assert.equal(q("SELECT COUNT(*)n FROM tasks WHERE status IN('queued','running','waiting')")[0].n,0,'stuck tasks');assert.equal(q("SELECT COUNT(*)n FROM tasks WHERE paused=1 AND status IN('completed','failed','cancelled')")[0].n,0,'paused flag leak');
 for(const t of q('SELECT id,status FROM tasks')){const s=q('SELECT status FROM targets WHERE task_id=?',t.id).map(x=>x.status);if(!s.length)continue;const want=s.includes('failed')?'failed':s.every(x=>x=='cancelled')?'cancelled':'completed';assert.equal(t.status,want,`task status vs targets ${s}`)}
 for(const d of deleted){assert.equal(q('SELECT COUNT(*)n FROM targets WHERE phone_id=?',d)[0].n,0)}
 assert.equal(q('SELECT COUNT(*)n FROM targets t JOIN tasks k ON k.id=t.task_id JOIN phones p ON p.id=t.phone_id WHERE k.user_id!=p.user_id')[0].n,0,'cross-tenant target');
 for(const h of [...hubs,...zombies])h.close();
 }finally{process.off('unhandledRejection',onU)}});
