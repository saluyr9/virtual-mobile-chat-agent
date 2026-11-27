// A standalone scheduler WORKER process (used by multiproc.test.mjs). Shares the Hub database file with other workers.
import {Hub} from '../ext.mjs';import {AndroidProviderFactory} from '../provider.mjs';import {SharedFileProvider} from './shared-provider.mjs';
AndroidProviderFactory.register('sharedfile',()=>new SharedFileProvider());
const h=new Hub({file:process.env.DB_FILE,provider:'sharedfile',workerId:process.env.WORKER_ID,maxConcurrent:+process.env.MAX_CONCURRENT||8,leaseMs:+process.env.LEASE_MS||2000});
h.startWorker({tickMs:+process.env.TICK_MS||5});console.log('ready');setInterval(()=>{},1e6);
process.on('SIGTERM',()=>{h.close();process.exit(0)});
