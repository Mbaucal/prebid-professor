"""Bounded 3.31 lifecycle and native OpenX/PubMatic wire proof.

Four executions per existing pinned core: readable/minified x cache OFF/ON.
Every execution runs the exact generated arm through the uncounted shipped
loader, initial and refresh auctions, a same-size position-only resize, lazy,
Sticky and physical TakeOver, plus native module/CMP/activity controls.
One additional focused mobile-start minified/cache-ON probe checks specials.
No bidder adapter is replaced or registered. All network is intercepted.
"""
import argparse
import gzip
import hashlib
import json
import os
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import parse_qs, urlsplit
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ORIGIN = 'https://placement.example.invalid'
NOW = datetime(2026, 12, 7, 12, tzinfo=timezone.utc)
# Synthetic TCFv2 core, independently bitfield-roundtripped: policy4/GVL1,
# purpose consent+LI zero, special-feature optins zero, vendor max77 with zero
# consent+LI bits (covers OpenX69/PubMatic76), no publisher restrictions.
# This encodes a completed refusal, rather than a pending/unknown decision.
REFUSAL_TC = 'CQu4j2AQu4j2AABABAENABEgAAAAAAAAACKQAmgAAAAAAAAAAAAACaAAAAAAAAAAAAAAA'
SETUP = r'''
(()=>{
 const options=%OPTIONS%;window.__qaOptions=options;
 window.__inflight=0;window.__native=[];window.__dispatch=[];window.__observers=[];window.__enforcement=[];window.__phase='pending';window.__customCalls=0;
 const fetch=window.fetch.bind(window);window.fetch=(...args)=>{__inflight++;return fetch(...args).finally(()=>__inflight--);};
 const send=XMLHttpRequest.prototype.send;XMLHttpRequest.prototype.send=function(...args){__inflight++;this.addEventListener('loadend',()=>__inflight--,{once:true});return send.apply(this,args);};
 const random=crypto.getRandomValues.bind(crypto);crypto.getRandomValues=function(values){
  if(values instanceof Uint32Array&&values.length===1&&document.currentScript?.src===location.origin+'/ads.js'){values[0]=options.arm==='A'?0:4294967295;return values;}
  return random(values);
 };
 window.adsKeywords={publisher_key:'preserved'};
 window.__AD_GEO={version:1,getSnapshot:()=>({version:1,status:'known',country:'RS',source:'cloudflare'}),ready:()=>Promise.resolve(__AD_GEO.getSnapshot())};
 let ready=false,refused=false;const listeners=[];
 const zero=n=>Object.fromEntries(Array.from({length:n},(_,i)=>[i+1,false]));
 const refusal={gdprApplies:true,listenerId:1,eventStatus:'useractioncomplete',cmpStatus:'loaded',tcString:%REFUSAL%,
  tcfPolicyVersion:4,cmpId:1,cmpVersion:1,isServiceSpecific:true,purposeOneTreatment:false,publisherCC:'RS',
  purpose:{consents:zero(24),legitimateInterests:zero(24)},vendor:{consents:zero(77),legitimateInterests:zero(77)},
  specialFeatureOptins:zero(12),publisher:{consents:zero(24),legitimateInterests:zero(24),restrictions:{}}};
 const consent=()=>refused?refusal:ready?{gdprApplies:false,listenerId:1,eventStatus:'tcloaded',cmpStatus:'loaded'}:
  {gdprApplies:true,listenerId:1,eventStatus:'cmpuishown',cmpStatus:'loaded'};
 window.__tcfapi=(command,version,callback)=>{
  if(command==='addEventListener'){listeners.push(callback);callback(consent(),true);}
  else if(command==='getTCData')callback(consent(),true);
  else if(command==='ping')callback({cmpLoaded:true,gdprApplies:refused||!ready,cmpStatus:'loaded'},true);
  else callback(true);
 };
 window.__setConsent=value=>{ready=value;refused=false;for(const callback of listeners)callback({...consent(),eventStatus:ready?'useractioncomplete':'cmpuishown'},true);};
 window.__setRefusal=()=>{ready=true;refused=true;for(const callback of listeners)callback({...refusal},true);};
 window.IntersectionObserver=class{constructor(callback,config){this.callback=callback;this.options=config||{};this.targets=[];__observers.push(this);}
  observe(target){this.targets.push(target);}unobserve(){}disconnect(){}
  fire(){for(const target of this.targets)this.callback([{target,isIntersecting:true,intersectionRatio:1}],this);}};
 window.__fireLazy=()=>{for(const observer of __observers)if(observer.targets.some(target=>target.id==='P1'))observer.fire();};
 window.googletag={cmd:[()=>{
  const service=googletag.pubads(),refresh=service.refresh;
  service.refresh=function(slots,settings){
   const events=window.pbjs?.getEvents?.()||[],bids=events.filter(event=>event.eventType==='bidResponse').map(event=>event.args);
   const page=Object.fromEntries(service.getTargetingKeys().map(key=>[key,service.getTargeting(key)]));
   const rows=(slots||[]).map(slot=>{const keys=Object.fromEntries(slot.getTargetingKeys().map(key=>[key,slot.getTargeting(key)]));
    const id=keys.hb_adid?.[0],bid=bids.find(row=>row.adId===id);
    return {code:slot.getSlotElementId(),path:slot.getAdUnitPath(),keys,bid:bid?{adId:bid.adId,cpm:bid.cpm,bidder:bid.bidderCode,auction:bid.auctionId,code:bid.adUnitCode}:null};});
   __dispatch.push({phase:__phase,page,slots:rows});return refresh.call(this,slots,settings);
  };
 }]};
 window.pbjs={que:[()=>{
  // This is a supported native bidder option, not adapter replacement.
  pbjs.setBidderConfig({bidders:['pubmatic'],config:{pubmatic:{gzipEnabled:false}}});
  pbjs.onEvent('tcf2Enforcement',event=>__enforcement.push({phase:__phase,...JSON.parse(JSON.stringify(event))}));
  pbjs.onEvent('bidRequested',request=>{for(const bid of request.bids||[])__native.push({phase:__phase,bidder:request.bidderCode,
   code:bid.adUnitCode,bidId:bid.bidId,auction:request.auctionId,transaction:bid.transactionId,params:JSON.parse(JSON.stringify(bid.params)),
   banner:JSON.parse(JSON.stringify(bid.mediaTypes?.banner||{})),ortb2Imp:JSON.parse(JSON.stringify(bid.ortb2Imp||{})),ortb2:JSON.parse(JSON.stringify(bid.ortb2||request.ortb2||{}))});});
 }]};
})();
'''


def require(result, label, condition):
    result['checks'].append({'label': label, 'passed': bool(condition)})
    assert condition, label


def advance(page, milliseconds):
    while milliseconds > 0:
        step = min(milliseconds, 500)
        page.clock.run_for(step)
        milliseconds -= step
        page.wait_for_timeout(2)
        for _ in range(500):
            if page.evaluate('window.__inflight||0') == 0:
                break
            page.wait_for_timeout(2)
        else:
            raise AssertionError('Intercepted native demand failed to settle')


def decode_gam(url):
    query = parse_qs(urlsplit(url).query)
    ids = query.get('dids', [''])[0].split('~')
    fields = query.get('prev_scp', [''])[0].split('|')
    return {'page': parse_qs(query.get('cust_params', [''])[0]),
            'slots': {ids[i]: parse_qs(value) for i, value in enumerate(fields) if i < len(ids)}}


def native_code(imp):
    ext = imp.get('ext', {})
    return ext.get('divid') or ext.get('pbcode')


def entropy_probe(page, result):
    page.evaluate("""()=>{const originalCrypto=window.crypto;window.__entropyBroken=true;
      Object.defineProperty(window,'crypto',{configurable:true,get(){return __entropyBroken?null:originalCrypto;}});
      window.__phase='entropy-cold';__setConsent(true);} """)
    advance(page, 2500)
    page.evaluate('__fireLazy()')
    advance(page, 2500)
    require(result, 'cold missing entropy completes without native demand and still dispatches GAM', not result['wire'] and bool(result['gamWire']))
    page.evaluate("window.__phase='entropy-cold-recovery';__entropyBroken=false")
    advance(page, 35000)
    before = page.evaluate('({native:__native.length,dispatch:__dispatch.length,cache:window.__AD_BID_CACHE?.snapshot()})')
    require(result, 'native demand recovers and produces tracked unused bids', before['native'] > 0 and before['cache']['trackedBids'] > 0)
    page.evaluate("window.__phase='entropy-warm';__entropyBroken=true")
    advance(page, 35000)
    require(result, 'warm-cache missing entropy skips only current native opportunity', not any(row['phase'] == 'entropy-warm' for row in result['wire']))
    for phase in ['entropy-cold', 'entropy-warm']:
        wires = [fields for row in result['gamWire'] if row['phase'] == phase for fields in row['slots'].values()]
        require(result, phase + ' reaches GAM with clean bid targeting and released gates', bool(wires) and all(not any(key.startswith('hb_') and key not in ['hb_ver','hb_version'] and bool(value) for key,value in fields.items()) for fields in wires))
    page.evaluate("window.__phase='entropy-warm-recovery';__entropyBroken=false")
    advance(page, 35000)
    result['state'] = page.evaluate('({native:__native,dispatch:__dispatch,cache:window.__AD_BID_CACHE?.snapshot(),readiness:window.__AD_READINESS?.snapshot(),assignment:window.AdVariant?.snapshot()})')
    require(result, 'later native opportunity recovers after warm failure', any(row['phase'] == 'entropy-warm-recovery' for row in result['wire']) and any(row['phase'] == 'entropy-warm-recovery' for row in result['gamWire']))
    native = {row['bidId']:row for row in result['state']['native']}
    for row in result['wire']:
        for imp in row['body']['imp']:
            bid = native[imp['id']]
            require(result, 'recovered native source.tid stays exact fresh UUIDv4', row['body'].get('source',{}).get('tid') == bid['auction'] and re.fullmatch(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}',bid['auction']))
    require(result, 'entropy controls have no browser execution errors', not result['errors'])
    result['passed'] = True
    return result


def run(browser, fixture, gpt, program, arm, mobile_focus=False, entropy_focus=False):
    manifest, read = fixture
    meta = next(row for row in manifest['packages'] if row['program'] == program)
    result = {'program': program, 'arm': arm, 'cache': arm == 'B', 'prebid': manifest['prebid']['version'],
              'mobileFocus': mobile_focus, 'entropyFocus': entropy_focus, 'checks': [], 'wire': [], 'gamWire': [], 'served': [], 'blocked': [], 'errors': [], 'console': []}
    context = browser.new_context(viewport={'width': 390 if mobile_focus else 1440, 'height': 900}, timezone_id='UTC', service_workers='block')
    page = context.new_page()
    page.on('pageerror', lambda error: result['errors'].append(str(error)))
    page.on('console', lambda message: result['console'].append({'type': message.type, 'text': message.text}) if message.type in ['error', 'warning'] else None)
    rounds = {}

    def route(request):
        url = request.request.url
        path = urlsplit(url).path.lstrip('/')
        relative = f"{meta['folder']}/{path}"
        if url == ORIGIN + '/fixture':
            request.fulfill(content_type='text/html', body='<!doctype html><html><head>'
                            '<meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,">'
                            '<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>'
                            '<script src="/prebid.js"></script><script defer src="/ads.js"></script></head><body style="margin:0">'
                            '<div id="Billboard" class="wrapperAd" style="height:250px"></div>'
                            '<div id="P1" class="wrapperAd lazyAd" style="height:250px"></div><main style="height:2000px"></main></body></html>')
        elif url.startswith(ORIGIN + '/') and relative in manifest['files']:
            result['served'].append(path)
            request.fulfill(content_type='application/javascript', body=read(relative))
        elif url in gpt:
            request.fulfill(content_type='application/javascript', body=gpt[url])
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            bidder = 'openx' if 'openx.net' in url else 'pubmatic'
            if request.request.method == 'OPTIONS':
                request.fulfill(status=204, headers={'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true',
                                                    'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST'})
                return
            raw = request.request.post_data_buffer or b''
            if raw[:2] == b'\x1f\x8b':
                raw = gzip.decompress(raw)
            body = json.loads(raw)
            phase = page.evaluate('window.__phase')
            record = {'bidder': bidder, 'phase': phase, 'url': url, 'method': request.request.method, 'body': body}
            result['wire'].append(record)
            bids = []
            for imp in body['imp']:
                code = native_code(imp)
                key = bidder + ':' + str(code)
                rounds[key] = rounds.get(key, 0) + 1
                prices = ([10, 9, 8] if bidder == 'openx' else [7, 6, 5]) if rounds[key] == 1 else [1 if bidder == 'openx' else .5]
                for index, price in enumerate(prices):
                    bids.append({'id': f'{bidder}-{code}-{rounds[key]}-{index}', 'impid': imp['id'], 'price': price,
                                 'w': 300, 'h': 250, 'mtype': 1, 'adm': '<div>Intercepted native placement fixture</div>',
                                 'crid': 'local-' + bidder, 'adomain': ['example.invalid'], 'ext': {'prebid': {'type': 'banner'}}})
            request.fulfill(content_type='application/json', headers={'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true'},
                            body=json.dumps({'id': body.get('id', 'fixture'), 'cur': 'EUR', 'seatbid': [{'seat': bidder, 'bid': bids}]}))
        elif '/gampad/ads?' in url:
            result['gamWire'].append({'phase': page.evaluate('window.__phase'), **decode_gam(url)})
            request.fulfill(status=204, body='')
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file@1/latest.json'):
            request.fulfill(content_type='application/json', headers={'access-control-allow-origin': '*'},
                            body=json.dumps({'conversions': {'EUR': {'EUR': 1, 'USD': 1}, 'USD': {'USD': 1, 'EUR': 1}}}))
        else:
            result['blocked'].append(url)
            request.abort()

    try:
        context.route('**/*', route)
        page.clock.install(time=NOW)
        page.clock.pause_at(NOW + timedelta(seconds=1))
        page.add_init_script(SETUP.replace('%OPTIONS%', json.dumps({'arm': arm})).replace('%REFUSAL%', json.dumps(REFUSAL_TC)))
        page.goto(ORIGIN + '/fixture')
        page.wait_for_function('window.__AD_RUNTIME_STARTED')
        advance(page, 500)
        require(result, 'pending CMP causes no SSP or GAM traffic', not result['wire'] and not result['gamWire'])
        if entropy_focus:
            return entropy_probe(page, result)
        page.evaluate("window.__phase='initial';__setConsent(true)")
        advance(page, 2500)
        require(result, 'late lazy position does not bid before its observer', not any(native_code(imp) == 'P1' for row in result['wire'] for imp in row['body']['imp']))
        page.evaluate('__fireLazy()')
        advance(page, 2500)
        initial = page.evaluate('__dispatch')
        require(result, 'initial native demand and native GPT dispatch both occur', bool(result['wire']) and bool(initial))
        if mobile_focus:
            page.evaluate('''()=>{window.__refusalBefore={cache:window.__AD_BID_CACHE.snapshot(),readiness:window.__AD_READINESS.snapshot(),dispatches:__dispatch.length};
              window.__phase='refusal';__setRefusal();}''')
            advance(page, 35000)
        if not mobile_focus:
            page.evaluate('''()=>{const div=document.createElement('div');div.id='ForeignDuplicate';document.body.appendChild(div);
              const slot=googletag.defineSlot('/999,123/placement/Billboard',[300,250],div.id);slot.addService(googletag.pubads());
              window.__foreignLatePath=slot.getAdUnitPath();}''')
            page.evaluate("window.__phase='refresh'")
            advance(page, 35000)
            page.evaluate("window.__phase='resize'")
            page.set_viewport_size({'width': 390, 'height': 900})
            advance(page, 35000)
            # Native configuration changes stay authoritative; the generated helper
            # neither invokes callbacks itself nor re-enables the module.
            page.evaluate("window.__phase='mcm-normalize';pbjs.setConfig({gptPreAuction:{mcmEnabled:true}})")
            advance(page, 35000)
            page.evaluate("window.__phase='custom';pbjs.setConfig({gptPreAuction:{customPreAuction:(unit)=>{__customCalls++;return 'publisher:'+unit.code;}}})")
            advance(page, 35000)
            page.evaluate("window.__phase='disabled';pbjs.setConfig({gptPreAuction:{enabled:false}})")
            advance(page, 35000)
            page.evaluate("window.__phase='no-default';pbjs.setConfig({gptPreAuction:{enabled:true,customPreAuction:null,useDefaultPreAuction:false}})")
            advance(page, 35000)
            page.evaluate("window.__phase='tid-denied';pbjs.setConfig({gptPreAuction:{enabled:false},allowActivities:{transmitTid:{rules:[{condition:()=>true,allow:false}]}}})")
            advance(page, 35000)
            before = (len(result['wire']), len(result['gamWire']))
            page.evaluate("window.__phase='revoked';__setConsent(false)")
            advance(page, 35000)
            require(result, 'later pending CMP blocks refresh traffic', before == (len(result['wire']), len(result['gamWire'])))
            page.evaluate("window.__phase='bidder-denied';pbjs.setConfig({allowActivities:{fetchBids:{rules:[{condition:p=>p.componentName==='openx',allow:false}]}}});__setConsent(true)")
            advance(page, 35000)
            page.evaluate('''()=>{window.__phase='foreign';window.__foreignDone=false;
              pbjs.setConfig({allowActivities:{fetchBids:{rules:[]}}});
              pbjs.requestBids({adUnits:[{code:'Billboard',mediaTypes:{banner:{sizes:[[300,250]]}},ortb2Imp:{ext:{data:{publisher:'untouched'}}},
                bids:[{bidder:'openx',params:{unit:'1',delDomain:'synthetic.example.invalid'}},{bidder:'pubmatic',params:{publisherId:'1',adSlot:'a'}}]}],
                timeout:1500,bidsBackHandler:()=>{window.__foreignDone=true;}});
            }''')
            advance(page, 2500)
            page.evaluate('''()=>{window.__phase='publisher-fpd';
              pbjs.setConfig({gptPreAuction:{enabled:true,customPreAuction:null,useDefaultPreAuction:true,mcmEnabled:true}});
              window.__publisherFpdHook=request=>{for(const unit of request.adUnits){
                unit.ortb2Imp=unit.ortb2Imp||{};unit.ortb2Imp.ext=unit.ortb2Imp.ext||{};
                unit.ortb2Imp.ext.gpid='publisher-explicit:'+unit.code;const data=unit.ortb2Imp.ext.data=unit.ortb2Imp.ext.data||{};
                delete data.adserver;data.publisher='kept';}};
              pbjs.onEvent('requestBids',window.__publisherFpdHook);
            }''')
            advance(page, 35000)
            page.evaluate("pbjs.offEvent('requestBids',window.__publisherFpdHook)")
        result['state'] = page.evaluate('''()=>({native:__native,dispatch:__dispatch,customCalls:__customCalls,
          foreignDone:window.__foreignDone,foreignLatePath:window.__foreignLatePath,
          assignment:window.AdVariant?.snapshot(),measurement:window.AdVariant?.measurement(),
          viewability:window.__AD_VIEWABILITY?.snapshot(),cache:window.__AD_BID_CACHE?.snapshot(),placement:window.__AD_PLACEMENT?.snapshot(),
          refusalBefore:window.__refusalBefore,readiness:window.__AD_READINESS?.snapshot(),enforcement:__enforcement,
          config:{enableTIDs:pbjs.getConfig('enableTIDs'),consistentTIDs:pbjs.getConfig('consistentTIDs')},
          events:pbjs.getEvents().filter(e=>['auctionInit','bidRejected','bidResponse'].includes(e.eventType)).map(e=>({type:e.eventType,auction:e.args.auctionId,code:e.args.adUnitCode,reason:e.args.reason}))})''')
        validate_mobile(result) if mobile_focus else validate(result)
        validate_feedback_boundary(result, manifest['feedback'])
        result['passed'] = True
    except Exception as error:
        result['passed'], result['failure'] = False, repr(error)
        try:
            result['failureState'] = page.evaluate('({phase:window.__phase,native:window.__native,dispatch:window.__dispatch,loader:window.AdVariant?.snapshot(),cache:window.__AD_BID_CACHE?.snapshot()})')
        except Exception:
            pass
    finally:
        context.close()
    return result


def validate_feedback_boundary(result, enabled):
    snapshot = result['state'].get('viewability')
    if not enabled:
        require(result, 'OFF generated program exposes no feedback owner', snapshot is None)
        return
    require(result, 'ON generated program connects the exact native feedback module', bool(snapshot) and snapshot['enabled'] is True and snapshot['available'] is True and snapshot['phase'] == 'observing')
    native = snapshot.get('native', {})
    require(result, 'owned natural dispatches reach native admission', native.get('protocol') == 'ad-viewability-1' and native.get('supported') is True and native.get('counts', {}).get('requests', 0) > 0)
    require(result, 'local empty GAM responses fabricate no native feedback or billing', all(native.get('counts', {}).get(key) == 0 for key in ['localEvents', 'callbackDelegations', 'trackerDelegations', 'deferredBillingDelegations']))
    require(result, 'module diagnostics retain bounded private evidence', native.get('retainedBids', 99999) <= 8192 and native.get('retainedSlots', 99999) <= 64)


def validate(result):
    state = result['state']
    require(result, 'no browser execution errors', not result['errors'])
    require(result, 'exact requested A/B arm started', state['assignment']['variant'] == result['arm'] and state['assignment']['armStatus'] == 'loaded')
    require(result, 'loader remains uncounted and memory-only', state['assignment']['loader'] == '1.5.0' and state['measurement']['collection'] == 'memory-only')
    require(result, 'native TID settings enabled without transaction rewriting', state['config'] == {'enableTIDs': True, 'consistentTIDs': True})
    require(result, 'actual upstream OpenX and PubMatic HTTP both executed', {row['bidder'] for row in result['wire']} == {'openx', 'pubmatic'})
    native = {row['bidId']: row for row in state['native']}
    grouped = {}
    for row in result['wire']:
        require(result, 'actual adapter serializes a POST OpenRTB request', row['method'] == 'POST' and isinstance(row['body'].get('imp'), list))
        body = row['body']
        for imp in body['imp']:
            bid = native.get(imp['id'])
            require(result, 'serialized imp maps to a real native bidRequested identity', bid is not None)
            code, phase = bid['code'], row['phase']
            require(result, 'adapter parameters and actual logical unit IDs survive', native_code(imp) == code and
                    (bid['params'].get('unit') == '1' if row['bidder'] == 'openx' else bid['params'].get('publisherId') == '1'))
            if phase in ['initial', 'refresh', 'resize', 'mcm-normalize']:
                expected = (3 if phase in ['resize', 'mcm-normalize'] else 1) if code == 'Billboard' else {'P1': 3, 'Sticky': 5, 'Overlay': 7}[code]
                require(result, 'serialized banner.pos follows explicit metadata and same-size resize', imp.get('banner', {}).get('pos') == expected)
                adserver = imp.get('ext', {}).get('data', {}).get('adserver', {})
                expected_path = ('/999/placement/' if phase == 'mcm-normalize' else '/999,123/placement/') + code
                require(result, 'native wire carries full actual GAM path', adserver.get('name') == 'gam' and adserver.get('adslot') == expected_path)
                physical = 'adsx-takeover-slot' if code == 'Overlay' else code
                expected_gpid = expected_path
                # The physical TakeOver retains the logical GAM path, while its
                # ID is confirmed separately in the real GPT dispatch below.
                require(result, 'automatic native GPID follows exact GAM placement', imp.get('ext', {}).get('gpid') == expected_gpid)
                banner = imp['banner']
                require(result, 'identical creative size survives device position change', (banner.get('w') == 300 and banner.get('h') == 250) or any(size.get('w') == 300 and size.get('h') == 250 for size in banner.get('format', [])))
                require(result, 'native request and impression TIDs are present', bool(body.get('source', {}).get('tid')) and bool(imp.get('ext', {}).get('tid')))
                require(result, 'native source.tid is the exact one-time owned UUIDv4 auction ID', body['source']['tid'] == bid['auction'] and re.fullmatch(r'[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}', bid['auction']))
                require(result, 'existing site supply chain survives native wire serialization', body.get('source', {}).get('ext', {}).get('schain') == {'ver': '1.0', 'complete': 1, 'nodes': [{'asi': 'site.example.invalid', 'sid': 'site', 'hp': 1}]})
                grouped.setdefault(bid['auction'], []).append((row['bidder'], code, body['source']['tid'], imp['ext']['tid']))
            elif phase == 'custom':
                require(result, 'native publisher custom GPID callback remains authoritative', imp.get('ext', {}).get('gpid') == 'publisher:' + code)
            elif phase == 'disabled':
                require(result, 'explicit disabled native module is not bypassed', not imp.get('ext', {}).get('gpid') and not imp.get('ext', {}).get('data', {}).get('adserver'))
            elif phase == 'no-default':
                require(result, 'native useDefaultPreAuction false is not bypassed', not imp.get('ext', {}).get('gpid'))
            elif phase == 'tid-denied':
                require(result, 'native transmitTid denial strips source and impression transaction IDs', not body.get('source', {}).get('tid') and not imp.get('ext', {}).get('tid'))
            elif phase == 'foreign':
                require(result, 'foreign same-code native request is outside the owned decorator', bid['banner'].get('pos') is None and not bid['ortb2Imp'].get('ext', {}).get('gpid') and not imp.get('ext', {}).get('gpid') and not imp.get('ext', {}).get('data', {}).get('adserver') and imp.get('ext', {}).get('data', {}).get('publisher') == 'untouched')
            elif phase == 'publisher-fpd':
                data = imp.get('ext', {}).get('data', {})
                require(result, 'native explicit publisher GPID and other FPD survive missing-adserver fill', imp.get('ext', {}).get('gpid') == 'publisher-explicit:' + code and data.get('publisher') == 'kept' and data.get('adserver') == {'name': 'gam', 'adslot': '/999/placement/' + code})
    shared = [values for values in grouped.values() if {value[0] for value in values} == {'openx', 'pubmatic'}]
    require(result, 'same natural auction shares source.tid across actual native adapters', bool(shared) and all(len({value[2] for value in values}) == 1 for values in shared))
    require(result, 'same placement shares impression TID across actual adapters', all(len({value[3] for value in values if value[1] == code}) == 1 for values in shared for code in {value[1] for value in values}))
    require(result, 'each fresh auction receives a new source.tid', len({values[0][2] for values in shared}) == len(shared))
    require(result, 'special physical TakeOver and Sticky GPT slots were requested', {'adsx-takeover-slot', 'Sticky'} <= {slot['code'] for dispatch in state['dispatch'] for slot in dispatch['slots']})
    require(result, 'both positions start a fresh auction on refresh and resize', all({native_code(imp) for row in result['wire'] if row['phase'] == phase for imp in row['body']['imp']} >= {'Billboard', 'P1'} for phase in ['refresh', 'resize']))
    require(result, 'custom callback actually runs in native module', state['customCalls'] > 0)
    require(result, 'every native control was exercised with real HTTP', {'custom', 'disabled', 'no-default', 'tid-denied', 'foreign', 'publisher-fpd'} <= {row['phase'] for row in result['wire']})
    require(result, 'foreign same-code request completes independently', state['foreignDone'] is True)
    require(result, 'a late foreign duplicate-path GPT slot was created without changing owned GPID', state['foreignLatePath'] == '/999,123/placement/Billboard' and not any('ForeignDuplicate' in wire['slots'] for wire in result['gamWire']))
    require(result, 'native bidder activity denies OpenX without losing allowed demand', any(row['phase'] == 'bidder-denied' and row['bidder'] == 'pubmatic' for row in result['wire']) and not any(row['phase'] == 'bidder-denied' and row['bidder'] == 'openx' for row in result['wire']))
    require(result, 'real GAM wire includes regular initial, refresh and resize requests', bool(result['gamWire']) and
            all(any(wire['phase'] == phase and {'Billboard', 'P1'} <= set(wire['slots']) for wire in result['gamWire'])
                if phase != 'initial' else {'Billboard', 'P1'} <= {code for wire in result['gamWire'] if wire['phase'] == phase for code in wire['slots']}
                for phase in ['initial', 'refresh', 'resize', 'mcm-normalize']))
    for wire in result['gamWire']:
        for fields in wire['slots'].values():
            effective = {**wire['page'], **fields}
            require(result, 'VersionId, Variant and publisher targeting survive native GAM serialization', effective.get('VersionId') == ['placement_331'] and effective.get('Variant') == [result['arm']] and effective.get('publisher_key') == ['preserved'])
    regular = {phase: [slot for dispatch in state['dispatch'] if dispatch['phase'] == phase for slot in dispatch['slots'] if slot['code'] in ['Billboard', 'P1']] for phase in ['refresh', 'resize', 'mcm-normalize']}
    require(result, 'natural refresh has primary native targeting', bool(regular['refresh']) and all(slot['bid'] for slot in regular['refresh']))
    if result['cache']:
        require(result, 'unchanged placement still admits an unused cached bid despite fresh TIDs', all(slot['keys'].get('aq_bid_origin') == ['cached'] for slot in regular['refresh']))
        require(result, 'native MCM policy change rejects incompatible earlier placement bids', bool(regular['mcm-normalize']) and all(slot['keys'].get('aq_bid_origin') == ['fresh'] for slot in regular['mcm-normalize']))
        require(result, 'position-only resize rejects earlier Billboard bids without disabling other cache',
                any(slot['code'] == 'Billboard' and slot['keys'].get('aq_bid_origin') == ['fresh'] for slot in regular['resize']) and
                any(slot['code'] == 'P1' and slot['keys'].get('aq_bid_origin') == ['cached'] for slot in regular['resize']))
    else:
        require(result, 'cache OFF remains fresh throughout refresh and resize', all(slot['keys'].get('aq_bid_origin') == ['fresh'] for values in regular.values() for slot in values))


def validate_mobile(result):
    state = result['state']
    require(result, 'mobile focused probe starts the exact minified cache-ON arm', result['program'] == 'ads.min.js' and result['arm'] == 'B' and state['assignment']['variant'] == 'B' and state['assignment']['armStatus'] == 'loaded')
    require(result, 'mobile focused probe has no browser errors', not result['errors'])
    require(result, 'mobile starts actual native adapters for ordinary and special placements', {row['bidder'] for row in result['wire']} == {'openx', 'pubmatic'} and {'Billboard', 'P1', 'Overlay', 'Sticky'} <= {native_code(imp) for row in result['wire'] for imp in row['body']['imp']})
    native = {row['bidId']: row for row in state['native']}
    tids = {}
    for row in result['wire']:
        for imp in row['body']['imp']:
            code = native_code(imp)
            require(result, 'mobile-start native banner position is explicit', imp.get('banner', {}).get('pos') == {'Billboard': 3, 'P1': 3, 'Overlay': 7, 'Sticky': 5}[code])
            require(result, 'mobile physical special and regular GPIDs retain full MCM identity', imp.get('ext', {}).get('gpid') == '/999,123/placement/' + code and imp.get('ext', {}).get('data', {}).get('adserver', {}).get('adslot') == '/999,123/placement/' + code)
            require(result, 'mobile wire maps to a real native bid', imp['id'] in native)
            bid = native[imp['id']]
            tids.setdefault(bid['auction'], []).append(row['body'].get('source', {}).get('tid'))
    require(result, 'mobile natural auction TIDs are present and consistent across adapters', bool(tids) and all(all(values) and len(set(values)) == 1 for values in tids.values()))
    actual = {code for wire in result['gamWire'] for code in wire['slots']}
    require(result, 'mobile-start physical TakeOver, Sticky and display have real GAM wire', {'adsx-takeover-slot', 'Sticky', 'Billboard', 'P1'} <= actual)
    for wire in result['gamWire']:
        for fields in wire['slots'].values():
            effective = {**wire['page'], **fields}
            require(result, 'mobile GAM wire retains A/B reporting labels', effective.get('VersionId') == ['placement_331'] and effective.get('Variant') == ['B'])
    before = state['refusalBefore']
    require(result, 'refusal control begins with genuine unused native cache candidates', before['cache']['trackedBids'] > 0 and before['cache']['consentReady'] is True)
    require(result, 'completed GDPR refusal stays decision-ready with a new consent epoch', state['readiness']['consent']['ready'] is True and state['readiness']['consent']['phase'] == 'decision-ready' and state['readiness']['consent']['epoch'] > before['readiness']['consent']['epoch'])
    require(result, 'new completed refusal discards every earlier cached bid', state['cache']['consentReady'] is True and state['cache']['trackedBids'] == 0)
    blocked = {bidder for row in state['enforcement'] if row['phase'] == 'refusal' for bidder in row.get('biddersBlocked', [])}
    require(result, 'actual native TCF control denies both bidders without manual activity overrides', {'openx', 'pubmatic'} <= blocked)
    require(result, 'completed refusal transmits no bidder HTTP or native bidder transaction IDs', not any(row['phase'] == 'refusal' for row in result['wire']) and not any(row['phase'] == 'refusal' for row in state['native']))
    dispatch = [slot for row in state['dispatch'] if row['phase'] == 'refusal' for slot in row['slots']]
    def bid_target(key, value):
        # Existing version labels describe library bytes, not a bid or user.
        return key.startswith('hb_') and key not in ['hb_ver', 'hb_version'] and bool(value)
    require(result, 'completed refusal permits the native contextual GAM path with clean bid targeting', bool(dispatch) and all(slot['bid'] is None and not any(bid_target(key, value) for key, value in slot['keys'].items()) for slot in dispatch))
    wire = [fields for row in result['gamWire'] if row['phase'] == 'refusal' for fields in row['slots'].values()]
    require(result, 'contextual GAM wire contains no stale cached bid targeting after refusal', bool(wire) and all(not any(bid_target(key, value) for key, value in fields.items()) for fields in wire))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('fixtures', type=Path)
    parser.add_argument('--out', type=Path)
    parser.add_argument('--control', choices=['refusal','no-gpt','entropy'], help='Run only the bounded mobile/completed-refusal native control, optionally requiring the checked build without gptPreAuction.')
    args = parser.parse_args()
    folder = args.fixtures.resolve()
    manifest = json.loads((folder / 'manifest.json').read_text())
    assert manifest['version'] == '3.31.0' and manifest['prebid']['version'] == '11.34.0'
    if args.control == 'no-gpt':
        assert manifest['hasNativeGptPreAuction'] is False and 'gptPreAuction' not in manifest['prebid']['modules']

    def read(relative):
        path = folder / relative
        return gzip.decompress(Path(str(path) + '.gz').read_bytes()) if manifest['storage'].get(relative) == 'gzip' else path.read_bytes()

    for name, digest in manifest['files'].items():
        assert hashlib.sha256(read(name)).hexdigest() == digest, ('Changed generated bytes', name)
    gpt = {entry['url']: (ROOT / 'vendor/gpt/m202611120201' / entry['file']).read_bytes() for entry in manifest['gpt']['files']}
    for entry in manifest['gpt']['files']:
        assert hashlib.sha256(gpt[entry['url']]).hexdigest() == entry['sha256']
    report = {'scope': manifest['scope'], 'prebid': manifest['prebid']['version'], 'control': args.control or 'full', 'cases': [], 'productionReady': False, 'networkPassThrough': 0,
              'completedRefusalFixture': {'kind': 'synthetic-tcf-v2', 'tcCoreSha256': hashlib.sha256(REFUSAL_TC.encode()).hexdigest(), 'tcCoreLength': len(REFUSAL_TC),
                                          'gdprApplies': True, 'eventStatus': 'useractioncomplete', 'purposeConsentGrants': 0, 'purposeLiGrants': 0,
                                          'vendorConsentGrants': 0, 'vendorLiGrants': 0, 'specialFeatureGrants': 0, 'maxVendorId': 77},
              'limitations': ['Two owned duplicate-path placements are not expressible in the current generator; the native fixture covers a late foreign duplicate, while pure helper controls cover compiled duplicate plans. Publisher FPD is introduced through the native requestBids event; pure helper controls separately verify precedence before owned decoration. Remote SSP/GAM acceptance and revenue remain unverified.']}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_PATH'), args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            for program in ([] if args.control else ['ads.js', 'ads.min.js']):
                for arm in ['A', 'B']:
                    row = run(browser, (manifest, read), gpt, program, arm)
                    report['cases'].append(row)
                    print(json.dumps({'program': program, 'arm': arm, 'passed': row['passed'], 'failure': row.get('failure')}), flush=True)
                    if not row['passed']:
                        failure = folder / 'failure-traces'
                        failure.mkdir(exist_ok=True)
                        (failure / f'{program}-{arm}.json').write_text(json.dumps(row, indent=2) + '\n')
            row = run(browser, (manifest, read), gpt, 'ads.min.js', 'B', mobile_focus=args.control != 'entropy', entropy_focus=args.control == 'entropy')
            report['cases'].append(row)
            print(json.dumps({'program': row['program'], 'arm': row['arm'], 'mobileFocus': row['mobileFocus'], 'entropyFocus': row['entropyFocus'], 'passed': row['passed'], 'failure': row.get('failure')}), flush=True)
            if not row['passed']:
                failure = folder / 'failure-traces'
                failure.mkdir(exist_ok=True)
                (failure / ('entropy-recovery.json' if args.control == 'entropy' else 'mobile-specials.json')).write_text(json.dumps(row, indent=2) + '\n')
        finally:
            browser.close()
    report['lifecycleExecutions'], report['focusedMobileExecutions'], report['completedRefusalExecutions'], report['entropyRecoveryExecutions'] = (0 if args.control else 4), (0 if args.control == 'entropy' else 1), (0 if args.control == 'entropy' else 1), (1 if args.control == 'entropy' else 0)
    report['passed'] = len(report['cases']) == (1 if args.control else 5) and all(row['passed'] for row in report['cases'])
    suffix = '-' + args.control if args.control else ''
    output = args.out.resolve() if args.out else folder / f'browser{suffix}-results.json'
    output.write_text(json.dumps(report, indent=2) + '\n')
    (folder / f'wire{suffix}-results.json').write_text(json.dumps({'passed': report['passed'], 'scope': manifest['scope'], 'prebid': manifest['prebid']['version'],
        'cases': [{key: row[key] for key in ['program', 'arm', 'mobileFocus', 'entropyFocus', 'passed', 'wire', 'gamWire', 'checks']} for row in report['cases']]}, indent=2) + '\n')
    print(json.dumps({'passed': report['passed'], 'executions': len(report['cases']), 'output': str(output)}))
    return 0 if report['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
