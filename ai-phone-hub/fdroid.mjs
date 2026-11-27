import { gunzipSync } from 'node:zlib';
const REPO='https://f-droid.org/repo/';
const MAX_INDEX=64*1024*1024;
const safePackage=v=>/^[a-zA-Z0-9_.]{3,180}$/.test(v||'');
export function parseFdroidIndex(buffer){
  let raw=Buffer.from(buffer); if(raw.length>MAX_INDEX)throw new Error('F-Droid index too large');
  if(raw[0]===0x1f&&raw[1]===0x8b)raw=gunzipSync(raw,{maxOutputLength:MAX_INDEX});
  const data=JSON.parse(raw.toString('utf8')); const packages=data.packages||{}; const out=[];
  for(const [pkg,versions] of Object.entries(packages)){
    if(!safePackage(pkg)||!Array.isArray(versions)||!versions.length)continue;
    const v=versions.slice().sort((a,b)=>(Number(b.versionCode)||0)-(Number(a.versionCode)||0))[0];
    if(!v||typeof v.apkName!=='string'||!/^[-\w.+]+\.apk$/i.test(v.apkName)||! /^[a-fA-F0-9]{64}$/.test(String(v.hash||'')))continue;
    out.push({packageName:pkg,name:String(v.name||pkg).slice(0,180),summary:String(v.summary||v.description||'').replace(/<[^>]*>/g,' ').slice(0,500),version:String(v.version||''),versionCode:Number(v.versionCode)||0,apkUrl:REPO+v.apkName,sha256:String(v.hash||''),size:Number(v.size)||0});
  }
  return out;
}
let cache=null,cacheAt=0;
export async function searchFdroidApps(query,{fetchImpl=fetch}={}){
  const q=String(query||'').trim().toLowerCase();if(q.length<2||q.length>120)throw new Error('Search query must be 2–120 characters');
  if(!cache||Date.now()-cacheAt>6*60*60*1000){const r=await fetchImpl(REPO+'index-v1.json.gz',{signal:AbortSignal.timeout(30000)});if(!r.ok)throw new Error(`F-Droid index fetch failed (${r.status})`);const b=Buffer.from(await r.arrayBuffer());cache=parseFdroidIndex(b);cacheAt=Date.now()}
  const terms=q.split(/\s+/);return cache.filter(x=>terms.every(t=>(x.name+' '+x.packageName+' '+x.summary).toLowerCase().includes(t))).slice(0,25);
}
