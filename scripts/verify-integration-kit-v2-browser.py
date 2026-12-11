"""Real React SSR/hydration/Activity contract regression; no live ad libraries."""
import json
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright,expect
root=Path(__file__).resolve().parent.parent
out=root/'.generated/integration-kit-v2-browser'
results=[]
with sync_playwright() as p:
 browser=p.chromium.launch(headless=True)
 for version,width in [('before',1440),('after',1440),('after',390)]:
  context=browser.new_context(viewport={'width':width,'height':900});page=context.new_page();page_errors=[];requests=[]
  page.on('pageerror',lambda error:page_errors.append(str(error)))
  def route(r):
   url=urlsplit(r.request.url);requests.append(r.request.url)
   assert url.netloc=='kit.example.invalid',r.request.url
   name=Path(url.path).name
   assert name in ['index.html','bundle.js'],r.request.url
   r.fulfill(status=200,content_type='text/html'if name.endswith('.html')else'application/javascript',body=(out/version/name).read_bytes())
  page.route('**/*',route);page.goto(f'https://kit.example.invalid/{version}/index.html')
  page.wait_for_function("window.__KIT_FRAMEWORK_TEST && adRuntime.inspect().resources.activeSlots===1")
  initial=page.evaluate('adRuntime.inspect()');assert initial['activePage']=='A';assert page.locator('#P1').count()==1
  assert page.evaluate('__KIT_FRAMEWORK_STATE.hydration')==[]
  states=[]
  for target in ['B','A','B']:
   page.evaluate('(target)=>__KIT_FRAMEWORK_TEST.navigate(target)',target)
   expect(page.locator('[data-active-route]')).to_have_text(target)
   page.wait_for_function('(target)=>adRuntime.inspect().activePage===target',arg=target)
   if version=='after':page.wait_for_function('adRuntime.inspect().resources.activeSlots===1')
   else:page.wait_for_function('__KIT_FRAMEWORK_STATE.errors.length>0')
   states.append(page.evaluate('({ids:document.querySelectorAll("#P1").length,api:adRuntime.inspect(),errors:__KIT_FRAMEWORK_STATE.errors.slice(),nodes:[...document.querySelectorAll("[data-route]")].map(node=>({route:node.dataset.route,display:getComputedStyle(node).display,slotId:node.querySelector(".wrapperAd")?.id??null}))})'))
  if version=='before':
   assert all(state['ids']==2 and state['api']['resources']['activeSlots']==0 for state in states),states
   results.append({'version':version,'width':width,'expectedRegressionReproduced':True,'states':states,'pageErrors':page_errors,'networkPassThrough':0})
  else:
   assert all(state['ids']==1 and state['api']['resources']['activeSlots']==1 for state in states),states
   assert page.evaluate('__KIT_FRAMEWORK_STATE.errors')==[]
   for state in states:
    assert all(node['slotId']=='' for node in state['nodes']if node['display']=='none'),state
   page.evaluate("__KIT_FRAMEWORK_TEST.status({phase:'signals-pending',waitingMs:12000,stalled:true})")
   page.wait_for_function('__KIT_FRAMEWORK_STATE.statuses.at(-1).stalled===true')
   stalled=page.evaluate('__KIT_FRAMEWORK_STATE.statuses.at(-1)')
   assert stalled['waitingFor']=='business-signals'and stalled['signalsReady']is False
   assert page.evaluate('__KIT_FRAMEWORK_TEST.getState().ready')is False
   assert all(row['ready']is False for row in page.evaluate('adRuntime.inspect().totals.signals'))
   page.screenshot(path=str(out/f'activity-{width}.png'),full_page=True)
   page.evaluate('__KIT_FRAMEWORK_TEST.ready(true)')
   page.wait_for_function("adRuntime.inspect().phase==='ready'")
   expect(page.locator('#P1')).to_have_count(1)
   page.evaluate('__KIT_FRAMEWORK_TEST.show(false)')
   page.wait_for_function('adRuntime.inspect().resources.activeSlots===0')
   assert page.locator('#P1').count()==0
   page.evaluate('__KIT_FRAMEWORK_TEST.show(true)')
   page.wait_for_function('adRuntime.inspect().resources.activeSlots===1')
   assert page.locator('#P1').count()==1
   page.evaluate('__KIT_FRAMEWORK_TEST.unmount()')
   assert page.evaluate('adRuntime.inspect().resources.activeSlots')==0
   assert page.evaluate('adRuntime.inspect().resources.subscribers')==0
   assert page.locator('#P1').count()==0
   assert not page_errors,page_errors
   results.append({'version':version,'width':width,'passed':True,'states':states,'stalled':stalled,'pageErrors':page_errors,'networkPassThrough':0,'scope':'Actual React19 Activity+StrictMode+SSR/hydration/startTransition; controlled contract API, not GPT or campaign qualification.'})
  context.close()
 # A stale registration null is distinct from a usable slot handle; no ID leaks.
 context=browser.new_context();context.add_init_script('window.__FORCE_NULL_SLOT=true');page=context.new_page()
 def nullable_route(r):
  url=urlsplit(r.request.url);assert url.netloc=='kit.example.invalid'
  name=Path(url.path).name;assert name in ['index.html','bundle.js']
  r.fulfill(status=200,content_type='text/html'if name.endswith('.html')else'application/javascript',body=(out/'after'/name).read_bytes())
 page.route('**/*',nullable_route);page.goto('https://kit.example.invalid/after/index.html')
 page.wait_for_function('window.__KIT_FRAMEWORK_STATE.errors.length>0')
 assert page.locator('#P1').count()==0
 assert page.evaluate('adRuntime.inspect().resources.activeSlots')==0
 assert all('no longer active'in message for message in page.evaluate('__KIT_FRAMEWORK_STATE.errors'))
 context.close();results.append({'case':'nullable-registration','passed':True,'networkPassThrough':0})
 browser.close()
(out/'browser-results.json').write_text(json.dumps({'browser':'Chromium140 / Playwright1.55','passed':True,'results':results},indent=2))
print(json.dumps({'passed':True,'cases':len(results),'report':str(out/'browser-results.json')},indent=2))
