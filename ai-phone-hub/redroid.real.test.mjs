// Live Redroid tests. These create real Docker containers and install a real APK.
// Run only on the dedicated Redroid host with REDROID_REAL_TESTS=1.
import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {RedroidProvider} from './redroid-provider.mjs';
const enabled=process.env.REDROID_REAL_TESTS==='1';
const p=new RedroidProvider();
const made=[];
const skip=enabled?false:'REDROID_REAL_TESTS=1 not set; live Redroid test intentionally skipped';
const timeout=180000;
after(async()=>{for(const id of made.splice(0))await p.deleteDevice(id).catch(e=>console.error('Live test cleanup failed:',e.message))});
const make=async()=>{const r=await p.createDevice({phoneId:'redroid-real-test'});made.push(r.deviceId);return r.deviceId};

test('[LIVE REDROID] host Docker and Redroid provisioning boot Android', {skip,timeout},async()=>{
  const h=await p.healthCheck();assert.equal(h.ok,true,h.detail);
  const id=await make();await p.startDevice(id);
  const info=await p.getDeviceInfo(id);assert.ok(info.androidVersion);assert.ok(info.model);
  const shot=await p.getScreenshot(id);const png=Buffer.from(shot.data,'base64');assert.equal(png.readUInt32BE(0),0x89504e47);
  const screen=await p.readScreen(id);assert.equal(typeof screen.text,'string');assert.ok(Array.isArray(screen.elements));
});

test('[LIVE REDROID] two real phones boot independently and persist across restart', {skip,timeout},async()=>{
  const a=await make(),b=await make();await p.startDevice(a);await p.startDevice(b);
  const pkg='org.fdroid.fdroid';
  await p.executeAction(a,{type:'install_fdroid_app',package:pkg});
  assert.ok((await p.listApplications(a)).includes(pkg));assert.ok(!(await p.listApplications(b)).includes(pkg),'APK install must remain isolated to its target phone');
  await p.restartDevice(a);assert.ok((await p.listApplications(a)).includes(pkg),'installed package/data must survive container restart');assert.ok(!(await p.listApplications(b)).includes(pkg));
});
