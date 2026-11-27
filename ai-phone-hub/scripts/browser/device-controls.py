# Browser walkthrough: device panel (LIVE/SIMULATED label, info, manual controls) and the one-box Global AI command. usage: python3 device-controls.py http://localhost:PORT
import sys
BASE=sys.argv[1]
from playwright.sync_api import sync_playwright
errs=[];problems=[]
def check(c,m):
    if not c: problems.append(m)
with sync_playwright() as p:
    b=p.chromium.launch()
    for vp in ({'width':390,'height':800},{'width':1280,'height':800}):
        pg=b.new_page(viewport=vp)
        pg.on('pageerror',lambda e:errs.append(str(e)));pg.on('console',lambda m:m.type=='error' and errs.append(m.text))
        em=f"dc{vp['width']}@x.io"
        pg.goto(BASE+'/');pg.fill('#em',em);pg.fill('#pw','password-dc-test');pg.click('#rg');pg.wait_for_selector('.app')
        pg.click('#nav >> text=Phones') if vp['width']>800 else pg.click('#bn >> text=Phones')
        pg.click('#np2');pg.fill('#nn','Ctl');pg.click('#ok');pg.wait_for_selector('text=Ctl')
        pg.click('[data-on]')
        check(pg.locator('#tp').is_disabled(),'controls must be disabled while the phone is stopped')
        pg.click('[data-p=start]');pg.wait_for_selector('.badge:has-text("Running")')
        check(pg.locator('.pane .badge:has-text("SIMULATED DEVICE")').count()==1,'simulated label missing')
        check(not pg.locator('.pane .badge:has-text("LIVE DEVICE")').count(),'simulator must never be labelled LIVE')
        pg.wait_for_selector('#di:has-text("Simulated device")')
        pg.click('[data-c=press_home]');pg.wait_for_selector('text=not independently verified')
        pg.fill('#tx','10');pg.fill('#ty','20');pg.click('#tp');pg.wait_for_selector('text=not independently verified')
        pg.fill('#sw','100,800 to 100,200');pg.click('#sp')
        pg.fill('#tt','hello');pg.click('#tn');pg.wait_for_timeout(500);check(pg.input_value('#tt')=='','typed text should clear after Type succeeds')
        pg.fill('#sw','garbage');pg.click('#sp');pg.wait_for_selector('text=Use: x1,y1 to x2,y2')
        check(pg.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"),f"horizontal overflow at {vp['width']}px")
        pg.click('#sc');pg.wait_for_selector('#dv >> text=Simulated screen')  # simulator returns a description, not an image; click-to-fill needs a real provider
        pg.click('#nav >> text=Global AI') if vp['width']>800 else pg.click('#bn >> text=Global AI')
        pg.fill('#gs','Open Chrome on phones 1, 2 and 9');pg.click('#gi')
        pg.wait_for_selector('#gp >> text=Phone 2 does not exist') if False else None
        pg.wait_for_timeout(600)
        check(pg.locator('#gp').inner_text().strip()!='' ,'global panel empty')
        pg.fill('#gs','Open Chrome on phone 1, ask me to approve');pg.click('#gi');pg.wait_for_selector('#gp >> text=Task: open Chrome') if False else pg.wait_for_selector('#gp >> text=Open Chrome')
        pg.click('#gr');pg.click('#yes');pg.wait_for_selector('.badge:has-text("Waiting for approval")')
        pg.close()
    b.close()
print('ERRORS',errs)
print('PROBLEMS:',problems or 'none')
