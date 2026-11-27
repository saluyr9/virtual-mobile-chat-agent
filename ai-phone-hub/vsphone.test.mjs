// VsphoneProvider tests: signing shape + the provider lifecycle against a STUB fetch that
// implements the documented VSPhone padApi endpoints in memory. This is not a live VSPhone
// account and proves nothing about the real service; it proves the provider speaks the
// documented protocol and honours the hub's provider semantics.
import test from 'node:test';import assert from 'node:assert/strict';
import fs from 'node:fs';import os from 'node:os';import path from 'node:path';
import {VsphoneProvider,vsphoneSign} from './vsphone-provider.mjs';
const PNG=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3,4]);
const BASE_APPS=['com.android.chrome','com.android.settings'];
function makeStub(){const state={pads:[{padCode:'AC0001',cvmStatus:100,apps:new Set(BASE_APPS)},{padCode:'AC0002',cvmStatus:100,apps:new Set(BASE_APPS)}],calls:[]};
 const fetch=async(url,opts={})=>{const u=String(url);state.calls.push(u);
  if(u==='https://shots.example/shot.png')return new Response(PNG,{status:200,headers:{'content-type':'image/png'}});
  const m=/\/padApi\/(\w+)$/.exec(u);if(!m)return new Response('{}',{status:404});
  let body={};try{body=opts.body?JSON.parse(opts.body):{}}catch{}
  const ok=data=>new Response(JSON.stringify({code:200,msg:'success',ts:Date.now(),data}),{status:200,headers:{'content-type':'application/json'}});
  switch(m[1]){
   case 'userPadList':return ok(state.pads.map(p=>({padCode:p.padCode,cvmStatus:p.cvmStatus,screenshotLink:'https://shots.example/shot.png'})));
   case 'padInfo':return ok({padCode:body.padCode,padType:'V08',androidVersion:'13'});
   case 'restart':return ok((body.padCodes||[]).map(c=>({taskId:1,padCode:c,vmStatus:1})));
   case 'reset':for(const c of body.padCodes){const p=state.pads.find(x=>x.padCode===c);if(p)p.apps=new Set(BASE_APPS)}return ok([]);
   case 'dissolveRoom':return ok([]);
   case 'getLongGenerateUrl':return ok((body.padCodes||[]).map(c=>({padCode:c,url:'https://shots.example/shot.png',success:true})));
   case 'startApp':case 'stopApp':return ok([]);
   case 'simulateTouch':case 'asyncCmd':case 'inputText':return ok((body.padCodes||[]).map(c=>({taskId:1,padCode:c,vmStatus:1})));
   case 'listInstalledApp':{const p=state.pads.find(x=>x.padCode===body.padCodes[0]);return ok([{padCode:p.padCode,appList:[...p.apps].map(packageName=>({packageName}))}])}
   case 'uninstallApp':for(const c of body.padCodeList){const p=state.pads.find(x=>x.padCode===c);for(const pkg of body.apkPackageList)p.apps.delete(pkg)}return ok([]);
   case 'uploadFile':return ok({fileUniqueId:'file-123'});
   case 'uploadFileV3':{const p=state.pads.find(x=>x.padCode===body.padCodes[0]);p.apps.add('com.google.android.apps.maps');return ok([])}
   default:return new Response(JSON.stringify({code:404,msg:'unknown endpoint'}),{status:200})}};
 return{state,fetch}}
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vsphone-apks-'));fs.writeFileSync(path.join(dir,'maps.apk'),'fake apk bytes');
const make=(stub,extra={})=>new VsphoneProvider({accessKey:'AK-TEST',secretKey:'SK-TEST',padCodes:['AC0001','AC0002'],fetchImpl:stub.fetch,pollMs:5,apkDir:dir,...extra});
test('vsphone sign: documented header shape, deterministic, body-sensitive',()=>{const d=new Date('2026-11-26T16:00:00Z');const a=vsphoneSign({accessKey:'AK',secretKey:'SK',host:'api.vsphone.com',body:'{"a":1}',date:d});assert.match(a.authorization,/^HMAC-SHA256 Credential=AK, SignedHeaders=content-type;host;x-content-sha256;x-date, Signature=[0-9a-f]{64}$/);assert.equal(a.xDate,'20261126T160000Z');const b=vsphoneSign({accessKey:'AK',secretKey:'SK',host:'api.vsphone.com',body:'{"a":1}',date:d});assert.equal(a.authorization,b.authorization);const c=vsphoneSign({accessKey:'AK',secretKey:'SK',host:'api.vsphone.com',body:'{"a":2}',date:d});assert.notEqual(a.authorization,c.authorization)});
test('vsphone: missing credentials are a hard configuration error',()=>{assert.throws(()=>new VsphoneProvider({}),/VSPHONE_ACCESS_KEY/)});
test('vsphone: lifecycle, control, screenshot and isolation over the documented API',async()=>{const stub=makeStub();const p=make(stub);const{deviceId:id}=await p.createDevice({});assert.equal(id,'AC0001');assert.equal((await p.getDeviceStatus(id)).state,'stopped');
 await assert.rejects(p.executeAction(id,{type:'press_home'}),/not running/i);await assert.rejects(p.getScreenshot(id));
 await p.startDevice(id);assert.equal((await p.getDeviceStatus(id)).state,'running');
 await p.executeAction(id,{type:'open_app',app:'Chrome'});assert.equal((await p.getDeviceStatus(id)).foreground,'chrome');
 await p.executeAction(id,{type:'tap',x:100,y:200});await p.executeAction(id,{type:'type_text',text:'hello'});await p.executeAction(id,{type:'press_home'});assert.equal((await p.getDeviceStatus(id)).foreground,'launcher');
 const shot=await p.getScreenshot(id);assert.equal(shot.mime,'image/png');assert.ok(Buffer.from(shot.data,'base64').equals(PNG));
 const other=(await p.createDevice({})).deviceId;assert.equal(other,'AC0002');await p.startDevice(other);assert.equal((await p.getDeviceStatus(other)).foreground,null);
 await p.stopDevice(id);assert.equal((await p.getDeviceStatus(id)).state,'stopped');await p.restartDevice(id);assert.equal((await p.getDeviceStatus(id)).state,'running');
 await p.deleteDevice(id);await assert.rejects(p.getDeviceStatus(id));assert.equal((await p.getDeviceStatus(other)).state,'running')});
test('vsphone: apps install/uninstall via upload, reset restores the baseline',async()=>{const stub=makeStub();const p=make(stub);const{deviceId:id}=await p.createDevice({});await p.startDevice(id);
 const base=(await p.listApplications(id)).slice().sort();assert.deepEqual(base,['chrome','settings']);
 await p.installApplication(id,'maps');assert.ok((await p.listApplications(id)).includes('maps'));
 await p.uninstallApplication(id,'maps');assert.ok(!(await p.listApplications(id)).includes('maps'));
 await p.installApplication(id,'maps');await p.resetDevice(id);assert.equal((await p.getDeviceStatus(id)).state,'stopped');await p.startDevice(id);assert.deepEqual((await p.listApplications(id)).slice().sort(),base)});
test('vsphone: capabilities are honest (no UI-hierarchy reading over REST) and healthCheck never throws',async()=>{const stub=makeStub();const p=make(stub);const c=p.capabilities();assert.equal(c.screenshots,true);assert.equal(c.readScreen,false);assert.equal(c.accounts,false);await assert.rejects(p.readScreen('AC0001'),/not supported/i);const h=await p.healthCheck();assert.equal(h.ok,true);assert.match(h.detail,/2 cloud phone/)});
