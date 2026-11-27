# Browser walkthrough (needs: pip install playwright && playwright install chromium). usage: python3 settings-live-updates.py http://localhost:PORT  (see scripts/browser-regression.sh)
import sys
BASE=sys.argv[1]
from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch();pg=b.new_page(viewport={'width':1100,'height':800})
    pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:m.type=='error' and errs.append(m.text))
    pg.goto(BASE+'/');pg.fill('#em','s@x.io');pg.fill('#pw','password-s-test1');pg.click('#rg');pg.wait_for_selector('.app')
    assert 'SIMULATED — DEVELOPMENT PROVIDER' in pg.inner_text('#bnr') or pg.wait_for_function("document.querySelector('#bnr').textContent.includes('SIMULATED')"),'banner'
    pg.click('#nav >> text=Phones');pg.click('#np2');pg.fill('#nn','One');pg.click('#ok');pg.wait_for_selector('text=One')
    pg.click('[data-o]');pg.click('[data-p=start]');pg.wait_for_selector('.badge:has-text("Running")');pg.click('#bk')
    pg.select_option('#pn','st:online');pg.wait_for_selector('text=1 selected')
    # live SSE: task waits for approval; approve through a separate request; UI must update well before the 15s fallback poll
    pg.click('#nav >> text=Global AI');pg.fill('#gt','open Chrome');pg.fill('#gs','run on the selected phones, ask me to approve');pg.click('#gi');pg.wait_for_selector('text=Approval');pg.click('#gr');pg.click('#yes')
    pg.wait_for_selector('.badge:has-text("Waiting for approval")')
    pg.evaluate("fetch('/tasks/'+TK+'/approve',{method:'POST',headers:{authorization:'Bearer '+tok}})")
    pg.wait_for_selector('.badge:has-text("Completed")',timeout=5000)
    pg.click('#nav >> text=Settings');pg.wait_for_selector('text=Audit log');pg.wait_for_selector('text=Not supported by this provider');pg.screenshot(path='/tmp/settings.png')
    pg.fill('#op','password-s-test1');pg.fill('#np3','another-password-9');pg.click('#cp');pg.wait_for_selector('#li')
    pg.fill('#em','s@x.io');pg.fill('#pw','another-password-9');pg.click('#li');pg.wait_for_selector('.app')
    b.close()
print('ERRORS',errs)
