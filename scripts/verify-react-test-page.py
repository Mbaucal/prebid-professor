"""Actual saved React preview product; all external network denied, no paid traffic."""
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/os.environ.get('REACT_PREVIEW_EVIDENCE','.generated/react-test-page-evidence')
HEADERS=json.loads((OUT/'headers.json').read_text())
HTML=(OUT/'page.html').read_text()
URL='https://saved-preview.example.invalid/test'
results=[]

def report(page):
 return page.evaluate('window.__REACT_PACKAGE_PREVIEW_REPORT()')

def signals(page,text='{"category":"home","ad_mode":"normal"}',ready=True):
 field=page.get_by_label('Test keywords (JSON)')
 field.fill(text)
 check=page.get_by_label('Business signals are ready')
 check.set_checked(ready)
 page.get_by_role('button',name='Apply signals',exact=True).click()

with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['MANAGED_PREVIEW_CHROMIUM']} if os.environ.get('MANAGED_PREVIEW_CHROMIUM') else {}))
 for width,hydrate in [(1440,False),(390,False),(1440,True),(390,True)]:
  context=browser.new_context(viewport={'width':width,'height':900})
  page=context.new_page();errors=[];network=[]
  page.on('pageerror',lambda error:errors.append(str(error)))
  def route(request):
   network.append(request.request.url)
   if request.request.url.split('?')[0]==URL:request.fulfill(status=200,headers=HEADERS,body=HTML)
   else:raise AssertionError('External network attempted: '+request.request.url)
  page.route('**/*',route)
  page.goto(URL+('?view=react&hydrate=1' if hydrate else '?view=react'))
  expect(page.get_by_role('button',name='Start React test',exact=True)).to_be_enabled()
  assert report(page)['runtime'] is None
  assert len(network)==1
  page.get_by_role('button',name='Start React test',exact=True).click()
  page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().runtime?.phase==='signals-pending'")
  assert report(page)['requests']==[]
  if hydrate:page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().events.some(e=>e.type==='hydration')")
  signals(page,'{bad')
  expect(page.locator('[data-react-errors]')).to_contain_text('JSON')
  assert report(page)['requests']==[]
  page.locator('details').first.screenshot(path=str(OUT/f'json-error-{width}-{hydrate}.png'))
  signals(page)
  try:page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().runtime?.phase==='user-decision'",timeout=5000)
  except Exception:
   print(json.dumps(report(page),indent=2));raise
  assert report(page)['requests']==[]
  page.get_by_label('Synthetic CMP state',exact=True).select_option('not-applicable')
  page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().requests.length>0")
  page.locator('[data-react-route="A"] [data-simulated-creative]').first.wait_for()
  assert report(page)['requests'][0]['slots'][0]['targeting']['route_name']==['A']
  page.get_by_role('button',name='Route B',exact=True).click()
  page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().requests.some(r=>r.slots.some(s=>s.targeting.route_name?.[0]==='B'))")
  page.get_by_role('button',name='Route A',exact=True).click()
  page.wait_for_function("()=>document.querySelector('[data-react-route=\"A\"]')!==null")
  page.get_by_role('button',name='Unmount ads',exact=True).click()
  page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().runtime?.resources?.activeSlots===0")
  assert page.locator('[data-react-route]').count()==0
  page.get_by_role('button',name='Mount ads',exact=True).click()
  page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().runtime?.resources?.activeSlots===2")
  page.get_by_label('Simulated response',exact=True).select_option('empty')
  page.get_by_role('button',name='Remount current route',exact=True).click()
  page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().requests.some(r=>r.response==='Synthetic empty response')")
  if report(page)['provenance']['profile']=='kit-v2':
   page.get_by_label('Keep hidden routes with React Activity',exact=True).check()
   for route_name in ['B','A','B','A']:
    page.get_by_role('button',name='Route '+route_name,exact=True).click()
    page.wait_for_function("name=>document.querySelector('[data-react-route=\"'+name+'\"] [id=Billboard]')!==null",arg=route_name)
    assert page.locator('[id=Billboard]').count()==1
    assert page.locator('[id=InText_1]').count()==1
   page.get_by_role('button',name='Exercise 100 transitions',exact=True).click()
   expect(page.locator('[data-react-stress]')).to_contain_text('100 transitions completed',timeout=20000)
   assert page.locator('[id=Billboard]').count()==1
   current=report(page)['runtime']
   assert current['resources']['activeSlots']==2
   assert current['totals']['registered']-current['totals']['disposed']==2
   page.get_by_label('Keep hidden routes with React Activity',exact=True).uncheck()
  expect(page.locator('[data-react-phase]')).to_have_text('ready')
  page.locator('[data-react-preview-containers]').screenshot(path=str(OUT/f'containers-{width}-{hydrate}.png'))
  page.screenshot(path=str(OUT/f'ready-{width}-{hydrate}.png'),full_page=False)
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  runtime=report(page)['runtime']
  # Deliberately invalid JSON is the only expected recoverable operator error.
  unexpected=[error for error in report(page)['errors'] if 'JSON' not in error]
  assert not unexpected,unexpected
  assert not errors,errors
  assert len(network)==1,network
  results.append({'width':width,'hydrationSimulation':hydrate,'passed':True,'browserVersion':browser.version,'requests':len(report(page)['requests']),'runtime':runtime,'httpRequests':network,'externalAdRequests':0,'limits':'Real saved adapter + managed ads.js, synthetic GPT/TCF and creative callbacks, browser prerender/hydration simulation. No native GPT, server/framework SSR, physical BFCache or client staging claim.'})
  context.close()
 browser.close()
(OUT/'report.json').write_text(json.dumps(results,indent=2))
print(json.dumps(results,indent=2))
