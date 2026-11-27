import './ext.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {Hub} from './core.mjs';

test('provider health probe records truthful reachability and preserves last successful contact',async()=>{
 const h=new Hub();const u=h.register('health@example.com','password-health');const p=await h.createPhone(u,{name:'Health phone'});await h.power(u,p.id,'start');
 const ok=await h.checkPhoneHealth(u,p.id);assert.equal(ok.reachable,true);assert.equal(ok.state,'running');assert.equal(ok.lastSuccessAt,ok.checkedAt);
 const device=h.raw(u,p.id).provider_device_id;await h.p.provider.deleteDevice(device);
 const down=await h.checkPhoneHealth(u,p.id);assert.equal(down.reachable,false);assert.equal(down.state,'unreachable');assert.equal(down.lastSuccessAt,ok.lastSuccessAt);
 const stored=h.phoneHealth(u,p.id);assert.equal(stored.reachable,false);assert.equal(stored.lastSuccessAt,ok.lastSuccessAt);assert.equal(stored.checkedAt,down.checkedAt);
});
test('phone health checks are owner scoped and do not leak device/provider identifiers',async()=>{
 const h=new Hub();const a=h.register('health-a@example.com','password-health-a'),b=h.register('health-b@example.com','password-health-b');const p=await h.createPhone(a,{name:'Private health'});
 assert.throws(()=>h.phoneHealth(b,p.id),/Not found/);await assert.rejects(h.checkPhoneHealth(b,p.id),/Not found/);const result=await h.checkPhoneHealth(a,p.id);assert.equal(result.phoneId,p.id);assert.equal(JSON.stringify(result).includes(h.raw(a,p.id).provider_device_id),false);
});

test('automatic health sweep checks only a bounded batch of online phones',async()=>{
 const h=new Hub();const u=h.register('health-sweep@example.com','password-health-sweep');const ps=[];
 for(let i=0;i<3;i++){const p=await h.createPhone(u,{name:'Sweep '+i});await h.power(u,p.id,'start');ps.push(p)}
 const result=await h.sweepPhoneHealth({batchSize:2,staleMs:0});assert.equal(result.checked,2);assert.equal(result.failed,0);
 const summary=h.healthSummary(u);assert.equal(summary.online,3);assert.equal(summary.unverified,1);assert.equal(summary.unreachable,0);
 const second=await h.sweepPhoneHealth({batchSize:2,staleMs:60000});assert.equal(second.checked,1);assert.equal(h.healthSummary(u).unverified,0);h.close();
});
test('health summary is account scoped and monitor does not overlap',async()=>{
 const h=new Hub();const a=h.register('health-scope-a@example.com','password-health-scope-a'),b=h.register('health-scope-b@example.com','password-health-scope-b');const p=await h.createPhone(a,{name:'Only A'});await h.power(a,p.id,'start');
 assert.equal(h.healthSummary(a).online,1);assert.equal(h.healthSummary(b).online,0);
 h.healthSweepRunning=true;assert.deepEqual(await h.sweepPhoneHealth({batchSize:1}),{skipped:true,checked:0});h.healthSweepRunning=false;h.close();
});

test('recovery restarts only idle online phones and enforces cooldown and hourly limits',async()=>{
 const h=new Hub();const u=h.register('recovery-safe@example.com','password-recovery-safe');const p=await h.createPhone(u,{name:'Recoverable'});await h.power(u,p.id,'start');
 const first=await h.recoverPhoneIfSafe(u,p.id);assert.deepEqual(first,{attempted:true,recovered:true});
 const second=await h.recoverPhoneIfSafe(u,p.id);assert.equal(second.attempted,false);assert.match(second.reason,/cooldown/);
 h.close();
});

test('recovery refuses busy phones and records bounded failures without restart loops',async()=>{
 const h=new Hub();const u=h.register('recovery-fail@example.com','password-recovery-fail');const p=await h.createPhone(u,{name:'Missing device'});await h.power(u,p.id,'start');
 const device=h.raw(u,p.id).provider_device_id;await h.p.provider.deleteDevice(device);
 const failed=await h.recoverPhoneIfSafe(u,p.id);assert.equal(failed.attempted,true);assert.equal(failed.recovered,false);
 const limited=await h.recoverPhoneIfSafe(u,p.id);assert.equal(limited.attempted,false);assert.match(limited.reason,/cooldown/);
 h.set(p.id,'busy');const busy=await h.recoverPhoneIfSafe(u,p.id);assert.equal(busy.attempted,false);assert.match(busy.reason,/online and idle/);
 h.close();
});

test('automatic recovery is disabled unless explicitly enabled',async()=>{
 const old=process.env.AUTO_RECOVERY_ENABLED;delete process.env.AUTO_RECOVERY_ENABLED;
 const h=new Hub();const u=h.register('recovery-off@example.com','password-recovery-off');const p=await h.createPhone(u,{name:'No auto recovery'});await h.power(u,p.id,'start');
 const device=h.raw(u,p.id).provider_device_id;await h.p.provider.deleteDevice(device);const result=await h.checkPhoneHealth(u,p.id);assert.equal(result.reachable,false);assert.equal('recovery' in result,false);assert.equal(h.q('SELECT 1 FROM phone_recovery_state WHERE phone_id=?',p.id).length,0);
 h.close();if(old!==undefined)process.env.AUTO_RECOVERY_ENABLED=old;
});

test('opt-in automatic recovery runs after an unreachable probe and confirms provider state',async()=>{
 const old=process.env.AUTO_RECOVERY_ENABLED;process.env.AUTO_RECOVERY_ENABLED='1';
 const h=new Hub();const u=h.register('recovery-auto@example.com','password-recovery-auto');const p=await h.createPhone(u,{name:'Auto recovery'});await h.power(u,p.id,'start');
 const observe=h.p.observe.bind(h.p);let first=true;h.p.observe=async id=>{if(first){first=false;throw new Error('temporary provider outage')}return observe(id)};
 const result=await h.checkPhoneHealth(u,p.id);assert.equal(result.reachable,false);assert.deepEqual(result.recovery,{attempted:true,recovered:true});assert.equal(h.getPhone(u,p.id).status,'online');
 h.close();if(old===undefined)delete process.env.AUTO_RECOVERY_ENABLED;else process.env.AUTO_RECOVERY_ENABLED=old;
});
