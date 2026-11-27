# Browser walkthrough (needs: pip install playwright && playwright install chromium). usage: python3 core-flow.py http://localhost:PORT  (see scripts/browser-regression.sh)
import sys
BASE=sys.argv[1]
from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch();pg=b.new_page(viewport={'width':1100,'height':800},color_scheme='dark')
    pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:m.type=='error' and errs.append(m.text))
    pg.goto(BASE+'/');pg.fill('#em','ui@x.io');pg.fill('#pw','password-ui-test');pg.click('#rg');pg.wait_for_selector('.app')
    pg.click('#nav >> text=Phones');pg.wait_for_selector('text=No phones yet')
    for n in ['Alpha','Beta','Gamma']:
        pg.click('#np2' if n=='Alpha' else '#np');pg.fill('#nn',n);pg.click('#ok');pg.wait_for_timeout(500)
    pg.wait_for_selector('text=Gamma')
    pg.click('[data-o] >> nth=0');pg.click('[data-p=start]');pg.wait_for_selector('.badge:has-text("Running")')
    pg.click('#cs') if False else None
    pg.fill('#ci','open Chrome then wait 0');pg.press('#ci','Enter');pg.wait_for_selector('text=Done (not independently verified)',timeout=8000)
    pg.fill('#ci','plan my trip to Paris');pg.press('#ci','Enter');pg.wait_for_selector('.toast:has-text("EXTERNAL AI")')
    pg.screenshot(path='/tmp/chat.png')
    pg.click('[data-t=Apps]');pg.wait_for_selector('text=chrome');
    pg.click('#bk');pg.click('[data-s] >> nth=0');pg.click('[data-s] >> nth=1');pg.wait_for_selector('text=2 selected');pg.click('#b4');pg.wait_for_selector('text=Delete 2 phones?');pg.screenshot(path='/tmp/del.png');pg.click('#no')
    pg.click('#b5');pg.click('#nav >> text=Global AI');pg.fill('#gt','open Chrome');pg.fill('#gs','run on all phones, 2 concurrently');pg.click('#gi');pg.wait_for_selector('text=3 phones');
    pg.click('#gr');pg.click('#yes');pg.wait_for_timeout(1500);pg.wait_for_selector('text=Steps');pg.screenshot(path='/tmp/task.png')
    pg.set_viewport_size({'width':390,'height':800});pg.screenshot(path='/tmp/mobile.png')
    pg.set_viewport_size({'width':1100,'height':800});pg.click('#nav >> text=Networks');pg.fill('#nn','Net 1');pg.fill('#nc','{"host":"x"}');pg.click('#nb');pg.wait_for_selector('text=Net 1');pg.click('[data-d]');pg.select_option('#ap2',index=1);pg.click('#ok');pg.wait_for_selector('text=Assignment saved');pg.click('[data-n]');pg.wait_for_selector('text=Simulated check');pg.screenshot(path='/tmp/net.png')
    pg.click('#nav >> text=Accounts');pg.fill('#al','Main G');pg.click('#ac');pg.wait_for_selector('text=Main G');pg.click('[data-d]');pg.click('#ok');pg.wait_for_selector('text=Phone associated');pg.set_viewport_size({'width':390,'height':800})
    for v in ['Accounts','Networks','Logs','Tasks','Dashboard']:
        pg.click(f'.bn >> text={v}') ;pg.wait_for_timeout(300)
    b.close()
print('ERRORS:',errs)
