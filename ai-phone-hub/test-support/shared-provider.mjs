// TEST DOUBLE (not a real Android): a "remote provider" whose device state AND an execution log live in a shared SQLite file,
// so several OS processes can drive the same devices and a test can verify cross-process behaviour from an independent record.
import {DatabaseSync} from 'node:sqlite';import crypto from 'node:crypto';import {AndroidProvider} from '../provider.mjs';
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
export class SharedFileProvider extends AndroidProvider{
 name='sharedfile';simulated=true;persistent=true;label='SIMULATED — SHARED-FILE TEST PROVIDER';
 constructor(file=process.env.PROVIDER_STATE_FILE,delay=+process.env.PROVIDER_DELAY_MS||5){super();this.delay=delay;this.d=new DatabaseSync(file);this.d.exec('PRAGMA busy_timeout=10000;PRAGMA journal_mode=WAL;CREATE TABLE IF NOT EXISTS devices(id TEXT PRIMARY KEY,up INT,fg TEXT);CREATE TABLE IF NOT EXISTS apps(id TEXT,app TEXT,PRIMARY KEY(id,app));CREATE TABLE IF NOT EXISTS execlog(n INTEGER PRIMARY KEY,device TEXT,pid INT,ev TEXT,t INT)')}
 g(id){const r=this.d.prepare('SELECT * FROM devices WHERE id=?').get(id);if(!r)throw new Error('Android provider unavailable: device not found');return r}
 log(id,ev){this.d.prepare('INSERT INTO execlog(device,pid,ev,t) VALUES(?,?,?,?)').run(id,process.pid,ev,Date.now())}
 async createDevice(){const id='sf-'+crypto.randomUUID().slice(0,8);this.d.prepare('INSERT INTO devices VALUES(?,0,?)').run(id,'launcher');for(const a of ['chrome','settings'])this.d.prepare('INSERT INTO apps VALUES(?,?)').run(id,a);return{deviceId:id}}
 async startDevice(id){this.g(id);this.d.prepare('UPDATE devices SET up=1 WHERE id=?').run(id)}
 async stopDevice(id){this.g(id);this.d.prepare('UPDATE devices SET up=0 WHERE id=?').run(id)}
 async deleteDevice(id){this.d.prepare('DELETE FROM devices WHERE id=?').run(id);this.d.prepare('DELETE FROM apps WHERE id=?').run(id)}
 async getDeviceStatus(id){const r=this.g(id);return{state:r.up?'running':'stopped',foreground:r.fg}}
 async getScreenshot(id){const r=this.g(id);if(!r.up)throw new Error('Device is not running');return{description:`Simulated screen — foreground: ${r.fg}`}}
 async executeAction(id,a){const r=this.g(id);if(!r.up)throw new Error('Device is not running');this.log(id,'S');await sleep(this.delay);
  if(a.type=='open_app')this.d.prepare('UPDATE devices SET fg=? WHERE id=?').run(a.app.toLowerCase(),id);else if(a.type=='press_home')this.d.prepare("UPDATE devices SET fg='launcher' WHERE id=?").run(id);this.log(id,'E')}
 async listApplications(id){this.g(id);return this.d.prepare('SELECT app FROM apps WHERE id=?').all(id).map(x=>x.app)}
 async installApplication(id,app){this.g(id);this.d.prepare('INSERT OR IGNORE INTO apps VALUES(?,?)').run(id,app.toLowerCase())}
 async uninstallApplication(id,app){this.g(id);this.d.prepare('DELETE FROM apps WHERE id=? AND app=?').run(id,app.toLowerCase())}
 async resetDevice(id){this.g(id);this.d.prepare("UPDATE devices SET up=0,fg='launcher' WHERE id=?").run(id);this.d.prepare('DELETE FROM apps WHERE id=?').run(id);for(const a of ['chrome','settings'])this.d.prepare('INSERT INTO apps VALUES(?,?)').run(id,a)}
}
/** Replays the execution log in commit order: returns max global concurrency, max per-device concurrency, executions per device, distinct processes. */
export function analyzeLog(file){const d=new DatabaseSync(file);const rows=d.prepare('SELECT device,pid,ev FROM execlog ORDER BY n').all();let cur=0,maxG=0,maxD=0;const per=new Map(),runs=new Map(),pids=new Set();
 for(const r of rows){pids.add(r.pid);if(r.ev==='S'){cur++;per.set(r.device,(per.get(r.device)||0)+1);runs.set(r.device,(runs.get(r.device)||0)+1);maxG=Math.max(maxG,cur);maxD=Math.max(maxD,per.get(r.device))}else{cur--;per.set(r.device,per.get(r.device)-1)}}
 return{maxGlobal:maxG,maxPerDevice:maxD,runs,pids,events:rows.length}}
/** A killed process never logs the end of its in-flight executions. Close them at the moment of death so concurrency analysis stays truthful. */
export function closeDangling(file,pid){const d=new DatabaseSync(file);d.exec('PRAGMA busy_timeout=10000');const rows=d.prepare('SELECT device,SUM(ev=\'S\') s,SUM(ev=\'E\') e FROM execlog WHERE pid=? GROUP BY device').all(pid);for(const r of rows)for(let i=0;i<r.s-r.e;i++)d.prepare('INSERT INTO execlog(device,pid,ev,t) VALUES(?,?,?,?)').run(r.device,pid,'E',Date.now());return rows.reduce((n,r)=>n+(r.s-r.e),0)}
