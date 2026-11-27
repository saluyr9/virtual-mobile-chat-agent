import http from 'node:http';import fs from 'node:fs';import crypto from 'node:crypto';import {Hub} from './ext.mjs';import {AnthropicAIProvider} from './ai-anthropic.mjs';import {adbConfigFromEnv} from './adb-provider.mjs';import {remoteAdbConfigFromEnv} from './remote-adb-provider.mjs';import {vsphoneConfigFromEnv} from './vsphone-provider.mjs';import {ociConfigFromEnv} from './oci-provider.mjs';import {fleetConfigFromEnv} from './fleet-provider.mjs';import {appiumConfigFromEnv} from './appium-provider.mjs';import {estimateCapacity} from './fleet-capacity.mjs';import {loadCatalog,catalogSummary} from './resource-catalog.mjs';import {planFleet,planWithFleet} from './fleet-planner.mjs';import {runAccountTestWorkflow,TestDataStore} from './workflows/account-test.mjs';import {emulatorConfigFromEnv} from './emulator-provider.mjs';import os from 'node:os';import path from 'node:path';import {pathToFileURL} from 'node:url';import {RateLimiter} from './ratelimit.mjs';import {classify} from './errors.mjs';import {searchFdroidApps} from './fdroid.mjs';
const AUTH_RL=new RateLimiter({limit:+process.env.RATE_LIMIT_AUTH_PER_MIN||30,windowMs:60000});
if(process.env.PROVIDER_MODULE)await import(pathToFileURL(path.resolve(process.env.PROVIDER_MODULE)).href); // registers a real provider with AndroidProviderFactory
const FREE_MODE=process.env.FREE_MODE==='1';
const AI_KEY=process.env.AI_API_KEY||process.env.ANTHROPIC_API_KEY,AI_PROVIDER=String(process.env.AI_PROVIDER||(FREE_MODE?'local':'anthropic')).toLowerCase();
const LOCAL_AI_ENABLED=process.env.LOCAL_AI_ENABLED==='1';
if(FREE_MODE&&(AI_KEY||process.env.INTELLIGENCE_ENGINE_ENABLED==='1')){
 console.error('Refusing to start: FREE_MODE=1 disables paid AI API integrations. Unset AI_API_KEY/ANTHROPIC_API_KEY and INTELLIGENCE_ENGINE_ENABLED; built-in Fast Mode remains available without an AI API bill.');
 process.exit(1);
}
if(AI_KEY&&AI_PROVIDER!=='anthropic'){console.error(`Refusing to start: AI_PROVIDER=${AI_PROVIDER} has no adapter in this build (available: anthropic for paid API mode).`);process.exit(1)}
if(LOCAL_AI_ENABLED&&(!FREE_MODE||!['local','ollama'].includes(AI_PROVIDER))){console.error('LOCAL_AI_ENABLED=1 requires FREE_MODE=1 and AI_PROVIDER=local (or ollama).');process.exit(1)}
let intelligenceRunner=null;
if(process.env.INTELLIGENCE_ENGINE_ENABLED==='1'){
 if(!AI_KEY){console.error('INTELLIGENCE_ENGINE_ENABLED=1 requires AI_API_KEY or ANTHROPIC_API_KEY');process.exit(1)}
 try{const{createIntelligenceRunner}=await import('./ai-engine/runtime.mjs');intelligenceRunner=await createIntelligenceRunner({apiKey:AI_KEY,model:process.env.AI_MODEL||undefined,dataDir:process.env.INTELLIGENCE_MEMORY_DIR||'./data/intelligence-memory'});}
 catch(e){console.error('Failed to load AI Intelligence Engine. Run npm install and check the engine package dependencies:',String(e.message).slice(0,300));process.exit(1)}
}
let aiProvider=AI_KEY?new AnthropicAIProvider({apiKey:AI_KEY,model:process.env.AI_MODEL||undefined}):undefined;
if(LOCAL_AI_ENABLED){try{const{OllamaAIProvider}=await import('./ai-ollama.mjs');aiProvider=new OllamaAIProvider({url:process.env.LOCAL_AI_URL||undefined,model:process.env.LOCAL_AI_MODEL||undefined,timeoutMs:+process.env.LOCAL_AI_TIMEOUT_MS||45000});}catch(e){console.error('Failed to configure local AI:',String(e.message).slice(0,250));process.exit(1)}}
export const hub=new Hub({intelligenceRunner,provider:process.env.PROVIDER||'mock',providerConfig:({adb:adbConfigFromEnv,emulator:emulatorConfigFromEnv,'remote-adb':remoteAdbConfigFromEnv,vsphone:vsphoneConfigFromEnv,oracle:ociConfigFromEnv,fleet:fleetConfigFromEnv,appium:appiumConfigFromEnv}[process.env.PROVIDER||'mock']||(()=>undefined))(),aiCallsPerHour:+process.env.AI_CALLS_PER_HOUR||600,workerId:process.env.WORKER_ID||os.hostname()+':'+(process.env.PORT||3000),leaseMs:+process.env.TASK_LEASE_MS||20000,file:process.env.DB_FILE||'hub.db',maxDevices:+process.env.MAX_DEVICES||(FREE_MODE?1000:100),maxConcurrent:+process.env.MAX_CONCURRENT_TASKS||(FREE_MODE?3:10),idleMs:+process.env.DEVICE_IDLE_TIMEOUT_MS||0,ai:aiProvider});const RL=new RateLimiter({limit:+process.env.RATE_LIMIT_PER_MIN||300}),sseCount=new Map(),sseRes=new Set();
if(process.env.NODE_ENV==='production'&&hub.p.simulated&&process.env.ALLOW_SIMULATOR!=='1'){console.error('Refusing to start: NODE_ENV=production but the Android provider is a SIMULATOR. Set PROVIDER (and PROVIDER_MODULE) to a real provider, or ALLOW_SIMULATOR=1 for a demo.');process.exit(1)}
if(hub.p.simulated&&hub.p.provider.delay!==undefined&&process.env.MOCK_DELAY_MS)hub.p.provider.delay=+process.env.MOCK_DELAY_MS;
const SEC={'x-content-type-options':'nosniff','referrer-policy':'no-referrer','permissions-policy':'camera=(), microphone=(), geolocation=()','cross-origin-opener-policy':'same-origin','cross-origin-resource-policy':'same-origin',...(process.env.FORCE_HTTPS==='1'?{'strict-transport-security':'max-age=31536000; includeSubDomains'}:{})};if(hub.idleMs)setInterval(()=>hub.sweepIdle().catch(()=>{}),Math.min(30000,Math.max(1000,hub.idleMs/2))).unref();
const STATIC={'/':['index.html','text/html'],'/app.js':['app.js','text/javascript'],'/app.css':['app.css','text/css']};
const send=(r,c,o)=>{r.writeHead(c,{'content-type':'application/json','cache-control':'no-store',...SEC});r.end(JSON.stringify(o))};
export const server=http.createServer(async(req,res)=>{try{
 if(process.env.FORCE_HTTPS==='1'&&req.headers['x-forwarded-proto']==='http')return send(res,400,{error:'HTTPS required'});
 if(req.method=='GET'&&req.url==='/healthz'){try{hub.q('SELECT 1 AS ok');return send(res,200,{ok:true})}catch{return send(res,503,{ok:false})}}
 if(req.method=='GET'&&req.url==='/readyz'){try{hub.q('SELECT 1 AS ok');const p=await hub.providerHealth();return send(res,p.ok?200:503,{ok:!!p.ok,provider:p.name,detail:p.ok?undefined:String(p.detail||'Provider not ready').slice(0,250)})}catch{return send(res,503,{ok:false})}}
 const sf=req.method=='GET'&&STATIC[new URL(req.url,'http://x').pathname];if(sf){res.writeHead(200,{...SEC,'content-type':sf[1]+'; charset=utf-8','content-security-policy':"default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; script-src 'self'; frame-ancestors 'none'",'x-content-type-options':'nosniff'});return res.end(fs.readFileSync(new URL('./public/'+sf[0],import.meta.url)))}
 const pathname=new URL(req.url,'http://x').pathname;
 // MCP bridge for external Linux agents (e.g. Muse). Access is opt-in and token-gated.
 if(pathname==='/mcp'&&req.method==='POST'){
   let mcpBody='';for await(const chunk of req){mcpBody+=chunk;if(mcpBody.length>1e5)return send(res,413,{error:'Too large'})}let j;try{j=mcpBody?JSON.parse(mcpBody):null}catch{return send(res,400,{jsonrpc:'2.0',id:null,error:{code:-32700,message:'Parse error'}})}if(!j||typeof j!=='object'||j.jsonrpc!=='2.0'||typeof j.method!=='string')return send(res,400,{jsonrpc:'2.0',id:j?.id??null,error:{code:-32600,message:'Invalid JSON-RPC request'}});
   const supplied=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');
   const bridgeToken=process.env.MUSE_MCP_TOKEN, ownerToken=process.env.MUSE_OWNER_SESSION_TOKEN;
   const serviceToken=process.env.MUSE_SERVICE_TOKEN||'', ownerEmail=String(process.env.MUSE_OWNER_EMAIL||'').toLowerCase();
   if(!bridgeToken||!supplied||supplied!==bridgeToken)return send(res,401,{error:'MCP bridge not configured or unauthorized'});
   // Owner resolution: (1) the classic 12-hour Hub session token, or (2) a long-lived service token
   // (x-muse-service-token header) bound to the owner account named by MUSE_OWNER_EMAIL, so the
   // bridge does not die every 12 hours when the session expires.
   let owner=null;
   if(ownerToken){try{owner=hub.auth(ownerToken)}catch{owner=null}}
   if(!owner&&serviceToken&&ownerEmail){const st=String(req.headers['x-muse-service-token']||'');let match=false;try{match=st.length===serviceToken.length&&crypto.timingSafeEqual(Buffer.from(st),Buffer.from(serviceToken))}catch{match=false}
    if(match){const row=hub.q('SELECT id,role FROM users WHERE email=?',ownerEmail)[0];if(row&&(row.role||'operator')==='owner')owner=row.id}}
   if(!owner)return send(res,503,{error:'MCP owner authentication failed: the session token is invalid or expired and no valid service token was presented. Refresh MUSE_OWNER_SESSION_TOKEN from the Hub login, or send MUSE_SERVICE_TOKEN as the x-muse-service-token header.'})
   const reqId=j?.id??null, method=j?.method;
   if(method==='initialize')return send(res,200,{jsonrpc:'2.0',id:reqId,result:{protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'virtual-mobile-hub',version:'1.0.0'}}});
   if(method==='notifications/initialized'){res.writeHead(202,SEC);return res.end();}
   if(method==='tools/list')return send(res,200,{jsonrpc:'2.0',id:reqId,result:{tools:[
     {name:'phones_list',description:'List owned cloud Android phones and their status.',inputSchema:{type:'object',properties:{status:{type:'string'},limit:{type:'integer'},offset:{type:'integer'}},additionalProperties:false}},
     {name:'phone_create',description:'Provision a cloud Android phone.',inputSchema:{type:'object',properties:{name:{type:'string'}},additionalProperties:false}},
     {name:'phone_power',description:'Start, stop or restart a phone.',inputSchema:{type:'object',properties:{phoneId:{type:'string'},operation:{type:'string',enum:['start','stop','restart']}},required:['phoneId','operation'],additionalProperties:false}},
     {name:'phone_screen',description:'Read screen text and UI elements for an online phone.',inputSchema:{type:'object',properties:{phoneId:{type:'string'}},required:['phoneId'],additionalProperties:false}},
     {name:'phone_apps',description:'List installed applications on a phone.',inputSchema:{type:'object',properties:{phoneId:{type:'string'}},required:['phoneId'],additionalProperties:false}},
     {name:'phone_screenshot',description:'Capture a screenshot from an explicitly selected owned phone.',inputSchema:{type:'object',properties:{phoneId:{type:'string'}},required:['phoneId'],additionalProperties:false}},
     {name:'phone_control',description:'Perform one validated UI action on an owned phone (tap, swipe, type_text, press_back, press_home, wait).',inputSchema:{type:'object',properties:{phoneId:{type:'string'},action:{type:'object'}},required:['phoneId','action'],additionalProperties:false}},
     {name:'phone_app_operation',description:'Launch, install or uninstall a named application package on an owned phone.',inputSchema:{type:'object',properties:{phoneId:{type:'string'},operation:{type:'string',enum:['launch','install','uninstall']},app:{type:'string'}},required:['phoneId','operation','app'],additionalProperties:false}},
     {name:'task_submit',description:'Submit a task to explicitly selected phone IDs. Tasks cannot target the entire fleet implicitly.',inputSchema:{type:'object',properties:{instruction:{type:'string'},phoneIds:{type:'array',items:{type:'string'}},timeoutMs:{type:'integer'}},required:['instruction','phoneIds'],additionalProperties:false}},
     {name:'task_status',description:'Get task status and details.',inputSchema:{type:'object',properties:{taskId:{type:'string'}},required:['taskId'],additionalProperties:false}},
     {name:'fleet_nodes',description:'List fleet execution nodes with health and capacity (requires PROVIDER=fleet).',inputSchema:{type:'object',properties:{},additionalProperties:false}},
     {name:'fleet_capacity',description:'Fleet totals: nodes, slots, used, free and allocated devices (requires PROVIDER=fleet).',inputSchema:{type:'object',properties:{},additionalProperties:false}},
     {name:'fleet_register_node',description:'Register or update a fleet execution node at runtime: a redroid node needs dockerUrl, a remote-adb node needs adbEndpoint (requires PROVIDER=fleet).',inputSchema:{type:'object',properties:{id:{type:'string'},label:{type:'string'},kind:{type:'string',enum:['redroid','remote-adb']},dockerUrl:{type:'string'},adbEndpoint:{type:'string'},maxDevices:{type:'integer'}},required:['id','kind'],additionalProperties:false}},
     {name:'fleet_remove_node',description:'Remove a fleet execution node (refused while devices are allocated on it; requires PROVIDER=fleet).',inputSchema:{type:'object',properties:{nodeId:{type:'string'}},required:['nodeId'],additionalProperties:false}},
     {name:'fleet_revoke_node',description:'Revoke a fleet node: clears its agent credential and disables it. Existing devices stay allocated; new allocations skip it (requires PROVIDER=fleet).',inputSchema:{type:'object',properties:{nodeId:{type:'string'}},required:['nodeId'],additionalProperties:false}},
     {name:'fleet_estimate',description:'Estimate how many Android devices a host can honestly run, per resource profile (pure calculation; works with any provider).',inputSchema:{type:'object',properties:{totalRamMb:{type:'number'},freeRamMb:{type:'number'},cpuCores:{type:'number'},freeDiskMb:{type:'number'},arch:{type:'string'},binder:{type:'boolean'},kvm:{type:'boolean'},docker:{type:'boolean'},profile:{type:'string',enum:['light','standard','heavy']}},additionalProperties:false}},
     {name:'fleet_catalog',description:'The curated worldwide resource catalog for fleet infrastructure (verified-usable / potential / unsuitable, with limits and verification status).',inputSchema:{type:'object',properties:{},additionalProperties:false}},
     {name:'fleet_status',description:'Fleet status: per-node state (available/stale/down/disabled), devices per node, and orphan recovery assessments for devices on down or stale nodes. Devices cannot be migrated off a failed node — the assessment says so honestly and names a healthy node that could recreate them (requires PROVIDER=fleet).',inputSchema:{type:'object',properties:{},additionalProperties:false}},
     {name:'fleet_plan',description:'Capacity planner: nodes needed for a target device count per researched node type (same estimator as fleet_estimate). When PROVIDER=fleet, also plans against the live fleet and reports the shortfall.',inputSchema:{type:'object',properties:{targetDevices:{type:'integer'},profile:{type:'string',enum:['light','standard','heavy']},nodeType:{type:'string'}},required:['targetDevices'],additionalProperties:false}},
     {name:'account_test_run',description:'Run a legitimate account-testing workflow (own apps / sandbox / explicitly permitted testing only) on an owned online phone: open_app, tap, tap_text, type (with {{field}} test-data substitution), wait, expect_text, screenshot, back, home. Stops with human_handoff_required if a CAPTCHA/verification challenge appears — it is never solved or bypassed. Pass record:true to also return a recording of the executed steps (resolved tap coordinates; type steps keep their {{field}} placeholders, never values) for later replay.',inputSchema:{type:'object',properties:{deviceId:{type:'string'},appPackage:{type:'string'},steps:{type:'array',items:{type:'object'}},testData:{type:'object'},record:{type:'boolean'}},required:['deviceId','steps'],additionalProperties:false}}
   ]}});
   if(method==='tools/call'){
     const name=j?.params?.name,args=j?.params?.arguments||{};let result;if(!args||typeof args!=='object'||Array.isArray(args))return send(res,200,{jsonrpc:'2.0',id:reqId,error:{code:-32602,message:'Invalid tool arguments'}});
     try{
       if(name==='phones_list')result=hub.listPhones(owner,{status:args.status,limit:args.limit||50,offset:args.offset||0});
       else if(name==='phone_create')result=await hub.createPhone(owner,{name:String(args.name||'Cloud Phone')});
       else if(name==='phone_power'){if(!hub.phoneIds(owner).includes(args.phoneId))throw new Error('Phone not owned');result=await hub.power(owner,args.phoneId,args.operation)}
       else if(name==='phone_screen'){if(!hub.phoneIds(owner).includes(args.phoneId))throw new Error('Phone not owned');result=await hub.readPhoneScreen(owner,args.phoneId)}
       else if(name==='phone_apps'){if(!hub.phoneIds(owner).includes(args.phoneId))throw new Error('Phone not owned');result=await hub.appOp(owner,args.phoneId,'list')}
       else if(name==='phone_screenshot'){if(!hub.phoneIds(owner).includes(args.phoneId))throw new Error('Phone not owned');result=await hub.screenshot(owner,args.phoneId)}
       else if(name==='phone_control'){if(!hub.phoneIds(owner).includes(args.phoneId))throw new Error('Phone not owned');if(!args.action||typeof args.action!=='object'||Array.isArray(args.action))throw new Error('Validated action object required');result=await hub.control(owner,args.phoneId,args.action)}
       else if(name==='phone_app_operation'){if(!hub.phoneIds(owner).includes(args.phoneId))throw new Error('Phone not owned');if(!['launch','install','uninstall'].includes(args.operation))throw new Error('Unsupported app operation');result=await hub.appOp(owner,args.phoneId,args.operation,args.app)}
       else if(name==='task_submit'){if(!Array.isArray(args.phoneIds)||!args.phoneIds.length||args.phoneIds.some(id=>typeof id!=='string')||typeof args.instruction!=='string'||!args.instruction.trim())throw new Error('A non-empty instruction and explicit phoneIds array are required');const ids=args.phoneIds.filter(id=>hub.phoneIds(owner).includes(id));if(!ids.length||ids.length!==args.phoneIds.length)throw new Error('Explicit valid owned phone IDs required');result={taskId:await hub.createTask(owner,{instruction:args.instruction.trim(),phoneIds:ids,timeoutMs:Math.min(3600000,Math.max(60000,+args.timeoutMs||300000)),concurrency:Math.min(10,ids.length),forceAgent:false})}}
       else if(name==='task_status'){result=hub.taskDetail(owner,args.taskId)}
       else if(name==='fleet_estimate'){result=estimateCapacity({totalRamMb:+args.totalRamMb||0,freeRamMb:args.freeRamMb===undefined?undefined:+args.freeRamMb,cpuCores:+args.cpuCores||0,freeDiskMb:+args.freeDiskMb||0,arch:String(args.arch||''),binder:!!args.binder,kvm:!!args.kvm,docker:!!args.docker},args.profile?String(args.profile):undefined)}
       else if(name==='fleet_catalog'){const cat=loadCatalog();result={generated:cat.generated,summary:catalogSummary(cat),entries:cat.entries}}
       else if(name==='fleet_plan'){const plan=planFleet({targetDevices:args.targetDevices,profile:args.profile?String(args.profile):undefined});const fpp=hub.p.provider;if(fpp&&fpp.name==='fleet'&&fpp.registry)plan.withFleet=planWithFleet(fpp.registry.list(),args.targetDevices,args.profile?String(args.profile):'standard',args.nodeType?String(args.nodeType):'owned-32gb');result=plan}
       else if(name==='account_test_run'){if(!hub.phoneIds(owner).includes(args.deviceId))throw new Error('Phone not owned');const row=hub.q('SELECT provider_device_id d,status FROM phones WHERE id=? AND user_id=? AND deleted_at IS NULL',args.deviceId,owner)[0];if(!row||!row.d)throw new Error('Phone is not ready');if(row.status!=='online')throw new Error('Phone is not online');if(!Array.isArray(args.steps)||!args.steps.length)throw new Error('Account-test workflow requires a non-empty steps array');result=await runAccountTestWorkflow(hub.p.provider,row.d,{appPackage:args.appPackage?String(args.appPackage):undefined,steps:args.steps,testData:(args.testData&&typeof args.testData==='object'&&!Array.isArray(args.testData))?args.testData:undefined},new TestDataStore(),{record:args.record===true})}
       else if(name==='fleet_nodes'||name==='fleet_capacity'||name==='fleet_register_node'||name==='fleet_remove_node'||name==='fleet_revoke_node'||name==='fleet_status'){const fp=hub.p.provider;if(!fp||fp.name!=='fleet'||typeof fp.listNodes!=='function')throw new Error('Fleet provider is not active on this hub (set PROVIDER=fleet to manage fleet nodes)');if(name==='fleet_nodes')result={nodes:fp.listNodes()};else if(name==='fleet_capacity')result=fp.fleetCapacity();else if(name==='fleet_status')result=fp.fleetStatus();else if(name==='fleet_remove_node')result={removed:fp.removeNode(String(args.nodeId||''))};else if(name==='fleet_revoke_node')result={node:fp.revokeNode(String(args.nodeId||''))};else{const node={id:String(args.id||''),kind:String(args.kind||'')};if(args.label!==undefined)node.label=String(args.label);if(args.dockerUrl!==undefined)node.dockerUrl=String(args.dockerUrl);if(args.adbEndpoint!==undefined)node.adbEndpoint=String(args.adbEndpoint);if(args.maxDevices!==undefined)node.maxDevices=(args.maxDevices===null?null:+args.maxDevices);result={node:fp.registerNode(node)}}}
       else throw new Error('Unknown tool');
       return send(res,200,{jsonrpc:'2.0',id:reqId,result:{content:[{type:'text',text:JSON.stringify(result)}]}})
     }catch(e){return send(res,200,{jsonrpc:'2.0',id:reqId,error:{code:-32000,message:String(e.message||e)}})}
   }
   return send(res,200,{jsonrpc:'2.0',id:reqId,error:{code:-32601,message:'Method not found'}});
 }
 // Contributor fleet node agent endpoints. Agents are machines, not hub
 // users, so these do NOT use the bearer-session auth below: enrolment is
 // gated by the shared FLEET_ENROLLMENT_TOKEN (fail closed when unset) and
 // heartbeats by the per-node token issued at enrolment. The agent opens no
 // listeners; these are its only hub calls, and the Android control path
 // remains the owner-established SSH tunnel (see FLEET.md).
 if(pathname==='/fleet/agent/register'||pathname==='/fleet/agent/heartbeat'){
   const aip=process.env.TRUST_PROXY==='1'?(String(req.headers['x-forwarded-for']||'').split(',')[0].trim()||req.socket.remoteAddress):req.socket.remoteAddress;if(RL.hit(aip).limited)return send(res,429,{error:'Rate limit'});
   let abody='';for await(const achunk of req){abody+=achunk;if(abody.length>1e5)return send(res,413,{error:'Too large'})}
   let aj;try{aj=abody?JSON.parse(abody):{}}catch{return send(res,400,{error:'Invalid JSON'})}
   const fp=hub.p.provider;if(!fp||fp.name!=='fleet'||typeof fp.agentRegister!=='function')return send(res,503,{error:'fleet provider not active'});
   try{
     if(pathname==='/fleet/agent/register'){const r=fp.agentRegister(aj.enrollmentToken,aj.node,aj.host);return send(res,200,{nodeId:r.nodeId,nodeToken:r.nodeToken,capacity:r.capacity})}
     const r=fp.agentHeartbeat(aj.nodeId,aj.nodeToken,aj.host);return send(res,200,{ok:true,capacity:r.capacity});
   }catch(e){const msg=String(e.message||e);return send(res,/enrolment|Invalid node token|no agent credential/i.test(msg)?403:400,{error:msg})}
 }
 const sp=new URL(req.url,'http://x').searchParams;
 // OAuth callback is state-bound and one-time; no bearer session is needed because state identifies the pending authorization.
 if(new URL(req.url,'http://x').pathname==='/oauth/callback'&&req.method==='GET'){if(sp.get('error')){res.writeHead(303,{location:'/?oauth=declined',...SEC});return res.end()}try{await hub.completeAccountOAuth({code:sp.get('code'),state:sp.get('state')});res.writeHead(303,{location:'/?oauth=connected',...SEC});return res.end()}catch(e){res.writeHead(303,{location:'/?oauth=failed',...SEC});return res.end()}}
 const ip=process.env.TRUST_PROXY==='1'?(String(req.headers['x-forwarded-for']||'').split(',')[0].trim()||req.socket.remoteAddress):req.socket.remoteAddress;if(RL.hit(ip).limited||(/^\/(login|register)$/.test(new URL(req.url,'http://x').pathname)&&AUTH_RL.hit(ip).limited))return send(res,429,{error:'Rate limit'});
 let body='';for await(const c of req){body+=c;if(body.length>1e5)return send(res,413,{error:'Too large'})}const j=body?JSON.parse(body):{};
 const [,a,b,c]=new URL(req.url,'http://x').pathname.split('/');
 if(a=='register')return send(res,200,{id:hub.register(j.email,j.password)});if(a=='login')return send(res,200,{token:hub.login(j.email,j.password)});
 const u=hub.auth((req.headers.authorization||'').replace('Bearer ','')); // bearer tokens (not cookies) => no CSRF surface
 const m=req.method;if(a=='logout')return send(res,200,(hub.logout((req.headers.authorization||'').replace('Bearer ','')),{ok:true}));
 if(a=='groups'&&!b)return send(res,200,m==='POST'?hub.createDeviceGroup(u,j):hub.listDeviceGroups(u));
 if(a==='groups'&&b&&c==='run'&&m==='POST')return send(res,200,await hub.runDeviceGroup(u,b,j.op));
 if(a==='groups'&&b&&!c){if(m==='GET')return send(res,200,hub.getDeviceGroup(u,b,{offset:sp.has('offset')?Number(sp.get('offset')):0,limit:sp.has('limit')?Number(sp.get('limit')):100}));if(m==='PATCH')return send(res,200,hub.updateDeviceGroup(u,b,j));if(m==='DELETE')return send(res,200,hub.deleteDeviceGroup(u,b))}
 if(a==='phones'&&b&&c==='health'&&m==='POST')return send(res,200,await hub.checkPhoneHealth(u,b));
 if(a==='phones'&&b&&c==='health'&&m==='GET')return send(res,200,{health:hub.phoneHealth(u,b)});
 if(a==='phones'&&b==='health-summary'&&m==='GET')return send(res,200,hub.healthSummary(u));
 if(a=='phones'&&b=='reconcile'&&m=='POST')return send(res,200,await hub.reconcile(u));
 if(a=='phones'&&b=='bulk'&&m=='POST')return send(res,200,await hub.bulk(u,j.op,j.ids));
 if(a=='phones'&&!b)return send(res,200,m=='POST'?await hub.createPhone(u,j):hub.listPhones(u,{status:sp.get('status')||undefined,q:sp.get('q')||undefined,limit:+sp.get('limit')||50,offset:+sp.get('offset')||0}));
 if(a=='phones'&&!c){if(m=='GET')return send(res,200,hub.getPhone(u,b));if(m=='PATCH')return send(res,200,hub.updatePhone(u,b,j));if(m=='DELETE'){await hub.deletePhone(u,b);return send(res,200,{ok:true})}}
 if(a=='phones'&&['start','stop','restart','reset'].includes(c))return send(res,200,await hub.power(u,b,c));
 if(a=='phones'&&c=='messages')return send(res,200,m=='DELETE'?(hub.clearChat(u,b),{ok:true}):hub.messages(u,b));
 if(a=='tasks'&&!b)return send(res,200,m=='POST'?{id:await hub.createTask(u,j)}:hub.listTasks(u));
 if(a==='apps'&&b==='discover'&&m==='GET')return send(res,200,{source:'F-Droid official repository',apps:await searchFdroidApps(sp.get('q')||'')});
 if(a==='agent'&&b==='run'&&m==='POST'){const instruction=String(j.instruction||'').trim();if(!instruction)throw new Error('Provide an instruction');let selected=Array.isArray(j.phoneIds)?j.phoneIds:[];const owned=hub.phoneIds(u);selected=selected.filter(id=>owned.includes(id));if(!selected.length){const nums=[...instruction.matchAll(/(?:phone|mobile|device)\s*(\d+)/gi)].map(x=>Number(x[1])-1);if(nums.length)selected=[...new Set(nums.map(i=>hub.listPhones(u,{limit:200})[i]?.id).filter(Boolean))];else{const online=hub.listPhones(u,{status:'online',limit:200});if(online.length===1)selected=[online[0].id];else throw new Error('Select phone IDs or name phone numbers in your instruction. Agent tasks never automatically run across the whole fleet.')}}const id=await hub.createTask(u,{instruction,phoneIds:selected,timeoutMs:Math.min(3600000,Math.max(60000,+j.timeoutMs||300000)),concurrency:Math.min(10,selected.length),forceAgent:true});return send(res,200,{id,phoneIds:selected,mode:'agent'})}
 if(a=='events'){if((sseCount.get(u)||0)>=(+process.env.MAX_SSE_PER_USER||10))return send(res,429,{error:'Too many live connections'});sseCount.set(u,(sseCount.get(u)||0)+1);sseRes.add(res);res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-store',...SEC});res.write(': ok\n\n');const ev='e:'+u,fn=e=>res.write(`data: ${JSON.stringify(e)}\n\n`),hb=setInterval(()=>res.write(': hb\n\n'),25000);hub.bus.on(ev,fn);res.on('close',()=>{clearInterval(hb);hub.bus.off(ev,fn);sseCount.set(u,sseCount.get(u)-1);sseRes.delete(res)});return}
 if(a=='fleet'&&b==='metrics'&&m==='GET')return send(res,200,hub.fleetMetrics(u));
 if(a=='config')return send(res,200,hub.config());
 if(a=='audit')return send(res,200,hub.auditLog(u));
 if(a=='password')return send(res,200,(hub.changePassword(u,j.old,j.new),{ok:true}));
 if(a=='logout-all')return send(res,200,(hub.logoutAll(u),{ok:true}));
 if(a=='capabilities')return send(res,200,{ai:!!hub.ai.configured,intelligenceEngine:!!hub.intelligenceRunner,simulated:!!hub.p.simulated,freeMode:FREE_MODE,aiMode:LOCAL_AI_ENABLED?'local-ollama-agent':(FREE_MODE?'built-in-fast-mode':(hub.ai.configured?'api-agent-mode':'fast-mode')),localAi:LOCAL_AI_ENABLED,localAiModel:LOCAL_AI_ENABLED?(process.env.LOCAL_AI_MODEL||'qwen2.5:3b'):null,billingRequiredForAi:!FREE_MODE&&!!hub.ai.configured,networkControllerAvailable:!!(hub.nm.ready?.())});
 if(a=='scheduler')return send(res,200,(b=='pause'?hub.pauseUser(u):hub.resumeUser(u),{ok:true}));
 if(a=='phones'&&c=='screenshot')return send(res,200,await hub.screenshot(u,b));
 if(a=='accept-resume')return send(res,200,(hub.resumeAccepting(u),{ok:true}));
 if(a=='tasks'&&c=='cancel')return send(res,200,(hub.cancelTask(u,b),{ok:true}));
 if(a=='tasks'&&b&&['pause','resume','retry','approve'].includes(c))return send(res,200,{ok:true,n:{pause:()=>hub.pauseTask(u,b),resume:()=>hub.resumeTask(u,b),retry:()=>hub.retryTask(u,b),approve:()=>hub.approveTask(u,b)}[c]()});
 if(a=='tasks'&&b&&m=='GET'&&!c)return send(res,200,hub.taskDetail(u,b));
 if(a=='global'&&b=='run'){const all=hub.phoneIds(u),sel=Array.isArray(j.selected)?j.selected.filter(x=>typeof x=='string'&&all.includes(x)):[],pr=hub.parseSchedule(j.text||j.instruction||'',{all,selected:sel,max:hub.max}),instruction=String(j.instruction||'').trim()||pr.instruction;if(!instruction)throw new Error('No task: write what to do (e.g. "Open YouTube on phones 1, 2 and 5") or fill in the Task field');pr.instruction=instruction;return send(res,200,j.confirm?{id:await hub.createTask(u,{...pr,instruction}),params:pr}:{params:pr})}
 if(a=='networks'){if(m=='POST'&&!b)return send(res,200,hub.createNetwork(u,j));if(c=='check')return send(res,200,await hub.checkNetwork(u,b));if(m=='PATCH')return send(res,200,await hub.assignNetwork(u,b,j.phoneId));return send(res,200,b?hub.getNetwork(u,b):hub.listNetworks(u))}
 if(a=='accounts'){if(m=='POST'&&!b)return send(res,200,hub.createAccount(u,j));if(b&&c==='authorize'&&m==='POST')return send(res,200,hub.beginAccountOAuth(u,b));if(b&&m==='DELETE')return send(res,200,hub.deleteAccount(u,b));if(c=='link')return send(res,200,(hub.linkAccount(u,b,j.phoneId),{ok:true}));return send(res,200,b?hub.accountPublic(u,b):hub.listAccounts(u).map(x=>hub.accountPublic(u,x.id)))}
 if(a=='phones'&&c=='control'&&m=='POST')return send(res,200,await hub.control(u,b,j));
 if(a=='phones'&&c=='screen'&&m=='GET')return send(res,200,await hub.readPhoneScreen(u,b));
 if(a=='phones'&&c=='info')return send(res,200,await hub.deviceInfo(u,b));
 if(a=='provider'&&b=='health')return send(res,200,await hub.providerHealth());
 if(a=='phones'&&c=='apps')return send(res,200,await hub.appOp(u,b,j.op||'list',j.app||'x',j.sha256||null));
 if(a=='logs')return send(res,200,hub.logs(u,j));
 if(a=='stop-all')return send(res,200,{cancelled:hub.stopAll(u)});
 send(res,404,{error:'Not found'})}catch(e){const c=classify(e);if(c.internal)console.error('internal error:',String(e&&e.message).slice(0,200));send(res,c.status,{error:c.message})}});
let closing=false;
/** Graceful shutdown: refuse new work, let RUNNING tasks finish (queued ones stay queued and are recovered on next start), close live streams, checkpoint SQLite. Resolves true if everything finished within the grace period. */
export async function shutdown(graceMs=+process.env.SHUTDOWN_GRACE_MS||10000){if(closing)return false;closing=true;hub.shuttingDown=true;hub.pause();server.close();server.closeIdleConnections?.();const end=Date.now()+graceMs;while(hub.running.size&&Date.now()<end)await new Promise(r=>setTimeout(r,25));const left=hub.running.size;if(left)hub.abandonRunning('Interrupted: the server shut down before this task finished (it can be retried)');for(const r of sseRes)r.end();try{if(hub.db.dialect==='sqlite')hub.db.exec('PRAGMA wal_checkpoint(TRUNCATE)')}catch{}return left===0}
if(process.argv[1]?.endsWith('server.mjs')){
 const prune=()=>{hub.purgeDeletedDevices().catch(()=>{});hub.orphanDevices().catch(()=>{});hub.reconcile().catch(()=>{});try{hub.prune({logDays:+process.env.LOG_RETENTION_DAYS||30,auditDays:+process.env.AUDIT_RETENTION_DAYS||365})}catch(e){console.error('prune failed:',e.message)}};
 server.listen(process.env.PORT||3000,()=>{hub.startWorker({tickMs:+process.env.SCHEDULER_TICK_MS||1000});hub.startPhoneHealthMonitor();hub.recoverLifecycle().then(r=>{if(r.resumed||r.corrected)console.log(`lifecycle recovery: ${r.resumed} resumed, ${r.corrected} corrected`)}).catch(()=>{});hub.providerHealth().then(h=>console.log(`provider health: ${h.ok?'ok':'NOT OK'}${h.detail?' — '+h.detail:''}`)).catch(()=>{});console.log(`AI Phone Hub API on port ${server.address().port} — provider: ${hub.p.label} — AI: ${hub.ai.configured?'configured (agent mode on)':'not configured (fast mode only)'}`);prune();setInterval(prune,36e5).unref()});
 for(const s of ['SIGTERM','SIGINT'])process.on(s,()=>shutdown().then(ok=>{console.log(ok?'shutdown complete':'shutdown: grace period expired with work still running');process.exit(ok?0:1)}))}
