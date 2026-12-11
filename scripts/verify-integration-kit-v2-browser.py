"""Real React SSR/hydration/Activity contract regression; no live ad libraries."""
import json
import time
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
  page.wait_for_function("window.__KIT_FRAMEWORK_TEST && adRuntime.inspect().activePage==='A'")
  if version=='after':page.wait_for_function('adRuntime.inspect().resources.activeSlots===1')
  initial=page.evaluate('adRuntime.inspect()');assert initial['activePage']=='A'
  if version=='after':assert page.locator('#P1').count()==1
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
   results.append({'version':version,'width':width,'expectedRegressionReproduced':True,'initial':initial,'states':states,'pageErrors':page_errors,'networkPassThrough':0})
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
 # The route and signals can change while the provider awaits real script tags.
 # Fulfill only after the obsolete route has disconnected: it must never begin.
 context=browser.new_context();page=context.new_page();pending_ads=[];async_errors=[];async_requests=[]
 page.on('pageerror',lambda error:async_errors.append(str(error)))
 def async_route(r):
  url=urlsplit(r.request.url);async_requests.append(r.request.url)
  if url.netloc=='securepubads.g.doubleclick.net':
   assert url.path=='/tag/js/gpt.js';r.fulfill(status=200,content_type='application/javascript',body='window.googletag={apiReady:true};');return
  assert url.netloc=='kit.example.invalid';name=Path(url.path).name
  if name=='ads.js':pending_ads.append(r);return
  assert name in ['async.html','bundle.js'];r.fulfill(status=200,content_type='text/html'if name.endswith('.html')else'application/javascript',body=(out/'after'/name).read_bytes())
 page.route('**/*',async_route);page.goto('https://kit.example.invalid/after/async.html',wait_until='domcontentloaded')
 page.wait_for_function('window.__KIT_FRAMEWORK_TEST')
 page.wait_for_timeout(100);assert len(pending_ads)==1,async_requests
 page.evaluate("__KIT_FRAMEWORK_TEST.navigate('B')");expect(page.locator('[data-active-route]')).to_have_text('B')
 page.evaluate('__KIT_FRAMEWORK_TEST.ready(true)');assert page.locator('#P1').count()==0
 pending_ads[0].fulfill(status=200,content_type='application/javascript',body=(out/'after'/'controlled-api.js').read_bytes())
 page.wait_for_function("window.adRuntime && adRuntime.inspect().resources.activeSlots===1")
 async_state=page.evaluate('adRuntime.inspect()');assert async_state['activePage']=='B'and async_state['totals']['begun']==1,async_state
 assert all(signal['ready']and signal['keywords']['category']=='B'for signal in async_state['totals']['signals']),async_state
 assert page.locator('#P1').count()==1
 page.evaluate('__KIT_FRAMEWORK_TEST.unmount()');assert page.evaluate('adRuntime.inspect().resources.activeSlots')==0
 assert page.evaluate('__KIT_FRAMEWORK_STATE.hydration')==[] and not async_errors
 context.close();results.append({'case':'async-library-route-and-signal-change','passed':True,'api':async_state,'requests':async_requests,'networkPassThrough':0})
 # Real script events: neutral 1.5 outer load completes before a delayed selected
 # variant's public API. The generated helper must wait and reuse that one arm.
 for with_prebid in [False,True]:
  context=browser.new_context();page=context.new_page();ab_requests=[];ab_errors=[]
  page.on('pageerror',lambda error:ab_errors.append(str(error)))
  def ab_route(r):
   url=urlsplit(r.request.url);assert url.netloc=='kit.example.invalid'
   name=url.path.removeprefix('/ab/');assert name in ['index.html','prebid.html','loader.js','ads.js','gpt.js','prebid.js','r/release-a/ads.js','r/release-b/ads.js'],r.request.url
   ab_requests.append(name)
   if name.startswith('r/'):time.sleep(.15)
   r.fulfill(status=200,content_type='text/html'if name.endswith('.html')else'application/javascript',body=(out/'ab'/name).read_bytes())
  page.route('**/*',ab_route);page.goto('https://kit.example.invalid/ab/'+('prebid.html'if with_prebid else'index.html'))
  page.wait_for_function('window.__AB_RESULT || window.__AB_ERROR')
  assert page.evaluate('window.__AB_ERROR')is None
  assert page.evaluate('__AB_RESULT')=={'same':True,'protocol':'managed-display-v1'}
  order=page.evaluate('__AB_ORDER');assert order.index('outer-load')<order.index('variant-api')<order.index('api-resolved'),order
  assert ab_requests.count('gpt.js')==1 and ab_requests.count('ads.js')==1 and ab_requests.count('r/release-b/ads.js')==1 and'r/release-a/ads.js'not in ab_requests,ab_requests
  assert ab_requests.count('prebid.js')==(1 if with_prebid else 0),ab_requests
  if with_prebid:assert order.index('gpt-ready')<order.index('prebid-ready')<order.index('outer-load'),order
  assert not ab_errors,ab_errors
  context.close();results.append({'case':'real-neutral-ab-script-ordering','withPrebid':with_prebid,'passed':True,'requests':ab_requests,'order':order,'networkPassThrough':0,'scope':'Actual registered neutral loader and browser script events; controlled selected API, no demand.'})
 browser.close()
(out/'browser-results.json').write_text(json.dumps({'browser':'Chromium140 / Playwright1.55','passed':True,'results':results},indent=2))
print(json.dumps({'passed':True,'cases':len(results),'report':str(out/'browser-results.json')},indent=2))
