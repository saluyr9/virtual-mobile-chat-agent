# Optional browser scale test (needs: pip install playwright && playwright install chromium).
# Start the server first:  PORT=3226 DB_FILE=/tmp/perf.db MAX_DEVICES=1000 MAX_CONCURRENT_TASKS=10 RATE_LIMIT_PER_MIN=100000 node server.mjs
import json,time,urllib.request
from playwright.sync_api import sync_playwright
B='http://localhost:3226'
def api(p,m='GET',b=None,t=None):
    r=urllib.request.Request(B+p,method=m,data=json.dumps(b).encode() if b is not None else None,headers={'content-type':'application/json',**({'authorization':'Bearer '+t} if t else {})})
    return json.loads(urllib.request.urlopen(r).read())
api('/register','POST',{'email':'perf@x.io','password':'password-perf-1'});tok=api('/login','POST',{'email':'perf@x.io','password':'password-perf-1'})['token']
t0=time.time()
for i in range(1000):api('/phones','POST',{'name':f'Phone {i+1:03d}'},tok)
print('created 1000 phones via API in %.1fs'%(time.time()-t0))
with sync_playwright() as p:
    b=p.chromium.launch();pg=b.new_page(viewport={'width':1200,'height':800});errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:m.type=='error' and errs.append(m.text))
    pg.goto(B+'/');pg.evaluate(f"sessionStorage.setItem('t','{tok}')");pg.reload();pg.wait_for_selector('.app')
    t=time.time();pg.click('#nav >> text=Phones');pg.wait_for_selector('[data-o]');print('phones page (25/page) ready in %.0f ms'%((time.time()-t)*1000))
    pg.select_option('#pz','100');pg.locator('[data-o]').nth(99).wait_for();print('rows in DOM at 100/page:',pg.locator('[data-o]').count())
    t=time.time();pg.select_option('#pn','all');pg.wait_for_selector('text=1000 selected');print('select ALL 1000 matching: %.0f ms'%((time.time()-t)*1000))
    t=time.time();pg.click('#b1');pg.wait_for_selector('.toast:has-text("1000 of 1000")',timeout=60000);print('bulk START 1000 phones (one request): %.1f s'%(time.time()-t))
    online=sum(len(api('/phones?limit=200&offset=%d&status=online'%o,t=tok)) for o in range(0,1000,200));print('online after bulk (API):',online)
    pg.select_option('#pf','online');pg.select_option('#pn','all');pg.wait_for_selector('text=1000 selected')
    pg.click('#nav >> text=Global AI');pg.fill('#gt','open Chrome then wait 0');pg.fill('#gs','run on the selected phones, 10 concurrently');pg.click('#gi');pg.wait_for_selector('text=1000 phones')
    pg.evaluate("window.__g=[];let l=performance.now();setInterval(()=>{const n=performance.now();window.__g.push(n-l);l=n},50)")
    t=time.time();pg.click('#gr');pg.click('#yes');pg.wait_for_selector('.badge:has-text("Completed")',timeout=200000)
    g=pg.evaluate("window.__g");print('N-phone task (10 concurrent) finished in %.1f s; rows rendered: %d'%(time.time()-t,pg.locator('#tt .row').count()-1))
    print('main-thread: samples=%d  max gap=%.0f ms  gaps>200ms=%d'%(len(g),max(g),sum(1 for x in g if x>250)))
    pg.screenshot(path='/tmp/perf.png');b.close()
print('ERRORS',errs)
