"""Managed display lifecycle against exact compiler output and pinned real GPT.

Every request is locally fulfilled or aborted. Synthetic GAM204 responses prove
request serialization and lifecycle isolation, not campaign choice or revenue.
An adversarial callback case explicitly injects a late event into a registered
handler; it does not claim a filled Google creative was delivered.
"""
import argparse
import gzip
import hashlib
import json
import os
from datetime import datetime, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit

ROOT = Path(__file__).resolve().parent.parent
ORIGIN = 'https://managed-display.example.invalid'
NOW = datetime(2026, 12, 11, 12, tzinfo=timezone.utc)
CASES = ['pending-cmp', 'pending-signals', 'promo-initial', 'refresh-pause-resume',
         'route-transitions', 'same-id-stale-dispose', 'queued-gpt', 'setter-reentry',
         'late-old-callback', 'lazy-dispose', 'invalid-duplicate-id', 'cleanup-100',
         'document-marker', 'foreign-gpt-services', 'two-slot-dispose-reentry', 'equivalent-signals',
         'slot-consent-deadline', 'business-wait-not-cmp']
MOBILE_CASES = ['promo-initial', 'route-transitions', 'lazy-dispose']
REACT_CASE = 'react-strict-mode'
HTML_CASE = 'html-kit-signals'
GPT_PINS = {
    'gpt.js': '191a966badfa74f0064003bc3949bc949396ebc8c774474286cc1038cb2ac8fb',
    'pubads_impl.js': '9668d31c0c7eea2594ca5c81dba40fe7834299412308a56ccbd6ec499f687c10',
}

SETUP = r'''
(()=>{
 window.__phase='boot';window.__dispatch=[];window.__definitions=[];window.__destroyed=[];
 window.__listeners=[];window.__unexpectedPrebid=0;window.__pages={};window.__leases={};
 window.__observerRecords=[];window.__reentry=null;window.__destroyReentry=null;window.__destroyObserved=[];let nativeSerial=0,nodeSerial=0;
 const nativeIds=new WeakMap(),deadSlots=new WeakSet();window.__lateWrites=[];
 window.pbjs={que:[],requestBids(){__unexpectedPrebid++;throw Error('Managed GAM-only called Prebid');}};
 const NativeIO=window.IntersectionObserver;
 if(NativeIO)window.IntersectionObserver=class extends NativeIO{
  constructor(cb,options){super(cb,options);this.qaTargets=new Set();__observerRecords.push(this);}
  observe(node){this.qaTargets.add(node);return super.observe(node);}
  unobserve(node){this.qaTargets.delete(node);return super.unobserve(node);}
  disconnect(){this.qaTargets.clear();return super.disconnect();}
 };
 let consentReady=false,nextCmpListener=0;const cmpListeners=new Map();
 const consent=()=>consentReady?{gdprApplies:false,listenerId:1,eventStatus:'useractioncomplete',cmpStatus:'loaded'}:
  {gdprApplies:true,listenerId:1,eventStatus:'cmpuishown',cmpStatus:'loaded'};
 window.__tcfapi=(command,version,cb,parameter)=>{
  if(command==='addEventListener'){const id=++nextCmpListener;cmpListeners.set(id,cb);cb({...consent(),listenerId:id},true);}
  else if(command==='getTCData')cb(consent(),true);
  else if(command==='ping')cb({cmpLoaded:true,gdprApplies:!consentReady,cmpStatus:'loaded'},true);
  else if(command==='removeEventListener'){const removed=cmpListeners.delete(parameter);cb(removed);}
  else cb(false);
 };
 window.__setConsent=ready=>{consentReady=ready;for(const [id,cb] of cmpListeners)cb({...consent(),listenerId:id},true);};
 window.__cmpListenerCount=()=>cmpListeners.size;
 const values=target=>Object.fromEntries(target.getTargetingKeys().map(key=>[key,target.getTargeting(key).slice()]));
 window.googletag={cmd:[()=>{
  const service=googletag.pubads(),define=googletag.defineSlot,destroy=googletag.destroySlots;
  googletag.defineSlot=function(path,sizes,id){
   const slot=define.apply(this,arguments);if(!slot)return slot;
   const serial=++nativeSerial;nativeIds.set(slot,serial);
   __definitions.push({id,serial,path,sizes,at:Date.now()});
   for(const name of ['setTargeting','setConfig']){
    if(typeof slot[name]!=='function')continue;const original=slot[name];
    slot[name]=function(){
     if(deadSlots.has(slot))__lateWrites.push({id,serial,name});
     const result=original.apply(this,arguments);
     const callback=window.__reentry;
     if(callback){window.__reentry=null;callback();}
     return result;
    };
   }
   return slot;
  };
  googletag.destroySlots=function(list){
   for(const slot of list||service.getSlots()){deadSlots.add(slot);__destroyed.push({id:slot.getSlotElementId(),serial:nativeIds.get(slot)});}
   const callback=window.__destroyReentry;
   if(callback){window.__destroyReentry=null;__destroyObserved.push(__observerRecords.reduce((sum,item)=>sum+item.qaTargets.size,0));callback();}
   return destroy.apply(this,arguments);
  };
  const refresh=service.refresh;
  service.refresh=function(list,options){
   const slots=list||service.getSlots();
   __dispatch.push({phase:__phase,at:Date.now(),page:values(service),slots:slots.map(slot=>({id:slot.getSlotElementId(),
    serial:nativeIds.get(slot),path:slot.getAdUnitPath(),dead:deadSlots.has(slot),values:values(slot)}))});
   return refresh.apply(this,arguments);
  };
  const add=service.addEventListener,remove=service.removeEventListener;
  service.addEventListener=function(type,callback){__listeners.push({type,callback,active:true});return add.apply(this,arguments);};
  service.removeEventListener=function(type,callback){for(const row of __listeners)if(row.type===type&&row.callback===callback)row.active=false;return remove.apply(this,arguments);};
 }]};
 window.__keywords=(route,mode='regular')=>({route_name:route,category:route,control_mode:mode});
 window.__begin=(name,ready=true,mode='regular')=>{
  __pages[name]=adRuntime.beginPage({key:name,keywords:__keywords(name,mode),signalsReady:ready});return !!__pages[name];
 };
 window.__register=(pageName,id='P1',label=id,top=0)=>{
  const node=document.createElement('div');node.id=id;node.dataset.qaMount=String(++nodeSerial);
  node.style.cssText='width:100%;min-height:250px;margin-top:'+top+'px';document.body.append(node);
  const lease={handle:null,node,page:__pages[pageName]};__leases[label]=lease;
  lease.handle=adRuntime.registerSlot(__pages[pageName],{id,element:node});return !!lease.handle;
 };
 window.__dispose=(label,remove=true)=>{const lease=__leases[label];if(!lease)return;adRuntime.disposeSlot(lease.handle);if(remove)lease.node.remove();};
 window.__disposePage=name=>{adRuntime.disposePage(__pages[name]);};
 window.__signal=(name,ready,mode='regular',extra={})=>adRuntime.setSignals(__pages[name],{keywords:{...__keywords(name,mode),...extra},signalsReady:ready});
 window.__stats=()=>({inspect:adRuntime.inspect(),dispatch:__dispatch,definitions:__definitions,destroyed:__destroyed,destroyObserved:__destroyObserved,lateWrites:__lateWrites,
  liveGpt:googletag.pubadsReady?googletag.pubads().getSlots().map(slot=>({id:slot.getSlotElementId(),serial:nativeIds.get(slot),values:values(slot),
   sizes:slot.getSizes(innerWidth,innerHeight).map(size=>typeof size==='string'?size:[size.getWidth(),size.getHeight()])})):[],
  observed:__observerRecords.reduce((sum,item)=>sum+item.qaTargets.size,0),cmpListeners:__cmpListenerCount(),unexpectedPrebid:__unexpectedPrebid});
 window.__injectOldRender=slot=>{for(const row of __listeners)if(row.type==='slotRenderEnded'&&row.active)row.callback({slot,isEmpty:false,size:[300,250],lineItemId:12345,creativeId:12345});};
})();
'''


def require(result, label, condition):
    result['checks'].append({'label': label, 'passed': bool(condition)})
    assert condition, label


def advance(page, milliseconds):
    # Native IO/render delivery needs a real rendering opportunity as well as
    # the virtual clock. No response is fetched from a real ad endpoint.
    while milliseconds > 0:
        step = min(milliseconds, 500)
        page.clock.run_for(step)
        milliseconds -= step
        page.wait_for_timeout(3)


def advance_to_observed_deadline(page, deadline):
    # The auto-running browser clock can advance less than the sum requested by
    # run_for. Measure the clock used by the native dispatch instead of assuming
    # those requested increments reached a refresh observation milestone.
    started = page.evaluate('Date.now()')
    assert deadline - started <= 31000, 'Refresh observation exceeds one bounded interval'
    observed = started
    for _ in range(100):
        if observed >= deadline:
            break
        advance(page, min(500, deadline - observed))
        observed = page.evaluate('Date.now()')
    assert deadline <= observed < deadline + 300, 'Refresh observation escaped its bounded milestone'
    return {'startedAtMs': started, 'deadlineAtMs': deadline, 'observedAtMs': observed}


def wait_native_gpt(page):
    # The SDK is an asynchronously parsed real network resource even though its
    # bytes are fulfilled locally. Its readiness is independent of our virtual
    # ad timers. Fence that external setup milestone rather than racing it.
    for _ in range(150):
        if page.evaluate('window.googletag?.apiReady===true&&typeof googletag.getConfig==="function"&&typeof googletag.pubads==="function"'):
            return
        page.clock.run_for(100)
        page.wait_for_timeout(10)
    raise AssertionError('Pinned native GPT did not reach its public apiReady milestone')


def advance_observed_cmp_wait(page, milliseconds):
    # Registration only queues the serving pump. Start this deadline probe at
    # the observable owned CMP wait, not at registration or SDK setup. Measure
    # elapsed performance time (the metrics' own clock) because an auto-running
    # Playwright clock can otherwise advance less than the requested run_for.
    state = None
    for _ in range(100):
        state = page.evaluate('({pending:adRuntime.inspect().resources.pendingConsentCallbacks,at:performance.now()})')
        if state['pending'] == 1:
            break
        page.clock.run_for(10)
        page.wait_for_timeout(2)
    else:
        raise AssertionError('Eligible owned demand never entered its CMP wait')
    start, end = state['at'], state['at']
    for _ in range(20):
        if end - start >= milliseconds:
            break
        advance(page, min(500, milliseconds - (end - start)))
        end = page.evaluate('performance.now()')
    assert milliseconds <= end - start < milliseconds + 300, 'Observed CMP deadline probe escaped its bounded interval'
    return {'startedAtMs': start, 'endedAtMs': end, 'observedMs': end - start}


def decode_gam(request):
    query = parse_qs(urlsplit(request.url).query)
    if request.method == 'POST' and request.post_data:
        query.update(parse_qs(request.post_data))
    ids = query.get('dids', [''])[0].split('~')
    fields = query.get('prev_scp', [''])[0].split('|')
    return {'page': parse_qs(query.get('cust_params', [''])[0]),
            'slots': {ids[i]: parse_qs(value) for i, value in enumerate(fields) if i < len(ids)},
            'sizes': query.get('sz', []) or query.get('prev_iu_szs', [])}


def fields(rows):
    return [dict(row['page'], **slot) for row in rows for slot in row['slots'].values()]


def check_base(result, state):
    require(result, 'no uncaught browser errors', not result['errors'])
    require(result, 'managed GAM-only makes zero Prebid API calls', state['unexpectedPrebid'] == 0)
    require(result, 'no SSP or Prebid script request', not [url for url in result['network']
            if any(word in url.lower() for word in ['rtb.openx', 'hbopenbid.pubmatic', '/prebid.js'])])
    require(result, 'every native request contains explicit live owned slots',
            all(row['slots'] and all(not slot['dead'] for slot in row['slots']) for row in state['dispatch']))
    require(result, 'GAM serialized only synthetic inventory', all('/12345/managed-pilot/' in slot['path']
            for row in state['dispatch'] for slot in row['slots']))
    require(result, 'native wire never contains commercial bid targeting',
            all(not any(key.startswith('hb_') and value for key, value in item.items()) for item in fields(result['gamWire'])))
    first = sum(item.get('aq_page_request') == ['first'] for item in fields(result['gamWire']))
    require(result, 'at most one first marker per document', first <= 1)


def run(browser, fixture, gpt, program, case, width=1440):
    manifest, read = fixture
    result = {'name': case, 'program': program, 'width': width, 'checks': [], 'gamWire': [],
              'network': [], 'blocked': [], 'errors': [], 'qualification': manifest['qualification']}
    context = browser.new_context(viewport={'width': width, 'height': 900}, timezone_id='UTC', service_workers='block')
    page = context.new_page()
    page.on('pageerror', lambda error: result['errors'].append(str(error)))
    pending_gpt, held_gam = [], []

    def route(route):
        request, url = route.request, route.request.url
        result['network'].append(url)
        if url == ORIGIN + '/fixture':
            if case == REACT_CASE:
                route.fulfill(content_type='text/html', body='<!doctype html><html><head>'
                    '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">'
                    '<style>#P1{min-height:250px}</style><script defer src="/react-kit.js"></script>'
                    '</head><body style="margin:0"><div id="app"></div></body></html>')
            elif case == 'foreign-gpt-services':
                route.fulfill(content_type='text/html', body='<!doctype html><html><head>'
                    '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">'
                    '<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>'
                    '</head><body style="margin:0"></body></html>')
            else:
                route.fulfill(content_type='text/html', body='<!doctype html><html><head>'
                    '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">'
                    '<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>'
                    '<script defer src="/ads.js"></script></head><body style="margin:0"></body></html>')
        elif url == ORIGIN + '/ads.js':
            route.fulfill(content_type='application/javascript', body=read(program))
        elif url == ORIGIN + '/min-height.css':
            route.fulfill(content_type='text/css', body=read('min-height.css'))
        elif manifest.get('htmlFixture') and url.startswith(ORIGIN + '/integration/'):
            relative = urlsplit(url).path.lstrip('/')
            record = manifest['htmlFixture']['resources'].get(relative)
            if record:
                route.fulfill(content_type='text/html' if relative.endswith('.html') else 'application/javascript', body=read(record['path']))
            else:
                result['blocked'].append(url)
                route.abort()
        elif url == ORIGIN + '/react-kit.js' and manifest.get('reactFixture'):
            route.fulfill(content_type='application/javascript', body=read(manifest['reactFixture']['bundle']))
        elif url in gpt:
            if case == 'queued-gpt' and url.endswith('/gpt.js'):
                pending_gpt.append((route, gpt[url]))
            else:
                route.fulfill(content_type='application/javascript', body=gpt[url])
        elif '/gampad/ads?' in url:
            result['gamWire'].append({'phase': page.evaluate('window.__phase'), **decode_gam(request)})
            if case == 'late-old-callback' and not held_gam and page.evaluate('window.__holdGam===true'):
                held_gam.append(route)
            else:
                route.fulfill(status=204, body='')
        else:
            result['blocked'].append(url)
            route.abort()

    page.route('**/*', route)
    page.add_init_script(SETUP)
    if case == REACT_CASE:
        page.add_init_script('window.__REACT_KIT_OPTIONS='+json.dumps({'runtimeUrl': ORIGIN + '/ads.js',
            'positionId': 'P1', 'signalKey': 'control_mode', 'initialReady': False, 'initialMode': 'promo', 'pageKey': 'A'})+';')
    page.clock.install(time=NOW)
    try:
        page.goto(ORIGIN + ('/integration/html/index.html' if case == HTML_CASE else '/fixture'), wait_until='domcontentloaded')
        if case == 'foreign-gpt-services':
            wait_native_gpt(page)
            result['foreignBeforeEnable'] = page.evaluate('({pubadsReady:googletag.pubadsReady,config:googletag.getConfig("disableInitialLoad"),slots:googletag.pubads().getSlots().length})')
            page.evaluate('googletag.enableServices()')
            result['foreignAfterEnable'] = page.evaluate('({pubadsReady:googletag.pubadsReady,config:googletag.getConfig("disableInitialLoad"),slots:googletag.pubads().getSlots().length})')
            page.add_script_tag(url=ORIGIN + '/ads.js')
        page.wait_for_function('window.adRuntime&&adRuntime.protocol==="managed-display-v1"')
        if case != 'queued-gpt':
            wait_native_gpt(page)
        if case not in ['pending-cmp', 'cleanup-100', 'slot-consent-deadline', 'business-wait-not-cmp']:
            page.evaluate('__setConsent(true)')

        if case == HTML_CASE:
            page.wait_for_function('typeof window.updatePublisherAdSignals==="function"')
            advance(page, 3000)
            require(result, 'actual generated HTML installer defaults to waiting for publisher signals', not result['gamWire'])
            accepted = page.evaluate("updatePublisherAdSignals({keywords:{control_mode:'promo',category:'HTML'},signalsReady:true})")
            require(result, 'actual generated HTML signal driver accepts current signals', accepted is True)
            advance(page, 2500)
            require(result, 'actual generated HTML module sends one native promo request', len(result['gamWire']) == 1)
            require(result, 'actual HTML driver replaces the GAM context with exact supplied signals',
                    all(item.get('control_mode') == ['promo'] and item.get('category') == ['HTML'] for item in fields(result['gamWire'])))
            page.evaluate("updatePublisherAdSignals({keywords:{control_mode:'regular',category:'HTML'},signalsReady:true});window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}))")
            advance(page, 35000)
            require(result, 'synthetic persisted pagehide parks requests without destroying the HTML lease',
                    len(result['gamWire']) == 1 and len(page.evaluate('__stats().liveGpt')) == 1)
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}))")
            advance(page, 500)
            require(result, 'synthetic pageshow does not count frozen time as refresh dwell', len(result['gamWire']) == 1)
            advance(page, 35000)
            require(result, 'HTML lease resumes a natural GAM request after synthetic restore', len(result['gamWire']) >= 2)
            require(result, 'actual HTML installer loads GPT and runtime only once',
                    result['network'].count('https://securepubads.g.doubleclick.net/tag/js/gpt.js') == 1
                    and result['network'].count(ORIGIN + '/ads.js') == 1)
            count = len(result['gamWire'])
            page.evaluate("window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:false}))")
            advance(page, 35000)
            state = page.evaluate('__stats()')
            require(result, 'actual HTML nonpersisted cleanup disposes all owned native resources',
                    all(state['inspect']['resources'][key] == 0 for key in ['activePages', 'activeSlots', 'activeTimers', 'observedElements'])
                    and not state['liveGpt'] and state['observed'] == 0)
            require(result, 'HTML cleanup leaves no delayed request', len(result['gamWire']) == count)
            result['syntheticPageTransitionEvents'] = True
            result['physicalBFCacheQualified'] = False
            result['htmlIdentity'] = manifest['htmlFixture']

        elif case == 'foreign-gpt-services':
            require(result, 'foreign GPT services were enabled with zero existing slots', result['foreignAfterEnable']['slots'] == 0)
            require(result, 'foreign GPT has no wrapper ownership flag', page.evaluate('window.__ADS_GPT_SERVICES_ENABLED===undefined'))
            page.evaluate("__begin('A');__register('A')")
            advance(page, 2500)
            state = page.evaluate('__stats()')
            result['foreignAfterManagedAttempt'] = page.evaluate('({pubadsReady:googletag.pubadsReady,config:googletag.getConfig("disableInitialLoad"),slots:googletag.pubads().getSlots().length})')
            require(result, 'already-enabled foreign GPT fails closed before any GAM request', not result['gamWire'])
            require(result, 'unsafe foreign initial-load ownership is diagnosed', state['inspect']['phase'] == 'failed' and state['inspect']['totals']['errors'] > 0)

        elif case == REACT_CASE:
            page.wait_for_function('window.__REACT_KIT_TEST&&__REACT_KIT_TEST.getState')
            advance(page, 3000)
            require(result, 'actual React kit keeps unknown publisher signals pending', not result['gamWire'])
            page.evaluate('__REACT_KIT_TEST.setReady(true)')
            advance(page, 2500)
            require(result, 'actual StrictMode kit sends one initial request when signals become ready', len(result['gamWire']) == 1)
            require(result, 'actual generated kit supplies the exact current promo targeting',
                    all(item.get('control_mode') == ['promo'] and item.get('route_name') == ['A'] for item in fields(result['gamWire'])))
            page.evaluate("__REACT_KIT_TEST.remount({ready:true,mode:'promo',pageKey:'A2'})")
            advance(page, 2500)
            require(result, 'StrictMode provider remount with already-ready GPT sends one fresh request', len(result['gamWire']) == 2)
            page.evaluate('__REACT_KIT_TEST.showSlot(false)')
            advance(page, 1000)
            require(result, 'actual React slot cleanup removes its native GPT slot', not page.evaluate('__stats().liveGpt'))
            page.evaluate('__REACT_KIT_TEST.showSlot(true)')
            advance(page, 2500)
            require(result, 'StrictMode slot remount with ready provider sends only one fresh request', len(result['gamWire']) == 3)
            page.evaluate("__REACT_KIT_TEST.rapidNavigate(['B','A2'])")
            advance(page, 2500)
            require(result, 'same-stack B A navigation never dispatches the intermediate stale page',
                    len(result['gamWire']) == 4 and fields(result['gamWire'])[-1].get('route_name') == ['A2'])
            require(result, 'actual React kit reports no stale-lease or duplicate-ID error', page.evaluate('__REACT_KIT_TEST.errors.length') == 0)
            for name in ['B', 'A2']:
                page.evaluate('__REACT_KIT_TEST.navigate('+json.dumps(name)+')')
                advance(page, 2500)
                require(result, 'actual React navigation targets current '+name, fields(result['gamWire'])[-1].get('route_name') == [name])
            require(result, 'all actual React mounts use one GPT and one runtime script',
                    result['network'].count('https://securepubads.g.doubleclick.net/tag/js/gpt.js') == 1
                    and result['network'].count(ORIGIN + '/ads.js') == 1)
            before = len(result['gamWire'])
            page.evaluate('__REACT_KIT_TEST.unmount()')
            advance(page, 35000)
            state = page.evaluate('__stats()')
            require(result, 'actual React root unmount releases all active owned resources',
                    all(state['inspect']['resources'][key] == 0 for key in ['activePages', 'activeSlots', 'activeTimers', 'observedElements'])
                    and not state['liveGpt'] and state['observed'] == 0)
            require(result, 'actual React teardown leaves no delayed ad request', len(result['gamWire']) == before)
            result['reactIdentity'] = manifest['reactFixture']['identity']

        elif case == 'pending-cmp':
            page.evaluate("__phase='cmp-pending';__begin('A');__register('A')")
            advance(page, 10000)
            require(result, 'unknown CMP beyond configured deadline sends no GAM request', not result['gamWire'])
            page.evaluate("__phase='cmp-ready';__setConsent(true)")
            advance(page, 2000)
            require(result, 'actual CMP decision releases one initial request', len(result['gamWire']) == 1)

        elif case == 'slot-consent-deadline':
            fixture_config = json.loads(read('config.json'))['managedDisplay']
            budgets = {unit['id']: unit.get('cmpTimeoutMs') for unit in fixture_config['units']}
            require(result, 'actual fixture has P1 budget1000 and lazy P2/global budget5000',
                    budgets == {'P1': 1000, 'P2': 5000} and fixture_config['cmpTimeoutMs'] == 5000)
            page.evaluate("__phase='first-slot-cmp-pending';__begin('A');__register('A','P1','first');__register('A','P2','later',3000)")
            observed = advance_observed_cmp_wait(page, 1200)
            require(result, 'actual observed CMP wait is1200–1500ms, below unrelated5000ms budget',
                    1200 <= observed['observedMs'] < 1500)
            require(result, 'crossing P1 consent deadline does not grant permission', not result['gamWire'])
            page.evaluate("__phase='first-slot-cmp-decided';__setConsent(true)")
            advance(page, 2000)
            require(result, 'real CMP decision releases only the eligible P1 request',
                    len(result['gamWire']) == 1 and list(result['gamWire'][0]['slots']) == ['P1'])
            require(result, 'consent wait uses actual P1 budget rather than unrelated lazy/global budget',
                    all(item.get('aq_consent_wait') == ['timeout'] for item in fields(result['gamWire'])))
            result['consentBudgets'] = {'units': budgets, 'global': fixture_config['cmpTimeoutMs']}
            result['observedCmpWait'] = observed

        elif case == 'business-wait-not-cmp':
            page.evaluate("__phase='business-status-pending';__begin('A',false);__register('A')")
            advance(page, 1200)
            require(result, 'startup CMP delay while business status is unknown creates no ad demand', not result['gamWire'])
            page.evaluate('__setConsent(true)')
            advance(page, 3000)
            require(result, 'known CMP permission still waits for publisher business readiness', not result['gamWire'])
            require(result, 'resolved business status is accepted', page.evaluate("__signal('A',true,'regular')") is True)
            advance(page, 2000)
            require(result, 'business readiness releases one initial GAM request', len(result['gamWire']) == 1)
            require(result, 'business-status delay is excluded from CMP wait',
                    all(item.get('aq_consent_wait') == ['lt_500'] for item in fields(result['gamWire'])))
            require(result, 'overall first-request timing still includes the business-status delay',
                    all(item.get('aq_first_request') == ['3000_plus'] for item in fields(result['gamWire'])))

        elif case == 'pending-signals':
            page.evaluate("__phase='signal-pending';__pages.A=adRuntime.beginPage({key:'A',keywords:__keywords('A')});__register('A')")
            advance(page, 5000)
            require(result, 'signalsReady false sends no request despite ready CMP', not result['gamWire'])
            require(result, 'current signal update is accepted', page.evaluate("__signal('A',true,'promo')") is True)
            advance(page, 2000)
            require(result, 'ready signal releases exactly one request', len(result['gamWire']) == 1)
            require(result, 'first wire carries current promo signal', all(item.get('control_mode') == ['promo'] for item in fields(result['gamWire'])))
            page.evaluate("adRuntime.setSignals(__pages.A,{keywords:__keywords('A','regular')})")
            advance(page, 35000)
            require(result, 'omitted signalsReady on replacement returns to pending safely', len(result['gamWire']) == 1)

        elif case == 'promo-initial':
            page.evaluate("__phase='promo';__begin('A',true,'promo');__register('A')")
            advance(page, 2000)
            require(result, 'matching promo still sends one real GAM request', len(result['gamWire']) == 1)
            require(result, 'promo signal is serialized on native GAM wire', all(item.get('control_mode') == ['promo'] for item in fields(result['gamWire'])))
            state = page.evaluate('__stats()')
            require(result, 'responsive native size matches desktop or mobile map',
                    len(state['liveGpt']) == 1 and state['liveGpt'][0]['sizes'] == [[728, 90] if width >= 1024 else [300, 250]])

        elif case == 'equivalent-signals':
            page.evaluate("""()=>{
              __phase='equivalent-signals';__begin('A');__register('A');
              window.__equivalentUpdates=0;window.__equivalentRejected=0;
              const timer=setInterval(()=>{
                const keywords=__equivalentUpdates%2
                  ?{control_mode:['regular','regular'],category:['A'],route_name:'A'}
                  :{category:'A',route_name:['A'],control_mode:'regular'};
                if(adRuntime.setSignals(__pages.A,{keywords,signalsReady:true})!==true)__equivalentRejected++;
                if(++__equivalentUpdates===100)clearInterval(timer);
              },50);
            }""")
            advance(page, 5000)
            require(result, '100 fresh normalized-equivalent objects are accepted',
                    page.evaluate('__equivalentUpdates===100&&__equivalentRejected===0'))
            dispatches = page.evaluate('__dispatch')
            require(result, 'equivalent updates never delay or duplicate the initial native request', len(dispatches) == 1)
            initial_at = dispatches[0]['at']
            result['refreshMilestones'] = [advance_to_observed_deadline(page, initial_at + 31000)]
            dispatches = page.evaluate('__dispatch')
            require(result, 'equivalent React-style signal objects preserve the first refresh deadline',
                    len(dispatches) == 2)
            # Each successful native call starts the next dwell/gap interval.
            # Keep a full 31s observation window after the actual first refresh,
            # including its 1000ms scheduling allowance; do not accumulate two
            # polling delays against the initial request's clock.
            first_refresh_at = dispatches[1]['at']
            result['refreshMilestones'].append(advance_to_observed_deadline(page, first_refresh_at + 31000))
            dispatches = page.evaluate('__dispatch')
            require(result, 'equivalent objects preserve the second natural refresh deadline', len(dispatches) == 3)
            gaps = [current['at'] - previous['at'] for previous, current in zip(dispatches, dispatches[1:])]
            result['refreshGapsMs'] = gaps
            require(result, 'each natural refresh respects the 30s minimum and one 1s scheduling allowance',
                    len(gaps) == 2 and all(30000 <= gap <= 31000 for gap in gaps))
            require(result, 'native refresh counters remain initial0 then1 then2',
                    [slot['values'].get('refresh_count') for row in dispatches for slot in row['slots']] == [['0'], ['1'], ['2']])
            require(result, 'all three real GAM requests carry the same complete current context',
                    len(result['gamWire']) == 3 and all(item.get('route_name') == ['A']
                        and item.get('category') == ['A'] and item.get('control_mode') == ['regular']
                        for item in fields(result['gamWire'])))
            result['equivalentUpdates'] = 100

        elif case == 'refresh-pause-resume':
            page.evaluate("__phase='promo';__begin('A',true,'promo');__register('A')")
            advance(page, 65000)
            require(result, 'matching pause survives two refresh deadlines without another GAM request', len(result['gamWire']) == 1)
            resume_at = page.evaluate("__phase='regular';__signal('A',true,'regular');Date.now()")
            advance(page, 35000)
            regular = [row for row in page.evaluate('__dispatch') if row['phase'] == 'regular']
            require(result, 'normal signal resumes a natural refresh opportunity', bool(regular))
            require(result, 'signal update does not synchronously force a refresh', all(row['at'] > resume_at for row in regular))
            counts = [slot['values'].get('refresh_count') for row in regular for slot in row['slots']]
            require(result, 'paused refresh does not spend request counters', counts == [[str(i + 1)] for i in range(len(counts))])

        elif case in ['route-transitions', 'document-marker']:
            for index, name in enumerate(['A', 'B', 'A2']):
                if index:
                    previous = ['A', 'B'][index - 1]
                    page.evaluate(f"__disposePage('{previous}');__leases['{previous}'].node.remove()")
                page.evaluate(f"__phase='{name}';__begin('{name}');__register('{name}','P1','{name}')")
                advance(page, 2000)
            require(result, 'A B A remounts each get exactly one request', len(result['gamWire']) == 3)
            require(result, 'each route replaces old context on actual wire',
                    [item.get('route_name') for item in fields(result['gamWire'])] == [['A'], ['B'], ['A2']])
            if case == 'document-marker':
                markers = [item.get('aq_page_request') for item in fields(result['gamWire'])]
                require(result, 'SPA route changes never rearm document first marker', markers == [['first'], ['other'], ['other']])
                page.evaluate("__signal('A2',true,'regular',{category:'New'})")
                # Full replacement removes all old extra keys, including those
                # not present in the next complete keyword object.
                page.evaluate("adRuntime.setSignals(__pages.A2,{keywords:{control_mode:'regular',category:'Replacement'},signalsReady:true})")
                advance(page, 35000)
                latest = fields(result['gamWire'])[-1]
                require(result, 'full keyword replacement removes an absent previous route key', 'route_name' not in latest and latest.get('category') == ['Replacement'])

        elif case == 'two-slot-dispose-reentry':
            page.evaluate("__begin('A');__register('A','P1','old1');__register('A','P2','old2')")
            advance(page, 2500)
            old = page.evaluate('__stats()')
            require(result, 'two ordinary native slots and IO targets are initially active', len(old['liveGpt']) == old['observed'] == 2)
            page.evaluate("""()=>{
              window.__destroyReentry=()=>{
                __phase='B';__begin('B');
                for(const [id,oldLabel,newLabel] of [['P1','old1','new1'],['P2','old2','new2']]){
                  const node=__leases[oldLabel].node;
                  __leases[newLabel]={node,page:__pages.B,handle:adRuntime.registerSlot(__pages.B,{id,element:node})};
                }
              };
              __disposePage('A');
            }""")
            advance(page, 2500)
            state = page.evaluate('__stats()')
            require(result, 'all old IO targets are retired before the first reentrant native destroy', state['destroyObserved'] == [0])
            require(result, 'old second-slot cleanup preserves both replacement IO leases on the same DOM',
                    state['observed'] == state['inspect']['resources']['observedElements'] == 2)
            require(result, 'both replacement native slots survive the outer old-page cleanup',
                    sorted(row['id'] for row in state['liveGpt']) == ['P1', 'P2']
                    and not {row['serial'] for row in old['liveGpt']} & {row['serial'] for row in state['liveGpt']})
            require(result, 'both replacement slots reach native GAM with current page context',
                    len([item for item in fields(result['gamWire']) if item.get('route_name') == ['B']]) == 2)
            page.evaluate("__dispose('old1',false);__dispose('old2',false);__disposePage('A')")
            advance(page, 1000)
            require(result, 'stale handles cannot later unobserve or destroy either new lease',
                    page.evaluate('__stats().observed===2&&__stats().liveGpt.length===2'))

        elif case == 'same-id-stale-dispose':
            page.evaluate("__begin('A');__register('A','P1','old')")
            advance(page, 2000)
            page.evaluate("__dispose('old');__disposePage('A');__begin('B');__register('B','P1','new');__dispose('old');__disposePage('A')")
            advance(page, 2000)
            state = page.evaluate('__stats()')
            require(result, 'stale slot/page cleanup leaves the replacement native slot alive', len(state['liveGpt']) == 1 and state['liveGpt'][0]['serial'] == state['definitions'][-1]['serial'])
            require(result, 'same ID has a new native GPT instance', len(state['definitions']) == 2 and state['definitions'][0]['serial'] != state['definitions'][1]['serial'])
            require(result, 'both valid instances requested only once', len(result['gamWire']) == 2)
            require(result, 'stale page signals are rejected', page.evaluate("__signal('A',true,'promo')") is False)

        elif case == 'queued-gpt':
            page.evaluate("__begin('A');__register('A','P1','old');__disposePage('A');__leases.old.node.remove();__begin('B');__register('B','P1','new')")
            advance(page, 5000)
            require(result, 'no SDK means no early GAM dispatch', not result['gamWire'])
            require(result, 'one shared SDK bootstrap queue stays bounded', page.evaluate('googletag.cmd.length') <= 2)
            require(result, 'real pinned GPT load is held for the queued case', len(pending_gpt) == 1)
            pending_gpt.pop()[0].fulfill(content_type='application/javascript', body=gpt['https://securepubads.g.doubleclick.net/tag/js/gpt.js'])
            wait_native_gpt(page)
            advance(page, 2500)
            require(result, 'SDK readiness releases only the current page', len(result['gamWire']) == 1 and all(item.get('route_name') == ['B'] for item in fields(result['gamWire'])))

        elif case == 'setter-reentry':
            page.evaluate("""()=>{__begin('A');window.__reentry=()=>{__phase='B';__disposePage('A');__leases.old.node.remove();__begin('B');__register('B','P1','new');};__register('A','P1','old');}""")
            advance(page, 2500)
            require(result, 'native targeting callback actually reenters lifecycle', page.evaluate('__reentry===null&&!!__leases.new'))
            require(result, 'final native boundary rejects the disposed old request', len(result['gamWire']) == 1 and all(item.get('route_name') == ['B'] for item in fields(result['gamWire'])))
            state = page.evaluate('__stats()')
            require(result, 'remaining native setters never write through a disposed slot', not state['lateWrites'])

        elif case == 'late-old-callback':
            page.evaluate("__holdGam=true;__begin('A');__register('A','P1','old')")
            advance(page, 2000)
            require(result, 'one old real GAM response is held locally', len(held_gam) == 1)
            page.evaluate("window.__oldNative=googletag.pubads().getSlots()[0];__disposePage('A');__leases.old.node.remove();__holdGam=false;__phase='B';__begin('B');__register('B','P1','new')")
            advance(page, 2000)
            before = page.evaluate('__stats()')
            held_gam.pop().fulfill(status=204, body='')
            page.evaluate('__injectOldRender(__oldNative)')
            advance(page, 2000)
            after = page.evaluate('__stats()')
            result['injectedLateRenderCallback'] = True
            require(result, 'late old native response/event never replaces the new slot', before['liveGpt'] == after['liveGpt'])
            require(result, 'late old event starts no replacement request', len(before['dispatch']) == len(after['dispatch']) == 2)

        elif case == 'lazy-dispose':
            page.evaluate("__begin('A');__register('A','P2','old',3000)")
            advance(page, 2000)
            require(result, 'offscreen lazy slot makes no initial request', not result['gamWire'])
            page.evaluate("__dispose('old');__disposePage('A');__begin('B');__register('B','P2','new');window.scrollTo(0,0)")
            page.wait_for_timeout(50)
            advance(page, 2500)
            require(result, 'visible replacement lazy slot requests once without the removed instance', len(result['gamWire']) == 1 and all(item.get('route_name') == ['B'] for item in fields(result['gamWire'])))

        elif case == 'invalid-duplicate-id':
            rejected = page.evaluate("""()=>{__begin('A');const rejects=[];
              function attempt(id,node){try{rejects.push(!adRuntime.registerSlot(__pages.A,{id,element:node}));}catch(_){rejects.push(true);}}
              const unknown=document.createElement('div');unknown.id='UNKNOWN';document.body.append(unknown);attempt('UNKNOWN',unknown);unknown.remove();
              const detached=document.createElement('div');detached.id='P1';attempt('P1',detached);
              const first=document.createElement('div'),second=document.createElement('div');first.id=second.id='P1';document.body.append(first,second);attempt('P1',first);first.remove();second.remove();
              const wrong=document.createElement('div');wrong.id='WRONG';document.body.append(wrong);attempt('P1',wrong);wrong.remove();return rejects;}""")
            require(result, 'unknown detached duplicate and mismatched DOM IDs are rejected', rejected == [True] * 4)
            advance(page, 1000)
            require(result, 'invalid registration sends no GAM request', not result['gamWire'])
            require(result, 'a later valid position can still register', page.evaluate("__register('A','P1','valid')"))
            advance(page, 2000)
            require(result, 'recovery after invalid input requests exactly once', len(result['gamWire']) == 1)

        elif case == 'cleanup-100':
            baseline_cmp_listeners = page.evaluate('__cmpListenerCount()')
            page.evaluate("""()=>{for(let i=0;i<100;i++){const name='cycle'+i;__begin(name);__register(name,'P1','cycle');__dispose('cycle');__disposePage(name);}}""")
            advance(page, 10000)
            state = page.evaluate('__stats()')
            resources = state['inspect']['resources']
            require(result, '100 disposed cycles leave no active page slot timer or observer',
                    all(resources[key] == 0 for key in ['activePages', 'activeSlots', 'activeTimers', 'observedElements']))
            require(result, 'native SDK slots and real IO targets are empty after disposal', not state['liveGpt'] and state['observed'] == 0)
            require(result, 'shared pending consent/GPT callbacks remain bounded',
                    resources['pendingConsentCallbacks'] <= 1 and resources['pendingGptCallbacks'] <= 1 and state['cmpListeners'] <= baseline_cmp_listeners + 1)
            require(result, 'diagnostic history stays bounded after 100 cycles', len(state['inspect']['events']) <= 50)
            page.evaluate('__setConsent(true)')
            advance(page, 2000)
            require(result, 'late consent does not resurrect disposed cycles', not result['gamWire'])
            page.evaluate("__begin('live');__register('live','P1','live')")
            advance(page, 2000)
            require(result, 'new live instance recovers after all disposed cycles', len(result['gamWire']) == 1)

        state = page.evaluate('__stats()')
        check_base(result, state)
        result['state'] = state
        result['passed'] = True
    except Exception as error:
        result['passed'] = False
        result['failure'] = str(error)
        try:
            result['state'] = page.evaluate('__stats()')
        except Exception:
            pass
    finally:
        for held in held_gam:
            held.abort()
        for held, _ in pending_gpt:
            held.abort()
        context.close()
    return result


def load_fixture(directory):
    manifest = json.loads((directory / 'manifest.json').read_text())
    assert manifest['protocol'] == 'managed-display-v1'
    assert manifest['runtimeVersion'] == '3.34.0'

    def read(path):
        raw = (directory / (path + ('.gz' if manifest.get('storage', {}).get(path) == 'gzip' else ''))).read_bytes()
        data = gzip.decompress(raw) if manifest.get('storage', {}).get(path) == 'gzip' else raw
        assert hashlib.sha256(data).hexdigest() == manifest['files'][path], 'Fixture byte identity changed: ' + path
        return data

    for name in manifest['files']:
        read(name)
    assert [row['program'] for row in manifest['packages']] == ['ads.js', 'ads.min.js']
    for row in manifest['packages']:
        assert row['path'] == row['program']
        assert row['sha256'] == manifest['files'][row['path']], 'Program descriptor SHA differs from the verified body'
    assert {entry['file']: entry['sha256'] for entry in manifest['gpt']['files']} == GPT_PINS, 'Unexpected native GPT pin'
    gpt = {}
    for entry in manifest['gpt']['files']:
        data = (ROOT / 'vendor/gpt/m202611120201' / entry['file']).read_bytes()
        assert hashlib.sha256(data).hexdigest() == entry['sha256'], 'Pinned native GPT bytes changed: ' + entry['file']
        gpt[entry['url']] = data
    return (manifest, read), gpt


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--fixtures', type=Path, required=True)
    parser.add_argument('--out', type=Path)
    parser.add_argument('--cases', help='Comma-separated focused diagnostics; omit for the acceptance matrix.')
    parser.add_argument('--program', choices=['ads.js', 'ads.min.js'])
    parser.add_argument('--desktop-only', action='store_true')
    parser.add_argument('--validate-only', action='store_true')
    args = parser.parse_args()
    fixture, gpt = load_fixture(args.fixtures)
    if args.validate_only:
        print(json.dumps({'validated': True, 'programs': 2, 'gptFiles': len(gpt), 'qualification': fixture[0]['qualification']}))
        return
    from playwright.sync_api import sync_playwright
    available = CASES + ([HTML_CASE] if fixture[0].get('htmlFixture') else []) + ([REACT_CASE] if fixture[0].get('reactFixture') else [])
    cases = args.cases.split(',') if args.cases else available
    assert cases and all(case in available for case in cases), 'Unknown or unavailable native case'
    programs = [args.program] if args.program else ['ads.js', 'ads.min.js']
    rows = []
    with sync_playwright() as pw:
        browser = pw.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_PATH'), args=['--no-sandbox'])
        for program in programs:
            for case in cases:
                row = run(browser, fixture, gpt, program, case)
                rows.append(row)
                print(json.dumps({'name': case, 'program': program, 'width': 1440, 'passed': row['passed'], 'failure': row.get('failure')}))
            if not args.desktop_only and not args.cases:
                for case in MOBILE_CASES:
                    row = run(browser, fixture, gpt, program, case, 390)
                    rows.append(row)
                    print(json.dumps({'name': case, 'program': program, 'width': 390, 'passed': row['passed'], 'failure': row.get('failure')}))
        version = browser.version
        browser.close()
    report = {'passed': all(row['passed'] for row in rows), 'protocol': 'managed-display-v1', 'runtimeVersion': '3.34.0',
              'qualification': fixture[0]['qualification'], 'runtime': fixture[0]['runtime'],
              'programs': fixture[0]['packages'], 'browser': version, 'cases': rows,
              'assertions': sum(len(row['checks']) for row in rows), 'networkPassThrough': 0, 'productionReady': False,
              'focused': bool(args.cases or args.program or args.desktop_only),
              'reactKitQualified': bool(fixture[0].get('reactFixture') and REACT_CASE in cases),
              'htmlKitQualified': bool(fixture[0].get('htmlFixture') and HTML_CASE in cases), 'physicalBFCacheQualified': False,
              'scope': 'Pinned real native GPT; exact generated managed GAM-only programs; local synthetic GAM204. Actual generated HTML module/signal driver and optional locked development React/StrictMode kit. PageTransitionEvents are synthetic, not physical BFCache acceptance. No live publisher, revenue, real campaign selection or native Prebid qualification.'}
    output = args.out or args.fixtures / 'report.json'
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'passed': report['passed'], 'cases': len(rows), 'assertions': report['assertions'], 'out': str(output)}))
    assert report['passed'], '%d managed native cases failed' % sum(not row['passed'] for row in rows)


if __name__ == '__main__':
    main()
