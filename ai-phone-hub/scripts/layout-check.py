# Layout regression check: no row overflow/clipped buttons/sideways page scroll at 390-1280px on every list screen.
# usage: python3 scripts/layout-check.py http://localhost:PORT   (needs: pip install playwright && playwright install chromium)
import sys
from playwright.sync_api import sync_playwright
JS="()=>{const bad=[];document.querySelectorAll('.row').forEach(r=>{if(r.scrollWidth>r.clientWidth+1)bad.push('row overflow '+r.scrollWidth+'>'+r.clientWidth);r.querySelectorAll('button').forEach(b=>{const a=b.getBoundingClientRect(),c=r.getBoundingClientRect();if(b.offsetParent&&(a.right>c.right+1||a.left<c.left-1))bad.push('button clipped: '+b.textContent.trim())})});if(document.documentElement.scrollWidth>document.documentElement.clientWidth+1)bad.push('page scrolls sideways');const ct=document.querySelector('.content');if(ct&&ct.scrollWidth>ct.clientWidth+1)bad.push('content area scrolls sideways ('+ct.scrollWidth+'>'+ct.clientWidth+')');return bad.slice(0,4)}"
res={}
with sync_playwright() as p:
    b=p.chromium.launch();pg=b.new_page(viewport={'width':1280,'height':800})
    pg.goto(sys.argv[-1]+'/');pg.fill('#em','l@x.io');pg.fill('#pw','password-layout-1');pg.click('#rg');pg.wait_for_selector('.app')
    pg.click('#nav >> text=Phones');pg.click('#np2');pg.fill('#nn','A very long phone name that should wrap instead of being clipped or overflowing');pg.click('#ok');pg.wait_for_selector('[data-o]')
    pg.click('[data-o]');pg.click('[data-p=start]');pg.wait_for_selector('.badge:has-text("Running")');pg.click('#bk')
    pg.click('[data-s]');pg.click('#nav >> text=Global AI');pg.fill('#gt','open Chrome');pg.fill('#gs','run on the selected phones');pg.click('#gi');pg.click('#gr');pg.click('#yes');pg.wait_for_selector('text=Steps');
    pg.click('#nav >> text=Networks');pg.fill('#nn','Net');pg.click('#nb');pg.wait_for_selector('text=Net');pg.click('#nav >> text=Accounts');pg.fill('#al','Acct');pg.click('#ac');pg.wait_for_selector('text=Acct')
    for w in [390,600,801,820,900,1000,1001,1280]:
        pg.set_viewport_size({'width':w,'height':800})
        for v in ['phones','tasks','networks','accounts','logs']:
            nav=pg.locator(f'.bn [data-v={v}]') if w<=800 else pg.locator(f'#nav [data-v={v}]')
            nav.click();pg.wait_for_timeout(250);bad=pg.evaluate(JS)
            if bad:res[f'{w}px/{v}']=bad
    pg.set_viewport_size({'width':820,'height':800});pg.click('#nav [data-v=phones]');pg.wait_for_timeout(300);pg.screenshot(path='/tmp/phones820.png');b.close()
print('LAYOUT PROBLEMS:',res or 'none')
