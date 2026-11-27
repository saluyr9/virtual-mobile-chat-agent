import test from 'node:test';import assert from 'node:assert/strict';import {Hub} from './ext.mjs';
const rng=s=>()=>{s|=0;s=s+0x6D2B79F5|0;let t=Math.imul(s^s>>>15,1|s);t=t+Math.imul(t^t>>>7,61|t)^t;return((t^t>>>14)>>>0)/4294967296};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const FROM=+process.env.STRESS_FROM||1,N=+process.env.STRESS_SEEDS||6;for(const seed of Array.from({length:N},(_,i)=>FROM+i)) test(`stress seed ${seed}: random concurrent operations keep every invariant`,async()=>{
 const R=rng(seed),pick=a=>a[Math.floor(R()*a.length)],unh=[];const onU=e=>unh.push(e);process.on('unhandledRejection',onU);
 try{
 const h=new Hub({maxConcurrent:8});const a=h.register('a@x.io','password-aaaa'),b=h.register('b@x.io','password-bbbb');const mp=h.p.provider;mp.delay=3;
 let cur=0,maxG=0;const per=new Map();let maxD=0;const orig=mp.executeAction.bind(mp);mp.executeAction=async(d,x)=>{cur++;per.set(d,(per.get(d)||0)+1);maxG=Math.max(maxG,cur);maxD=Math.max(maxD,per.get(d));try{return await orig(d,x)}finally{cur--;per.set(d,per.get(d)-1)}};
 const mk=async u=>{const p=await h.createPhone(u,{name:'p'+Math.floor(R()*1e6)});await h.power(u,p.id,'start');return p.id};
 let A=[],Bp=[];for(let i=0;i<40;i++)A.push(await mk(a));for(let i=0;i<5;i++)Bp.push(await mk(b));
 const deleted=new Set(),tasks=[],ok=async f=>{try{await f()}catch(e){if(!(e instanceof Error))throw e}};
 const alive=()=>A.filter(x=>!deleted.has(x)),INS=['home','open Chrome','open Chrome then wait 0','open Settings then press home'];
 for(let i=0;i<140;i++){const r=R();
  if(r<.28)await ok(async()=>{const ids=[...new Set(Array.from({length:1+Math.floor(R()*15)},()=>pick(alive())))];tasks.push(await h.createTask(a,{instruction:pick(INS),phoneIds:ids,concurrency:R()<.4?1+Math.floor(R()*4):undefined,intervalMs:R()<.3?Math.floor(R()*15):0,cooldownMs:R()<.2?Math.floor(R()*8):0,approval:R()<.1?'manual':'automatic'}))});
  else if(r<.36&&tasks.length)await ok(()=>h.cancelTask(a,pick(tasks)));
  else if(r<.43&&tasks.length)await ok(()=>h.pauseTask(a,pick(tasks)));
  else if(r<.5&&tasks.length)await ok(()=>h.resumeTask(a,pick(tasks)));
  else if(r<.54&&tasks.length)await ok(()=>h.approveTask(a,pick(tasks)));
  else if(r<.58&&tasks.length)await ok(()=>h.retryTask(a,pick(tasks)));
  else if(r<.61){h.stopAll(a);await sleep(Math.floor(R()*10));h.resumeAccepting(a)}
  else if(r<.66)await ok(async()=>{const d=pick(alive());deleted.add(d);await h.deletePhone(a,d);A.push(await mk(a))});
  else if(r<.74)await ok(()=>h.power(a,pick(alive()),pick(['stop','start','restart','reset'])));
  else if(r<.78){h.pauseUser(a);await sleep(Math.floor(R()*10));h.resumeUser(a)}
  else if(r<.84)await ok(async()=>{await h.createTask(b,{instruction:'home',phoneIds:Bp.slice(0,1+Math.floor(R()*5))})});
  await sleep(Math.floor(R()*8))}
 // settle: unblock everything, bring phones up, finish approvals
 h.resumeUser(a);h.resumeUser(b);h.resumeAccepting(a);for(const t of tasks){await ok(()=>h.resumeTask(a,t));await ok(()=>h.approveTask(a,t))}
 await Promise.race([h.drained(),sleep(20000).then(()=>{throw new Error('scheduler did not drain (stuck work)')})]);
 // ---- invariants
 const q=(s,...p)=>h.q(s,...p);
 assert.deepEqual(unh,[],'no unhandled rejections: '+unh.map(e=>e&&e.message));
 assert.ok(maxG<=8,'global cap '+maxG);assert.equal(maxD,1,'a phone ran two actions at once');
 assert.equal(h.running.size,0,'running leak');assert.equal(h.q("SELECT COUNT(*)n FROM targets WHERE lease_owner IS NOT NULL")[0].n,0,'lease leak');
 assert.equal(q("SELECT COUNT(*)n FROM targets WHERE status IN('queued','running')")[0].n,0,'targets stuck non-terminal');
 assert.equal(q("SELECT COUNT(*)n FROM targets WHERE finished IS NULL")[0].n,0,'terminal targets without finish time');
 assert.equal(q("SELECT COUNT(*)n FROM tasks WHERE status IN('queued','running','waiting')")[0].n,0,'tasks stuck non-terminal: '+JSON.stringify(q("SELECT id,status FROM tasks WHERE status IN('queued','running','waiting')").slice(0,3)));
 for(const t of q('SELECT id,status FROM tasks')){const s=q('SELECT status FROM targets WHERE task_id=?',t.id).map(x=>x.status);if(!s.length)continue;const want=s.includes('failed')?'failed':s.every(x=>x=='cancelled')?'cancelled':'completed';assert.equal(t.status,want,`task ${t.id} status vs targets ${s}`)}
 for(const d of deleted){assert.equal(q('SELECT COUNT(*)n FROM targets WHERE phone_id=?',d)[0].n,0);assert.equal(q('SELECT COUNT(*)n FROM conversations WHERE phone_id=?',d)[0].n,0)}
 assert.equal(h.q("SELECT COUNT(*)n FROM tasks WHERE paused=1 AND status IN('completed','failed','cancelled')")[0].n,0,'paused flag leak');
 // other tenant unaffected: user B's phones and tasks only ever touched by B
 assert.equal(q('SELECT COUNT(*)n FROM targets t JOIN tasks k ON k.id=t.task_id JOIN phones p ON p.id=t.phone_id WHERE k.user_id!=p.user_id')[0].n,0,'cross-tenant target');
 assert.equal(q('SELECT COUNT(*)n FROM messages m JOIN conversations c ON c.id=m.conv_id WHERE c.user_id NOT IN(SELECT id FROM users)')[0].n,0);
 }finally{process.off('unhandledRejection',onU)}});
