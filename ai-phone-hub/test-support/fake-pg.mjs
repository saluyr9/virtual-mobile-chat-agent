// TEST DOUBLE for the `pg` package, backed by SQLite. It mimics pg's default of returning BIGINT as strings (unless an int8 type
// parser is registered) so the adapter's coercion is exercised. It does NOT emulate PostgreSQL semantics. Used only by tests.
import {DatabaseSync} from 'node:sqlite';
let int8=null;export const types={setTypeParser(oid,fn){if(oid===20)int8=fn}};
const ddl=s=>s.replace(/BIGSERIAL PRIMARY KEY/gi,'INTEGER PRIMARY KEY').replace(/\bBIGINT\b/gi,'INT').replace(/ADD COLUMN IF NOT EXISTS/gi,'ADD COLUMN');
export class Client{constructor({connectionString}){this.file=connectionString.replace(/^fake:/,'')}
 async connect(){this.d=new DatabaseSync(this.file);this.d.exec('PRAGMA foreign_keys=ON;PRAGMA busy_timeout=5000')}
 async query(sql,params){if(params===undefined){this.d.exec(ddl(sql));return{rows:[],rowCount:0}}
  if(/\$\d+/.test(sql)&&!/\?/.test(sql)===false)throw new Error('fake-pg: unexpected "?" in translated SQL');
  const st=this.d.prepare(sql.replace(/\$\d+/g,'?'));
  if(/^\s*select/i.test(sql)){const rows=st.all(...params).map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,typeof v==='number'?(int8?int8(String(v)):String(v)):v])));return{rows,rowCount:rows.length}}
  return{rows:[],rowCount:Number(st.run(...params).changes)}}}
export default{Client,types};
