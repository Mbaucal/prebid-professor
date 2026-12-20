"""Actual settings form at desktop/mobile, synthetic HTTP only; build fixture first."""
import functools
import json
import os
import re
import threading
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/'.generated/container-layout-ui3374'
class Quiet(SimpleHTTPRequestHandler):
 def log_message(self,*_): pass
server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Quiet,directory=str(OUT)))
threading.Thread(target=server.serve_forever,daemon=True).start()
origin=f'http://127.0.0.1:{server.server_address[1]}'
results=[]
try:
 with sync_playwright() as playwright:
  options={'headless':True}
  if os.environ.get('CHROMIUM_PATH'): options['executable_path']=os.environ['CHROMIUM_PATH']
  browser=playwright.chromium.launch(**options)
  for width in (1440,390):
   context=browser.new_context(viewport={'width':width,'height':1000});page=context.new_page();page.set_default_timeout(8000);errors=[];blocked=[];cases=[]
   page.on('pageerror',lambda error:errors.append(str(error)))
   def guard(route):
    url=urlsplit(route.request.url)
    if f'{url.scheme}://{url.netloc}'!=origin or url.path not in ('/','/index.html','/bundle.js','/bundle.css','/favicon.ico'):
     blocked.append(route.request.url);route.abort('blockedbyclient')
    else:route.continue_()
   page.route('**/*',guard)
   panel=page.get_by_role('article',name='Container layout',exact=True)
   recovery=lambda:panel.get_by_role('checkbox',name=re.compile(r'^Recover empty ad containers'))
   save=lambda:panel.get_by_role('button',name='Save container layout',exact=True)
   reload=lambda:panel.get_by_role('button',name='Reload saved layout settings',exact=True)
   remove=lambda:panel.get_by_role('button',name='Remove saved layout settings',exact=True)
   carrier=lambda:panel.get_by_label('Carrier selector for Article',exact=False)
   snapshot=lambda:page.evaluate('__layoutFixture.snapshot()')
   def record(name,screen=False):
    assert not errors and not blocked,(errors,blocked)
    assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
    if screen:page.screenshot(path=str(OUT/f'{name}-{width}.png'),full_page=True)
    cases.append(name)
   try:
    page.goto(origin);expect(recovery()).to_be_checked();expect(save()).to_be_disabled();expect(remove()).to_be_disabled();assert snapshot()['mutations']==[]
    record('default-recovery-no-write',True)
    panel.get_by_text('Optional layout rules (3 ad units)',exact=True).click();panel.locator('summary').filter(has_text='Article · ATF · Centering:').click()
    panel.get_by_role('checkbox',name='Only request sizes that fit Article',exact=False).check()
    panel.get_by_label('Ad alignment for Article',exact=False).select_option('carrier-left');save().click()
    expect(panel.get_by_role('alert')).to_contain_text('needs a carrier selector');assert snapshot()['mutations']==[]
    carrier().fill('.carousel-item .ad-holder');panel.get_by_role('checkbox',name='Align side placement Article with content',exact=False).check();save().click()
    expect(panel.get_by_role('alert')).to_contain_text('positive reference width');assert snapshot()['mutations']==[];record('explicit-policy-validation',True)
    panel.get_by_label('Placement wrapper selector for Article',exact=True).fill('.placement')
    panel.get_by_label('Reference wrapper width for Article (px)',exact=False).fill('480')
    panel.get_by_label('Minimum screen width for Article (px)',exact=True).fill('1280')
    panel.get_by_label('Gap adjustment for Article (px)',exact=False).fill('6')
    page.evaluate('__layoutFixture.holdMutation()');save().click();page.wait_for_function('__layoutMutationHold.started')
    expect(carrier()).to_be_disabled();expect(panel.get_by_role('button',name='Saving…',exact=True)).to_be_disabled();record('save-pending-disabled')
    page.evaluate('__layoutMutationHold.release()');expect(panel.get_by_role('status').filter(has_text='Container layout settings saved.')).to_be_visible();assert len(snapshot()['mutations'])==1
    assert snapshot()['saved']['layoutPolicies']['Article']['contentAlignment']['referenceOuterWidth']==480
    assert snapshot()['pin']['runtimeVersion']=='3.37.3';record('saved-reusable-policy',True)
    carrier().fill('.unsaved');page.evaluate('__layoutFixture.holdGet()');reload().click();page.wait_for_function('__layoutGetHold.started')
    expect(carrier()).to_be_disabled();expect(reload()).to_be_disabled();record('reload-pending-disabled')
    page.evaluate('__layoutGetHold.release()');expect(carrier()).to_have_value('.carousel-item .ad-holder');expect(save()).to_be_disabled();record('reopen-roundtrip')
    carrier().fill('.tryme');page.evaluate('__layoutFixture.failNext(500)');save().click();expect(panel.get_by_role('alert')).to_contain_text('Synthetic save failure');expect(carrier()).to_have_value('.tryme');expect(save()).to_be_enabled();assert len(snapshot()['mutations'])==1;record('save-error-keeps-input',True)
    save().click();expect(panel.get_by_role('status').filter(has_text='Container layout settings saved.')).to_be_visible();assert len(snapshot()['mutations'])==2
    carrier().fill('.conflict');page.evaluate('__layoutFixture.failNext(409)');save().click();expect(panel.get_by_role('alert')).to_contain_text('Site settings or ad units changed');expect(carrier()).to_have_value('.conflict');assert len(snapshot()['mutations'])==2
    reload().click();expect(carrier()).to_have_value('.tryme');carrier().fill('.recovered');save().click();expect(panel.get_by_role('status').filter(has_text='Container layout settings saved.')).to_be_visible();assert len(snapshot()['mutations'])==3;record('conflict-reload-recovery')
    remove().click();expect(panel.get_by_role('status').filter(has_text='Saved container layout settings removed.')).to_be_visible();assert snapshot()['saved'] is None and snapshot()['pin']['runtimeVersion']=='3.37.3';expect(remove()).to_be_disabled();expect(recovery()).to_be_checked();record('explicit-remove-keeps-pin',True)
    page.goto(origin+'/?load-error=1');expect(panel.get_by_role('alert')).to_contain_text('Synthetic load failure');panel.get_by_role('button',name='Retry container layout settings',exact=True).click();expect(recovery()).to_be_checked();record('load-error-retry')
    page.goto(origin+'/?invalid=1');expect(panel.get_by_role('status').filter(has_text='Saved layout settings need review.')).to_be_visible();expect(recovery()).to_be_disabled();remove().click();expect(panel.get_by_role('status').filter(has_text='Saved container layout settings removed.')).to_be_visible();expect(recovery()).to_be_enabled();record('malformed-saved-explicit-removal',True)
    results.append({'width':width,'passed':True,'cases':cases,'pageErrors':errors,'blockedRequests':blocked,'liveAdRequests':0})
   except Exception:
    page.screenshot(path=str(OUT/f'failure-{width}.png'),full_page=True);print(json.dumps({'width':width,'cases':cases,'errors':errors,'blocked':blocked}));raise
   finally:context.close()
  browser.close()
 (OUT/'result.json').write_text(json.dumps({'passed':True,'scope':'Actual form with synthetic HTTP; no hosted data or ad requests','results':results},indent=2)+'\n')
 print(json.dumps({'passed':True,'widths':[1440,390],'cases':sum(len(r['cases']) for r in results)}))
finally:server.shutdown();server.server_close()
