# Browser walkthrough (needs: pip install playwright && playwright install chromium). usage: python3 screenshot-reset-approval.py http://localhost:PORT  (see scripts/browser-regression.sh)
import sys
BASE=sys.argv[1]
from playwright.sync_api import sync_playwright
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch();pg=b.new_page(viewport={'width':820,'height':800})
    pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:m.type=='error' and errs.append(m.text))
    pg.goto(BASE+'/');pg.fill('#em','z@x.io');pg.fill('#pw','password-zz-test');pg.click('#rg');pg.wait_for_selector('.app')
    pg.click('#nav >> text=Phones');pg.click('#np2');pg.fill('#nn','Alpha');pg.click('#ok');pg.wait_for_selector('text=Alpha')
    pg.click('[data-o]');pg.click('[data-p=start]');pg.wait_for_selector('.badge:has-text("Running")')
    pg.click('#sc');pg.wait_for_selector('#dv >> text=Simulated screen');pg.screenshot(path='/tmp/panel.png')
    pg.click('[data-t=Settings]');pg.click('#rs2');pg.click('#yes');pg.wait_for_selector('.badge:has-text("Stopped")')
    pg.click('[data-p=start]');pg.wait_for_selector('.badge:has-text("Running")');pg.click('#bk');pg.click('[data-s]')
    pg.click('#nav >> text=Global AI');pg.fill('#gt','open Chrome');pg.fill('#gs','run on the selected phones, cooldown 5 seconds, ask me to approve');pg.click('#gi');pg.wait_for_selector('text=Cooldown');pg.click('#gr');pg.click('#yes')
    pg.wait_for_selector('.badge:has-text("Waiting for approval")');pg.screenshot(path='/tmp/wait.png');pg.click('[data-c=approve]');pg.wait_for_selector('.badge:has-text("Completed")',timeout=8000)
    pg.click('#nav >> text=Tasks');pg.click('#pa');pg.click('#ra');b.close()
print('ERRORS',errs)
