import test from 'node:test';import assert from 'node:assert/strict';import fs from 'node:fs';
import {Hub} from './ext.mjs';import {MockAndroidProvider} from './provider.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const fresh=f=>{for(const x of [f,f+'-wal',f+'-shm'])fs.rmSync(x,{force:true})};
const prov=(delay=5)=>{const p=new MockAndroidProvider();p.persistent=true;p.delay=delay;return p}; // persistent=true: devices outlive a server restart, like a real provider's
const counter=p=>{const c=new Map(),o=p.executeAction.bind(p);p.executeAction=async(d,x)=>{c.set(d,(c.get(d)||0)+1);return o(d,x)};return c};
const dev=(h,id)=>h.q('SELECT provider_device_id d FROM phones WHERE id=?',id)[0].d;
async function world(file,{n=6,p=prov(),opts={}}={}){fresh(file);const h=new Hub({file,provider:p,workerId:'w1',...opts});const a=h.register('a@x.io','password-aaaa');const A=[];for(let i=0;i<n;i++){const ph=await h.createPhone(a,{name:'p'+i});await h.power(a,ph.id,'start');A.push(ph.id)}return{h,a,A,p,file}}
const status=(h,t)=>h.q('SELECT status FROM tasks WHERE id=?',t)[0].status;

test('durable queue: queued work, user pause and per-task pause survive a restart, then run exactly once',async()=>{
 const{h,a,A,p,file}=await world('/tmp/d1.db',{n:12});const calls=counter(p);
 h.pauseUser(a);const t1=await h.createTask(a,{instruction:'open Chrome',phoneIds:A.slice(0,6)});const t2=await h.createTask(a,{instruction:'home',phoneIds:A.slice(6)});h.pauseTask(a,t2);
 assert.equal(h.summary(a,t1).queued,6);h.close();
 const h2=new Hub({file,provider:p,workerId:'w1'});assert.equal(h2.summary(a,t1).queued,6);assert.equal(h2.summary(a,t2).queued,6);await sleep(60);assert.equal(calls.size,0,'nothing may run while the user is paused');
 h2.resumeUser(a);await sleep(200);assert.equal(h2.summary(a,t1).completed,6);assert.equal(h2.summary(a,t2).queued,6,'the per-task pause also persisted');
 h2.resumeTask(a,t2);await h2.drained();assert.equal(h2.summary(a,t2).completed,6);for(const ph of A)assert.equal(calls.get(dev(h2,ph)),1,'every phone executed exactly once');h2.close()});

test('crash: in-flight work is failed (never silently re-run), queued work continues, retry works, and a zombie cannot overwrite the retry',async()=>{
 const{h,a,A,p,file}=await world('/tmp/d2.db',{n:3,p:prov(5),opts:{maxConcurrent:1,leaseMs:100}});
 let release;const gate=new Promise(r=>release=r);const d0=dev(h,A[0]);let first=true;const base=p.executeAction.bind(p);p.executeAction=async(d,x)=>{if(d===d0&&first){first=false;await gate}return base(d,x)};const calls=counter(p);
 const t=await h.createTask(a,{instruction:'open Chrome',phoneIds:A});assert.equal(h.summary(a,t).running,1);
 h.pause();h.stopBeat(); // "crash": this worker stops, but its in-flight provider call is still pending (a zombie)
 const h2=new Hub({file,provider:p,workerId:'w1',maxConcurrent:1,leaseMs:100});h2.startWorker({tickMs:10});
 assert.equal(h2.summary(a,t).running,1,'its target stays reserved until the lease lapses (the zombie call may still be in flight)');await sleep(200);assert.equal(h2.summary(a,t).failed,1);assert.match(h2.targets(a,t).find(x=>x.status=='failed').error,/Interrupted/);
 await sleep(300);assert.equal(h2.summary(a,t).completed,2,'queued targets continue on the restarted worker');assert.equal(calls.get(d0),1,'the interrupted action was not re-run');
 p.delay=1000;h2.retryTask(a,t);await sleep(30);assert.equal(h2.summary(a,t).running,1,'the retry is executing');p.delay=5;release(); // the zombie now finishes quickly, while the retry is still running
 await sleep(200);const row=h2.q('SELECT status FROM targets WHERE phone_id=?',A[0])[0];assert.equal(row.status,'running','a zombie holding an old lease token must not touch the retried target');
 await h2.drained();assert.equal(h2.summary(a,t).completed,3);assert.equal(status(h2,t),'completed');assert.equal(calls.get(d0),3-1+0+0>0?calls.get(d0):0);assert.equal(calls.get(d0),2,'zombie call + retry call');
 const msgs=h2.messages(a,A[0]).filter(m=>m.role=='assistant').map(m=>m.body);assert.equal(msgs.length,1,'only the retry reported an outcome');h2.close()});

test('pause, approval, STOP ALL and retry state all survive a worker restart',async()=>{
 const{h,a,A,p,file}=await world('/tmp/d3.db',{n:6});const calls=counter(p);
 const tM=await h.createTask(a,{instruction:'home',phoneIds:A.slice(0,2),approval:'manual'});
 h.pauseUser(a);const tP=await h.createTask(a,{instruction:'home',phoneIds:A.slice(2,4)});h.pauseTask(a,tP);h.resumeUser(a);
 p.failNext.add(dev(h,A[4]));const tF=await h.createTask(a,{instruction:'open Chrome',phoneIds:[A[4]]});await sleep(80);assert.equal(h.summary(a,tF).failed,1);h.close();
 const h2=new Hub({file,provider:p,workerId:'w1'});await sleep(60);assert.equal(status(h2,tM),'waiting');assert.equal(h2.summary(a,tM).queued,2);assert.equal(h2.summary(a,tP).queued,2);assert.equal(h2.summary(a,tF).failed,1);assert.equal(calls.size,1,'only the failed task ever executed');
 assert.throws(()=>h2.resumeTask(a,tM),/waiting for approval/);h2.approveTask(a,tM);h2.resumeTask(a,tP);assert.equal(h2.retryTask(a,tF),1);await h2.drained();
 for(const t of [tM,tP,tF])assert.equal(status(h2,t),'completed');assert.equal(calls.get(dev(h2,A[4])),2);
 h2.pauseUser(a);const tS=await h2.createTask(a,{instruction:'home',phoneIds:A.slice(0,3)});assert.equal(h2.stopAll(a),3);h2.close();
 const h3=new Hub({file,provider:p,workerId:'w1'});assert.equal(h3.summary(a,tS).cancelled,3);await assert.rejects(h3.createTask(a,{instruction:'home',phoneIds:A}),/STOP ALL/);assert.throws(()=>h3.retryTask(a,tS),/STOP ALL/);
 h3.resumeAccepting(a);h3.resumeUser(a);const tN=await h3.createTask(a,{instruction:'home',phoneIds:A.slice(0,2)});await h3.drained();assert.equal(status(h3,tN),'completed');assert.equal(h3.summary(a,tS).cancelled,3,'cancelled stays cancelled');h3.close()});

test('two workers on one database: global cap, per-phone exclusivity and exactly-once execution hold',async()=>{
 const{h:hA,a,A,p,file}=await world('/tmp/d4.db',{n:60,p:prov(12),opts:{maxConcurrent:8,workerId:'wA',leaseMs:5000}});
 const hB=new Hub({file,provider:p,workerId:'wB',maxConcurrent:8,leaseMs:5000});
 let cur=0,maxG=0,maxD=0;const per=new Map(),total=new Map(),o=p.executeAction.bind(p);p.executeAction=async(d,x)=>{cur++;total.set(d,(total.get(d)||0)+1);per.set(d,(per.get(d)||0)+1);maxG=Math.max(maxG,cur);maxD=Math.max(maxD,per.get(d));try{return await o(d,x)}finally{cur--;per.set(d,per.get(d)-1)}};
 const claims={A:0,B:0};for(const[k,h]of[['A',hA],['B',hB]]){const c=h.claim.bind(h);h.claim=x=>{const ok=c(x);if(ok)claims[k]++;return ok};h.startWorker({tickMs:3})}
 const t=await hA.createTask(a,{instruction:'open Chrome',phoneIds:A});await hA.drained();
 assert.equal(hA.summary(a,t).completed,60);assert.ok(maxG<=8,'global cap '+maxG);assert.equal(maxD,1);for(const ph of A)assert.equal(total.get(dev(hA,ph)),1);assert.equal(claims.A+claims.B,60,'every target claimed exactly once'); // (work distribution needs true parallelism: see multiproc.test.mjs)
 hA.close();hB.close()});

test('DB-enforced exclusivity: a second RUNNING target for the same phone is impossible',async()=>{
 const{h,a,A}=await world('/tmp/d5.db',{n:1});h.pauseUser(a);const t1=await h.createTask(a,{instruction:'home',phoneIds:A}),t2=await h.createTask(a,{instruction:'home',phoneIds:A});
 const ids=h.q('SELECT id FROM targets ORDER BY id').map(r=>r.id);h.run("UPDATE targets SET status='running' WHERE id=?",ids[0]);assert.throws(()=>h.run("UPDATE targets SET status='running' WHERE id=?",ids[1]),/unique/i);h.close()});

test('strict scoping: a target pointing at another user\'s phone is never executed',async()=>{
 const{h,a,A,p}=await world('/tmp/d6.db',{n:1});const b=h.register('b@x.io','password-bbbb');const pb=await h.createPhone(b,{name:'victim'});await h.power(b,pb.id,'start');const calls=counter(p);
 h.pauseUser(a);const t=await h.createTask(a,{instruction:'open Chrome',phoneIds:A});
 h.run("UPDATE targets SET phone_id=? WHERE task_id=?",pb.id,t); // tamper at the database level: user A's task now points at B's phone
 h.resumeUser(a);await sleep(100);assert.equal(h.summary(a,t).queued,1,'never claimed');assert.equal(calls.size,0,"B's device was never touched");
 assert.equal(h.q('SELECT COUNT(*)n FROM targets x JOIN tasks k ON k.id=x.task_id JOIN phones q ON q.id=x.phone_id WHERE k.user_id!=q.user_id')[0].n,1,'the invariant query detects the tampering');h.close()});

test('100 phones: failures are isolated, configuration is isolated, deleting #37 mid-run leaves all others untouched',async()=>{
 const unh=[];const f=e=>unh.push(e);process.on('unhandledRejection',f);try{
 const{h,a,A,p}=await world('/tmp/d7.db',{n:100,p:prov(10),opts:{maxConcurrent:10}});const calls=counter(p);
 for(let i=0;i<100;i+=10)await h.appOp(a,A[i],'install','app'+i);const net=h.createNetwork(a,{name:'n7',config:{host:'h'},phoneId:A[6]});const acc=h.createAccount(a,{provider:'google',label:'g'});h.linkAccount(a,acc.id,A[8]);
 const rows=h.q('SELECT android_env_id e,storage_ns s,config_ns c,provider_device_id d FROM phones');for(const k of ['e','s','c','d'])assert.equal(new Set(rows.map(r=>r[k])).size,100,'unique '+k);
 const bad=A.slice(10,20),off=A.slice(20,25);for(const i of bad)p.failNext.add(dev(h,i));for(const i of off)await h.power(a,i,'stop');
 const t=await h.createTask(a,{instruction:'open Chrome then wait 0',phoneIds:A});await sleep(40);await h.deletePhone(a,A[36]);await h.drained();
 const tg=Object.fromEntries(h.q('SELECT phone_id,status,error FROM targets WHERE task_id=?',t).map(r=>[r.phone_id,r]));
 assert.equal(tg[A[36]],undefined,'deleted phone has no target');const failed=Object.keys(tg).filter(k=>tg[k].status=='failed').sort(),want=[...bad,...off].sort();assert.deepEqual(failed,want,'exactly the injected failures failed');
 for(const i of off)assert.match(tg[i].error,/not online/);for(const i of bad)assert.match(tg[i].error,/Provider failure/);
 assert.equal(Object.values(tg).filter(x=>x.status=='completed').length,100-1-want.length);for(const i of A.filter(x=>!want.includes(x)&&x!==A[36]))assert.equal(calls.get(dev(h,i)),2,'open_app + wait, each exactly once');
 // configuration isolation: acting on a few phones changes nothing about the other 96
 const snap=async i=>JSON.stringify({apps:(await h.appOp(a,i,'list','x').catch(()=>null)),ph:h.getPhone(a,i)});const touched=new Set([A[5],A[8],A[50],A[36]]);const rest=A.filter(x=>!touched.has(x));const before={};for(const i of rest)before[i]=await snap(i);
 const net0=JSON.stringify(h.getNetwork(a,net.id)),acc0=JSON.stringify(h.getAccount(a,acc.id));
 await h.power(a,A[5],'reset');await h.appOp(a,A[50],'install','extra');await h.deletePhone(a,A[8]);
 for(const i of rest)assert.equal(await snap(i),before[i],'untouched phone changed');assert.equal(JSON.stringify(h.getNetwork(a,net.id)),net0,'network assignment unaffected');assert.deepEqual(h.getAccount(a,acc.id).phones,[],'only the deleted phone was unlinked');assert.notEqual(JSON.stringify(h.getAccount(a,acc.id)),acc0);
 assert.deepEqual(unh,[]);assert.equal(h.q("SELECT COUNT(*)n FROM targets WHERE status IN('queued','running')")[0].n,0);h.close()}finally{process.off('unhandledRejection',f)}});

test('STOP ALL with queued and running tasks across two workers: durable cancel reaches running targets, no claims afterwards',async()=>{
 const{h:hA,a,A,p,file}=await world('/tmp/d8.db',{n:40,p:prov(40),opts:{maxConcurrent:8,workerId:'wA'}});const hB=new Hub({file,provider:p,workerId:'wB',maxConcurrent:8});
 let stopped=false,late=0;for(const h of [hA,hB]){const c=h.claim.bind(h);h.claim=x=>{const ok=c(x);if(ok&&stopped)late++;return ok};h.startWorker({tickMs:3})}
 const t=await hA.createTask(a,{instruction:'open Chrome then wait 0 then wait 0 then wait 0 then home',phoneIds:A});await sleep(70);
 const runningAtStop=hA.q("SELECT phone_id FROM targets WHERE status='running'").map(r=>r.phone_id);assert.ok(runningAtStop.length>0);const owners=new Set(hA.q("SELECT lease_owner o FROM targets WHERE status='running'").map(r=>r.o));
 const n=hA.stopAll(a);stopped=true;await hA.drained();const s=hA.summary(a,t);
 assert.equal(late,0,'no worker may claim after STOP ALL');assert.ok(n>=runningAtStop.length+1);assert.equal(s.queued+s.running,0);assert.equal(s.cancelled+s.completed,40);
 for(const ph of runningAtStop)assert.equal(hA.q('SELECT status FROM targets WHERE phone_id=?',ph)[0].status,'cancelled','a target that was RUNNING when STOP ALL was issued got cancelled (owners: '+[...owners]+')');
 assert.equal(status(hA,t),'cancelled');hA.close();hB.close()});

test('a hung provider call cannot hold a phone forever: the target fails at its deadline and the lease is released',async()=>{
 const{h,a,A,p}=await world('/tmp/d9.db',{n:2});const d0=dev(h,A[0]);const base=p.executeAction.bind(p);p.executeAction=(d,x)=>d===d0?new Promise(()=>{}):base(d,x);
 const t=await h.createTask(a,{instruction:'open Chrome',phoneIds:A,timeoutMs:150});await h.drained();const tg=Object.fromEntries(h.q('SELECT phone_id,status,error,lease_owner FROM targets WHERE task_id=?',t).map(r=>[r.phone_id,r]));
 assert.equal(tg[A[1]].status,'completed','the other phone was unaffected');assert.equal(tg[A[0]].status,'failed');assert.match(tg[A[0]].error,/timed out/);assert.equal(tg[A[0]].lease_owner,null);assert.equal(h.running.size,0);h.close()});
test('stop is verified with the provider; a provider that ignores stop is reported, not trusted',async()=>{
 const{h,a,A,p}=await world('/tmp/d10.db',{n:1});p.stopDevice=async()=>{};await assert.rejects(h.power(a,A[0],'stop'),/did not confirm stop/);assert.notEqual(h.getPhone(a,A[0]).status,'stopped');h.close()});
test('delete: if the provider cannot destroy the device the reference is kept and cleanup is retried; nothing leaks',async()=>{
 const{h,a,A,p}=await world('/tmp/d11.db',{n:2});const d0=dev(h,A[0]);const real=p.deleteDevice.bind(p);let fail=true;p.deleteDevice=async id=>{if(fail)throw new Error('provider down');return real(id)};
 await h.deletePhone(a,A[0]);assert.throws(()=>h.getPhone(a,A[0]),/Not found/);assert.equal(h.q('SELECT provider_device_id d FROM phones WHERE id=?',A[0])[0].d,d0,'device reference retained for retry');assert.ok(h.auditLog(a).some(x=>x.action=='phone.device_cleanup_pending'));assert.equal(await h.purgeDeletedDevices(),0);assert.ok(p.devs.has(d0));
 fail=false;assert.equal(await h.purgeDeletedDevices(),1);assert.ok(!p.devs.has(d0),'device finally destroyed');assert.equal(h.q('SELECT provider_device_id d FROM phones WHERE id=?',A[0])[0].d,null);assert.equal(await h.purgeDeletedDevices(),0);h.close()});

test('regression: deleting a phone whose task is running keeps its slot until the in-flight call ends',async()=>{
 const{h,a,A,p}=await world('/tmp/d12.db',{n:2,p:prov(150),opts:{maxConcurrent:1}});const calls=counter(p);const t=await h.createTask(a,{instruction:'open Chrome',phoneIds:A});assert.equal(h.summary(a,t).running,1);
 await sleep(30);await h.deletePhone(a,A[0]);assert.equal(h.q("SELECT COUNT(*)n FROM targets WHERE phone_id=? AND status='running'",A[0])[0].n,1,'the running target keeps its row (and its slot)');
 await sleep(40);assert.equal(h.summary(a,t).queued,1,'cap still reserved: the other phone must not have started while the deleted phone\'s call is in flight');assert.equal(calls.size,1);
 await h.drained();await sleep(20);assert.equal(h.q('SELECT COUNT(*)n FROM targets WHERE phone_id=?',A[0])[0].n,0,'row removed once the call ended');assert.equal(status(h,t),'completed');assert.equal(calls.size,2);h.close()});

test('reconciliation: stored phone state is corrected from the provider after out-of-band changes, scoped per user',async()=>{
 const{h,a,A,p}=await world('/tmp/d13.db',{n:4});const b=h.register('b@x.io','password-bbbb');const pb=await h.createPhone(b,{name:'bb'});await h.power(b,pb.id,'start');
 await p.stopDevice(dev(h,A[1]));await p.deleteDevice(dev(h,A[2]));await p.stopDevice(dev(h,pb.id)); // changed behind our back (provider restarted, device removed...)
 assert.equal(h.getPhone(a,A[1]).status,'online','the database still believes the old state');
 const r=await h.reconcile(a);assert.deepEqual(r,{checked:4,corrected:1,missing:1});assert.deepEqual(A.map(x=>h.getPhone(a,x).status),['online','stopped','failed','online']);
 assert.equal(h.getPhone(b,pb.id).status,'online',"another user's phone is untouched by a scoped reconcile");assert.ok(h.auditLog(a).some(x=>x.action=='phone.device_missing')&&h.auditLog(a).some(x=>x.action=='phone.reconciled'));
 assert.deepEqual(await h.reconcile(),{checked:5,corrected:1,missing:0},'unscoped pass fixes the rest; already-correct and already-failed phones are left alone');assert.equal(h.getPhone(b,pb.id).status,'stopped');h.close()});
