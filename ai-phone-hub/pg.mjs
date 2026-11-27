import {Worker,MessageChannel,receiveMessageOnPort} from 'node:worker_threads';
/** Translate the app's SQL (portable subset, '?' placeholders) to PostgreSQL ($n placeholders). Quoted strings are left alone. */
export function toPostgres(sql){let n=0,out='',q=false;for(const ch of sql){if(ch==="'")q=!q;out+=(!q&&ch==='?')?'$'+(++n):ch}return out}
/** PostgreSQL adapter exposing the same SYNCHRONOUS interface as SqliteDatabase, via a worker thread that owns one `pg` Client
 *  (Atomics.wait blocks the caller only for each query's round-trip). STATUS: EXPERIMENTAL. Exercised only against a fake `pg`
 *  module in the test suite, never against a real PostgreSQL server. Blocking the event loop per query limits throughput;
 *  the long-term fix is an async Hub (see README "DATABASE STATUS"). Requires `npm i pg` (not bundled). */
export class PgDatabase{
 dialect='postgres';
 constructor(url,{pgModule='pg',timeoutMs=30000}={}){this.t=timeoutMs;this.flag=new Int32Array(new SharedArrayBuffer(4));this.w=new Worker(new URL('./pg-worker.mjs',import.meta.url),{workerData:{url,pgModule,sab:this.flag.buffer}});this.w.unref();this.#call({op:'connect'})}
 #call(msg){const{port1,port2}=new MessageChannel();Atomics.store(this.flag,0,0);this.w.postMessage({...msg,port:port2},[port2]);
  if(Atomics.wait(this.flag,0,0,this.t)==='timed-out'){port1.close();throw new Error('Database timeout')}
  const r=receiveMessageOnPort(port1);port1.close();if(!r)throw new Error('Database worker returned nothing');
  if(r.message.error)throw Object.assign(new Error(r.message.error.message),{code:r.message.error.code});return r.message.result}
 all(sql,...p){return this.#call({op:'query',sql:toPostgres(sql),params:p}).rows}
 run(sql,...p){return{changes:this.#call({op:'query',sql:toPostgres(sql),params:p}).rowCount}}
 exec(sql){this.#call({op:'simple',sql})}
 close(){this.w.terminate()}
 backup(){throw new Error('Use pg_dump / managed PostgreSQL backups')}
 integrityCheck(){return this.all('SELECT 1 AS ok').length?'ok':'failed'}
}
