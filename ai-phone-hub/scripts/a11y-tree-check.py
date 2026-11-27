# Accessibility-TREE check (the closest automatable approximation of a screen reader: it inspects what assistive tech receives).
# It is NOT a test with a real screen reader (NVDA/JAWS/VoiceOver). usage: python3 scripts/a11y-tree-check.py http://localhost:PORT
import sys,re
from playwright.sync_api import sync_playwright
base=sys.argv[1];problems=[]
UNNAMED=re.compile(r'^\s*- (button|link|textbox|combobox|checkbox|searchbox|tab|menuitem|radio)(\s*\[[^\]]*\])*:?\s*$',re.M)
def check(name,snap,*,table=False,expect=()):
    if len(re.findall(r'heading ".*?" \[level=1\]',snap))!=1:problems.append(f'{name}: need exactly one level-1 heading')
    lv=[int(x) for x in re.findall(r'\[level=(\d)\]',snap)]
    if any(b-a>1 for a,b in zip(lv,lv[1:])):problems.append(f'{name}: heading level skipped {lv}')
    if '- main' not in snap:problems.append(f'{name}: no main landmark')
    if 'navigation "Main"' not in snap:problems.append(f'{name}: no named navigation landmark')
    if not re.search(r'^\s*- status',snap,re.M):problems.append(f'{name}: no live status region')
    m=UNNAMED.findall(snap)
    if m:problems.append(f'{name}: unnamed interactive controls: {UNNAMED.findall(snap)[:3]} -> {[l for l in snap.splitlines() if UNNAMED.match(l)][:3]}')
    if table:
        if 'columnheader' not in snap or '- row' not in snap:problems.append(f'{name}: list is not exposed as a table with column headers')
        # every body row has as many cells as the header has columns
        for t in re.split(r'\n  - table ',snap)[1:]:
            lines=t.splitlines();hdr=sum(1 for l in lines if 'columnheader' in l);rows=[];cur=None
            for l in lines[1:]:
                if re.match(r'^    - row',l):cur=[0];rows.append(cur)
                elif re.match(r'^      - cell',l) and cur is not None:cur[0]+=1
            for r in rows[1:]:
                if hdr and r[0]!=hdr:problems.append(f'{name}: row has {r[0]} cells but header has {hdr}');break
    for e in expect:
        if not re.search(e,snap):problems.append(f'{name}: expected {e!r}')
with sync_playwright() as p:
    b=p.chromium.launch();pg=b.new_page(viewport={'width':1200,'height':800});S=lambda:pg.locator('body').aria_snapshot()
    pg.goto(base+'/');pg.fill('#em','a11y@x.io');pg.fill('#pw','password-a11y-tree1');pg.click('#rg');pg.wait_for_selector('.app')
    pg.click('#nav >> text=Phones');pg.click('#np2');pg.wait_for_selector('.dlg');check('dialog',S(),expect=[r'dialog "New phone"'])
    focus_in=pg.evaluate("document.querySelector('.dlg').contains(document.activeElement)");focus_in or problems.append('dialog: focus not moved into dialog')
    pg.fill('#nn','Alpha');pg.click('#ok');pg.wait_for_selector('[data-o]');check('phones',S(),table=True,expect=[r'table "Phones list"',r'status: Phone created'])
    pg.click('[data-o]');pg.click('[data-p=start]');pg.wait_for_selector('.badge:has-text("Running")')
    s=S();check('phone-detail',s,expect=[r'tablist',r'tab "Chat" \[selected\]',r'status: start confirmed by provider'])
    pg.fill('#ci','open Chrome');pg.press('#ci','Enter');pg.wait_for_selector('.msg:has-text("Done")')
    for tab in ['Overview','Apps','Logs','Settings','Chat']:
        pg.click(f'[data-t={tab}]');pg.wait_for_timeout(250);check('phone-'+tab,S(),table=tab in('Apps','Logs'),expect=[rf'tab "{tab}" \[selected\]'])
    pg.click('#bk');pg.click('[data-s]');pg.click('#nav >> text=Global AI');pg.fill('#gt','open Chrome');pg.fill('#gs','run on the selected phones');pg.click('#gi');pg.wait_for_selector('#gr');check('global-ai',S())
    pg.click('#gr');pg.click('#yes');pg.wait_for_selector('text=Steps');check('task-detail',S(),table=True,expect=[r'table "Task progress|table'])
    pg.click('#nav >> text=Tasks');pg.wait_for_selector('[data-t]');check('tasks',S(),table=True,expect=[r'progressbar "Task progress"'])
    pg.click('#nav >> text=Networks');pg.fill('#nn','Net');pg.click('#nb');pg.wait_for_selector('[data-d]');check('networks',S(),table=True)
    pg.click('#nav >> text=Accounts');pg.fill('#al','Acct');pg.click('#ac');pg.wait_for_selector('text=Acct');check('accounts',S(),table=True)
    for v,t in [('logs',True),('settings',True),('dash',False)]:
        pg.click(f'#nav [data-v={v}]');pg.wait_for_timeout(400);check(v,S(),table=t)
    b.close()
print('A11Y TREE PROBLEMS:' if problems else 'A11Y TREE CHECK OK');[print(' -',x) for x in problems];sys.exit(1 if problems else 0)
