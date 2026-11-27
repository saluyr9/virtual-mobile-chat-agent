import crypto from 'node:crypto';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
const NYI=m=>{throw new Error(`Android provider does not implement ${m}`)};
/** AndroidProvider = the ONLY layer that knows provider-specific details. See PROVIDER.md for the full contract. */
export class AndroidProvider{
 name='unnamed';simulated=false;persistent=false;label='REAL PROVIDER';
 async createDevice(opts){NYI('createDevice')}          // -> {deviceId:string}
 async startDevice(id){NYI('startDevice')}
 async stopDevice(id){NYI('stopDevice')}
 async restartDevice(id){await this.stopDevice(id);await this.startDevice(id)}
 async deleteDevice(id){NYI('deleteDevice')}
 async getDeviceStatus(id){NYI('getDeviceStatus')}      // -> {state:'running'|'stopped'|'unknown', foreground:string|null}
 async getScreenshot(id){NYI('getScreenshot')}          // -> {mime,data(base64)} (+ description for simulators)
 async executeAction(id,action){NYI('executeAction')}   // action is already schema-validated; throw on failure
 async listApplications(id){NYI('listApplications')}    // -> string[]
 async installApplication(id,app){NYI('installApplication')}
 async uninstallApplication(id,app){NYI('uninstallApplication')}
 async resetDevice(id){NYI('resetDevice')}
 // Optional integrations. Credentials must never pass through these as plain values: use provider-side references.
 async attachAccount(id,accountRef){throw new Error('Accounts are not supported by this provider')}
 async attachNetwork(id,networkRef){throw new Error('Networks are not supported by this provider')}
 async getDeviceInfo(id){const s=await this.getDeviceStatus(id);return{state:s.state}} // optional: {model?,androidVersion?,screen?:{w,h}} (never the provider's internal device id)
 async readScreen(id){throw new Error('Screen reading is not supported by this provider')} // optional: {text:string,elements:[{text,desc,bounds:[x1,y1,x2,y2],clickable}]}
 async findUiElement(id,query){throw new Error('UI element lookup is not supported by this provider')} // optional: {found:boolean,bounds?,center?}
 async healthCheck(){return{ok:true}} // optional: {ok:boolean,detail?:string}. Must not throw for an unhealthy provider; report ok:false.
 capabilities(){return{screenshots:true,accounts:false,networks:false,swipe:false,readScreen:false,findUiElement:false,deviceInfo:false}}
}
/** Does the foreground value reported by a provider mean this app name? Providers should normalise (see AdbProvider); this is the safety net for package ids. */
export function appIs(fg,app){const f=String(fg??'').toLowerCase(),a=String(app??'').toLowerCase();return !!a&&(f===a||f.split('.').pop()===a)}
export class MockAndroidProvider extends AndroidProvider{
 name='mock';simulated=true;persistent=false;label='SIMULATED — DEVELOPMENT PROVIDER';devs=new Map();failNext=new Set();delay=5;
 #d(id){const d=this.devs.get(id);if(!d)throw new Error('Android provider unavailable: device not found');return d}
 async createDevice(){const id='sim-'+crypto.randomUUID().slice(0,8);this.devs.set(id,{on:false,fg:'launcher',apps:new Set(['chrome','settings'])});return{deviceId:id}}
 async startDevice(id){this.#d(id).on=true}
 async stopDevice(id){this.#d(id).on=false}
 async deleteDevice(id){this.devs.delete(id)}
 async getDeviceStatus(id){const d=this.#d(id);return{state:d.on?'running':'stopped',foreground:d.fg}}
 async getScreenshot(id){const d=this.#d(id);if(!d.on)throw new Error('Device is not running');return{mime:null,data:null,description:`Simulated screen — foreground: ${d.fg}`}}
 async executeAction(id,a){const d=this.#d(id);await sleep(this.delay);if(!d.on)throw new Error('Device is not running');if(this.failNext.delete(id))throw new Error('Provider failure (injected)');
  if(a.type=='open_app')d.fg=a.app.toLowerCase();else if(a.type=='press_home')d.fg='launcher'}
 async getDeviceInfo(id){this.#d(id);return{model:this.simulated?'Simulated device':'Fixture device',androidVersion:this.simulated?'simulated':'fixture',screen:{w:1080,h:2400}}}
 async readScreen(id){const d=this.#d(id);if(!d.on)throw new Error('Device is not running');return{text:`${this.simulated?'Simulated screen':'Fixture screen'} — foreground: ${d.fg}`,elements:[]}}
 capabilities(){return{screenshots:true,accounts:false,networks:false,swipe:true,readScreen:true,findUiElement:false,deviceInfo:true}}
 async listApplications(id){return[...this.#d(id).apps]}
 async installApplication(id,app){await sleep(this.delay);this.#d(id).apps.add(app.toLowerCase())}
 async uninstallApplication(id,app){await sleep(this.delay);this.#d(id).apps.delete(app.toLowerCase())}
 async resetDevice(id){const d=this.#d(id);d.on=false;d.fg='launcher';d.apps=new Set(['chrome','settings'])}
}
export class AndroidProviderFactory{
 static registry=new Map([['mock',()=>new MockAndroidProvider()]]);
 static register(name,make){this.registry.set(name,make)}
 static create(name,cfg){const m=this.registry.get(name);if(!m)throw new Error(`Unknown provider: ${name} (available: ${[...this.registry.keys()].join(', ')})`);return m(cfg)}
}
/** The application talks ONLY to this facade. It normalises provider results and refuses to trust bare "ok"s. */
export class VirtualDeviceManager{
 constructor(provider){this.provider=provider}
 get name(){return this.provider.name||'unnamed'}get simulated(){return !!this.provider.simulated}get persistent(){return !!this.provider.persistent}get label(){return this.provider.label||(this.simulated?'SIMULATED — DEVELOPMENT PROVIDER':'REAL PROVIDER')}
 capabilities(){return this.provider.capabilities?this.provider.capabilities():{}}
 async create(o){const r=await this.provider.createDevice(o||{});if(!r||!r.deviceId)throw new Error('Android provider unavailable: createDevice returned no device');return r.deviceId}
 async start(id){await this.provider.startDevice(id);const s=await this.provider.getDeviceStatus(id);if(s.state!=='running')throw new Error('Provider did not confirm start')}
 async stop(id){await this.provider.stopDevice(id)}
 async restart(id){await this.provider.restartDevice(id)}
 async destroy(id){await this.provider.deleteDevice(id)}
 async reset(id){await this.provider.resetDevice(id)}
 async observe(id){const s=await this.provider.getDeviceStatus(id);return{foreground:s.foreground??null,on:s.state==='running',state:s.state,detail:s.detail?String(s.detail).slice(0,500):undefined}}
 async screenshot(id){return this.provider.getScreenshot(id)}
 async execute(id,a,ctx){return this.provider.executeAction(id,a,ctx)} // ctx={userId,phoneId,taskId}: informational for providers that audit or fence; the Hub has already resolved id from the caller's own phone row
 async info(id){return this.provider.getDeviceInfo?this.provider.getDeviceInfo(id):{}}
 async readScreen(id){return this.provider.readScreen(id)}
 async findElement(id,q){return this.provider.findUiElement(id,q)}
 async health(){try{const h=this.provider.healthCheck?await this.provider.healthCheck():{ok:true};return{ok:!!(h&&h.ok),detail:h&&h.detail?String(h.detail).slice(0,200):undefined}}catch(e){return{ok:false,detail:String(e.message).slice(0,200)}}}
 async apps(id){return this.provider.listApplications(id)}
 async listApplications(id){return this.provider.listApplications(id)}
 async install(id,a,sha256=null){return this.provider.installApplication(id,a,sha256)}
 async installApplication(id,a,sha256=null){return this.provider.installApplication(id,a,sha256)}
 async uninstall(id,a){return this.provider.uninstallApplication(id,a)}
 async uninstallApplication(id,a){return this.provider.uninstallApplication(id,a)}
}
/** Reusable contract: every provider (Mock or real) must pass this. Usage in PROVIDER.md. */
export async function providerContract(make,{test,assert}){
 test('contract: lifecycle + status',async()=>{const p=make();const{deviceId:id}=await p.createDevice({});assert.ok(id);assert.equal((await p.getDeviceStatus(id)).state,'stopped');await p.startDevice(id);assert.equal((await p.getDeviceStatus(id)).state,'running');await p.restartDevice(id);assert.equal((await p.getDeviceStatus(id)).state,'running');await p.stopDevice(id);assert.equal((await p.getDeviceStatus(id)).state,'stopped');await p.deleteDevice(id);await assert.rejects(p.getDeviceStatus(id))});
 test('contract: executeAction changes observable state; failures throw',async()=>{const p=make();const{deviceId:id}=await p.createDevice({});await assert.rejects(p.executeAction(id,{type:'press_home'}),/not running/i);await p.startDevice(id);await p.executeAction(id,{type:'open_app',app:'Chrome'});assert.equal(String((await p.getDeviceStatus(id)).foreground).toLowerCase(),'chrome');await assert.rejects(p.executeAction('missing',{type:'press_home'}))});
 test('contract: applications reflect install/uninstall; reset restores baseline',async()=>{const p=make();const{deviceId:id}=await p.createDevice({});await p.startDevice(id);const base=(await p.listApplications(id)).slice().sort();await p.installApplication(id,'maps');assert.ok((await p.listApplications(id)).includes('maps'));await p.uninstallApplication(id,'maps');assert.ok(!(await p.listApplications(id)).includes('maps'));await p.installApplication(id,'maps');await p.resetDevice(id);assert.equal((await p.getDeviceStatus(id)).state,'stopped');await p.startDevice(id);assert.deepEqual((await p.listApplications(id)).slice().sort(),base)});
 test('contract: screenshot only for running devices; capabilities declared; optional integrations refuse by default',async()=>{const p=make();const{deviceId:id}=await p.createDevice({});await assert.rejects(p.getScreenshot(id));await p.startDevice(id);const s=await p.getScreenshot(id);assert.ok(s.data||s.description);const c=p.capabilities();assert.equal(typeof c.accounts,'boolean');assert.equal(typeof c.networks,'boolean');if(!c.accounts)await assert.rejects(p.attachAccount(id,'ref'));if(!c.networks)await assert.rejects(p.attachNetwork(id,'ref'))});
 test('contract: devices are isolated from each other',async()=>{const p=make();const a=(await p.createDevice({})).deviceId,b=(await p.createDevice({})).deviceId;await p.startDevice(a);await p.startDevice(b);await p.executeAction(a,{type:'open_app',app:'Settings'});assert.notEqual(String((await p.getDeviceStatus(b)).foreground).toLowerCase(),'settings');await p.deleteDevice(a);assert.equal((await p.getDeviceStatus(b)).state,'running')});

 test('contract: healthCheck never throws and reports ok; getDeviceInfo is an object without internal ids',async()=>{const p=make();assert.equal(typeof(await p.healthCheck()).ok,'boolean');const{deviceId:id}=await p.createDevice({});const i=await p.getDeviceInfo(id);assert.equal(typeof i,'object');assert.ok(!JSON.stringify(i).includes(id)||id.length<4)});
 test('contract: optional actions are honest — swipe/readScreen work when declared, are not required otherwise',async()=>{const p=make();const c=p.capabilities();const{deviceId:id}=await p.createDevice({});await p.startDevice(id);if(c.swipe)await p.executeAction(id,{type:'swipe',x1:100,y1:800,x2:100,y2:200});if(c.readScreen){const r=await p.readScreen(id);assert.equal(typeof r.text,'string');assert.ok(Array.isArray(r.elements))}else await assert.rejects(p.readScreen(id),/not supported/i);await p.stopDevice(id);if(c.readScreen)await assert.rejects(p.readScreen(id))});
}
