"""Independent full managed monetization QA: native Prebid/GPT, intercepted HTTP.

Observational call-through wrappers record native calls. No consent, demand,
render or auction callback is replaced, and no HTTP request passes through.
Source registration and exact runtime hashes are recorded explicitly; no revenue claim.
"""
import argparse,gzip,hashlib,json,traceback,subprocess,importlib.util
from datetime import datetime,timezone,timedelta
from pathlib import Path
from urllib.parse import urlsplit,parse_qs
from playwright.sync_api import sync_playwright

ROOT=Path(__file__).resolve().parent.parent
ORIGIN='https://managed-monetization.example.invalid'
NOW=datetime(2026,12,11,12,tzinfo=timezone.utc)
CASES=['saved-accounts','native-gpt-cmp-delay','promo-operation-cleanup','route-context','cache-on-competition','cache-off-fresh','completed-cache-slot-boundary','stale-page-response','stale-slot-response','stale-signals-response','promo-during-auction','consent-during-auction','manual-floors','dynamic-floors','feedback-retirement','feedback-cache','feedback-pixels-on','feedback-late-view','feedback-sibling','feedback-bfcache','feedback-bfcache-unviewed','feedback-parked-foreign-request','feedback-parked-render','feedback-parked-view','feedback-churn','late-valid-native-render','refresh-schedule','react-ab-readiness','native-retention']
SETUP=r'''(()=>{
 const f=window.fixture={phase:'initial',offers:[5,4],calls:[],native:[],responses:[],rendered:[],viewable:[],requests:[],events:[],serial:0};
 window.adsKeywords={control_mode:'regular',route_name:'A'};
 if(!window.__QA_ROUTE_CONTEXT)window.__AD_GEO={version:1,getSnapshot:()=>({version:1,status:'known',country:'RS',source:'cloudflare'}),ready:()=>Promise.resolve(__AD_GEO.getSnapshot())};
 const listeners=[];let cmpReady=true;
 const tc=()=>cmpReady?{gdprApplies:false,eventStatus:'tcloaded',cmpStatus:'loaded',listenerId:1}:{gdprApplies:true,eventStatus:'cmpuishown',cmpStatus:'loaded',listenerId:1};
 f.cmpCalls=[];window.__tcfapi=(cmd,ver,cb)=>{if(window.__QA_NATIVE_CMP_DELAY){const direct=(new Error().stack||'').split('\n')[2]||'',native=direct.includes('pubads_impl')||direct.includes('gpt.js'),purpose=Object.fromEntries(Array.from({length:24},(_,i)=>[i+1,true])),vendor=Object.fromEntries(Array.from({length:1000},(_,i)=>[i+1,true]));const data={gdprApplies:true,eventStatus:'tcloaded',cmpStatus:'loaded',listenerId:1,tcString:window.__QA_TC_STRING,purpose:{consents:purpose,legitimateInterests:purpose},vendor:{consents:vendor,legitimateInterests:vendor}},call={cmd,native,at:performance.now(),callbackAt:null};f.cmpCalls.push(call);const done=()=>{call.callbackAt=performance.now();if(cmd==='addEventListener'||cmd==='getTCData')cb(data,true);else if(cmd==='ping')cb({cmpLoaded:true,cmpStatus:'loaded',gdprApplies:true},true);else cb(true);};if(native&&cmd!=='ping')setTimeout(done,2000);else done();return;}if(cmd==='addEventListener'){listeners.push(cb);cb(tc(),true);}else if(cmd==='getTCData')cb(tc(),true);else if(cmd==='ping')cb({cmpLoaded:true,gdprApplies:!cmpReady,cmpStatus:'loaded'},true);else cb(true);};
 f.consent=ready=>{cmpReady=ready;for(const cb of listeners)cb(tc(),true);};
 window.pbjs={que:[()=>{
  const pb=pbjs,request=pb.requestBids;
  pb.requestBids=function(input){f.calls.push({phase:f.phase,auctionId:input.auctionId,adUnits:JSON.parse(JSON.stringify(input.adUnits||[]))});return request.apply(this,arguments);};
  pb.setBidderConfig({bidders:['pubmatic','pm_secondary'],config:{pubmatic:{gzipEnabled:false}}});
  pb.onEvent('bidRequested',row=>{for(const bid of row.bids||[])f.native.push({phase:f.phase,auctionId:row.auctionId,bidder:row.bidderCode,id:bid.bidId,code:bid.adUnitCode,params:JSON.parse(JSON.stringify(bid.params)),quote:bid.getFloor?.({currency:'EUR',mediaType:'banner',size:[300,250]}),ortb2:JSON.parse(JSON.stringify(row.ortb2||{}))});});
  pb.onEvent('bidResponse',bid=>f.responses.push({phase:f.phase,adId:bid.adId,auctionId:bid.auctionId,bidder:bid.bidderCode,code:bid.adUnitCode,cpm:bid.cpm,originalCpm:bid.originalCpm,currency:bid.currency,ttl:bid.ttl,responseTimestamp:bid.responseTimestamp,status:bid.status}));
  pb.onEvent('adRenderSucceeded',event=>f.rendered.push({phase:f.phase,adId:event.adId,code:event.bid?.adUnitCode,hasDocument:!!event.doc}));
  pb.onEvent('bidViewable',bid=>f.viewable.push({phase:f.phase,adId:bid.adId,code:bid.adUnitCode}));
 }]};
 const refs=new WeakMap();window.googletag={cmd:[()=>{
  const p=googletag.pubads(),refresh=p.refresh,define=googletag.defineSlot;f.foreignRefresh=slot=>refresh.call(p,[slot],{changeCorrelator:false});
  googletag.defineSlot=function(){const slot=define.apply(this,arguments);if(slot)refs.set(slot,++f.serial);return slot;};
  p.refresh=function(list,options){f.requests.push({phase:f.phase,options:JSON.parse(JSON.stringify(options||{})),slots:(list||p.getSlots()).map(slot=>({id:slot.getSlotElementId(),serial:refs.get(slot),targeting:slot.getConfig('targeting').targeting}))});return refresh.apply(this,arguments);};
  for(const type of ['slotRequested','slotRenderEnded','impressionViewable'])p.addEventListener(type,event=>f.events.push({type,phase:f.phase,id:event.slot.getSlotElementId(),serial:refs.get(event.slot),empty:event.isEmpty??null,backfill:event.isBackfill??null}));
 }]};
 f.begin=(name='A',ready=true)=>adRuntime.beginPage({key:name,keywords:{route_name:name,control_mode:'regular'},signalsReady:ready});
 f.register=(page,id='P1',top=null)=>{const element=document.createElement('div');element.id=id;element.className='wrapperAd';element.style.cssText='width:300px;height:250px';if(window.__QA_ROUTE_CONTEXT&&['3.36.0','3.36.1'].includes(adRuntime.inspect().runtimeVersion))element.style.width='100%';if(top!==null){element.style.position='absolute';element.style.top=top+'px';}document.body.append(element);return{element,handle:adRuntime.registerSlot(page,{id,element})};};
 f.snapshot=()=>({phase:f.phase,cmpCalls:f.cmpCalls,inspect:window.adRuntime?.inspect(),calls:f.calls,native:f.native,responses:f.responses,rendered:f.rendered,viewable:f.viewable,requests:f.requests,events:f.events,
  readiness:window.__AD_READINESS?.snapshot?.(),cache:window.__AD_BID_CACHE?.snapshot?.(),floors:window.__AD_FLOORS?.snapshot?.(),feedback:window.__AD_VIEWABILITY?.snapshot?.(),
  nativeEvents:pbjs.getEvents?.().length,nativeSettings:Object.fromEntries(['eventHistoryTTL','minBidCacheTTL','minTargetedBidCacheTTL'].map(key=>[key,pbjs.getConfig(key)??null])),nativePool:pbjs.getBidResponsesForAdUnitCode?.('P1')?.bids?.length,nativeMaxExpiry:Math.max(0,...(pbjs.getBidResponsesForAdUnitCode?.('P1')?.bids||[]).map(bid=>Number(bid.responseTimestamp||0)+Number(bid.ttl||0)*1000)),adUnits:pbjs.adUnits?.map(unit=>unit.code),targeting:pbjs.getAdserverTargeting?.(),nativeSlots:googletag.pubads().getSlots().map(slot=>({id:slot.getSlotElementId(),serial:refs.get(slot),targeting:slot.getConfig('targeting').targeting}))});
})();'''

def granted_tc_string():
 spec=importlib.util.spec_from_file_location('managed_native_tc_string',ROOT/'scripts/verify-managed-adversarial.py');module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module);return module.tc_string()

def advance(page,ms):
 for _ in range((ms+99)//100):page.clock.run_for(min(ms,100));ms-=min(ms,100);page.wait_for_timeout(3)
def until(page,predicate,limit=12000):
 for _ in range(limit//100):
  if page.evaluate(predicate):return
  advance(page,100)
 raise AssertionError('Milestone missing: '+predicate)
def check(row,label,condition):
 row['checks'].append({'label':label,'passed':bool(condition)})
 assert condition,label
def decode(request):
 query=parse_qs(urlsplit(request.url).query)
 if request.method=='POST'and request.post_data:query.update(parse_qs(request.post_data))
 ids=query.get('dids',[''])[0].split('~');target=query.get('prev_scp',[''])[0].split('|')
 if not ids[0]:
  ids=['P1'];target=query.get('scp',[''])
 return {'correlator':query.get('correlator'),'page':parse_qs(query.get('cust_params',[''])[0]),'slots':{ids[i]:parse_qs(value)for i,value in enumerate(target)if i<len(ids)},'query':query}
def filled_response(ids,ad_id=None):
 lines=[]
 for code in ids:
  meta=[None]*34;meta[5]=250;meta[6]=300;meta[7]=False;meta[33]='synthetic-'+code
  creative='<html><body style="margin:0;width:300px;height:250px;background:#afa">Synthetic local creative</body></html>'
  chosen=ad_id.get(code)if isinstance(ad_id,dict)else ad_id
  if chosen:creative='<html><body style="margin:0"><script>parent.pbjs.renderAd(document,'+json.dumps(chosen)+');</script></body></html>'
  lines += [json.dumps({'/12345/managed-monetization/'+code:meta},separators=(',',':')),creative.replace('\\','\\\\').replace('\n','\\n')]
 return '\n'.join(lines)+'\n'

def run(browser,folder,manifest,case,program):
 variant='promo-operations'if case=='promo-operation-cleanup'else'route-context'if case=='route-context'else'cache-two'if case=='completed-cache-slot-boundary'else'accounts'if case=='saved-accounts'else'cache-off'if case=='cache-off-fresh'else'manual'if case=='manual-floors'else'dynamic'if case=='dynamic-floors'else'feedback-pixels'if case=='feedback-pixels-on'else'feedback-two'if case=='feedback-sibling'else'feedback'if case.startswith('feedback-')or case=='late-valid-native-render'else'schedule'if case=='refresh-schedule'else'cache-on'
 meta=next(row for row in manifest['packages']if row['variant']==variant and row['program']==program)
 row={'case':case,'program':program,'variant':variant,'checks':[],'wire':[],'gam':[],'model':[],'trackers':[],'countryRequests':[],'blocked':[],'errors':[],'passed':False,'productionReady':False}
 context=browser.new_context(viewport={'width':1280,'height':900},service_workers='block',timezone_id='UTC');page=context.new_page();page.on('pageerror',lambda error:row['errors'].append(str(error)))
 held=[];held_variant=[];held_gam=[];ab_prefix='readable'if program=='ads.js'else'minified';hold=case in ['stale-page-response','stale-slot-response','stale-signals-response','promo-during-auction','consent-during-auction']
 gpt={entry['url']:(ROOT/'vendor/gpt/m202611120201'/entry['file']).read_bytes()for entry in manifest['gpt']['files']}
 for entry in manifest['gpt']['files']:assert hashlib.sha256(gpt[entry['url']]).hexdigest()==entry['sha256']
 def response(r,body,bidder,prices):
  bids=[{'id':bidder+'-'+imp['id']+'-'+str(i),'impid':imp['id'],'price':price,'w':300,'h':250,'mtype':1,'adm':'<div style="width:300px;height:250px">Synthetic Prebid creative</div>','crid':'local-'+bidder,'adomain':['example.invalid'],'ext':{'prebid':{'type':'banner'},**({'eventtrackers':[{'event':2,'method':1,'url':ORIGIN+'/track/view.png'},{'event':2,'method':2,'url':ORIGIN+'/track/view.js'}]}if case.startswith('feedback-')else{})}}for imp in body['imp']for i,price in enumerate(prices)]
  r.fulfill(content_type='application/json',headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true'},body=json.dumps({'id':body.get('id','local'),'cur':'EUR','seatbid':[{'seat':bidder,'bid':bids}]}))
 def route(r):
  request=r.request;url=request.url
  if url==ORIGIN+'/'and case=='react-ab-readiness':r.fulfill(content_type='text/html',body='<!doctype html><html><head><link rel="icon"href="data:,"></head><body style="margin:0"><div id="app"></div><script defer src="/react-client.js"></script></body></html>')
  elif url==ORIGIN+'/':r.fulfill(content_type='text/html',body='<!doctype html><html><head><link rel="icon" href="data:,"><script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script><script src="/prebid.js"></script><script defer src="/ads.js"></script></head><body style="margin:0"></body></html>')
  elif url==ORIGIN+'/prebid.js':r.fulfill(content_type='application/javascript',body=(folder/'prebid.js').read_bytes())
  elif url==ORIGIN+'/react-client.js'and case=='react-ab-readiness':r.fulfill(content_type='application/javascript',body=(folder/'react-ab/react-client.js').read_bytes())
  elif url==ORIGIN+'/ads.js'and case=='react-ab-readiness':r.fulfill(content_type='application/javascript',body=(folder/'react-ab'/ab_prefix/'ads.js').read_bytes())
  elif url.startswith(ORIGIN+'/r/')and case=='react-ab-readiness':held_variant.append((r,(folder/'react-ab'/ab_prefix/urlsplit(url).path.lstrip('/')).read_bytes()))
  elif url==ORIGIN+'/ads.js':r.fulfill(content_type='application/javascript',body=(folder/meta['path']).read_bytes())
  elif url in gpt:r.fulfill(content_type='application/javascript',body=gpt[url])
  elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs')or url.startswith('https://hbopenbid.pubmatic.com/translator'):
   if request.method=='OPTIONS':r.fulfill(status=204,headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true','access-control-allow-headers':'*','access-control-allow-methods':'POST'});return
   raw=request.post_data_buffer or b'';body=json.loads(gzip.decompress(raw)if raw[:2]==b'\x1f\x8b'else raw);bidder='openx'if'openx.net'in url else'pubmatic';phase=page.evaluate('fixture.phase');prices=page.evaluate('fixture.offers')
   row['wire'].append({'phase':phase,'bidder':bidder,'body':body,'prices':prices})
   if hold and phase=='initial':held.append((r,body,bidder,prices))
   else:response(r,body,bidder,prices)
  elif '/gampad/ads?'in url:
   gam=decode(request);gam['phase']=page.evaluate('fixture.phase');row['gam'].append(gam)
   if case=='route-context':r.fulfill(status=204,body='');return
   ids=list(gam['slots']);ad_id={code:values.get('hb_adid',[None])[0]for code,values in gam['slots'].items()}
   body=filled_response(ids,ad_id if case.startswith('feedback-')or case=='late-valid-native-render'else None)
   if case=='late-valid-native-render'or case=='feedback-parked-foreign-request'and len(row['gam'])>1:held_gam.append((r,body))
   else:r.fulfill(status=200,content_type='text/plain; charset=utf-8',headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true'},body=body)
  elif url.endswith('/geo/v1/country'):
   row['countryRequests'].append({'url':url,'method':request.method,'headers':request.all_headers()});r.fulfill(content_type='application/json',headers={'access-control-allow-origin':ORIGIN},body=json.dumps({'version':1,'status':'known','country':'RS','source':'cloudflare'}))
  elif url.startswith(ORIGIN+'/track/'):
   row['trackers'].append({'url':url,'phase':page.evaluate('fixture.phase')});r.fulfill(content_type='application/javascript'if url.endswith('.js')else'image/gif',body=''if url.endswith('.js')else b'GIF89a\x01\x00\x01\x00\x00\x00\x00\x3b')
  elif url==ORIGIN+'/model.json':
   row['model'].append({'method':request.method,'headers':request.all_headers()});model={'schemaVersion':1,'siteId':'managed-monetization-qa','modelVersion':'qa-dynamic-3','issuedAt':(NOW-timedelta(minutes=1)).isoformat().replace('+00:00','Z'),'expiresAt':(NOW+timedelta(hours=1)).isoformat().replace('+00:00','Z'),'currency':'EUR','schema':{'delimiter':'|','fields':['adUnitCode','mediaType','size','country']},'values':{'p1|banner|300x250|RS':3,'*|*|*|*':3}}
   r.fulfill(content_type='application/json',headers={'access-control-allow-origin':ORIGIN},body=json.dumps(model))
  elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file@1/latest.json'):r.fulfill(content_type='application/json',headers={'access-control-allow-origin':'*'},body=json.dumps({'conversions':{'EUR':{'EUR':1,'USD':1.2},'USD':{'USD':1,'EUR':1/1.2}}}))
  else:row['blocked'].append(url);r.abort()
 context.route('**/*',route);page.add_init_script('window.__QA_ROUTE_CONTEXT='+json.dumps(case=='route-context')+';window.__QA_NATIVE_CMP_DELAY='+json.dumps(case=='native-gpt-cmp-delay')+';window.__QA_TC_STRING='+json.dumps(granted_tc_string())+';');page.add_init_script(SETUP);page.clock.install(time=NOW-timedelta(days=1));page.clock.pause_at(NOW)
 try:
  page.goto(ORIGIN+'/',wait_until='domcontentloaded')
  if case=='react-ab-readiness':
   until(page,'window.__reactApi!==undefined');page.evaluate('__reactApi.ready(true);__reactApi.navigate("B")');until(page,'__reactApi.getState().route==="B"')
   for _ in range(30):
    if held_variant:break
    advance(page,100)
   check(row,'selected native A/B script is asynchronous and no stale React page monetizes before it',len(held_variant)==1 and not row['gam'])
   for pending,source in held_variant:pending.fulfill(content_type='application/javascript',body=source)
   held_variant.clear()
  until(page,'window.adRuntime?.protocol==="managed-display-v1"&&window.pbjs?.version==="v11.34.0"&&window.googletag?.apiReady')
  if case not in ['react-ab-readiness','route-context']:page.evaluate('({late,promo})=>{window.__page=promo?adRuntime.beginPage({key:"promo",keywords:{route_name:"A",control_mode:"promo"},signalsReady:true}):fixture.begin();window.__slot=fixture.register(__page);if(late)__slot.element.style.marginTop="1400px";}',{'late':case in ['feedback-late-view','feedback-bfcache-unviewed','feedback-parked-foreign-request','feedback-parked-render','feedback-parked-view'],'promo':case=='promo-operation-cleanup'})
  if case in ['feedback-sibling','completed-cache-slot-boundary']:page.evaluate('(late)=>{window.__sibling=fixture.register(__page,"P2",late?1400:null)}',case=='feedback-sibling')
  if case=='native-gpt-cmp-delay':
   advance(page,1000);early=page.evaluate('fixture.snapshot()');row['whileNativeCmpPending']=early;check(row,'native GPT actually awaits its separate delayed CMP callback',any(call['native']and call['cmd']!='ping'and call['callbackAt']is None for call in early['cmpCalls']));check(row,'one initial native submission remains committed while GPT has not acknowledged it',len(early['requests'])==1 and len(early['calls'])==1 and not row['gam']);advance(page,3000);late=page.evaluate('fixture.snapshot()');row['afterNativeCmp']=late
   check(row,'one initial auction and submission produce exactly one real GAM request after CMP',len(late['requests'])==1 and len(late['calls'])==1 and len(row['gam'])==1);check(row,'only one native slotRequested acknowledges the initial instance',sum(event['type']=='slotRequested'for event in late['events'])==1);row['firstMarkers']=[values.get('aq_page_request')for gam in row['gam']for values in gam['slots'].values()];check(row,'delayed native initial request retains exactly one document first marker',row['firstMarkers']==[['first']])
  elif case=='route-context':
   until(page,'window.__AD_GEO?.getSnapshot().status==="known"');page.evaluate('googletag.setConfig({targeting:{foreign_key:["preserved"]}})');contexts=[]
   for width in [1280,390]:
    page.set_viewport_size({'width':width,'height':900})
    for label in ['A','B','A']:
     count=len(row['gam']);page.evaluate('({label,first})=>{if(window.__slot){adRuntime.disposePage(__page);__slot.element.remove();}fixture.phase=label;window.__page=adRuntime.beginPage({key:label+String(innerWidth),keywords:{control_mode:"regular",category:label==="A"?"Home":"Sport",pageType:label==="A"?"home":"article",...(first?{obsolete:"remove-me"}:{})},signalsReady:true});window.__slot=fixture.register(__page);}',{'label':label,'first':not contexts});until(page,'fixture.requests.length>='+str(count+1));advance(page,300);current=row['gam'][-1];expected='728x90'if width==1280 and label=='A'else'970x250'if width==1280 else'300x250'if label=='A'else'320x100';contexts.append({'width':width,'route':label,'expectedSize':expected,'wire':current});check(row,'native request uses current route conditional responsive size '+str(width)+label,current['query'].get('prev_iu_szs')==[expected]);check(row,'foreign and automatic country targeting survive route context',current['page'].get('foreign_key')==['preserved']and current['page'].get('geo_country')==['RS']);check(row,'derived page_type follows the current route',current['page'].get('page_type')==['home'if label=='A'else'article'])
     if len(contexts)>1:check(row,'omitted old keywords do not leak into later pages','obsolete'not in current['page'])
     if label=='B':
      page.evaluate('adRuntime.setSignals(__page,{keywords:{control_mode:"regular",category:"Sport",pageType:"article",changed:"yes"},signalsReady:true})');advance(page,100);targets=page.evaluate('googletag.getConfig("targeting").targeting');check(row,'setSignals retains foreign and automatic country targeting',targets.get('foreign_key')==['preserved']and targets.get('geo_country')==['RS'])
   row['routeContexts']=contexts;check(row,'country is fetched once per real document through intercepted transport',len(row['countryRequests'])==1);check(row,'GAM-only route fixture never starts Prebid demand',not page.evaluate('fixture.calls'))
  elif case=='react-ab-readiness':
   until(page,'fixture.requests.length===1');advance(page,1500);check(row,'latest committed React route owns the first native ad request',row['gam'][0]['page'].get('route_name')==['B']);check(row,'A/B assignment survives managed publisher context',row['gam'][0]['page'].get('Variant')==['B']and row['gam'][0]['page'].get('VersionId')==['managed_native_335'])
   page.evaluate('__reactApi.promo(true)');advance(page,32000);check(row,'a React promo update pauses auctions and GAM refresh',len(row['gam'])==1 and len(page.evaluate('fixture.calls'))==1)
   page.evaluate('__reactApi.promo(false);__reactApi.navigate("A")');until(page,'__reactApi.getState().route==="A"');until(page,'fixture.requests.length===2');advance(page,1500);check(row,'React Activity remount retains one exact ID and one active native GPT slot',page.evaluate('document.querySelectorAll("[id=P1]").length')==1 and len(page.evaluate('fixture.snapshot().nativeSlots'))==1)
   check(row,'new React page retains the same A/B reporting labels',len(row['gam'])==2 and all(gam['page'].get('Variant')==['B']and gam['page'].get('VersionId')==['managed_native_335']for gam in row['gam']));check(row,'generated React adapter reports no errors',not page.evaluate('__reactState.errors'))
   row['react']=page.evaluate('({state:__reactApi.getState(),diagnostics:__reactState,assignment:window.AdVariant?.snapshot?.(),scripts:[...document.scripts].map(script=>script.src)})');page.evaluate('__reactApi.unmount()');advance(page,1000);check(row,'actual React unmount retires all owned slots and pages',page.evaluate('adRuntime.inspect().resources.activePages===0&&adRuntime.inspect().resources.activeSlots===0&&googletag.pubads().getSlots().length===0'))
  elif hold:
   until(page,'fixture.native.length>=2')
   for _ in range(10):
    if len(held)>=2:break
    advance(page,100)
   check(row,'old auction reached real adapters and HTTP before invalidation',len(held)>=2)
   if case=='stale-page-response':page.evaluate('adRuntime.disposePage(__page);__slot.element.remove();fixture.phase="replacement";fixture.offers=[1];window.__page=fixture.begin("B");window.__slot=fixture.register(__page)')
   elif case=='stale-slot-response':page.evaluate('adRuntime.disposeSlot(__slot.handle);__slot.element.remove();fixture.phase="replacement";fixture.offers=[1];window.__slot=fixture.register(__page)')
   elif case=='stale-signals-response':page.evaluate('fixture.phase="replacement";fixture.offers=[1];adRuntime.setSignals(__page,{keywords:{route_name:"B",control_mode:"regular"},signalsReady:true})')
   elif case=='promo-during-auction':page.evaluate('fixture.phase="promo";adRuntime.setSignals(__page,{keywords:{route_name:"B",control_mode:"promo"},signalsReady:true})')
   else:page.evaluate('fixture.phase="consent-pending";fixture.consent(false)')
   for r,body,bidder,prices in held:response(r,body,bidder,prices)
   held.clear()
   advance(page,5000)
   old_ids=page.evaluate('fixture.responses.filter(row=>row.cpm===5||row.cpm===4).map(row=>row.adId)');current=page.evaluate('fixture.snapshot()');row['afterInvalidation']=current
   targeting=json.dumps(current['nativeSlots']);check(row,'retired response IDs never enter the current GPT slot targeting',not any(ad_id in targeting for ad_id in old_ids))
   fresh_responses=sum(bid['cpm']not in [4,5]for bid in current['responses']);check(row,'retired response IDs never enter the owned cache admission pool',current['cache']['trackedBids']<=fresh_responses)
   check(row,'retired response IDs never appear on the GAM wire',not any(ad_id in json.dumps(row['gam'])for ad_id in old_ids))
   if case=='consent-during-auction':check(row,'pending consent blocks every GAM request after the in-flight response',not row['gam'])
   elif case=='promo-during-auction':check(row,'promo GAM dispatch has exact signal and no Prebid targeting',bool(row['gam'])and all(gam['page'].get('control_mode')==['promo']and not any(key.startswith('hb_')for values in gam['slots'].values()for key in values)for gam in row['gam']))
   else:check(row,'replacement sends exactly once with its own fresh bid',len(row['gam'])==1 and row['gam'][0]['phase']=='replacement'and any(values.get('hb_pb')==['1.00']for values in row['gam'][0]['slots'].values()))
  else:
   until(page,'fixture.requests.length>=1');advance(page,1500)
   if case=='promo-operation-cleanup':
    samples=[]
    for step in range(6):
     if step:advance(page,31000)
     until(page,'fixture.requests.length>='+str(step+1));advance(page,300);current=page.evaluate('fixture.snapshot()');resources=current['readiness']['resources'];samples.append({'request':step+1,'pendingOperations':resources.get('pendingOperations')});check(row,'completed promo opportunity releases its managed operation '+str(step+1),resources.get('pendingOperations')==0)
    row['operationSamples']=samples;check(row,'promo refresh performs GAM-only opportunities without any Prebid auction',len(row['gam'])==6 and not page.evaluate('fixture.calls')and all(gam['page'].get('control_mode')==['promo']and not any(key.startswith('hb_')for values in gam['slots'].values()for key in values)for gam in row['gam']));page.evaluate('adRuntime.disposePage(__page);__slot.element.remove()');advance(page,300);check(row,'page cancellation leaves no queued managed operation',page.evaluate('fixture.snapshot().readiness.resources.pendingOperations')==0)
   elif case=='saved-accounts':
    state=page.evaluate('fixture.snapshot()');check(row,'saved base and alias bidder codes survive the actual native auction',{bid['bidder']for bid in state['native']}=={'openx','pubmatic','pm_secondary'})
    check(row,'exact saved PubMatic account IDs survive native base and alias requests',any(bid['bidder']=='pubmatic'and str(bid['params'].get('publisherId'))=='20002'and bid['params'].get('adSlot')=='30003@300x250'for bid in state['native'])and any(bid['bidder']=='pm_secondary'and str(bid['params'].get('publisherId'))=='20004'and bid['params'].get('adSlot')=='40005@300x250'for bid in state['native']))
    check(row,'saved OpenX account ID survives the native request',any(wire['bidder']=='openx'and any(str(imp.get('tagid'))=='10001'for imp in wire['body']['imp'])for wire in row['wire']))
    chains=[wire['body'].get('source',{}).get('ext',{}).get('schain')for wire in row['wire']];check(row,'native request preserves distinct inherited/custom supply chains',{chain['nodes'][0]['sid']for chain in chains if chain}=={'site-primary','account-secondary'})
   elif case=='completed-cache-slot-boundary':
    before=page.evaluate('fixture.snapshot()');row['beforeRetirement']=before;old_p1=[bid['adId']for bid in before['responses']if bid['code']=='P1'];old_p2=[bid['adId']for bid in before['responses']if bid['code']=='P2'and bid['cpm']==4];check(row,'both completed instances retain an unused native secondary bid',bool(old_p1)and bool(old_p2))
    page.evaluate('adRuntime.disposeSlot(__slot.handle);__slot.element.remove();fixture.phase="replacement";fixture.offers=[1];__slot=fixture.register(__page)');until(page,'fixture.requests.length>=2');advance(page,32000);after=page.evaluate('fixture.snapshot()');row['afterRetirement']=after
    p1=[gam['slots']['P1']for gam in row['gam'][1:]if'P1'in gam['slots']];p2=[gam['slots']['P2']for gam in row['gam'][1:]if'P2'in gam['slots']];check(row,'completed old P1 bids never cross into the remounted instance',bool(p1)and all(values.get('hb_pb')==['1.00']and values.get('hb_adid',[None])[0]not in old_p1 for values in p1))
    check(row,'unaffected P2 still selects its eligible cached secondary over a lower fresh bid',any(values.get('hb_pb')==['4.00']and values.get('aq_bid_origin')==['cached']and values.get('hb_adid',[None])[0]in old_p2 for values in p2))
    check(row,'both positions still run native fresh auctions after the scoped retirement',{'P1','P2'}.issubset({bid['code']for bid in after['native']if bid['phase']=='replacement'}))
   elif case in ['cache-on-competition','cache-off-fresh','feedback-cache']:
    page.evaluate('fixture.phase="lower-fresh";fixture.offers=[2]');advance(page,32000);until(page,'fixture.requests.length>=2');page.evaluate('fixture.phase="higher-fresh";fixture.offers=[6]');advance(page,32000);until(page,'fixture.requests.length>=3')
    targets=[next(iter(gam['slots'].values()))for gam in row['gam']];row['primaryTargets']=targets
    check(row,'every refresh creates a distinct real Prebid auction',len({bid['auctionId']for bid in page.evaluate('fixture.native')})>=3)
    expected=['5.00','4.00','6.00']if case!='cache-off-fresh'else['5.00','2.00','6.00'];check(row,'cached and fresh bids compete at expected CPMs',[values.get('hb_pb',[None])[0]for values in targets[:3]]==expected)
    if case!='cache-off-fresh':check(row,'GAM receives actual primary bid provenance',[values.get('aq_bid_origin',[None])[0]for values in targets[:3]]==['fresh','cached','fresh'])
    if case=='feedback-cache':
     advance(page,2000);state=page.evaluate('fixture.snapshot()');by_id={bid['adId']:bid for bid in state['responses']};check(row,'fresh cached then fresh winners all render and become naturally viewable exactly once',[by_id[bid['adId']]['cpm']for bid in state['viewable']]==[5,4,6]and len({bid['adId']for bid in state['viewable']})==3);check(row,'cached feedback honors disabled tracking pixels',not row['trackers'])
   elif case in ['manual-floors','dynamic-floors']:
    if case=='dynamic-floors':page.evaluate('fixture.phase="remote-active";fixture.offers=[4]');advance(page,32000);until(page,'fixture.requests.length>=2')
    state=page.evaluate('fixture.snapshot()');quotes=[bid.get('quote',{})for bid in state['native']if case=='manual-floors'or bid['phase']=='remote-active'];minimum=.5 if case=='manual-floors'else 3
    check(row,'actual native floor quote applies saved manual or validated remote model',bool(quotes)and all(quote.get('currency')=='EUR'and quote.get('floor',0)>=minimum for quote in quotes))
    if case=='dynamic-floors':check(row,'remote model uses credential-free local GET',len(row['model'])==1 and row['model'][0]['method']=='GET'and not any(key in row['model'][0]['headers']for key in ['cookie','authorization','referer']))
   elif case in ['feedback-retirement','feedback-pixels-on']:
    advance(page,2000);row['beforeRetirement']=page.evaluate('fixture.snapshot()');page.evaluate('adRuntime.disposeSlot(__slot.handle);__slot.element.remove()');advance(page,2000);after=page.evaluate('fixture.snapshot()')
    check(row,'real native Prebid renderer is reached by local GAM creative',bool(row['beforeRetirement']['rendered']))
    check(row,'natural GPT viewability reaches the exact native Prebid bid',len(row['beforeRetirement']['viewable'])==1)
    check(row,'viewability tracker transport exactly honors the saved pixel switch',len(row['trackers'])==(2 if case=='feedback-pixels-on'else 0))
    check(row,'retiring the slot clears every live GPT position',not after['nativeSlots']);check(row,'retiring cannot emit a later viewability notification',len(after['viewable'])==len(row['beforeRetirement']['viewable']))
   elif case=='feedback-late-view':
    advance(page,1500);before=page.evaluate('fixture.snapshot()');old_id=before['rendered'][0]['adId'];check(row,'offscreen native creative has not yet been declared viewable',not before['viewable']);row['beforeRetirement']=before
    page.evaluate('adRuntime.disposeSlot(__slot.handle);__slot.element.remove();fixture.phase="replacement";fixture.offers=[1];__slot=fixture.register(__page)');advance(page,3500);after=page.evaluate('fixture.snapshot()');row['afterRetirement']=after
    check(row,'old unviewed bid cannot emit feedback after same-ID replacement',len(after['viewable'])==1 and after['viewable'][0]['adId']!=old_id);check(row,'old unviewed slot cannot emit late pixels',not row['trackers'])
   elif case=='feedback-sibling':
    advance(page,2000);before=page.evaluate('fixture.snapshot()');row['beforeRetirement']=before;check(row,'sibling has rendered but remains naturally unviewed',any(bid['code']=='P2'for bid in before['rendered'])and not any(bid['code']=='P2'for bid in before['viewable']))
    page.evaluate('adRuntime.disposeSlot(__slot.handle);__slot.element.remove();__sibling.element.style.top="0px";dispatchEvent(new Event("scroll"))');advance(page,3500);after=page.evaluate('fixture.snapshot()');row['afterRetirement']=after
    check(row,'retiring P1 preserves the unviewed P2 native feedback admission',sum(bid['code']=='P2'for bid in after['viewable'])==1);check(row,'only live sibling GPT slot remains',len(after['nativeSlots'])==1 and after['nativeSlots'][0]['id']=='P2')
   elif case=='feedback-bfcache':
    advance(page,2000);before=page.evaluate('fixture.snapshot()');check(row,'first native feedback succeeds before parking',len(before['viewable'])==1);page.evaluate('dispatchEvent(new PageTransitionEvent("pagehide",{persisted:true}))');advance(page,30000);page.evaluate('dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));adRuntime.disposeSlot(__slot.handle);__slot.element.remove();fixture.phase="restored";fixture.offers=[1];__slot=fixture.register(__page)');advance(page,3500);after=page.evaluate('fixture.snapshot()');row['beforeParking']=before;row['afterRestoring']=after
    check(row,'native viewability remains available for a fresh instance after persisted lifecycle resume',len(after['viewable'])==2);check(row,'restoring never repeats the old bid feedback',len({bid['adId']for bid in after['viewable']})==2)
    row['qualification']='Controlled persisted lifecycle events with native SDKs; physical browser BFCache restoration is not asserted.'
   elif case=='feedback-bfcache-unviewed':
    advance(page,2000);before=page.evaluate('fixture.snapshot()');check(row,'native creative remains unviewed before suspension',bool(before['rendered'])and not before['viewable']);page.evaluate('dispatchEvent(new PageTransitionEvent("pagehide",{persisted:true}))');advance(page,30000);page.evaluate('dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));__slot.element.style.marginTop="0px";dispatchEvent(new Event("scroll"))');advance(page,3500);after=page.evaluate('fixture.snapshot()');row['beforeParking']=before;row['afterRestoring']=after
    check(row,'retained valid native proof emits its first feedback after persisted lifecycle resume',len(after['viewable'])==1);row['qualification']='Controlled persisted lifecycle with unchanged live DOM; physical BFCache is not asserted.'
   elif case in ['feedback-parked-foreign-request','feedback-parked-render']:
    advance(page,2000);before=page.evaluate('fixture.snapshot()');check(row,'native creative remains unviewed before foreign request while parked',bool(before['rendered'])and not before['viewable']);page.evaluate('fixture.phase="parked";dispatchEvent(new PageTransitionEvent("pagehide",{persisted:true}));fixture.foreignRefresh(googletag.pubads().getSlots()[0])');advance(page,1000);page.evaluate('fixture.phase="restored";dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}));__slot.element.style.marginTop="0px";dispatchEvent(new Event("scroll"))');advance(page,3500);after=page.evaluate('fixture.snapshot()');row['beforeParking']=before;row['afterRestoring']=after
    check(row,'a genuine native slotRequested event occurs while tracking is suspended',any(event['type']=='slotRequested'and event['phase']=='parked'for event in after['events']));check(row,'an unknown native request while parked never reuses old feedback admission',not after['viewable'])
    row['qualification']='Deliberate uncoordinated native refresh, fully intercepted; protects the optional feedback boundary, not a supported publisher ownership pattern.'
   elif case=='feedback-parked-view':
    advance(page,2000);before=page.evaluate('fixture.snapshot()');old_id=before['rendered'][0]['adId'];check(row,'creative is naturally unviewed before parking',not before['viewable']);page.evaluate('fixture.phase="parked";dispatchEvent(new PageTransitionEvent("pagehide",{persisted:true}));__slot.element.style.marginTop="0px";dispatchEvent(new Event("scroll"))');advance(page,2000);parked=page.evaluate('fixture.snapshot()');row['whileParked']=parked
    check(row,'real GPT viewability during parked lifecycle emits no optional native feedback',any(event['type']=='impressionViewable'and event['phase']=='parked'for event in parked['events'])and not parked['viewable']);page.evaluate('fixture.phase="restored";fixture.offers=[1];dispatchEvent(new PageTransitionEvent("pageshow",{persisted:true}))');advance(page,35000);after=page.evaluate('fixture.snapshot()');row['afterRestoring']=after
    check(row,'consumed parked view permits later fresh request on the same GPT object',len(after['viewable'])==1 and after['viewable'][0]['adId']!=old_id);check(row,'later opportunity performs actual fresh Prebid demand',len(after['calls'])>=2)
   elif case=='late-valid-native-render':
    advance(page,130000);before=page.evaluate('fixture.snapshot()');row['beforeLateRender']=before;check(row,'native event history can expire while a targeted bid is still valid',before['nativeEvents']==0 and before['nativePool']>0 and not before['rendered'])
    for pending,body in held_gam:pending.fulfill(status=200,content_type='text/plain; charset=utf-8',headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true'},body=body)
    held_gam.clear();advance(page,3500);after=page.evaluate('fixture.snapshot()');row['afterLateRender']=after;check(row,'valid late creative still renders and reports viewability beyond event-history TTL',len(after['rendered'])==1 and len(after['viewable'])==1)
   elif case=='feedback-churn':
    for index in range(70):
     target=page.evaluate('fixture.rendered.length')+1;page.evaluate('(i)=>{adRuntime.disposePage(__page);__slot.element.remove();fixture.phase="churn-"+i;fixture.offers=[1];__page=fixture.begin("churn-"+i);__slot=fixture.register(__page);}',index);until(page,'fixture.rendered.length>='+str(target))
    page.evaluate('adRuntime.disposePage(__page);__slot.element.remove()');advance(page,1000);after=page.evaluate('fixture.snapshot()');row['retention']=after;native=after['feedback'].get('native',{})
    check(row,'more than native sixty-four-slot capacity genuine renders remain supported across retirement',len(after['rendered'])>=70 and after['feedback']['available']is True);check(row,'retired native feedback slots and owned GPT positions do not accumulate',native.get('retainedSlots')==0 and not after['nativeSlots'])
   elif case=='refresh-schedule':
    advance(page,32000);until(page,'fixture.requests.length>=2');check(row,'first scheduled refresh occurs after thirty seconds',len(row['gam'])==2)
    advance(page,35000);check(row,'next scheduled interval remains sixty seconds rather than resetting to first',len(row['gam'])==2)
    advance(page,27000);check(row,'second scheduled refresh is served after the longer interval',len(row['gam'])==3)
   elif case=='native-retention':
    for index in range(60):page.evaluate('(i)=>{adRuntime.disposePage(__page);__slot.element.remove();fixture.phase="page-"+i;fixture.offers=[1];__page=fixture.begin("page-"+i);__slot=fixture.register(__page);}',index);advance(page,300)
    page.evaluate('adRuntime.disposePage(__page);__slot.element.remove()');advance(page,310000);row['nativeRetention310s']=page.evaluate('fixture.snapshot()');remaining=page.evaluate('Math.max(0,fixture.snapshot().nativeMaxExpiry-Date.now()+5000)');advance(page,int(remaining));row['nativeRetentionPolicy']='Exact configured native history/bid TTLs measured; valid bids retained through original expiry; no heap-wide bound claimed';after=page.evaluate('fixture.snapshot()');row['retention']=after
    check(row,'page churn ends without a live lease, unit or GPT slot',after['inspect']['resources']['activePages']==0 and after['inspect']['resources']['activeSlots']==0 and not after['nativeSlots']and not after['adUnits'])
    if after['nativeSettings']=={'eventHistoryTTL':120,'minBidCacheTTL':0,'minTargetedBidCacheTTL':0}:check(row,'native bid and event collections clear only after their configured and actual original expiry',after['nativeEvents']==0 and after['nativePool']==0)
  row['snapshot']=page.evaluate('fixture.snapshot()');check(row,'no browser execution errors',not row['errors']);row['passed']=True
 except Exception as error:
  row['failure']=str(error);row['traceback']=traceback.format_exc()
  try:row['failureState']=page.evaluate('fixture.snapshot()')
  except Exception:pass
 finally:
  for pending,*_ in held+held_variant+held_gam:
   try:pending.abort()
   except Exception:pass
  context.close()
 return row

def assert_registered_head(manifest):
 assert manifest.get('runtimeSuffix','335')in ['335','3351','3352','3353','3354','336','3361'];root=Path(manifest['candidateRoot']);head=subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip();assert head==manifest['candidateCommit'],'Registered source HEAD changed after preparation.'
 script="import{pathToFileURL}from'node:url';import{resolve}from'node:path';const root=process.argv[1];const m=await import(pathToFileURL(resolve(root,'scripts/prepare-runtime'+process.argv[2]+'.mjs')));console.log(JSON.stringify(await m['runtime'+process.argv[2]+'Source'](root)));"
 actual=json.loads(subprocess.check_output(['node','--input-type=module','-e',script,str(root),manifest.get('runtimeSuffix','335')],cwd=root,text=True));assert actual==manifest['source'],'Registered exact source closure changed.';return{'head':head,'codeSha256':actual['codeSha256']}

def main():
 parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--fixtures',type=Path,required=True);parser.add_argument('--out',type=Path,required=True);parser.add_argument('--cases',default=','.join(CASES));parser.add_argument('--programs',default='ads.js,ads.min.js');parser.add_argument('--known-old-controls',action='store_true');args=parser.parse_args();folder=args.fixtures.resolve();manifest=json.loads((folder/'manifest.json').read_text())
 assert manifest['kind']in ['independent-unregistered-managed-monetization-qa','independent-managed-monetization-qa']and not manifest['productionReady']
 if manifest['registered']:
  assert manifest['registration']['descriptor']['codeSha256']==manifest['source']['codeSha256']==manifest['registration']['release']['codeSha256'];assert manifest['registration']['kitComponents'];assert_registered_head(manifest)
 for path,digest in manifest['files'].items():assert hashlib.sha256((folder/path).read_bytes()).hexdigest()==digest,path
 ab=None
 if 'react-ab-readiness'in args.cases.split(','):
  ab=json.loads((folder/'react-ab/manifest.json').read_text());assert ab['sourceSha256']==manifest['source']['codeSha256']
  for path,digest in ab['files'].items():assert hashlib.sha256((folder/'react-ab'/path).read_bytes()).hexdigest()==digest,path
 known_controls={'3.35.0':'c7497e130ef9a1b527df608b40e27ad1e5b3676e5108544d021d4c28b1421d6c','3.35.1':'efb2efc39a1c573c3e9b58e0026d827d758b2a1a441ca88b601689926109aa2c'}
 if args.known_old_controls:assert known_controls.get(manifest.get('runtimeVersion','3.35.0'))==manifest['source']['codeSha256'],'Known-old controls require the exact frozen3350/c749 or3351/efb source;3352 and later cannot omit this case.'
 report={'schemaVersion':1,'scope':__doc__,'runnerSha256':hashlib.sha256(Path(__file__).read_bytes()).hexdigest(),'runnerCommit':subprocess.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip(),'productionReady':False,'registered':manifest['registered'],'registration':manifest.get('registration'),'sourceHead':manifest['candidateCommit'],'runtimeVersion':manifest.get('runtimeVersion','3.35.0'),'networkPassThrough':0,'candidateSource':manifest['source'],'prebidSha256':manifest['nativeBuild']['buildSha256'],'gpt':manifest['gpt'],'reactAb':ab,'cases':[],'notApplicableCases':[],'regressionControls':[]}
 with sync_playwright()as p:
  browser=p.chromium.launch(headless=True)
  for case in args.cases.split(','):
   assert case in CASES
   if case=='native-gpt-cmp-delay'and args.known_old_controls:
    report['regressionControls'].append({'case':case,'runtimeVersion':manifest.get('runtimeVersion','3.35.0'),'sourceSha256':manifest['source']['codeSha256'],'executed':False,'passed':False,'fullAcceptance':False,'reason':'Known unfixed native GPT consent-delay scheduling defect. Historical ordinary baseline only; requires3.35.2 correction and native qualification.'});continue
   if case=='promo-operation-cleanup'and manifest.get('runtimeVersion','3.35.0')not in ['3.35.1','3.35.2','3.35.3','3.35.4','3.36.0','3.36.1']:
    report['notApplicableCases'].append({'case':case,'reason':'Exact pending-operation cleanup counter and fix are introduced in3.35.1;3.35.0 retains its historical behavior.'});continue
   for program in args.programs.split(','):
    result=run(browser,folder,manifest,case,program);report['cases'].append(result);print(case,program,'PASS'if result['passed']else'FAIL '+result.get('failure',''),flush=True)
  browser.close()
 if manifest['registered']:report['registeredAfter']=assert_registered_head(manifest)
 for path,digest in manifest['files'].items():assert hashlib.sha256((folder/path).read_bytes()).hexdigest()==digest,path
 report['passed']=all(row['passed']for row in report['cases']);report['fullAcceptance']=report['passed']and not report['regressionControls']and set(args.cases.split(','))==set(CASES)and set(args.programs.split(','))=={'ads.js','ads.min.js'};args.out.parent.mkdir(parents=True,exist_ok=True);args.out.write_text(json.dumps(report,indent=2));raise SystemExit(0 if report['passed']else 1)
if __name__=='__main__':main()
