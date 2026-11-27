import {parentPort,workerData} from 'node:worker_threads';
const flag=new Int32Array(workerData.sab);let client;
parentPort.on('message',async m=>{let out;
 try{if(m.op==='connect'){let mod;try{mod=await import(workerData.pgModule)}catch(e){throw new Error(`Cannot load PostgreSQL driver "${workerData.pgModule}" (run: npm i pg): ${e.message}`)}
   const pg=mod.default||mod;pg.types&&pg.types.setTypeParser(20,v=>Number(v)); // BIGINT arrives as string by default; our counts/timestamps are < 2^53
   client=new pg.Client({connectionString:workerData.url});await client.connect();out={result:true}}
  else if(m.op==='query'){const r=await client.query(m.sql,m.params);out={result:{rows:r.rows,rowCount:r.rowCount}}}
  else{await client.query(m.sql);out={result:true}}}
 catch(e){out={error:{message:e.message,code:e.code}}}
 m.port.postMessage(out);Atomics.store(flag,0,1);Atomics.notify(flag,0)});
