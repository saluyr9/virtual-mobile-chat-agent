# Browser walkthrough (needs: pip install playwright && playwright install chromium). usage: python3 keyboard-names.py http://localhost:PORT  (see scripts/browser-regression.sh)
import sys
BASE=sys.argv[1]
from playwright.sync_api import sync_playwright
JS="""()=>[...document.querySelectorAll('button,input,select,textarea,[role=link],[role=tab]')].filter(e=>e.offsetParent!==null).filter(e=>{const n=(e.getAttribute('aria-label')||'')+(e.labels&&e.labels.length?'x':'')+(e.textContent||'').trim()+(e.title||'');return !n}).map(e=>e.outerHTML.slice(0,80))"""
errs=[];bad={}
with sync_playwright() as p:
    b=p.chromium.launch();pg=b.new_page(viewport={'width':1100,'height':800})
    pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto(BASE+'/');pg.fill('#em','k@x.io');pg.fill('#pw','password-kb-test');pg.click('#rg');pg.wait_for_selector('.app')
    # keyboard: focus Phones nav link, activate with Enter
    pg.focus('#nav [data-v=phones]');pg.keyboard.press('Enter');pg.wait_for_selector('text=No phones yet')
    assert pg.get_attribute('#nav [data-v=phones]','aria-current')=='page','aria-current'
    pg.focus('#np2');pg.keyboard.press('Enter');pg.wait_for_selector('.dlg')
    assert pg.evaluate("document.querySelector('.dlg').contains(document.activeElement)"),'focus not in dialog'
    for _ in range(12):pg.keyboard.press('Tab')
    assert pg.evaluate("document.querySelector('.dlg').contains(document.activeElement)"),'focus escaped dialog'
    pg.keyboard.press('Escape');assert pg.locator('.dlg').count()==0,'escape';assert pg.evaluate("document.activeElement.id")=='np2','focus not restored'
    pg.fill('#nn','Kb') if False else None
    pg.click('#np2');pg.fill('#nn','Kb');pg.keyboard.press('Tab');pg.click('#ok');pg.wait_for_selector('text=Kb')
    pg.click('[data-o]');pg.focus('[data-t=Apps]');pg.keyboard.press('Enter');pg.wait_for_selector('#ai')
    assert pg.get_attribute('[data-t=Apps]','aria-selected')=='true','aria-selected'
    for tab in ['Overview','Chat','Logs','Settings']:
        pg.click(f'[data-t={tab}]');pg.wait_for_timeout(250);bad[tab]=pg.evaluate(JS)
    pg.click('#bk')
    for v in ['dash','global','phones','tasks','accounts','networks','logs','settings']:
        pg.click(f'#nav [data-v={v}]');pg.wait_for_timeout(300);bad[v]=pg.evaluate(JS)
    pg.click('#nav [data-v=phones]');pg.click('#np');pg.wait_for_selector('.dlg');bad['dialog']=pg.evaluate(JS)
    b.close()
print('UNNAMED CONTROLS:',{k:v for k,v in bad.items() if v});print('ERRORS',errs)
