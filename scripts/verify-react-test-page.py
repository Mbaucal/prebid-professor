"""Actual saved React preview product; all external network denied, no paid traffic."""
import json
import os
import re
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
ROOT=Path(__file__).resolve().parent.parent
OUT=ROOT/os.environ.get('REACT_PREVIEW_EVIDENCE','.generated/react-test-page-evidence')
HEADERS=json.loads((OUT/'headers.json').read_text())
HTML=(OUT/'page.html').read_text()
FIXTURE=json.loads((OUT/'fixture.json').read_text())
MODEL=json.loads((OUT/'model.json').read_text())
POSITIONS=len(MODEL['units'])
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

def document_only(page,width,hydrate,network,errors,browser):
 # This checks provider startup with no AdSlot components. The synthetic SDK
 # deliberately declines out-of-page formats; native format delivery is a
 # separate acceptance gate, never inferred from this product exercise.
 assert POSITIONS==0 and FIXTURE.get('handoffPositions')==0
 page.get_by_label('Simulated response',exact=True).select_option('empty')
 page.get_by_label('Synthetic CMP state',exact=True).select_option('not-applicable')
 page.wait_for_function("()=>googletag.pubadsReady===true&&window.__REACT_PACKAGE_PREVIEW_REPORT().runtime?.phase==='ready'")
 assert page.locator('[data-react-route="A"]').count()==1
 assert page.locator('.slot-card').count()==0
 assert report(page)['positions']==[]
 assert report(page)['runtime']['resources']['activeSlots']==0
 assert page.evaluate('googletag.getConfig().disableInitialLoad') is True
 # Do not replace missing native formats with simulated support.
 page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().events.some(e=>e.type==='native-format-required')")
 signals(page,ready=False)
 page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().runtime?.phase==='signals-pending'")
 signals(page)
 page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().runtime?.phase==='ready'")
 page.get_by_label('Keep hidden routes with React Activity',exact=True).check()
 for name in ['B','A']:
  page.get_by_role('button',name='Route '+name,exact=True).click()
  page.wait_for_function("name=>document.querySelector('[data-react-route=\"'+name+'\"]')!==null",arg=name)
 page.get_by_role('button',name='Exercise 100 transitions',exact=True).click()
 expect(page.locator('[data-react-stress]')).to_contain_text('100 transitions completed',timeout=20000)
 page.get_by_label('Keep hidden routes with React Activity',exact=True).uncheck()
 page.get_by_role('button',name='Unmount ads',exact=True).click()
 page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().runtime?.resources?.activePages===0")
 page.get_by_role('button',name='Mount ads',exact=True).click()
 page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().runtime?.phase==='ready'")
 assert page.locator('.slot-card').count()==0
 assert report(page)['runtime']['resources']['activeSlots']==0
 assert report(page)['runtime']['totals']['registered']==0
 assert report(page)['runtime']['totals']['errors']==0
 assert not [value for value in report(page)['errors'] if 'JSON' not in value]
 assert not errors,errors
 assert len(network)==1,network
 assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
 page.locator('[data-react-preview-containers]').screenshot(path=str(OUT/f'document-only-{width}-{hydrate}.png'))
 return {'fixture':FIXTURE,'width':width,'hydrationSimulation':hydrate,'documentOnly':True,'gptServicesReady':True,'mountedDisplayPositions':0,'passed':True,'browserVersion':browser.version,'runtime':report(page)['runtime'],'externalAdRequests':0,'limits':'Actual saved provider and ads.js with zero AdSlot components. Synthetic GPT services startup only; synthetic SDK declines out-of-page formats. Native TakeOver/Interstitial delivery is not qualified.'}

with sync_playwright() as p:
 browser=p.chromium.launch(headless=True,**({'executable_path':os.environ['MANAGED_PREVIEW_CHROMIUM']} if os.environ.get('MANAGED_PREVIEW_CHROMIUM') else {}))
 for width,hydrate in json.loads(os.environ.get('REACT_PREVIEW_CASES','[[1440,false],[390,false],[1440,true],[390,true]]')):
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
  assert report(page)['runtime']['runtimeVersion']==FIXTURE['runtimeVersion']
  assert report(page)['runtime']['siteId']==MODEL['siteId']
  assert report(page)['runtime']['protocol']=='managed-display-v1'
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
  if FIXTURE.get('documentOnly'):
   results.append(document_only(page,width,hydrate,network,errors,browser))
   context.close()
   continue
  page.get_by_label('Synthetic CMP state',exact=True).select_option('not-applicable')
  page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().requests.length>0")
  page.locator('[data-react-route="A"] [data-simulated-creative]').first.wait_for()
  if any(unit.get('sticky') for unit in MODEL['units']):
   for unit in MODEL['units']:
    if unit.get('sticky'):
     page.wait_for_function('id=>document.getElementById(id)?.querySelector("[data-simulated-creative]")!==null',arg=unit['id'])
     assert page.evaluate('id=>getComputedStyle(document.getElementById(id)).position',unit['id'])=='fixed'
   page.screenshot(path=str(OUT/f'sticky-filled-{width}-{hydrate}.png'),full_page=False)
  assert report(page)['requests'][0]['slots'][0]['targeting']['route_name']==['A']
  assert report(page)['requestStats']['firstMarkers']==1
  queued_ack_proof=None
  if FIXTURE['runtimeVersion'] in ['3.35.2','3.35.3','3.35.4'] or os.environ.get('REACT_PREVIEW_QUEUED_ACK_CHECK')=='1':
   page.get_by_label('Render only the first configured position',exact=True).check()
   page.wait_for_function('()=>window.__REACT_PACKAGE_PREVIEW_REPORT().runtime?.resources?.activeSlots===1')
   page.get_by_label('Synthetic GPT request delay (ms)',exact=True).fill('2000')
   before_calls=report(page)['requestStats']['calls']
   page.get_by_role('button',name='Remount current route',exact=True).click()
   page.wait_for_function('count=>window.__REACT_PACKAGE_PREVIEW_REPORT().requestStats.calls>count',arg=before_calls)
   tested=next(row['sequence'] for row in report(page)['requests'] if row['sequence']>before_calls)
   page.wait_for_function("sequence=>window.__REACT_PACKAGE_PREVIEW_REPORT().requests.some(row=>row.sequence===sequence&&row.response==='Synthetic creative rendered')",arg=tested)
   row=next(row for row in report(page)['requests'] if row['sequence']==tested)
   queued_ack_proof={'requestDelayMs':2000,'rawCalls':report(page)['requestStats']['calls']-before_calls,'acknowledgedSlots':row['requestedSlots'],'observedDelayMs':row['requestedAtMs']-row['atMs']}
   if queued_ack_proof['rawCalls']!=1:(OUT/f'queued-ack-failure-{width}-{hydrate}.json').write_text(json.dumps({'proof':queued_ack_proof,'report':report(page)},indent=2))
   assert queued_ack_proof['rawCalls']==1,json.dumps(queued_ack_proof)
   assert queued_ack_proof['acknowledgedSlots']==1
   assert queued_ack_proof['observedDelayMs']>=1950,'The SDK request acknowledgment must really be delayed'
   # Native GPT accepts targeting at raw.refresh, but destruction of that
   # queued slot cancels its wire request while a replacement owns route B.
   before_cancel=report(page)['requestStats']['calls']
   page.get_by_role('button',name='Remount current route',exact=True).click()
   page.wait_for_function('count=>window.__REACT_PACKAGE_PREVIEW_REPORT().requestStats.calls>count',arg=before_cancel)
   retired_queue=next(row['sequence'] for row in report(page)['requests'] if row['sequence']>before_cancel)
   page.get_by_label('Synthetic GPT request delay (ms)',exact=True).fill('0')
   page.get_by_role('button',name='Route B',exact=True).click()
   page.wait_for_function('sequence=>window.__REACT_PACKAGE_PREVIEW_REPORT().requests.some(row=>row.sequence===sequence&&row.canceledSlots===1)',arg=retired_queue)
   page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().requests.some(row=>row.slots[0]?.targeting.route_name?.[0]==='B'&&row.requestedSlots===1&&row.response==='Synthetic creative rendered')")
   canceled=next(row for row in report(page)['requests'] if row['sequence']==retired_queue)
   assert canceled['requestedSlots']==0
   assert canceled['slots'][0]['targeting']['route_name']==['A'],'The raw-call journal must not reread route B targeting'
   queued_ack_proof['retiredQueueCanceled']=True
   queued_ack_proof['retiredQueueAcknowledgments']=canceled['requestedSlots']
   queued_ack_proof['rawTargetingRetained']='A'
   page.get_by_role('button',name='Route A',exact=True).click()
   page.wait_for_function("()=>document.querySelector('[data-react-route=\"A\"] [data-simulated-creative]')!==null")
   page.get_by_label('Render only the first configured position',exact=True).uncheck()
   page.wait_for_function('count=>window.__REACT_PACKAGE_PREVIEW_REPORT().runtime?.resources?.activeSlots===count',arg=POSITIONS)
  if report(page)['prebidAsset']:
   assert report(page)['syntheticSDK'] is True
   assert report(page)['nativeTransportVerified'] is False
   assert len(report(page)['prebidAsset']['sha256'])==64
   assert report(page)['requests'][0]['slots'][0]['targeting']['aq_bid_origin']==['fresh'],json.dumps({'requests':report(page)['requests'][:4],'auctions':report(page)['auctions'][:4],'events':report(page)['events'][-20:]})
   assert page.locator('script[type="application/x-ad-preview-archive"][data-archived-sdk-mapping="synthetic-sdk"]').count()==1
   page.get_by_label('Auction response delay (ms)',exact=True).fill('1500')
   before=len(report(page)['auctions'])
   page.get_by_role('button',name='Remount current route',exact=True).click()
   page.wait_for_function('count=>window.__REACT_PACKAGE_PREVIEW_REPORT().auctions.length>count',arg=before)
   retired=report(page)['auctions'][-1]['auctionId']
   page.get_by_label('Auction response delay (ms)',exact=True).fill('80')
   page.get_by_role('button',name='Route B',exact=True).click()
   page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().requests.some(r=>r.slots.some(s=>s.targeting.route_name?.[0]==='B'))")
   page.wait_for_function('id=>window.__REACT_PACKAGE_PREVIEW_REPORT().auctions.some(a=>a.auctionId===id&&a.completed)',arg=retired)
   old=next(row for row in report(page)['auctions'] if row['auctionId']==retired)
   assert old['bidAdIds']
   assert not any(ad in old['bidAdIds'] for row in report(page)['requests'] for slot in row['slots'] for ad in slot['targeting'].get('hb_adid',[]))
   before=len(report(page)['auctions'])
   page.get_by_role('button',name='Prepare matching promo signals',exact=True).click()
   page.get_by_role('button',name='Apply signals',exact=True).click()
   page.get_by_role('button',name='Remount current route',exact=True).click()
   page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().requests.some(r=>r.slots.some(s=>s.targeting.ad_mode?.[0]==='promo'))")
   assert len(report(page)['auctions'])==before,'Saved promo gate must bypass Prebid'
   promo=next(row for row in reversed(report(page)['requests']) if any(slot['targeting'].get('ad_mode')==['promo'] for slot in row['slots']))
   assert all('hb_adid' not in slot['targeting'] for slot in promo['slots'])
   page.get_by_role('button',name='Prepare normal signals',exact=True).click()
   page.get_by_role('button',name='Apply signals',exact=True).click()
   page.get_by_role('button',name='Remount current route',exact=True).click()
   page.wait_for_function('count=>window.__REACT_PACKAGE_PREVIEW_REPORT().auctions.length>count',arg=before)
   if width==1440 and not hydrate:
    for mode,timed_out in [('no-bid','no'),('timeout','yes')]:
     page.get_by_label('Simulated auction result',exact=True).select_option(mode)
     before_auctions=len(report(page)['auctions'])
     page.get_by_role('button',name='Remount current route',exact=True).click()
     page.wait_for_function('count=>window.__REACT_PACKAGE_PREVIEW_REPORT().auctions.length>count',arg=before_auctions)
     tested=report(page)['auctions'][-1]['auctionId']
     page.wait_for_function('id=>{const p=window.__REACT_PACKAGE_PREVIEW_REPORT(),a=p.auctions.find(a=>a.auctionId===id);return a?.completed&&p.requests.some(r=>r.atMs>=a.completedAtMs)}',arg=tested)
     ended=next(row['completedAtMs'] for row in report(page)['auctions'] if row['auctionId']==tested)
     latest=next(row for row in report(page)['requests'] if row['atMs']>=ended)['slots'][0]['targeting']
     assert latest['aq_timed_out']==[timed_out]
     assert 'hb_adid' not in latest,json.dumps({'mode':mode,'latest':latest,'requests':report(page)['requests'][-4:],'auctions':report(page)['auctions'][-4:]})
    page.get_by_label('Simulated auction result',exact=True).select_option('fresh-bid')
  page.get_by_role('button',name='Route B',exact=True).click()
  page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().requests.some(r=>r.slots.some(s=>s.targeting.route_name?.[0]==='B'))")
  page.get_by_role('button',name='Route A',exact=True).click()
  page.wait_for_function("()=>document.querySelector('[data-react-route=\"A\"]')!==null")
  page.get_by_role('button',name='Unmount ads',exact=True).click()
  page.wait_for_function("()=>window.__REACT_PACKAGE_PREVIEW_REPORT().runtime?.resources?.activeSlots===0")
  assert page.locator('[data-react-route]').count()==0
  page.get_by_role('button',name='Mount ads',exact=True).click()
  page.wait_for_function("count=>window.__REACT_PACKAGE_PREVIEW_REPORT().runtime?.resources?.activeSlots===count",arg=POSITIONS)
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
   assert current['resources']['activeSlots']==POSITIONS
   assert current['totals']['registered']-current['totals']['disposed']==POSITIONS
   for unit in MODEL['units']:
    assert page.evaluate('id=>Array.from(document.querySelectorAll("[id]")).filter(node=>node.id===id).length',unit['id'])==1
   page.get_by_label('Keep hidden routes with React Activity',exact=True).uncheck()
  expect(page.locator('[data-react-phase]')).to_have_text('ready')
  page.locator('[data-react-preview-containers]').screenshot(path=str(OUT/f'containers-{width}-{hydrate}.png'))
  page.screenshot(path=str(OUT/f'ready-{width}-{hydrate}.png'),full_page=False)
  assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1')
  assert report(page)['requestStats']['firstMarkers']==1,'React route changes never reset the document marker'
  runtime=report(page)['runtime']
  # Deliberately invalid JSON is the only expected recoverable operator error.
  unexpected=[error for error in report(page)['errors'] if 'JSON' not in error]
  assert not unexpected,unexpected
  assert not errors,errors
  assert len(network)==1,network
  results.append({'fixture':FIXTURE,'width':width,'hydrationSimulation':hydrate,'queuedNativeAck':queued_ack_proof,'passed':True,'browserVersion':browser.version,'requests':len(report(page)['requests']),'runtime':runtime,'httpRequests':network,'externalAdRequests':0,'limits':'Real saved adapter + managed ads.js, synthetic GPT/TCF/Prebid APIs and creative callbacks, browser prerender/hydration simulation. No native GPT, server/framework SSR, physical BFCache or client staging claim.'})
  context.close()
 # A stale version/site label must not qualify the wrong saved runtime or mount
 # React positions. Exercise the actual client/ads bytes under the same CSP.
 context=browser.new_context(viewport={'width':390,'height':900});page=context.new_page();network=[]
 wrong={**MODEL,'deliveryMode':'simulation','runtimeVersion':'0.0.0'}
 bad_html=re.sub(r'(<script type="application/json"data-react-test-model>).*?(</script>)',lambda match:match.group(1)+json.dumps(wrong).replace('<','\\u003c')+match.group(2),HTML,flags=re.S)
 def negative_route(request):
  network.append(request.request.url)
  if request.request.url.split('?')[0]==URL:request.fulfill(status=200,headers=HEADERS,body=bad_html)
  else:raise AssertionError('Unexpected network in identity refusal: '+request.request.url)
 page.route('**/*',negative_route);page.goto(URL+'?view=react')
 page.get_by_role('button',name='Start React test',exact=True).click()
 expect(page.locator('[data-react-errors]')).to_contain_text('does not match this package version')
 assert report(page)['runtime'] is None
 assert report(page)['requests']==[]
 assert page.locator('[data-react-route]').count()==0
 assert len(network)==1
 page.locator('details').first.screenshot(path=str(OUT/'runtime-identity-error-390.png'))
 (OUT/'runtime-identity-report.json').write_text(json.dumps({'passed':True,'expectedVersion':'0.0.0','actualApiVersion':page.evaluate('adRuntime.inspect().runtimeVersion'),'mountedPositions':0,'externalAdRequests':0},indent=2))
 context.close()
 browser.close()
(OUT/'report.json').write_text(json.dumps(results,indent=2))
print(json.dumps(results,indent=2))
