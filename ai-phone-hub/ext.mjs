import crypto from 'node:crypto';import {Hub,redact,validateActions,fastPlan,appIs} from './core.mjs';
const now=()=>Date.now(),id=()=>crypto.randomUUID();
const isHttps=s=>{try{return new URL(s).protocol==='https:'}catch{return false}};
if(process.env.NODE_ENV==='production'&&String(process.env.HUB_SECRET_KEY||'').length<32)throw new Error('HUB_SECRET_KEY (at least 32 characters) is required when NODE_ENV=production (stored network secrets would be unreadable after a restart)');
const KEY=crypto.createHash('sha256').update(process.env.HUB_SECRET_KEY||crypto.randomBytes(32)).digest(); // set HUB_SECRET_KEY in production or secrets won't decrypt after restart
const dec=s=>{const[iv,tag,b]=s.split('.').map(x=>Buffer.from(x,'base64'));const d=crypto.createDecipheriv('aes-256-gcm',KEY,iv);d.setAuthTag(tag);return JSON.parse(Buffer.concat([d.update(b),d.final()]).toString())};
const enc=t=>{const iv=crypto.randomBytes(12),c=crypto.createCipheriv('aes-256-gcm',KEY,iv),b=Buffer.concat([c.update(JSON.stringify(t)),c.final()]);return[iv,c.getAuthTag(),b].map(x=>x.toString('base64')).join('.')};
export const decryptSecret=s=>{const[iv,tag,b]=String(s).split('.').map(x=>Buffer.from(x,'base64'));const d=crypto.createDecipheriv('aes-256-gcm',KEY,iv);d.setAuthTag(tag);return JSON.parse(Buffer.concat([d.update(b),d.final()]).toString())}; // authenticated: tampering or a wrong key throws
export class MockNetworkManager{simulated=true;async check(){return{ok:true,detail:'Simulated only'}};async assign(){return{ok:true,simulated:true}}}
// Optional operator-owned HTTPS controller. It never accepts arbitrary URLs from a user's
// network profile, preventing SSRF; credentials are supplied only by server environment.
export class HttpNetworkManager{
 simulated=false;
 constructor({baseUrl=process.env.NETWORK_CONTROLLER_URL,token=process.env.NETWORK_CONTROLLER_TOKEN}={}){this.baseUrl=baseUrl;this.token=token}
 ready(){return !!(this.baseUrl&&this.token&&isHttps(this.baseUrl))}
 async request(path,body){if(!this.ready())return{ok:false,detail:'HTTPS network controller is not configured'};const url=new URL(path,this.baseUrl);if(url.origin!==new URL(this.baseUrl).origin)throw new Error('Invalid controller path');const r=await fetch(url,{method:body?'POST':'GET',headers:{authorization:`Bearer ${this.token}`,'accept':'application/json',...(body?{'content-type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(8000)});if(!r.ok)return{ok:false,detail:`Controller returned HTTP ${r.status}`};let data={};try{data=await r.json()}catch{}return{ok:data.ok===true,detail:typeof data.detail==='string'?data.detail.slice(0,160):undefined}}
 async check({networkId,config}){return this.request(`/v1/networks/${encodeURIComponent(config.controllerNetworkId||networkId)}/check`)}
 async assign({networkId,phoneId,config}){return this.request(`/v1/networks/${encodeURIComponent(config.controllerNetworkId||networkId)}/assign`,{phoneId:phoneId||null})}
}
Object.assign(Hub.prototype,{
 nm:process.env.NETWORK_CONTROLLER_URL?new HttpNetworkManager():new MockNetworkManager(),
 // ---- explicit provider-confirmed device health probe. A failed probe is recorded as unreachable,
 // never converted into a false online/offline claim; last successful contact is preserved.
 async recoverPhoneIfSafe(u,pid,{automatic=false}={}){
  const r=this.raw(u,pid);if(r.status!=='online')return{attempted:false,reason:'Phone must be online and idle'};
  if(this.q("SELECT 1 FROM targets t JOIN tasks k ON k.id=t.task_id WHERE t.phone_id=? AND t.status='running' AND k.user_id=? LIMIT 1",pid,u).length)return{attempted:false,reason:'A task is running on this phone'};
  const t=now(),state=this.q('SELECT * FROM phone_recovery_state WHERE phone_id=?',pid)[0];
  const windowMs=60*60*1000,cooldownMs=15*60*1000;
  if(state&&t-state.last_attempt_at<cooldownMs)return{attempted:false,reason:'Recovery cooldown active',retryAfterMs:cooldownMs-(t-state.last_attempt_at)};
  const attempts=state&&t-state.window_started_at<windowMs?Number(state.attempts_in_window):0;
  if(attempts>=2)return{attempted:false,reason:'Hourly recovery limit reached'};
  const windowStart=attempts?state.window_started_at:t,next=attempts+1;
  this.run('INSERT INTO phone_recovery_state(phone_id,last_attempt_at,window_started_at,attempts_in_window,last_result) VALUES(?,?,?,?,?) ON CONFLICT(phone_id) DO UPDATE SET last_attempt_at=excluded.last_attempt_at,window_started_at=excluded.window_started_at,attempts_in_window=excluded.attempts_in_window,last_result=excluded.last_result',pid,t,windowStart,next,'attempted');
  this.audit(u,automatic?'phone.auto_recovery':'phone.manual_recovery',pid);
  try{
   await this.p.stop(r.provider_device_id);await this.p.start(r.provider_device_id);const observed=await this.p.observe(r.provider_device_id);
   if(!observed.on)throw new Error(observed.detail||'Provider did not confirm device running after recovery');
   this.set(pid,'online');this.run('UPDATE phones SET last_active=? WHERE id=?',now(),pid);
   this.run("UPDATE phone_recovery_state SET last_result='recovered' WHERE phone_id=?",pid);
   this.audit(u,'phone.recovery_succeeded',pid);return{attempted:true,recovered:true};
  }catch(e){const detail=redact(e.message||'Recovery failed').slice(0,180);this.run("UPDATE phone_recovery_state SET last_result='failed' WHERE phone_id=?",pid);this.audit(u,'phone.recovery_failed',pid+': '+detail);return{attempted:true,recovered:false,detail};}
 },
 async checkPhoneHealth(u,pid){
  const r=this.raw(u,pid),checked=now();let result;
  try{const o=await this.p.observe(r.provider_device_id);result={reachable:true,state:String(o.state|| (o.on?'running':'unknown')).slice(0,40),detail:o.detail?redact(o.detail).slice(0,200):null};}
  catch(e){result={reachable:false,state:'unreachable',detail:redact(e.message||'Provider check failed').slice(0,200)}}
  const prev=this.q('SELECT last_success_at FROM phone_health_checks WHERE phone_id=?',pid)[0];
  const success=result.reachable?checked:(prev?.last_success_at??null);
  this.run('INSERT INTO phone_health_checks(phone_id,checked_at,last_success_at,reachable,provider_state,detail) VALUES(?,?,?,?,?,?) ON CONFLICT(phone_id) DO UPDATE SET checked_at=excluded.checked_at,last_success_at=excluded.last_success_at,reachable=excluded.reachable,provider_state=excluded.provider_state,detail=excluded.detail',pid,checked,success,this.db.dialect==='postgres'?result.reachable:(result.reachable?1:0),result.state,result.detail);
  this.audit(u,'phone.health_check',`${pid}: ${result.reachable?'reachable':'unreachable'}`);
  let recovery=null;
  if(!result.reachable&&process.env.AUTO_RECOVERY_ENABLED==='1'&&r.status==='online')recovery=await this.recoverPhoneIfSafe(u,pid,{automatic:true});
  return{phoneId:pid,checkedAt:checked,lastSuccessAt:success,reachable:result.reachable,state:result.state,detail:result.detail,simulated:this.p.simulated,...(recovery?{recovery}:{})};
 },
 phoneHealth(u,pid){this.raw(u,pid);const r=this.q('SELECT checked_at AS checkedAt,last_success_at AS lastSuccessAt,reachable,provider_state AS state,detail FROM phone_health_checks WHERE phone_id=?',pid)[0];return r?{...r,reachable:!!r.reachable,simulated:this.p.simulated}:null},
 healthSummary(u){
  const rows=this.q(`SELECT p.id,p.status,h.checked_at AS checkedAt,h.reachable,h.last_success_at AS lastSuccessAt FROM phones p LEFT JOIN phone_health_checks h ON h.phone_id=p.id WHERE p.user_id=? AND p.deleted_at IS NULL`,u);
  const online=rows.filter(r=>['online','busy'].includes(r.status)),unreachable=online.filter(r=>r.reachable===false||r.reachable===0),unverified=online.filter(r=>r.checkedAt==null);
  const interval=Math.max(0,Number(process.env.HEALTH_CHECK_INTERVAL_MS)||0),staleAfter=interval?interval*2:15*60*1000,cutoff=now()-staleAfter,stale=online.filter(r=>r.checkedAt!=null&&Number(r.checkedAt)<cutoff);
  return{enabled:interval>=30000,intervalMs:interval,online:online.length,unreachable:unreachable.length,unverified:unverified.length,stale:stale.length,needsAttention:unreachable.length+unverified.length+stale.length};
 },
 async sweepPhoneHealth({batchSize=Number(process.env.HEALTH_CHECK_BATCH_SIZE)||5,staleMs=Math.max(60000,(Number(process.env.HEALTH_CHECK_INTERVAL_MS)||60000)*2)}={}){
  if(this.healthSweepRunning)return{skipped:true,checked:0};this.healthSweepRunning=true;let checked=0,failed=0;
  try{const cutoff=now()-Math.max(0,staleMs),limit=Math.max(1,Math.min(20,Number(batchSize)||5));const targets=this.q(`SELECT p.id,p.user_id FROM phones p LEFT JOIN phone_health_checks h ON h.phone_id=p.id WHERE p.deleted_at IS NULL AND p.status IN('online','busy') AND p.provider_device_id IS NOT NULL AND (h.checked_at IS NULL OR h.checked_at<=?) ORDER BY CASE WHEN h.checked_at IS NULL THEN 0 ELSE 1 END,h.checked_at,p.created LIMIT ?`,cutoff,limit);
   for(const t of targets){const before=this.phoneHealth(t.user_id,t.id);try{const result=await this.checkPhoneHealth(t.user_id,t.id);checked++;if(before&&before.reachable!==result.reachable)this.notify(t.user_id,{type:'phone.health',phoneId:t.id,reachable:result.reachable,checkedAt:result.checkedAt});}catch{failed++;}}
   return{checked,failed};
  }finally{this.healthSweepRunning=false}
 },
 startPhoneHealthMonitor({intervalMs=Number(process.env.HEALTH_CHECK_INTERVAL_MS)||0,batchSize=Number(process.env.HEALTH_CHECK_BATCH_SIZE)||5}={}){
  if(this.healthMonitorTimer||!Number.isFinite(intervalMs)||intervalMs<30000)return false;const interval=Math.min(intervalMs,3600000),batch=Math.max(1,Math.min(20,Number(batchSize)||5));this.sweepPhoneHealth({batchSize:batch,staleMs:interval*2}).catch(()=>{});this.healthMonitorTimer=setInterval(()=>this.sweepPhoneHealth({batchSize:batch,staleMs:interval*2}).catch(()=>{}),interval);this.healthMonitorTimer.unref?.();return true;
 },
 // ---- task controls
 async screenshot(u,pid){const r=this.raw(u,pid);const s=await this.p.screenshot(r.provider_device_id);this.log(u,pid,null,'provider','screenshot');return s},
 // ---- natural language -> validated scheduler params (explicit scope only; never defaults to "all")
 // Natural language -> validated scheduler params. Scope must be explicit; it never defaults to "all". Supports: explicit phone ids, "first N", "on N phones", ranges (phones 1-50 / 1–50 / 1 to 50),
 // lists (phones 1, 2, 5 and 9), "all phones", "selected". Also: "N concurrent", "one at a time", "every N seconds"/"N seconds apart", "cooldown N seconds", manual approval.
 // The leading words before the target clause become `instruction` when the caller does not pass one ("Open YouTube on phones 1, 2, 5 and 9").
 parseSchedule(text,{all=[],selected=[],max=10}={}){const raw=String(text),T=raw.toLowerCase();let ids,scope,m;
  const uu=T.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/g);
  const nth=n=>{if(!Number.isInteger(n)||n<1||n>all.length)throw new Error(`Phone ${n} does not exist (you have ${all.length})`);return all[n-1]};
  if(uu&&uu.length){if(uu.some(x=>!all.includes(x)))throw new Error('Unknown phone id in instruction');ids=[...new Set(uu)];scope='explicit ids'}
  else if(m=T.match(/first (\d+)/)){ids=all.slice(0,+m[1]);scope=`first ${m[1]}`}
  else if(m=T.match(/phones? (\d+)\s*(?:-|–|—|to|through|thru)\s*(\d+)/)){if(+m[1]<1||+m[2]<+m[1])throw new Error('Invalid range');nth(+m[2]);ids=all.slice(+m[1]-1,+m[2]);scope=`range ${m[1]}-${m[2]}`}
  else if(m=T.match(/phones? (\d+(?:\s*(?:,|and|&)\s*\d+)+)/)){const ns=[...new Set(m[1].match(/\d+/g).map(Number))];ids=ns.map(nth);scope='phones '+ns.join(', ')}
  else if(m=T.match(/\bphone #?(\d+)\b/)){ids=[nth(+m[1])];scope='phone '+m[1]}
  else if(/\ball (?:of )?(?:my |the )?phones\b/.test(T)){ids=all;scope='all phones'}
  else if(!/selected/.test(T)&&(m=T.match(/\b(?:on|across|for)\s+(\d+)\s+phones?\b/))){const n=+m[1];if(n<1||n>all.length)throw new Error(`Only ${all.length} phone(s) exist`);ids=all.slice(0,n);scope=`first ${n}`}
  else if(/selected/.test(T)||selected.length){ids=selected;scope='selected'}
  if(!ids||!ids.length)throw new Error('No target phones: say "selected", "first N", "phones A-B", "phones 1, 2 and 5", or "all phones"');
  let conc;if(m=T.match(/(\d+)\s*(?:phones? |tasks? )?(?:concurrent|at a time|in parallel)/)||T.match(/concurrently[^\d]{0,12}(\d+)/))conc=+m[1];
  if(/after the previous|one at a time|sequential/.test(T))conc=1;
  if(conc!==undefined&&(conc<1||conc>max))throw new Error(`Concurrency must be 1-${max}`);
  let cd=0;if(m=T.match(/cool\s*-?down (?:of )?(\d+)\s*seconds?/))cd=+m[1]*1000;if(cd>36e5)throw new Error('Cooldown too long');let iv=0;if(m=T.match(/(\d+)\s*seconds?\s*apart/)||T.match(/every (\d+)\s*seconds?/))iv=+m[1]*1000;if(iv>36e5)throw new Error('Interval too long');
  const cut=raw.search(/\s+(?:on|across|for|using|with)\s+(?:all\b|the first\b|first\b|selected\b|phones?\s+\d|phone\s+ids?\b|\d+\s+phones?\b|every\b|[0-9a-f]{8}-)/i);const instruction=(cut>0?raw.slice(0,cut):'').trim().replace(/[.,;:\s]+$/,'');
  return{phoneIds:ids,scope,concurrency:conc,intervalMs:iv,cooldownMs:cd,approval:/manual|ask me|approve/.test(T)?'manual':'automatic',instruction}},
 // ---- networks: config encrypted at rest, never returned
 createNetwork(u,{name,provider='mock',config={},phoneId=null}){if(!name||typeof name!=='string'||name.length>80)throw new Error('Invalid name');if(!['mock','controller'].includes(provider))throw new Error('Unsupported network provider; use mock or controller');if(!config||typeof config!=='object'||Array.isArray(config))throw new Error('Invalid network configuration');if(config.controllerNetworkId!==undefined&&(typeof config.controllerNetworkId!=='string'||! /^[A-Za-z0-9._:-]{1,100}$/.test(config.controllerNetworkId)))throw new Error('Invalid controller network ID');if(provider==='controller'&&(!(this.nm instanceof HttpNetworkManager)||!this.nm.ready()))throw new Error('HTTPS network controller is not configured on this server');if(phoneId)this.raw(u,phoneId);const n=id();
  this.run("INSERT INTO networks VALUES(?,?,?,?,?,'unchecked',?,NULL)",n,u,name,provider,enc(config),phoneId);this.audit(u,'network.create',n);return this.getNetwork(u,n)},
 _networkConfig(u,n){this.getNetwork(u,n);return decryptSecret(this.q('SELECT secret FROM networks WHERE id=? AND user_id=?',n,u)[0].secret)}, // INTERNAL (for a NetworkManager implementation); never exposed over HTTP
 getNetworkConfig(u,n){this.getNetwork(u,n);return dec(this.q('SELECT secret FROM networks WHERE id=? AND user_id=?',n,u)[0].secret)}, // server-side only (for provider adapters); never exposed over HTTP
 prune({logDays=30,auditDays=365}={}){const t=now();this.run("DELETE FROM targets WHERE status!='running' AND phone_id IN(SELECT id FROM phones WHERE deleted_at IS NOT NULL)");return{logs:this.run('DELETE FROM logs WHERE at<?',t-logDays*864e5).changes,audit:this.run('DELETE FROM audit WHERE at<?',t-auditDays*864e5).changes,sessions:this.run('DELETE FROM sessions WHERE exp<?',t).changes,loginAttempts:this.run('DELETE FROM login_attempts WHERE locked_until<?',t).changes}},
 // Reconciliation: the PROVIDER is the source of truth for device state. Corrects stored phone status after restarts or out-of-band changes
 // (device stopped or removed behind our back). Optional user scope. Never touches phones that are mid-provisioning or have a running target.
 async reconcile(u=null){const out={checked:0,corrected:0,missing:0};const rows=this.q("SELECT id,user_id,status,provider_device_id d FROM phones WHERE deleted_at IS NULL AND provider_device_id IS NOT NULL AND status IN('online','stopped','failed')"+(u?' AND user_id=?':'')+" AND NOT EXISTS(SELECT 1 FROM targets x WHERE x.phone_id=phones.id AND x.status='running')",...(u?[u]:[]));let i=0;
  const work=async()=>{while(i<rows.length){const r=rows[i++];out.checked++;try{const o=await this.p.observe(r.d);if(o.state==='starting')continue;const want=o.on?'online':o.state==='failed'?'failed':'stopped';if(r.status!==want){this.set(r.id,want,want==='failed'?o.detail:null);out.corrected++;this.audit(r.user_id,'phone.reconciled',`${r.id}: ${r.status} -> ${want}`)}}catch(err){if(r.status!=='failed'){this.set(r.id,'failed');out.missing++;this.audit(r.user_id,'phone.device_missing',`${r.id}: ${String(err.message).slice(0,120)}`)}}}};
  await Promise.all(Array.from({length:Math.min(8,rows.length)},work));return out},
 // After a Hub restart, phones caught mid-lifecycle (creating/starting/stopping) are resolved from what the provider REALLY reports; nothing is assumed.
 async recoverLifecycle(){const out={resumed:0,corrected:0};if(!this.asyncLife)return out;
  for(const r of this.q("SELECT id,user_id,status,provider_device_id d FROM phones WHERE deleted_at IS NULL AND status IN('provisioning','starting','stopping')")){
   if(r.status==='provisioning'){if(!r.d){this.set(r.id,'failed','Creating the virtual device was interrupted by a restart; delete this phone and create it again');this.audit(r.user_id,'phone.recovered',`${r.id}: provisioning interrupted`);out.corrected++}continue}
   let o;try{o=await this.p.observe(r.d)}catch(err){this.set(r.id,'failed','Device not found after restart: '+String(err.message).slice(0,200));out.corrected++;continue}
   if(r.status==='starting'){if(o.on){this.set(r.id,'online');out.corrected++}else if(o.state==='starting'){this.job(()=>this.startJob(r.user_id,r.id));out.resumed++}else{this.set(r.id,'failed',o.detail||'Starting was interrupted by a restart');out.corrected++}}
   else if(!o.on&&o.state!=='starting'){this.set(r.id,'stopped');out.corrected++}else{this.job(()=>this.stopJob(r.user_id,r.id));out.resumed++}}
  return out},
 // Provider devices that no phone references (e.g. creation interrupted by a crash). Reported always; destroyed only when HUB_PURGE_ORPHAN_DEVICES=1, never while provisioning is in flight, never younger than 10 minutes.
 async orphanDevices({purge=process.env.HUB_PURGE_ORPHAN_DEVICES==='1'}={}){const out={found:[],purged:0};if(!this.p.provider.listDevices||this.bg.size)return out;const known=new Set(this.q('SELECT provider_device_id d FROM phones WHERE provider_device_id IS NOT NULL').map(r=>r.d));
  for(const d of await this.p.provider.listDevices()){if(known.has(d.id)||Date.now()-d.created<6e5)continue;out.found.push(d.id);this.audit(null,'phone.orphan_device_found',d.id);if(purge){try{await this.p.destroy(d.id);out.purged++}catch{}}}return out},
 // Retry provider cleanup for soft-deleted phones whose device could not be destroyed (device reference was kept for exactly this).
 async purgeDeletedDevices(){let n=0;for(const r of this.q('SELECT id,provider_device_id d FROM phones WHERE deleted_at IS NOT NULL AND provider_device_id IS NOT NULL')){try{await this.p.destroy(r.d);let gone=false;try{await this.p.observe(r.d)}catch{gone=true}if(gone){this.run('UPDATE phones SET provider_device_id=NULL WHERE id=?',r.id);n++}}catch{}}return n},
 getNetwork(u,n){const r=this.q('SELECT id,name,provider,status,phone_id,last_checked FROM networks WHERE id=? AND user_id=?',n,u)[0];if(!r)throw new Error('Not found');return{...r,simulated:r.provider==='mock',configured:true}},
 listNetworks(u){return this.q('SELECT id FROM networks WHERE user_id=?',u).map(r=>this.getNetwork(u,r.id))},
 async checkNetwork(u,n){const network=this.getNetwork(u,n),config=this.getNetworkConfig(u,n);let result={ok:false,detail:'No live network adapter'};try{result=network.provider==='mock'?{ok:true,detail:'Simulated only'}:await this.nm.check({networkId:n,config,phoneId:network.phone_id})}catch(e){result={ok:false,detail:String(e.message).slice(0,160)}}const status=result.ok?(network.provider==='mock'?'simulated':'connected'):'unavailable';this.run('UPDATE networks SET status=?,last_checked=? WHERE id=? AND user_id=?',status,now(),n,u);this.audit(u,'network.check',`${n}: ${status}`);return{...this.getNetwork(u,n),detail:result.detail||null}},
 async assignNetwork(u,n,pid){const network=this.getNetwork(u,n),config=this.getNetworkConfig(u,n);if(pid)this.raw(u,pid);if(network.provider==='controller'){const result=await this.nm.assign({networkId:n,config,phoneId:pid||null});if(!result.ok)throw new Error(result.detail||'Network controller assignment failed');}else if(network.provider!=='mock')throw new Error('Unsupported network provider');this.run('UPDATE networks SET phone_id=?,status=?,last_checked=? WHERE id=? AND user_id=?',pid||null,network.provider==='mock'?'simulated':'unchecked',now(),n,u);this.audit(u,'network.assign',n);return this.getNetwork(u,n)},
 // ---- OAuth/OIDC account linking. Providers must be explicitly configured by the server operator.
 oauthProviders(){try{const v=JSON.parse(process.env.OAUTH_PROVIDERS||'{}');return v&&typeof v==='object'?v:{}}catch{return{}}},
 accountPublic(u,a){const r=this.getAccount(u,a),x=this.q('SELECT oauth_expires,oauth_email,oauth_issuer,oauth_subject FROM accounts WHERE id=? AND user_id=?',a,u)[0],expired=r.status==='connected'&&(!x.oauth_expires||x.oauth_expires<=Date.now());if(expired)this.run("UPDATE accounts SET status='expired' WHERE id=? AND user_id=?",a,u);return{...r,status:expired?'expired':r.status,authorized:r.status==='connected'&&!expired&&!!x.oauth_expires,expiresAt:x.oauth_expires||null,email:x.oauth_email||null,issuer:x.oauth_issuer||null,subject:x.oauth_subject?`…${String(x.oauth_subject).slice(-6)}`:null,note:r.status==='connected'?'OAuth authorization stored securely':'Authorization required'}},
 beginAccountOAuth(u,a){const r=this.getAccount(u,a),cfg=this.oauthProviders()[r.provider];if(!cfg||!cfg.authorizationUrl||!cfg.tokenUrl||!cfg.clientId||!cfg.redirectUri)throw new Error(`OAuth provider "${r.provider}" is not configured by the server operator`);if(!isHttps(cfg.authorizationUrl)||!isHttps(cfg.tokenUrl)||cfg.userInfoUrl&&!isHttps(cfg.userInfoUrl))throw new Error('OAuth endpoints must use HTTPS');const state=crypto.randomBytes(32).toString('base64url'),verifier=crypto.randomBytes(48).toString('base64url'),challenge=crypto.createHash('sha256').update(verifier).digest('base64url');this.run('UPDATE accounts SET oauth_state=?,oauth_verifier=?,oauth_started=?,status=\'authorizing\' WHERE id=? AND user_id=?',crypto.createHash('sha256').update(state).digest('hex'),enc({verifier}),Date.now(),a,u);const url=new URL(cfg.authorizationUrl);url.searchParams.set('response_type','code');url.searchParams.set('client_id',cfg.clientId);url.searchParams.set('redirect_uri',cfg.redirectUri);url.searchParams.set('scope',(cfg.scopes||['openid','email','profile']).join(' '));url.searchParams.set('state',state);url.searchParams.set('code_challenge',challenge);url.searchParams.set('code_challenge_method','S256');this.audit(u,'account.oauth.begin',a);return{authorizationUrl:url.toString(),expiresIn:600}},
 async completeAccountOAuth({code,state}){if(typeof code!=='string'||code.length>4096||typeof state!=='string'||state.length>256)throw new Error('Invalid OAuth callback');const sh=crypto.createHash('sha256').update(state).digest('hex'),r=this.q('SELECT * FROM accounts WHERE oauth_state=? AND oauth_started>?',sh,Date.now()-600000)[0];if(!r)throw new Error('OAuth state is invalid or expired');const cfg=this.oauthProviders()[r.provider];if(!cfg)throw new Error('OAuth provider configuration is missing');const clear=dec(r.oauth_verifier);this.run('UPDATE accounts SET oauth_state=NULL,oauth_verifier=NULL,oauth_started=NULL WHERE id=?',r.id);const body=new URLSearchParams({grant_type:'authorization_code',code,client_id:cfg.clientId,redirect_uri:cfg.redirectUri,code_verifier:clear.verifier});if(cfg.clientSecret)body.set('client_secret',cfg.clientSecret);const response=await fetch(cfg.tokenUrl,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded','accept':'application/json'},body,signal:AbortSignal.timeout(15000)});if(!response.ok)throw new Error(`OAuth token exchange failed (${response.status})`);const token=await response.json();if(typeof token.access_token!=='string'||!Number.isFinite(Number(token.expires_in)))throw new Error('OAuth provider returned an invalid token response');let profile={};if(cfg.userInfoUrl){const p=await fetch(cfg.userInfoUrl,{headers:{authorization:`Bearer ${token.access_token}`,accept:'application/json'},signal:AbortSignal.timeout(10000)});if(!p.ok)throw new Error('OAuth profile verification failed');profile=await p.json()}const expires=Date.now()+Math.max(0,Number(token.expires_in))*1000;this.run('UPDATE accounts SET status=?,last_verified=?,oauth_expires=?,oauth_access=?,oauth_refresh=?,oauth_subject=?,oauth_email=?,oauth_issuer=? WHERE id=?', 'connected',Date.now(),expires,enc({accessToken:token.access_token}),token.refresh_token?enc({refreshToken:token.refresh_token}):null,typeof profile.sub==='string'?profile.sub:null,typeof profile.email==='string'?profile.email.slice(0,254):null,cfg.issuer||new URL(cfg.authorizationUrl).origin,r.id);this.audit(r.user_id,'account.oauth.complete',r.id);return this.accountPublic(r.user_id,r.id)},
 deleteAccount(u,a){this.getAccount(u,a);this.run('DELETE FROM accounts WHERE id=? AND user_id=?',a,u);this.audit(u,'account.delete',a);return{ok:true}},
 // ---- accounts: references only. No passwords/tokens accepted; verification needs the provider's own OAuth flow.
 createAccount(u,b){if(!b.label||!b.provider)throw new Error('provider and label required');if(Object.keys(b).some(k=>/pass|token|secret|key|cookie|2fa|otp/i.test(k)))throw new Error('Credentials are never accepted here. Connect through the provider’s authorization flow.');
  const a=id();this.run("INSERT INTO accounts(id,user_id,provider,label,status,last_verified) VALUES(?,?,?,?,'needs_attention',NULL)",a,u,b.provider,String(b.label).slice(0,80));this.audit(u,'account.create',a);return this.getAccount(u,a)},
 getAccount(u,a){const r=this.q('SELECT * FROM accounts WHERE id=? AND user_id=?',a,u)[0];if(!r)throw new Error('Not found');return{...r,oauth_state:undefined,oauth_verifier:undefined,oauth_access:undefined,oauth_refresh:undefined,phones:this.q('SELECT phone_id FROM account_phones WHERE account_id=?',a).map(x=>x.phone_id),note:r.status==='connected'?'OAuth authorization stored securely':'Authorization required'}},
 listAccounts(u){return this.q('SELECT id FROM accounts WHERE user_id=?',u).map(r=>this.getAccount(u,r.id))},
 linkAccount(u,a,p){this.getAccount(u,a);this.raw(u,p);this.run('INSERT INTO account_phones VALUES(?,?) ON CONFLICT DO NOTHING',a,p)},
 // ---- applications: success only when the provider's installed list confirms it
 async appOp(u,pid,op,app,expectedSha256=null){const r=this.raw(u,pid);const d=r.provider_device_id;if(op==='list')return this.p.apps(d);const isUrl=op==='install'&&typeof app==='string'&&/^https:\//i.test(app);if(!isUrl&&!/^[\w.-]{1,60}$/.test(app))throw new Error('Invalid app name');
  if(isUrl){if(this.p.name!=='redroid'||typeof this.p.provider.installApplication!=='function')throw new Error('URL APK installation is supported only by the configured Redroid provider');const before=await this.p.apps(d);await this.p.provider.installApplication(d,app,expectedSha256);const after=await this.p.apps(d);const added=after.filter(x=>!before.includes(x));if(!added.length)throw new Error('APK install was not verified: no new package appeared in the installed-app list');this.log(u,pid,null,'provider',`APK install verified: ${added.join(', ')}`);this.audit(u,'phone.apk_install',`${pid}: ${added.join(', ')}`);return{ok:true,installedPackages:added,simulated:false}}
  const a=app.toLowerCase();if(op=='install')await this.p.install(d,app);else if(op=='uninstall')await this.p.uninstall(d,app);else if(op=='launch'){const l=await this.p.apps(d);if(!l.includes(a))throw new Error('App is not installed');await this.p.execute(d,{type:'open_app',app});if(!appIs((await this.p.observe(d)).foreground,a))throw new Error('Verification failed: app did not open');return{launched:true,simulated:this.p.simulated}}else throw new Error('Unknown op');
  const l=await this.p.apps(d);if((op=='install')!==l.includes(a))throw new Error(`Verification failed: ${op} not confirmed by provider`);this.log(u,pid,null,'provider',`${op} ${app} verified`);return{ok:true,simulated:this.p.simulated}},
 logs(u,{phoneId,taskId,kind,limit=200}={}){return this.q('SELECT phone_id,task_id,kind,line,at FROM logs WHERE user_id=?'+(phoneId?' AND phone_id=?':'')+(taskId?' AND task_id=?':'')+(kind?' AND kind=?':'')+' ORDER BY id DESC LIMIT ?',...[u,...[phoneId,taskId,kind].filter(Boolean),Math.min(limit,500)])},
 // Bulk ops: the caller passes an EXPLICIT id list (never 'all'); every id is ownership-checked individually and reported individually.
 async bulk(u,op,ids){if(!['start','stop','restart','reset','delete'].includes(op))throw new Error('Unknown bulk operation');if(!Array.isArray(ids)||!ids.length||ids.length>1000||new Set(ids).size!=ids.length||ids.some(x=>typeof x!='string'))throw new Error('Explicit phone ids required (1-1000, unique)');
  const res={ok:0,failed:[]};let i=0;const work=async()=>{while(i<ids.length){const id=ids[i++];try{if(op=='delete')await this.deletePhone(u,id);else await this.power(u,id,op);res.ok++}catch(e){res.failed.push({id,error:e.message})}}};await Promise.all(Array.from({length:Math.min(8,ids.length)},work));this.audit(u,'bulk.'+op,`${ids.length} phones, ${res.ok} ok`);return res},
 auditLog(u,limit=100){return this.q('SELECT action,detail,at FROM audit WHERE user_id=? ORDER BY id DESC LIMIT ?',u,Math.min(limit,500))},
 config(){return{maxDevices:this.maxDevices,maxConcurrentTasks:this.max,idleTimeoutMs:this.idleMs,ai:!!this.ai.configured,provider:{name:this.p.name,label:this.p.label,simulated:this.p.simulated,capabilities:this.p.capabilities()}}},
 listTasks(u,limit=100){return this.q('SELECT id,instruction,status,created,finished FROM tasks WHERE user_id=? ORDER BY created DESC,id DESC LIMIT ?',u,Math.min(limit,200)).map(t=>({...t,summary:this.summary(u,t.id)}))},
 taskDetail(u,t){const k=this.q('SELECT * FROM tasks WHERE id=? AND user_id=?',t,u)[0];if(!k)throw new Error('Not found');const{plan,mode,...p}=JSON.parse(k.params);return{id:t,instruction:k.instruction,status:k.status,created:k.created,finished:k.finished,mode,steps:plan,params:p,summary:this.summary(u,t),targets:this.targets(u,t),logs:this.logs(u,{taskId:t})}}
});
export{Hub,redact,validateActions,fastPlan}; 

// ---- Owner-scoped phone groups. Membership is explicit and never expands to all devices implicitly.
Object.assign(Hub.prototype,{
 createDeviceGroup(u,{name,phoneIds=[]}={}){
  if(typeof name!=='string'||!name.trim()||name.trim().length>80)throw new Error('Group name must be 1-80 characters');
  if(!Array.isArray(phoneIds)||phoneIds.length>1000||new Set(phoneIds).size!==phoneIds.length||phoneIds.some(x=>typeof x!=='string'))throw new Error('Invalid phone id list (maximum 1000 unique ids)');
  for(const pid of phoneIds)this.raw(u,pid);
  const gid=id(),t=now();
  try{this.run('INSERT INTO device_groups(id,user_id,name,created,updated) VALUES(?,?,?,?,?)',gid,u,name.trim(),t,t)}catch(e){if(/unique|duplicate/i.test(e.message))throw new Error('A group with that name already exists');throw e}
  for(const pid of phoneIds)this.run('INSERT INTO device_group_phones(group_id,phone_id,added) VALUES(?,?,?)',gid,pid,t);
  this.audit(u,'device_group.create',`${gid}: ${phoneIds.length} phones`);return this.getDeviceGroup(u,gid)
 },
 getDeviceGroup(u,gid,{offset=0,limit=100}={}){const g=this.q('SELECT id,name,created,updated FROM device_groups WHERE id=? AND user_id=?',gid,u)[0];if(!g)throw new Error('Not found');if(!Number.isSafeInteger(offset)||offset<0||!Number.isSafeInteger(limit)||limit<1||limit>200)throw new Error('Invalid group page (offset >= 0, limit 1-200)');const phoneCount=Number(this.q('SELECT COUNT(*) AS n FROM device_group_phones m JOIN phones p ON p.id=m.phone_id WHERE m.group_id=? AND p.user_id=? AND p.deleted_at IS NULL',gid,u)[0]?.n||0);const phones=this.q('SELECT p.id,p.name,p.status,p.status_detail FROM device_group_phones m JOIN phones p ON p.id=m.phone_id WHERE m.group_id=? AND p.user_id=? AND p.deleted_at IS NULL ORDER BY p.created,p.id LIMIT ? OFFSET ?',gid,u,limit,offset);const nextOffset=offset+phones.length<phoneCount?offset+phones.length:null;return{...g,phoneCount,phones,offset,limit,nextOffset}},
 listDeviceGroups(u){return this.q('SELECT id FROM device_groups WHERE user_id=? ORDER BY name,id',u).map(x=>this.getDeviceGroup(u,x.id,{limit:50}))},
 updateDeviceGroup(u,gid,{name,phoneIds}={}){
  const old=this.getDeviceGroup(u,gid);if(name!==undefined){if(typeof name!=='string'||!name.trim()||name.trim().length>80)throw new Error('Group name must be 1-80 characters');try{this.run('UPDATE device_groups SET name=?,updated=? WHERE id=? AND user_id=?',name.trim(),now(),gid,u)}catch(e){if(/unique|duplicate/i.test(e.message))throw new Error('A group with that name already exists');throw e}}
  if(phoneIds!==undefined){if(!Array.isArray(phoneIds)||phoneIds.length>1000||new Set(phoneIds).size!==phoneIds.length||phoneIds.some(x=>typeof x!=='string'))throw new Error('Invalid phone id list (maximum 1000 unique ids)');for(const pid of phoneIds)this.raw(u,pid);this.db.exec('BEGIN');try{this.run('DELETE FROM device_group_phones WHERE group_id=?',gid);for(const pid of phoneIds)this.run('INSERT INTO device_group_phones(group_id,phone_id,added) VALUES(?,?,?)',gid,pid,now());this.run('UPDATE device_groups SET updated=? WHERE id=? AND user_id=?',now(),gid,u);this.db.exec('COMMIT')}catch(e){this.db.exec('ROLLBACK');throw e}}
  this.audit(u,'device_group.update',gid);return this.getDeviceGroup(u,gid)
 },
 deleteDeviceGroup(u,gid){this.getDeviceGroup(u,gid);this.run('DELETE FROM device_groups WHERE id=? AND user_id=?',gid,u);this.audit(u,'device_group.delete',gid);return{ok:true}},
 async runDeviceGroup(u,gid,op){this.getDeviceGroup(u,gid,{limit:1});if(!['start','stop','restart'].includes(op))throw new Error('Group operation must be start, stop, or restart');const ids=this.q('SELECT p.id FROM device_group_phones m JOIN phones p ON p.id=m.phone_id WHERE m.group_id=? AND p.user_id=? AND p.deleted_at IS NULL ORDER BY p.created,p.id',gid,u).map(x=>x.id);if(!ids.length)throw new Error('This group has no active phones');if(ids.length>1000)throw new Error('Group exceeds the 1,000-device bulk-operation safety limit');const result=await this.bulk(u,op,ids);this.audit(u,'device_group.run',`${gid}: ${op} ${result.ok}/${ids.length}`);return{groupId:gid,operation:op,total:ids.length,...result}}
});


// Owner-scoped operational snapshot. Activity timestamps are command/activity markers,
// not provider heartbeats; the API labels them accordingly.
Object.assign(Hub.prototype,{
 fleetMetrics(u){
  const phones=this.q("SELECT status,COUNT(*) AS n FROM phones WHERE user_id=? AND deleted_at IS NULL GROUP BY status",u);
  const byStatus=Object.fromEntries(phones.map(r=>[r.status,Number(r.n)]));
  const phoneCount=Object.values(byStatus).reduce((a,b)=>a+b,0);
  const tasks=this.q("SELECT status,COUNT(*) AS n FROM tasks WHERE user_id=? GROUP BY status",u);
  const taskCounts=Object.fromEntries(tasks.map(r=>[r.status,Number(r.n)]));
  const last=this.q('SELECT MAX(last_active) AS at FROM phones WHERE user_id=? AND deleted_at IS NULL',u)[0]?.at||null;
  const ownRunning=[...this.running.values()].filter(r=>r.u===u).length;
  const queued=Number(this.q("SELECT COUNT(*) AS n FROM targets t JOIN tasks k ON k.id=t.task_id WHERE k.user_id=? AND t.status='queued'",u)[0].n);
  return {generatedAt:now(),limits:{maxDevices:this.maxDevices,maxConcurrentTasks:this.max},phones:{total:phoneCount,byStatus,remainingDeviceSlots:Math.max(0,this.maxDevices-phoneCount),lastActivityAt:last,lastActivityAgeMs:last?Math.max(0,now()-last):null,activityTimestampMeaning:'last recorded device activity; not a live heartbeat'},tasks:{byStatus:taskCounts,queuedTargets:queued,runningInThisProcess:ownRunning},worker:{configuredConcurrency:this.max,globalRunningInThisProcess:this.running.size,availableProcessSlots:Math.max(0,this.max-this.running.size)},process:{uptimeSeconds:Math.floor(process.uptime()),rssBytes:process.memoryUsage().rss}};
 }
});
