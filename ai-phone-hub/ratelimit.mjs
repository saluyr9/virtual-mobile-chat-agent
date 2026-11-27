/** Fixed-window limiter with bounded memory: stale windows are dropped as soon as a new window begins. hit(key) -> {limited,remaining,resetMs}. */
export class RateLimiter{
 constructor({limit=300,windowMs=60000,clock=Date.now,maxKeys=10000}={}){this.limit=limit;this.win=windowMs;this.clock=clock;this.maxKeys=maxKeys;this.m=new Map();this.cur=-1}
 get size(){return this.m.size}
 hit(key){const t=this.clock(),w=Math.floor(t/this.win);if(w!==this.cur){for(const[k,r]of this.m)if(r.w<w)this.m.delete(k);this.cur=w}
  let r=this.m.get(key);if(!r||r.w!==w){r={w,n:0};this.m.set(key,r);if(this.m.size>this.maxKeys){for(const k of this.m.keys()){if(this.m.size<=this.maxKeys)break;this.m.delete(k)}}}
  r.n++;return{limited:r.n>this.limit,remaining:Math.max(0,this.limit-r.n),resetMs:(w+1)*this.win-t}}
}
