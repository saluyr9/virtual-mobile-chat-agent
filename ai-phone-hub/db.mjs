import {DatabaseSync} from 'node:sqlite';
/** Database boundary: all(sql,...p)->rows, run(sql,...p)->{changes}, exec(sql), backup(to), integrityCheck(). Synchronous by design (see README). */
export class SqliteDatabase{
 dialect='sqlite';
 constructor(file=':memory:'){this.file=file;this.d=new DatabaseSync(file);this.d.exec('PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000;PRAGMA synchronous=NORMAL');if(file!==':memory:')this.d.exec('PRAGMA journal_mode=WAL')}
 all(sql,...p){const params=(p.length===1&&Array.isArray(p[0]))?p[0]:p;return this.d.prepare(sql).all(...params)}
 run(sql,...p){const params=(p.length===1&&Array.isArray(p[0]))?p[0]:p;const r=this.d.prepare(sql).run(...params);return{changes:Number(r.changes)}}
 exec(sql){return this.d.exec(sql)}
 backup(to){if(typeof to!='string'||!to||to.includes('\0'))throw new Error('Invalid backup path');this.d.prepare('VACUUM INTO ?').run(to);return to} // consistent online snapshot; target must not exist
 close(){try{this.d.exec('PRAGMA wal_checkpoint(TRUNCATE)')}catch{}this.d.close()}
 integrityCheck(){return this.d.prepare('PRAGMA integrity_check').all().map(r=>r.integrity_check).join(';')}
}
