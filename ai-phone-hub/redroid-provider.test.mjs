import test from 'node:test';
import assert from 'node:assert/strict';
import { RedroidProvider, parseRedroidUiXml, downloadPublicHttpsPinned } from './redroid-provider.mjs';
import {EventEmitter} from 'node:events';

test('Redroid provider is explicitly real and declares unsupported integrations honestly', () => {
  const p = new RedroidProvider();
  assert.equal(p.simulated, false);
  assert.equal(p.persistent, true);
  assert.equal(p.capabilities().accounts, false);
  assert.equal(p.capabilities().networks, true);
  assert.equal(p.capabilities().screenshots, true);
});

test('Redroid provider rejects non-TLS remote Docker endpoints', () => {
  assert.throws(() => new RedroidProvider({dockerUrl:'http://203.0.113.10:2375'}), /must use HTTPS/i);
});

test('loopback HTTP requires explicit development opt-in', () => {
  assert.throws(() => new RedroidProvider({dockerUrl:'http://127.0.0.1:2375'}), /must use HTTPS/i);
  const old = process.env.REDROID_ALLOW_HTTP_LOOPBACK;
  process.env.REDROID_ALLOW_HTTP_LOOPBACK = '1';
  try { assert.equal(new RedroidProvider({dockerUrl:'http://127.0.0.1:2375'}).name,'redroid'); }
  finally { if (old === undefined) delete process.env.REDROID_ALLOW_HTTP_LOOPBACK; else process.env.REDROID_ALLOW_HTTP_LOOPBACK = old; }
});

test('Redroid UI element search selects matching clickable element without guessing coordinates', async () => {
  const p = new RedroidProvider();
  p.readScreen = async () => ({elements:[
    {text:'Cancel',desc:'',bounds:[10,20,90,60],clickable:true},
    {text:'Install',desc:'',bounds:[100,20,200,60],clickable:true},
    {text:'Install',desc:'',bounds:[100,20,200,60],clickable:false}
  ]});
  assert.deepEqual(await p.findUiElement('ignored','install'),{text:'Install',desc:'',bounds:[100,20,200,60],clickable:true});
  assert.equal(await p.findUiElement('ignored','missing'),null);
  assert.equal(p.capabilities().findUiElement,true);
});

test('Redroid XML screen parser decodes XML entities and extracts clickable bounds',()=>{const r=parseRedroidUiXml('<hierarchy><node text=\"Install &amp; open\" content-desc=\"Button &quot;A&quot;\" clickable=\"true\" bounds=\"[1,2][30,40]\"/></hierarchy>');assert.equal(r.elements[0].text,'Install & open');assert.equal(r.elements[0].desc,'Button \"A\"');assert.deepEqual(r.elements[0].bounds,[1,2,30,40]);assert.match(r.text,/Install & open/)});

test('Redroid lifecycle uses background provisioning and boot waits to avoid blocking chat requests',()=>{const p=new RedroidProvider();assert.equal(p.capabilities().asyncLifecycle,true)});


test('Redroid F-Droid action uses exact package match, repo hash and confirms installed package',async()=>{
  const pkg='org.example.sample';let inventory=[];let installArgs=null;
  const p=new RedroidProvider({fdroidSearch:async q=>[{packageName:pkg,apkUrl:'https://example.invalid/sample.apk',sha256:'a'.repeat(64)}]});
  p.listApplications=async()=>inventory.slice();p.installApplication=async(_id,url,hash)=>{installArgs={url,hash};inventory.push(pkg);return{installed:true}};
  const r=await p.executeAction('device',{type:'install_fdroid_app',package:pkg});
  assert.deepEqual(installArgs,{url:'https://example.invalid/sample.apk',hash:'a'.repeat(64)});assert.equal(r.verified,true);assert.ok(inventory.includes(pkg));
});

test('Redroid F-Droid install rejects fuzzy or unindexed package matches',async()=>{
  const p=new RedroidProvider({fdroidSearch:async()=>[{packageName:'org.example.other',apkUrl:'https://example.invalid/app.apk',sha256:'a'.repeat(64)}]});
  p.listApplications=async()=>[];p.installApplication=async()=>{throw new Error('should not be called')};
  await assert.rejects(p.executeAction('device',{type:'install_fdroid_app',package:'org.example.sample'}),/not found in the F-Droid repository index/);
});


test('APK downloader pins public DNS resolution to the HTTPS request and rejects private resolutions',async()=>{
  let requestOptions=null,called=0;const fakeRequest=(url,opts,cb)=>{called++;requestOptions=opts;const req=new EventEmitter();req.setTimeout=()=>{};req.destroy=e=>req.emit('error',e);req.end=()=>{const res=new EventEmitter();res.statusCode=200;res.headers={'content-length':'4'};cb(res);queueMicrotask(()=>{res.emit('data',Buffer.from('PK\x03\x04'));res.emit('end')})};return req};
  const data=await downloadPublicHttpsPinned('https://example.org/app.apk',{lookupImpl:async()=>[{address:'8.8.8.8',family:4}],requestImpl:fakeRequest,maxBytes:10});assert.equal(data.toString(),'PK\x03\x04');assert.equal(called,1);assert.equal(requestOptions.servername,'example.org');
  called=0;await assert.rejects(downloadPublicHttpsPinned('https://example.org/app.apk',{lookupImpl:async()=>[{address:'127.0.0.1',family:4}],requestImpl:fakeRequest}),/Private\/local/);assert.equal(called,0);
});

test('Redroid refuses ADB host-port bindings on non-loopback interfaces',()=>{
  const old=process.env.REDROID_BIND_IP;
  process.env.REDROID_BIND_IP='0.0.0.0';
  try { assert.throws(()=>new RedroidProvider(),/loopback-only/i); }
  finally { if(old===undefined) delete process.env.REDROID_BIND_IP; else process.env.REDROID_BIND_IP=old; }
});


test('Redroid defaults to a native host-architecture image variant unless overridden',()=>{const old=process.env.REDROID_IMAGE;delete process.env.REDROID_IMAGE;try{const p=new RedroidProvider();assert.equal(p.image,process.arch==='arm64'?'redroid/redroid:13.0.0-arm64':'redroid/redroid:13.0.0-latest')}finally{if(old===undefined)delete process.env.REDROID_IMAGE;else process.env.REDROID_IMAGE=old}});
