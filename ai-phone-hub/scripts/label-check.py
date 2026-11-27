# Verifies the UI never blurs REAL PROVIDER and DEVELOPMENT SIMULATOR.  usage: python3 scripts/label-check.py <base-url> sim|real
# sim : start the server normally.   real: PROVIDER=labelfixture PROVIDER_MODULE=test-support/label-fixture.mjs node server.mjs
import sys,re
from playwright.sync_api import sync_playwright
base=sys.argv[-1] if sys.argv[-1].startswith('http') else sys.argv[1]; mode=sys.argv[1] if not sys.argv[1].startswith('http') else sys.argv[2]
with sync_playwright() as p:
    b=p.chromium.launch();pg=b.new_page(viewport={'width':1200,'height':800})
    pg.goto(base+'/');pg.fill('#em','lbl@x.io');pg.fill('#pw','password-label-1');pg.click('#rg');pg.wait_for_selector('.app')
    pg.wait_for_function if False else None
    pg.locator('#bnr:not(:has-text("Loading"))').wait_for()
    banner=pg.inner_text('#bnr');cls=pg.get_attribute('#bnr','class')
    pg.click('#nav >> text=Phones');pg.click('#np2');pg.fill('#nn','L1');pg.click('#ok');pg.wait_for_selector('[data-o]')
    list_text=pg.inner_text('#v');pg.click('[data-o]');pg.click('[data-p=start]');pg.wait_for_selector('.badge:has-text("Running")')
    pg.fill('#ci','open Chrome');pg.press('#ci','Enter');pg.wait_for_selector('.msg:has-text("Done")',timeout=8000)
    chat_text=pg.inner_text('body');pg.click('#bk');pg.click('#nav >> text=Tasks');pg.click('[data-t]');pg.wait_for_selector('text=Steps');task_text=pg.inner_text('body')
    pg.click('#nav >> text=Settings');pg.wait_for_selector('text=Provider capabilities');settings_text=pg.inner_text('body')
    allt=' | '.join([banner,list_text,chat_text,task_text,settings_text]);b.close()
if mode=='sim':
    assert 'DEVELOPMENT SIMULATOR' in banner and 'real' not in cls.split(),banner
    assert re.search(r'SIMULATOR',list_text) and 'REAL PROVIDER' not in allt,'simulator mode must never say REAL PROVIDER'
    assert 'simulated device' in chat_text and 'SIMULATOR' in task_text
else:
    assert banner.startswith('REAL PROVIDER') and 'real' in cls.split(),banner
    assert not re.search(r'simulat',allt,re.I),'real-provider mode leaked simulator wording: '+re.search(r'.{40}simulat.{40}',allt,re.I|re.S).group(0)
    assert 'Done and verified.' in chat_text and 'REAL PROVIDER' in list_text
print('LABEL CHECK OK',mode)
