"""Bounded native Price Floors proof with real pinned OpenX/PubMatic adapters.

Every HTTP request is intercepted locally. This executes the approved compiled
11.34 SDK unchanged, not a replacement adapter or a getFloor stub. Optional
controller and generated-332 coverage is reported separately when available;
the standalone native cases do not claim a live publisher or SSP result.
"""
import argparse
import gzip
import hashlib
import importlib.util
import json
import os
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
ORIGIN = 'https://floors.example.invalid'
PIN = '195e0c6069928ed906bde550cb4e4183d1dc8474'
APPROVED = 'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc'
PIN_1111 = '0f6ba177203d5f63e0a11453ed0c887fcf5efe33'
LOCKS = {'11.11.0': '8207a5e5551ec1d02125276b412e1cb18db5ff305c2babbb8c68fc361b109b7b',
         '11.34.0': '077338389169c8834d5bd1dedacd92094fb3b0e05a1c54fb4de7ffaa4b7d02d9'}


def check_receipt(manifest, config, sdk, stock_matrix=False):
    """Default full SDK remains byte-pinned; stock CI builds are a separate mode."""
    version, digest = manifest['prebidVersion'], hashlib.sha256(sdk).hexdigest()
    assert version in LOCKS and manifest['sourceCommit'] == (PIN_1111 if version == '11.11.0' else PIN)
    assert manifest['buildSha256'] == digest and config['version'] == version
    if stock_matrix:
        vendor = json.loads((ROOT / 'vendor/prebid/tanjug-11.34.0/prebid-config.json').read_text())
        modules = sorted(set(vendor['modules'] + ['allowActivities', 'gptPreAuction', 'rtdModule', 'contextualSignalsRtdProvider', 'contextualAuditRtdProvider', 'videoModule']))
        assert manifest['schemaVersion'] == 1 and manifest['sourceRepository'] == 'https://github.com/prebid/Prebid.js'
        assert manifest['upstreamLockSha256'] == LOCKS[version]
        assert manifest['modules'] == modules and config['modules'] == modules
        assert manifest['moduleSourceSha256'] == hashlib.sha256((ROOT / 'worker/runtime-321/prebid-module.mjs').read_bytes()).hexdigest()
        assert manifest['auditModuleSha256'] == hashlib.sha256((ROOT / 'tests/contextual-native/audit-rtd-provider.js').read_bytes()).hexdigest()
        assert {'priceFloors', 'currency', 'openxBidAdapter', 'pubmaticBidAdapter', 'schain'} <= set(modules)
        kind = 'locked-stock-CI-matrix'
    elif version == '11.34.0':
        assert digest == APPROVED
        assert 'modules/priceFloors.ts' not in [row['name'] for row in manifest['viewabilityPatches'] + manifest['observerPatches']]
        kind = manifest['kind']
    else:
        assert manifest['kind'] == 'mba399-test-only-native-1111' and manifest['adaptersUnmodified'] is True and manifest['sourceTrackedClean'] is True
        assert manifest['priceFloorsSha256'] == '82eee0448448cb610ff9f6fc1159c42804f4823e24cfcead60ecbc87979d340c'
        kind = manifest['kind']
    return version, digest, kind
SETUP = r'''() => {
 const pb=window.pbjs, f=window.fixture={native:[],responses:[],rejected:[],done:{},offers:{},held:[],inputs:[],events:[]};
 f.schain={ver:'1.0',complete:1,nodes:[{asi:'local.example.invalid',sid:'synthetic-site',hp:1}]};
 const copy=x=>JSON.parse(JSON.stringify(x));
 const initial={debug:false,bidderTimeout:1000,enableTIDs:true,consistentTIDs:true,
  userSync:{syncEnabled:false,syncsPerBidder:0,auctionDelay:0,userIds:[]},
  currency:{adServerCurrency:'EUR',defaultRates:{EUR:{USD:1.2}}},
  consentManagement:{gdpr:{cmpApi:'iab',timeout:1000}},
  schain:{validation:'strict',config:f.schain},
  floors:{enabled:true,auctionDelay:0,endpoint:{},floorMin:.4,skipRate:0,
   enforcement:{enforceJS:true,enforcePBS:false,floorDeals:false,bidAdjustment:true}}};
 if(window.__runtime332CreateController){
   f.consent={ready:true,epoch:1};f.savedFloors={...initial.floors,currency:'EUR',data:{currency:'EUR',
     schema:{delimiter:'|',fields:['mediaType','size','deviceType','dayType','timeOfDay']},values:{'*|*|*|*|*':.8,'banner|300x250|*|*|*':.8}}};
   f.controller=window.__runtime332CreateController(window,{enabled:true,endpoint:location.origin+'/model.json',siteId:'native-floor-fixture',allowedCodes:['P1','P2']},()=>f.consent);
   initial.floors=f.savedFloors;pb.setConfig(f.controller.configuration(pb,initial));
 }else pb.setConfig(initial);
 pb.setBidderConfig({bidders:['pubmatic'],config:{pubmatic:{gzipEnabled:false}}});
 pb.onEvent('bidRequested',req=>{for(const bid of req.bids){
   let eur,usd;try{eur=bid.getFloor?.({currency:'EUR',mediaType:'banner',size:[300,250]});usd=bid.getFloor?.({currency:'USD',mediaType:'banner',size:[300,250]});}catch(e){eur={error:String(e)};}
   f.native.push({auction:req.auctionId,bidder:req.bidderCode,code:bid.adUnitCode,bidId:bid.bidId,params:copy(bid.params),
     floorData:copy(bid.floorData||{}),quote:eur,quoteUSD:usd,original:bid});
  }});
 const row=bid=>({auction:bid.auctionId,bidder:bid.bidderCode,code:bid.adUnitCode,cpm:bid.cpm,
  originalCpm:bid.originalCpm,originalCurrency:bid.originalCurrency,currency:bid.currency,deal:bid.dealId,
  floorData:copy(bid.floorData||{}),reason:bid.rejectionReason,adId:bid.adId});
 pb.onEvent('bidResponse',bid=>f.responses.push(row(bid)));
 pb.onEvent('bidRejected',bid=>f.rejected.push(row(bid)));
 f.config=(extra={})=>pb.setConfig({floors:{enabled:true,auctionDelay:0,endpoint:{},floorMin:.4,skipRate:0,
   enforcement:{enforceJS:true,enforcePBS:false,floorDeals:false,bidAdjustment:true},...extra}});
 f.unit=(code,floor,version='model-v1')=>({code,mediaTypes:{banner:{sizes:[[300,250]]}},
   ortb2Imp:{ext:{gpid:'publisher:'+code,data:{publisher:'preserved'}}},
   floors:{floorsSchemaVersion:1,currency:'EUR',modelVersion:version,modelTimestamp:1796817600,
    schema:{delimiter:'|',fields:['mediaType','size']},values:{'banner|300x250':floor,'*|*':floor}},
   bids:[{bidder:'openx',params:{unit:'1',delDomain:'synthetic.example.invalid'}},
    {bidder:'pubmatic',params:{publisherId:'1',adSlot:'synthetic-slot@300x250'}}]});
 f.start=(id,units,prices,options={})=>{
   f.offers[id]={prices,...options};
   const original=copy(units);if(f.controller)original.forEach(unit=>delete unit.floors);
   const before=copy(original.map(u=>u.floors||null)),adUnits=f.controller?f.controller.prepare(original,id):original;
   f.inputs.push({id,units:original,before});
   f.done[id]=false;
   pb.requestBids({auctionId:id,adUnits,timeout:1000,bidsBackHandler:()=>{f.done[id]=true;}});
   return id;
 };
 f.snapshot=()=>({native:f.native.map(({original,...bid})=>bid),responses:f.responses,rejected:f.rejected,done:f.done,
  floorConfig:copy(pb.getConfig('floors')),controller:f.controller?.snapshot(),inputFloorsUnchanged:f.inputs.every(x=>JSON.stringify(x.before)===JSON.stringify(x.units.map(u=>u.floors||null)))});
 return {version:pb.version,modules:pb.installedModules};
}'''


def require(row, label, condition):
    row['checks'].append({'label': label, 'passed': bool(condition)})
    assert condition, label


def settle(page, auction):
    page.wait_for_function('(id)=>fixture.done[id]===true', arg=auction, timeout=6000)


def run(browser, sdk, name, controller_source=None, version='11.34.0'):
    result = {'name': name, 'checks': [], 'wire': [], 'blocked': [], 'errors': [], 'nativeCompiled': True}
    context = browser.new_context(viewport={'width': 1200, 'height': 900}, timezone_id='UTC', service_workers='block')
    page = context.new_page()
    page.on('pageerror', lambda error: result['errors'].append(str(error)))
    held, models = [], []
    now = datetime.now(timezone.utc)
    model = {'schemaVersion': 1, 'siteId': 'native-floor-fixture', 'modelVersion': 'remote-v1',
             'issuedAt': (now - timedelta(seconds=2)).isoformat(timespec='seconds').replace('+00:00', 'Z'),
             'expiresAt': (now + timedelta(minutes=5)).isoformat(timespec='seconds').replace('+00:00', 'Z'), 'currency': 'EUR',
             'schema': {'delimiter': '|', 'fields': ['adUnitCode', 'mediaType', 'size', 'deviceType', 'country', 'dayType', 'timeOfDay']},
             'values': {'p1|banner|300x250|desktop|RS|*|*': 2, 'p2|banner|300x250|desktop|RS|*|*': 3, '*|*|*|*|*|*|*': 1.5}}
    if name == 'controller-mismatched-currency-fallback':
        model['currency'] = 'USD'

    def fulfill_model():
        for request in list(models):
            try:
                request.fulfill(content_type='application/json', body=json.dumps(model))
            except Exception as error:
                result.setdefault('abortedModelFulfill', []).append(type(error).__name__)
            models.remove(request)

    def respond(route, request, body, bidder, offer):
        bids = []
        for imp in body['imp']:
            for index, price in enumerate(offer['prices']):
                bid = {'id': f'{bidder}-{imp["id"]}-{index}', 'impid': imp['id'], 'price': price,
                       'w': 300, 'h': 250, 'mtype': 1, 'adm': '<div>Synthetic local native floors</div>',
                       'crid': 'local-' + bidder, 'adomain': ['example.invalid'], 'ext': {'prebid': {'type': 'banner'}}}
                if offer.get('deal'):
                    bid['dealid'] = 'synthetic-deal'
                bids.append(bid)
        route.fulfill(content_type='application/json', headers={'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true'},
                      body=json.dumps({'id': body.get('id', 'synthetic'), 'cur': offer.get('currency', 'EUR'), 'seatbid': [{'seat': bidder, 'bid': bids}]}))

    def route(request):
        url = request.request.url
        if url == ORIGIN + '/fixture':
            request.fulfill(content_type='text/html', body='<!doctype html><html><head><link rel="icon" href="data:"></head><body><div id="P1"></div><div id="P2"></div></body></html>')
        elif url == ORIGIN + '/model.json':
            result.setdefault('modelRequests', []).append({'method': request.request.method, 'headers': request.request.all_headers()})
            models.append(request)
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            if request.request.method == 'OPTIONS':
                request.fulfill(status=204, headers={'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true',
                    'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST'})
                return
            raw = request.request.post_data_buffer or b''
            if raw[:2] == b'\x1f\x8b':
                raw = gzip.decompress(raw)
            body = json.loads(raw)
            bidder = 'openx' if 'openx.net' in url else 'pubmatic'
            native = page.evaluate('(id)=>fixture.native.find(row=>row.bidId===id)?.auction', body['imp'][0]['id'])
            offer = page.evaluate('(id)=>fixture.offers[id]', native)
            result['wire'].append({'bidder': bidder, 'auction': native, 'method': request.request.method, 'body': body})
            if offer.get('hold'):
                held.append((request, body, bidder, offer))
            else:
                respond(request, request.request, body, bidder, offer)
        else:
            result['blocked'].append(url)
            request.abort()

    context.route('**/*', route)
    try:
        page.goto(ORIGIN + '/fixture')
        page.evaluate('''()=>{window.pbjs={que:[]};window.__tcfapi=(cmd,version,cb)=>{
          if(cmd==='addEventListener'||cmd==='getTCData')cb({gdprApplies:false,eventStatus:'tcloaded',cmpStatus:'loaded',listenerId:1},true);
          else if(cmd==='ping')cb({cmpLoaded:true,gdprApplies:false,cmpStatus:'loaded'},true);else cb(true);};}''')
        if controller_source is not None and name.startswith('controller-'):
            page.evaluate('''()=>{window.__AD_GEO={version:1,getSnapshot:()=>({version:1,status:'known',source:'cloudflare',country:'RS'})};}''')
            page.add_script_tag(content=controller_source.replace('export function createDynamicFloorsController', 'window.__runtime332CreateController = function createDynamicFloorsController', 1))
        page.add_script_tag(content=sdk.decode())
        setup = page.evaluate(SETUP)
        result['setup'] = setup
        require(result, 'actual pinned native core is installed', setup['version'] == 'v' + version and {'priceFloors', 'openxBidAdapter', 'pubmaticBidAdapter'} <= set(setup['modules']))
        a, b = '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'
        if name == 'per-unit-wire-and-rejection':
            page.evaluate('(id)=>fixture.start(id,[fixture.unit("P1",2),fixture.unit("P2",3)], [1.99,2,2.01,2.99,3,3.01])', a)
            settle(page, a)
        elif name == 'deferred-before-native-snapshot':
            page.evaluate('''({a,b})=>{
              fixture.hook=(next,req)=>{if(req.auctionId===a)fixture.release=()=>next(req);else next(req);};
              pbjs.requestBids.before(fixture.hook,1);
              fixture.start(a,[fixture.unit('P1',2,'model-A')],[1.99,2,2.01]);
              fixture.start(b,[fixture.unit('P1',3,'model-B')],[2.99,3,3.01]);
            }''', {'a': a, 'b': b})
            settle(page, b)
            require(result, 'first request is genuinely held before floor snapshot', page.evaluate('(id)=>!fixture.native.some(row=>row.auction===id)', a))
            page.evaluate('fixture.release()')
            settle(page, a)
        elif name == 'overlapping-active-auctions':
            page.evaluate('(id)=>fixture.start(id,[fixture.unit("P1",2,"model-A")],[1.99,2,2.01],{hold:true})', a)
            page.wait_for_function('(id)=>fixture.native.filter(row=>row.auction===id).length===2', arg=a)
            for _ in range(100):
                if len(held) == 2:
                    break
                page.wait_for_timeout(5)
            require(result, 'both old adapter responses wait while native snapshot exists', len(held) == 2)
            page.evaluate('(id)=>fixture.start(id,[fixture.unit("P1",3,"model-B")],[2.99,3,3.01])', b)
            settle(page, b)
            for request, body, bidder, offer in held:
                respond(request, request.request, body, bidder, offer)
            settle(page, a)
        elif name == 'foreign-global-model-precedence':
            page.evaluate('''(id)=>{fixture.foreign={floorsSchemaVersion:1,currency:'EUR',modelVersion:'foreign',
              schema:{delimiter:'|',fields:['mediaType','size']},values:{'*|*':2.75}};
              fixture.config({data:fixture.foreign});fixture.foreignBefore=JSON.stringify(pbjs.getConfig('floors'));
              fixture.start(id,[fixture.unit('P1',4,'owned-must-not-overwrite')],[2.74,2.75,2.76]);}''', a)
            settle(page, a)
            require(result, 'foreign global config is byte-for-byte preserved', page.evaluate('fixture.foreignBefore===JSON.stringify(pbjs.getConfig("floors"))'))
        elif name == 'native-disabled-authority':
            page.evaluate('(id)=>{pbjs.setConfig({floors:{enabled:false}});fixture.start(id,[fixture.unit("P1",4)],[1,2]);}', a)
            settle(page, a)
        elif name == 'native-zero-is-empty-quote':
            page.evaluate('(id)=>{fixture.config({floorMin:0});fixture.start(id,[fixture.unit("P1",0)],[1]);}', a)
            settle(page, a)
        elif name == 'native-deals-and-mandatory-threshold':
            page.evaluate('''(id)=>{fixture.config({floorMin:1});
              pbjs.bidderSettings={standard:{bidCpmAdjustment:cpm=>cpm<1?0:cpm},pubmatic:{bidCpmAdjustment:cpm=>cpm<2?0:cpm}};
              fixture.start(id,[fixture.unit('P1',3)],[.5,1,2],{deal:true});}''', a)
            settle(page, a)
        elif name == 'hard-and-bidder-minima':
            page.evaluate('''(id)=>{fixture.config({floorMin:1});
              pbjs.bidderSettings={standard:{bidCpmAdjustment:cpm=>cpm<1?0:cpm},pubmatic:{bidCpmAdjustment:cpm=>cpm<2?0:cpm}};
              fixture.start(id,[fixture.unit('P1',.5)],[.99,1,1.99,2]);}''', a)
            settle(page, a)
        elif name == 'requested-currency-conversion':
            page.evaluate('(id)=>fixture.start(id,[fixture.unit("P1",2)],[2.39,2.4,2.41],{currency:"USD"})', a)
            settle(page, a)
        elif name == 'missing-currency-conversion-native-baseline':
            page.evaluate('(id)=>{pbjs.setConfig({currency:{adServerCurrency:null}});fixture.start(id,[fixture.unit("P1",2)],[1.5,1.99],{currency:"USD"});}', a)
            settle(page, a)
        elif name.startswith('controller-'):
            require(result, 'exact controller configures the actual approved native core', page.evaluate('fixture.controller?.snapshot().configured') is True)
            if name == 'controller-unknown-consent':
                page.evaluate('fixture.consent={ready:false,epoch:1}')
            if name == 'controller-deferred-model-arrival':
                page.evaluate('''(id)=>{fixture.hook=(next,req)=>{if(req.auctionId===id)fixture.release=()=>next(req);else next(req);};pbjs.requestBids.before(fixture.hook,1);}''', a)
            page.evaluate('(id)=>fixture.start(id,[fixture.unit("P1",4)],[.79,.8,.81])', a)
            if name != 'controller-deferred-model-arrival':
                settle(page, a)
            if name == 'controller-unknown-consent':
                require(result, 'unknown consent does not start any model request', not result.get('modelRequests'))
            else:
                page.wait_for_function('fixture.controller.snapshot().pending===true')
                for _ in range(100):
                    if models:
                        break
                    page.wait_for_timeout(2)
                require(result, 'model is pending independently from native ads', len(models) == 1)
                if name == 'controller-foreign-config-preserved':
                    page.evaluate('''()=>{fixture.foreign={floorsSchemaVersion:1,currency:'EUR',modelVersion:'foreign',schema:{delimiter:'|',fields:['mediaType','size']},values:{'*|*':2.75}};
                      fixture.config({data:fixture.foreign});fixture.foreignBefore=JSON.stringify(pbjs.getConfig('floors'));}''')
                if name == 'controller-consent-revocation':
                    page.evaluate('fixture.consent={ready:false,epoch:2};fixture.controller.consentChanged()')
                fulfill_model()
                if name in ['controller-late-model-arrival', 'controller-deferred-model-arrival']:
                    page.wait_for_function('fixture.controller.snapshot().modelVersion==="remote-v1"')
                else:
                    page.wait_for_function('fixture.controller.snapshot().pending===false')
            expected = 2.75 if name == 'controller-foreign-config-preserved' else 2 if name in ['controller-late-model-arrival', 'controller-deferred-model-arrival'] else .8
            result['expectedFloors'] = {a: .8, b: expected}
            page.evaluate('({id,price})=>fixture.start(id,[fixture.unit("P1",4)],[price-.01,price,price+.01])', {'id': b, 'price': expected})
            settle(page, b)
            if name == 'controller-deferred-model-arrival':
                require(result, 'old prepared request is held while a new remote model enters the native core', page.evaluate('(id)=>!fixture.native.some(row=>row.auction===id)', a))
                page.evaluate('fixture.release()')
                settle(page, a)
            if name == 'controller-foreign-config-preserved':
                require(result, 'controller never overwrites a later foreign global model', page.evaluate('fixture.foreignBefore===JSON.stringify(pbjs.getConfig("floors"))'))
            if name in ['controller-unknown-consent', 'controller-consent-revocation']:
                require(result, 'pending consent never becomes remote model permission', page.evaluate('fixture.controller.snapshot().modelVersion===null'))
            if name == 'controller-mismatched-currency-fallback':
                require(result, 'different-currency remote model is explicitly rejected', page.evaluate('fixture.controller.snapshot().events.some(row=>row.reason==="invalid-model")'))
        else:
            raise AssertionError('Unknown case ' + name)
        result['state'] = state = page.evaluate('fixture.snapshot()')
        native = {row['bidId']: row for row in state['native']}
        require(result, 'unchanged real OpenX and PubMatic adapters both made HTTP', {row['bidder'] for row in result['wire']} == {'openx', 'pubmatic'})
        require(result, 'input per-unit floor objects were not mutated', state['inputFloorsUnchanged'])
        for request in result['wire']:
            require(result, 'wire is actual serialized OpenRTB POST', request['method'] == 'POST')
            require(result, 'saved supply chain survives actual adapter wire', request['body'].get('source', {}).get('ext', {}).get('schain') == page.evaluate('fixture.schain'))
            for imp in request['body']['imp']:
                bid = native[imp['id']]
                require(result, 'bidder IDs remain exact synthetic input IDs', bid['params'].get('unit') == '1' if request['bidder'] == 'openx' else bid['params'].get('publisherId') == '1')
                require(result, 'publisher-owned GPID and first-party input survive', imp.get('ext', {}).get('gpid') == 'publisher:' + bid['code'] and imp.get('ext', {}).get('data', {}).get('publisher') == 'preserved')
                if name == 'native-disabled-authority':
                    require(result, 'disabled native floor hook sends no synthesized floor', imp.get('bidfloor') is None and not bid.get('quote'))
                    continue
                if name == 'missing-currency-conversion-native-baseline':
                    require(result, 'adapter declines a floor quote in the wrong requested currency', imp.get('bidfloor') is None)
                    continue
                expected = result['expectedFloors'][request['auction']] if name.startswith('controller-') else 2.75 if name == 'foreign-global-model-precedence' else 0 if name == 'native-zero-is-empty-quote' else 3 if name == 'native-deals-and-mandatory-threshold' else 1 if name == 'hard-and-bidder-minima' else 3 if request['auction'] == b or bid['code'] == 'P2' else 2
                if expected == 0:
                    require(result, 'native legitimate zero returns empty object rather than a numeric quote', bid['quote'] == {} and bid['floorData']['location'] == 'adUnit' and bid['floorData']['floorMin'] == 0)
                else:
                    require(result, 'native request floor equals immutable selected per-unit context', bid['quote']['floor'] == expected and bid['quote']['currency'] == 'EUR')
                    require(result, 'actual unmodified adapter wire quotes the corresponding currency floor',
                            imp.get('bidfloorcur') in ['EUR', 'USD'] and abs(imp['bidfloor'] - expected * (1.2 if imp['bidfloorcur'] == 'USD' else 1)) < .00001)
        if name == 'per-unit-wire-and-rejection':
            require(result, 'native rejects only actual below-floor responses', all(row['reason'] == 'Bid does not meet price floor' and row['cpm'] < row['floorData']['floorValue'] for row in state['rejected']) and len(state['rejected']) == 10)
            require(result, 'equality boundary is accepted natively on both units/bidders', all(any(row['code'] == code and row['bidder'] == bidder and row['cpm'] == floor for row in state['responses']) for code, floor in [('P1', 2), ('P2', 3)] for bidder in ['openx', 'pubmatic']))
        if name in ['deferred-before-native-snapshot', 'overlapping-active-auctions']:
            require(result, 'both model versions remain independent across request ordering', {row['floorData']['modelVersion'] for row in state['native'] if row['auction'] == a} == {'model-A'} and {row['floorData']['modelVersion'] for row in state['native'] if row['auction'] == b} == {'model-B'})
            require(result, 'old and new responses use their own snapshot for enforcement', len(state['rejected']) == 4 and len(state['responses']) == 8)
        if name == 'foreign-global-model-precedence':
            require(result, 'foreign global model remains native authority', all(row['floorData']['location'] == 'setConfig' and row['floorData']['modelVersion'] == 'foreign' for row in state['native']))
        if name == 'native-disabled-authority':
            require(result, 'per-unit data does not override explicit global disable', state['floorConfig']['enabled'] is False and len(state['responses']) == 4 and not state['rejected'])
        if name == 'native-deals-and-mandatory-threshold':
            require(result, 'native floorDeals false does not reject deal bids', not state['rejected'] and len(state['responses']) == 6 and all(row.get('deal') for row in state['responses']))
            require(result, 'saved threshold adjustments still zero deal bids below manual minima', any(row['cpm'] == 0 for row in state['responses']) and any(row['bidder'] == 'pubmatic' and row['cpm'] == 2 for row in state['responses']))
        if name == 'hard-and-bidder-minima':
            require(result, 'hard and stricter bidder threshold remain mandatory', all(row['cpm'] >= (2 if row['bidder'] == 'pubmatic' else 1) for row in state['responses']) and len(state['responses']) == 4 and len(state['rejected']) == 4)
        if name == 'requested-currency-conversion':
            require(result, 'getFloor converts to adapter-requested currency with a verified rate', all(abs(row['quoteUSD']['floor'] - 2.4) < .00001 and row['quoteUSD']['currency'] == 'USD' for row in state['native']))
            require(result, 'native currency conversion preserves original bid values', len(state['rejected']) == 4 and len(state['responses']) == 2 and all(row['originalCurrency'] == 'USD' for row in state['responses']))
            require(result, 'existing four-decimal conversion conservatively rejects the rounded boundary', all(any(row['bidder'] == bidder and row['originalCpm'] == 2.4 and row['cpm'] == 1.9999 and row['reason'] == 'Bid does not meet price floor' for row in state['rejected']) for bidder in ['openx', 'pubmatic']))
        if name == 'missing-currency-conversion-native-baseline':
            require(result, 'negative control actually removes the native converter', page.evaluate('typeof pbjs.convertCurrency') == 'undefined')
            require(result, 'native quote failure returns original model currency', all(row['quoteUSD'] == {'floor': 2, 'currency': 'EUR'} for row in state['native']))
            require(result, 'baseline native conversion failure admits un-enforced foreign currency bids', len(state['responses']) == 4 and not state['rejected'] and all(row['currency'] == 'USD' and row['cpm'] < 2 and row['floorData'] == {} for row in state['responses']))
        if name.startswith('controller-'):
            require(result, 'every natural request still starts fresh native bidder HTTP', len(result['wire']) == 4 and {row['auction'] for row in result['wire']} == {a, b})
            require(result, 'old prepared auction retains manual native model identity', all(row['floorData'].get('modelVersion') == 'manual' for row in state['native'] if row['auction'] == a))
            if name in ['controller-late-model-arrival', 'controller-deferred-model-arrival']:
                require(result, 'next native auction selects contextual country/adUnit remote model', all(row['floorData'].get('modelVersion') == 'remote-v1' for row in state['native'] if row['auction'] == b))
            for model_request in result.get('modelRequests', []):
                require(result, 'owned model transport sends no credentials or referrer', model_request['method'] == 'GET' and not any(key in model_request['headers'] for key in ['cookie', 'authorization', 'referer']))
        require(result, 'no browser execution errors', not result['errors'])
        result['passed'] = True
    except Exception as error:
        result['passed'], result['failure'] = False, repr(error)
        try:
            result['failureState'] = page.evaluate('window.fixture?.snapshot?.()')
        except Exception:
            pass
    finally:
        context.close()
    return result


def run_generated(browser, folder, manifest, read, gpt, prior, program, arm, control=None):
    """Exact generated 3.32 arm behind its shipped loader and native GPT bytes."""
    meta = next(row for row in manifest['packages'] if row['program'] == program)
    origin = prior.ORIGIN
    result = {'name': 'generated-332-' + (control or 'lifecycle'), 'program': program, 'arm': arm, 'control': control,
              'checks': [], 'wire': [], 'gamWire': [], 'modelRequests': [], 'served': [], 'blocked': [], 'errors': [],
              'nativeCompiled': True, 'generated332': True}
    context = browser.new_context(viewport={'width': 1440, 'height': 900}, timezone_id='UTC', service_workers='block')
    context.add_cookies([{'name': 'must_not_be_sent', 'value': 'synthetic', 'domain': 'floors.example.invalid', 'path': '/', 'secure': True, 'sameSite': 'None'}])
    page = context.new_page()
    page.on('pageerror', lambda error: result['errors'].append(str(error)))
    pending_models = []
    now = datetime(2026, 12, 9, 12, tzinfo=timezone.utc)
    model = {'schemaVersion': 1, 'siteId': 'placement-site', 'modelVersion': 'generated-v1',
             'issuedAt': (now - timedelta(minutes=1)).isoformat(timespec='seconds').replace('+00:00', 'Z'),
             'expiresAt': (now + timedelta(hours=1)).isoformat(timespec='seconds').replace('+00:00', 'Z'),
             'currency': 'EUR', 'schema': {'delimiter': '|', 'fields': ['adUnitCode', 'mediaType', 'size', 'country']},
             'values': {'billboard|banner|300x250|RS': .5, 'p1|banner|300x250|RS': .8, '*|*|*|*': .2}}

    def route(request):
        url = request.request.url
        path = urlsplit(url).path.lstrip('/')
        relative = f"{meta['folder']}/{path}"
        if url == origin + '/fixture':
            request.fulfill(content_type='text/html', body='<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1">'
                '<link rel="icon" href="data:"><script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>'
                '<script src="/prebid.js"></script><script defer src="/ads.js"></script></head><body style="margin:0">'
                '<div id="Billboard" class="wrapperAd" style="height:250px"></div><div id="P1" class="wrapperAd lazyAd" style="height:250px"></div>'
                '<main style="height:2000px"></main></body></html>')
        elif url.startswith(origin + '/') and relative in manifest['files']:
            result['served'].append(path)
            request.fulfill(content_type='application/javascript', body=read(relative))
        elif url in gpt:
            request.fulfill(content_type='application/javascript', body=gpt[url])
        elif url == 'https://floors.example.invalid/model.json':
            result['modelRequests'].append({'method': request.request.method, 'headers': request.request.all_headers(), 'phase': page.evaluate('window.__phase')})
            if page.evaluate('window.__floorNative.some(row=>row.code==="Billboard")'):
                request.fulfill(content_type='application/json', headers={'access-control-allow-origin': origin}, body=json.dumps(model))
            else:
                pending_models.append(request)
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            bidder = 'openx' if 'openx.net' in url else 'pubmatic'
            if request.request.method == 'OPTIONS':
                request.fulfill(status=204, headers={'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true',
                    'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST'})
                return
            raw = request.request.post_data_buffer or b''
            if raw[:2] == b'\x1f\x8b':
                raw = gzip.decompress(raw)
            body = json.loads(raw)
            phase = page.evaluate('window.__phase')
            result['wire'].append({'bidder': bidder, 'phase': phase, 'method': request.request.method, 'body': body})
            if page.evaluate('window.__floorNative.some(row=>row.code==="Billboard")'):
                while pending_models:
                    model_request = pending_models.pop(0)
                    model_request.fulfill(content_type='application/json', headers={'access-control-allow-origin': origin}, body=json.dumps(model))
            bids = []
            for imp in body['imp']:
                native = page.evaluate('(id)=>__floorNative.find(row=>row.bidId===id)', imp['id'])
                floor = native['quote']['floor']
                prices = [1.5] if phase == 'conversion-missing' else [3] if phase == 'conversion-available' else [max(0, floor - .01), floor, floor + .01]
                for index, price in enumerate(prices):
                    bids.append({'id': f'{bidder}-{imp["id"]}-{index}', 'impid': imp['id'], 'price': price,
                        'w': 300, 'h': 250, 'mtype': 1, 'adm': '<div>Locally intercepted generated 3.32</div>',
                        'crid': 'local-' + bidder, 'adomain': ['example.invalid'], 'ext': {'prebid': {'type': 'banner'}}})
            currency = 'USD' if phase in ['conversion-missing', 'conversion-available'] else 'EUR'
            request.fulfill(content_type='application/json', headers={'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true'},
                body=json.dumps({'id': body.get('id', 'synthetic'), 'cur': currency, 'seatbid': [{'seat': bidder, 'bid': bids}]}))
        elif '/gampad/ads?' in url:
            result['gamWire'].append({'phase': page.evaluate('window.__phase'), **prior.decode_gam(url)})
            request.fulfill(status=204, body='')
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file@1/latest.json'):
            request.fulfill(content_type='application/json', headers={'access-control-allow-origin': '*'},
                body=json.dumps({'conversions': {'EUR': {'EUR': 1, 'USD': 1.2}, 'USD': {'USD': 1, 'EUR': 1 / 1.2}}}))
        else:
            result['blocked'].append(url)
            request.abort()

    extra = r'''(()=>{
      window.__floorNative=[];window.__floorResponses=[];window.__floorRejected=[];
      pbjs.que.push(()=>{
        pbjs.onEvent('bidRequested',request=>{for(const bid of request.bids||[]){
          const quote=bid.getFloor?.({currency:'EUR',mediaType:'banner',size:[300,250]});
          const quoteUSD=bid.getFloor?.({currency:'USD',mediaType:'banner',size:[300,250]});
          __floorNative.push({phase:__phase,auction:request.auctionId,bidId:bid.bidId,bidder:request.bidderCode,code:bid.adUnitCode,
            floorData:JSON.parse(JSON.stringify(bid.floorData||{})),quote,quoteUSD,params:JSON.parse(JSON.stringify(bid.params))});
        }});
        const row=bid=>({phase:__phase,auction:bid.auctionId,bidder:bid.bidderCode,code:bid.adUnitCode,adId:bid.adId,cpm:bid.cpm,
          originalCpm:bid.originalCpm,originalCurrency:bid.originalCurrency,currency:bid.currency,
          floorData:JSON.parse(JSON.stringify(bid.floorData||{})),reason:bid.rejectionReason});
        pbjs.onEvent('bidResponse',bid=>__floorResponses.push(row(bid)));
        pbjs.onEvent('bidRejected',bid=>__floorRejected.push(row(bid)));
      });
    })();'''
    try:
        context.route('**/*', route)
        page.clock.install(time=now)
        page.clock.pause_at(now + timedelta(seconds=1))
        page.add_init_script(prior.SETUP.replace('%OPTIONS%', json.dumps({'arm': arm})).replace('%REFUSAL%', json.dumps(prior.REFUSAL_TC)) + extra)
        page.goto(origin + '/fixture')
        page.wait_for_function('window.__AD_RUNTIME_STARTED')
        prior.advance(page, 500)
        require(result, 'generated pending CMP starts no model, SSP or GAM traffic', not result['wire'] and not result['gamWire'] and not result['modelRequests'])
        page.evaluate("window.__phase='initial';__setConsent(true)")
        prior.advance(page, 2500)
        page.evaluate("window.__phase='lazy';__fireLazy()")
        prior.advance(page, 2500)
        require(result, 'generated program and real GPT dispatch execute', bool(result['wire']) and bool(result['gamWire']))
        page.evaluate("window.__phase='refresh'")
        prior.advance(page, 35000)
        if control == 'missing-conversion':
            page.evaluate("window.__phase='conversion-missing';pbjs.setConfig({currency:{adServerCurrency:null}})")
            prior.advance(page, 35000)
        elif control == 'valid-conversion':
            page.evaluate("window.__phase='conversion-available';pbjs.setConfig({currency:{adServerCurrency:'EUR',rates:{EUR:{EUR:1,USD:1.2}}}})")
            prior.advance(page, 35000)
        result['state'] = state = page.evaluate('''()=>({native:__floorNative,responses:__floorResponses,rejected:__floorRejected,
          dispatch:__dispatch,assignment:AdVariant.snapshot(),measurement:AdVariant.measurement(),cache:window.__AD_BID_CACHE?.snapshot(),
          readiness:window.__AD_READINESS?.snapshot(),floors:window.__AD_FLOORS?.snapshot?.(),
          globalFloorConfig:JSON.parse(JSON.stringify(pbjs.getConfig('floors'))),targeting:pbjs.getAdserverTargeting()})''')
        require(result, 'shipped loader selected the exact requested A/B arm', state['assignment']['variant'] == arm and state['assignment']['loader'] == '1.5.0')
        require(result, 'existing uncounted loader adds no paid collection', state['measurement']['collection'] == 'memory-only')
        native = {row['bidId']: row for row in state['native']}
        for request in result['wire']:
            require(result, 'generated fresh demand uses unchanged upstream adapters', request['method'] == 'POST')
            require(result, 'generated wire retains saved site SChain', request['body'].get('source', {}).get('ext', {}).get('schain') == {'ver': '1.0', 'complete': 1, 'nodes': [{'asi': 'site.example.invalid', 'sid': 'site', 'hp': 1}]})
            for imp in request['body']['imp']:
                bid = native[imp['id']]
                require(result, 'native identities and bidder IDs survive generated request', bid['params'].get('unit') == '1' if request['bidder'] == 'openx' else bid['params'].get('publisherId') == '1')
                require(result, 'actual native auction and wire transaction ID remain exact', request['body'].get('source', {}).get('tid') == bid['auction'])
                if request['phase'] == 'conversion-missing':
                    require(result, 'missing conversion never fabricates an adapter floor in another currency', imp.get('bidfloor') is None)
                    continue
                if imp.get('bidfloor') is None:
                    require(result, 'early unavailable currency quote is declined instead of mislabeled on adapter wire', bid['quoteUSD']['currency'] == 'EUR' and bid['quoteUSD']['floor'] == bid['quote']['floor'])
                    continue
                quote = bid['quoteUSD'] if imp.get('bidfloorcur') == 'USD' else bid['quote']
                require(result, 'getFloor and real adapter wire agree on the current currency floor', imp.get('bidfloorcur') == quote['currency'] and abs(imp['bidfloor'] - quote['floor']) < .0001)
        dynamic = manifest.get('dynamic', manifest.get('dynamicFloors', True))
        if dynamic:
            require(result, 'one bounded owned model GET is issued after consent', len(result['modelRequests']) == 1 and result['modelRequests'][0]['method'] == 'GET')
            require(result, 'model GET omits actual cookie, authorization and referrer', not any(key in result['modelRequests'][0]['headers'] for key in ['cookie', 'authorization', 'referer']))
            require(result, 'first native auction retains saved manual fallback', any(row['floorData'].get('modelVersion') == 'manual' and row['quote']['floor'] == .04 for row in state['native']))
            require(result, 'later natural auctions use contextual remote floor values', all(any(row['code'] == code and row['quote']['floor'] == floor and row['floorData'].get('modelVersion') == 'generated-v1' for row in state['native']) for code, floor in [('Billboard', .5), ('P1', .8)]))
            require(result, 'future native global configuration remains model-free', not state['globalFloorConfig'].get('data') and state['globalFloorConfig'].get('endpoint') == {})
            require(result, 'real controller ownership remains valid through native normalization', state['floors']['configured'] is True and state['floors']['phase'] == 'ready')
            if arm == 'B':
                failures = state['cache']['counters']['filterRejections']
                require(result, 'real cache uses the controller-owned current model and guarded adjustments', state['cache']['status'] == 'active' and failures.get('floor', 0) > 0 and not failures.get('floor-adjustment-unsupported'))
        else:
            require(result, 'explicit OFF performs no remote model GET', not result['modelRequests'])
            require(result, 'OFF retains existing manual native data', bool(state['globalFloorConfig'].get('data')))
        require(result, 'every refresh still makes fresh native demand with cache either OFF or ON', {row['bidder'] for row in result['wire'] if row['phase'] == 'refresh'} == {'openx', 'pubmatic'})
        require(result, 'real native below-floor responses are actually rejected', any(row['reason'] == 'Bid does not meet price floor' for row in state['rejected']))
        if control == 'missing-conversion':
            rows = [row for row in state['responses'] if row['phase'] == 'conversion-missing']
            require(result, 'ON currency guard zeros every actual unconvertible foreign-currency response', bool(rows) and all(row['currency'] == 'USD' and row['cpm'] == 0 for row in rows))
            wires = [fields for request in result['gamWire'] if request['phase'] == 'conversion-missing' for fields in request['slots'].values()]
            require(result, 'zeroed foreign-currency bids never reach actual GAM targeting', bool(wires) and all(not fields.get('hb_adid') for fields in wires))
        if control == 'valid-conversion':
            rows = [row for row in state['responses'] if row['phase'] == 'conversion-available']
            require(result, 'valid native conversion survives guard without a second conversion', bool(rows) and all(row['originalCpm'] == 3 and row['originalCurrency'] == 'USD' and row['currency'] == 'EUR' and row['cpm'] == 2.4999 for row in rows))
        require(result, 'generated readable/minified arm has no browser execution error', not result['errors'])
        result['passed'] = True
    except Exception as error:
        result['passed'], result['failure'] = False, repr(error)
        try:
            result['failureState'] = page.evaluate('({native:window.__floorNative,responses:window.__floorResponses,rejected:window.__floorRejected,globals:Object.keys(window).filter(key=>key.startsWith("__AD_"))})')
        except Exception:
            pass
    finally:
        context.close()
    return result


def generated_main(args):
    folder = args.fixtures.resolve()
    manifest = json.loads((folder / 'manifest.json').read_text())
    assert manifest['version'] == '3.32.0'
    def read(relative):
        path = folder / relative
        return gzip.decompress(Path(str(path) + '.gz').read_bytes()) if manifest['storage'].get(relative) == 'gzip' else path.read_bytes()
    for relative, digest in manifest['files'].items():
        assert hashlib.sha256(read(relative)).hexdigest() == digest, ('Changed generated fixture', relative)
    sdk = read(manifest['packages'][0]['folder'] + '/prebid.js')
    version, sdk_hash, sdk_kind = check_receipt(manifest['nativeBuild'], manifest['prebid'], sdk, args.stock_matrix)
    gpt = {entry['url']: (ROOT / 'vendor/gpt/m202611120201' / entry['file']).read_bytes() for entry in manifest['gpt']['files']}
    for entry in manifest['gpt']['files']:
        assert hashlib.sha256(gpt[entry['url']]).hexdigest() == entry['sha256']
    spec = importlib.util.spec_from_file_location('runtime331_native_setup', ROOT / 'scripts/verify-runtime331-browser.py')
    prior = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(prior)
    report = {'scope': 'Exact generated 3.32 readable/minified arms behind shipped loader 1.5, actual pinned native GPT/OpenX/PubMatic; every network request locally intercepted.',
              'prebid': version, 'sourceCommit': manifest['nativeBuild']['sourceCommit'], 'sdkSha256': sdk_hash, 'sdkKind': sdk_kind, 'networkPassThrough': 0, 'productionReady': False,
              'fixtureManifestSha256': hashlib.sha256((folder / 'manifest.json').read_bytes()).hexdigest(),
              'coverage': {'compiledNative': True, 'controller': manifest['dynamic'], 'generated332': True,
                           'native1111': 'compiled-stock-matrix' if version == '11.11.0' else 'not-in-this-execution'}, 'cases': []}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_PATH'), args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            cases = [('ads.min.js', 'A', args.control)] if args.control else [(program, arm, None) for program in ['ads.js', 'ads.min.js'] for arm in ['A', 'B']]
            for program, arm, control in cases:
                row = run_generated(browser, folder, manifest, read, gpt, prior, program, arm, control)
                report['cases'].append(row)
                print(json.dumps({'program': program, 'arm': arm, 'control': control, 'passed': row['passed'], 'failure': row.get('failure')}), flush=True)
        finally:
            browser.close()
    report['passed'] = bool(report['cases']) and all(row['passed'] for row in report['cases'])
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'passed': report['passed'], 'cases': len(report['cases']), 'out': str(args.out)}))
    return 0 if report['passed'] else 1


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--prebid', type=Path, default=ROOT / 'vendor/prebid/ad-viewability-11.34.0-1')
    parser.add_argument('--stock-matrix', action='store_true', help='Accept only the separately receipt-checked build-runtime324-prebid.mjs stock CI profile, at either exact pin.')
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--fixtures', type=Path, help='Run exact generated 3.32 programs from prepare-runtime332-browser-fixtures.mjs.')
    parser.add_argument('--control', choices=['missing-conversion', 'valid-conversion'], help='Focused generated-program native currency guard control.')
    parser.add_argument('--controller', type=Path, help='Execute the exact controller source with the unchanged compiled core in additional cases.')
    parser.add_argument('--case', choices=['per-unit-wire-and-rejection', 'deferred-before-native-snapshot', 'overlapping-active-auctions', 'foreign-global-model-precedence', 'native-disabled-authority', 'native-zero-is-empty-quote', 'native-deals-and-mandatory-threshold', 'hard-and-bidder-minima', 'requested-currency-conversion', 'missing-currency-conversion-native-baseline', 'controller-late-model-arrival', 'controller-deferred-model-arrival', 'controller-foreign-config-preserved', 'controller-unknown-consent', 'controller-consent-revocation', 'controller-mismatched-currency-fallback'])
    args = parser.parse_args()
    if args.fixtures:
        return generated_main(args)
    folder, output = args.prebid.resolve(), args.out.resolve()
    sdk = (folder / 'prebid.js').read_bytes()
    manifest = json.loads((folder / 'manifest.json').read_text())
    version, digest, sdk_kind = check_receipt(manifest, json.loads((folder / 'prebid-config.json').read_text()), sdk, args.stock_matrix)
    controller = args.controller.read_text() if args.controller else None
    assert not args.case or not args.case.startswith('controller-') or controller is not None, '--controller is required for controller cases'
    report = {'scope': __doc__, 'prebid': version, 'sourceCommit': manifest['sourceCommit'], 'sdkSha256': digest, 'sdkKind': sdk_kind, 'cases': [], 'productionReady': False,
              'networkPassThrough': 0, 'coverage': {'compiledNative': True, 'controller': controller is not None, 'generated332': False, 'native1111': 'compiled-test-only' if version == '11.11.0' else 'source-audited-only'},
              'limitations': ['All endpoint responses are locally fulfilled synthetic demand; this proves neither SSP acceptance nor revenue.', 'Standalone compiled native cases do not yet execute the generated 3.32 controller/program.']}
    cases = [args.case] if args.case else ['per-unit-wire-and-rejection', 'deferred-before-native-snapshot', 'overlapping-active-auctions', 'foreign-global-model-precedence', 'native-disabled-authority', 'native-zero-is-empty-quote', 'native-deals-and-mandatory-threshold', 'hard-and-bidder-minima', 'requested-currency-conversion', 'missing-currency-conversion-native-baseline']
    if controller is not None and not args.case:
        cases += ['controller-late-model-arrival', 'controller-deferred-model-arrival', 'controller-foreign-config-preserved', 'controller-unknown-consent', 'controller-consent-revocation', 'controller-mismatched-currency-fallback']
    if controller is not None:
        report['controllerSha256'] = hashlib.sha256(controller.encode()).hexdigest()
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_PATH'), args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            for name in cases:
                row = run(browser, sdk, name, controller, version)
                report['cases'].append(row)
                print(json.dumps({'name': name, 'passed': row['passed'], 'failure': row.get('failure')}), flush=True)
        finally:
            browser.close()
    report['passed'] = bool(report['cases']) and all(row['passed'] for row in report['cases'])
    output.parent.mkdir(parents=True, exist_ok=True)
    output.write_text(json.dumps(report, indent=2) + '\n')
    print(json.dumps({'passed': report['passed'], 'cases': len(report['cases']), 'out': str(output)}))
    return 0 if report['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
