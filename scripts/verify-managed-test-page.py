"""Saved NEW334 preview controls in opaque sandbox; all HTTP intercepted, no live ads."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright,expect
root=Path(__file__).resolve().parent.parent
out=root/'.generated/managed-test-page-evidence'
headers=json.loads((out/'headers.json').read_text())
gpt="""(()=>{const queue=googletag.cmd;const service={getSlots:()=>[],addEventListener:()=>{}};Object.assign(googletag,{apiReady:true,pubads:()=>service,openConsole:()=>{}});googletag.cmd={push:fn=>fn()};queue.forEach(fn=>fn());})();"""
results=[]
def enter(page,text):
 field=page.locator('[data-managed-keywords]');field.click();field.press('ControlOrMeta+A');field.press_sequentially(text);assert field.input_value()==text,repr(field.input_value())
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['MANAGED_PREVIEW_CHROMIUM']} if os.environ.get('MANAGED_PREVIEW_CHROMIUM') else {}))
 for width in (1440,390):
  context=browser.new_context(viewport={'width':width,'height':900});page=context.new_page();errors=[];requests=[]
  page.on('pageerror',lambda e:errors.append(str(e)))
  def route(r):
   requests.append(r.request.url)
   if r.request.url=='https://preview.example.invalid/test':r.fulfill(status=200,headers=headers,body=(out/'page.html').read_text())
   elif r.request.url=='https://preview.example.invalid/legacy':r.fulfill(status=200,headers=headers,body=(out/'legacy.html').read_text())
   elif r.request.url=='https://securepubads.g.doubleclick.net/tag/js/gpt.js':r.fulfill(status=200,content_type='application/javascript',headers={'access-control-allow-origin':'*'},body=gpt)
   else:raise AssertionError('Unexpected request: '+r.request.url)
  page.route('**/*',route);page.goto('https://preview.example.invalid/test')
  expect(page.locator('[data-action="signals"]')).to_be_disabled();expect(page.locator('[data-managed-ready]')).not_to_be_checked()
  assert len(requests)==1
  page.get_by_role('button',name='Start test',exact=True).click()
  expect(page.locator('[data-consent]')).to_have_text('Waiting for business signals')
  expect(page.locator('[data-action="signals"]')).to_be_enabled()
  state=page.evaluate('adRuntime.inspect()');assert state['phase']=='signals-pending' and state['resources']['activeSlots']==2
  expect(page.locator('[data-managed-state]')).to_contain_text('"activeSlots": 2')
  enter(page,'{bad');page.get_by_role('button',name='Apply test signals').click()
  expect(page.locator('[data-managed-feedback]')).to_contain_text('Enter valid JSON')
  assert page.evaluate('adRuntime.inspect().phase')=='signals-pending'
  page.screenshot(path=str(out/f'json-error-{width}.png'),full_page=True)
  enter(page,'{"category":"home","ad_mode":"promo"}')
  page.locator('[data-managed-ready]').check();page.get_by_role('button',name='Apply test signals').click()
  expect(page.locator('[data-consent]')).to_have_text('Waiting for publisher consent')
  expect(page.locator('[data-managed-feedback]')).to_contain_text('CMP permission remains independent')
  assert page.evaluate('adRuntime.inspect().totals.requests')==0
  page.screenshot(path=str(out/f'waiting-cmp-{width}.png'),full_page=True)
  page.locator('[data-managed-ready]').uncheck();page.get_by_role('button',name='Apply test signals').click()
  expect(page.locator('[data-consent]')).to_have_text('Waiting for business signals')
  enter(page,'{"aq_page_request":"first"}');page.get_by_role('button',name='Apply test signals').click()
  expect(page.locator('[data-managed-feedback]')).to_contain_text('Unsupported or reserved keyword key')
  page.evaluate("adRuntime.beginPage({key:'replacement',keywords:{},signalsReady:false})")
  page.get_by_role('button',name='Apply test signals').click();expect(page.locator('[data-managed-feedback]')).to_contain_text('no longer owns')
  page.evaluate("dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
  expect(page.locator('[data-action="signals"]')).to_be_disabled();assert page.evaluate('adRuntime.inspect().resources.activeSlots')==0
  assert page.evaluate('adRuntime.inspect().phase')=='signals-pending','Stale cleanup must not dispose the replacement page'
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  assert not errors,errors
  page.goto('https://preview.example.invalid/legacy');expect(page.locator('[data-managed-controls]')).to_have_count(0)
  results.append({'width':width,'passed':True,'httpRequests':requests,'liveAdRequests':0,'exactRegisteredRuntime':state['runtimeVersion'],'browserVersion':browser.version,'limits':'Source renderer + actual bundled diagnostic client and actual NEW334 compiler output; synthetic GPT/no CMP; no real publisher staging or physical BFCache.'});context.close()
 browser.close()
(out/'report.json').write_text(json.dumps(results,indent=2));print(json.dumps(results,indent=2))
