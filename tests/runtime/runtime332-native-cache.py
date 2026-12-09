"""Independent cache/floor proof using unchanged approved native Prebid bytes.

Only synthetic adapter HTTP is fulfilled locally. No request passes through to
an SSP, GAM, publisher, collector or paid model endpoint. This runner exercises
the existing cache against actual native per-auction floor contexts; it does
not claim delivery revenue or that an SSP received the request.
"""
import argparse
import gzip
import hashlib
import importlib.util
import json
import os
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('runtime332_native_fixture', ROOT / 'scripts/verify-runtime332-native.py')
native_fixture = importlib.util.module_from_spec(spec)
spec.loader.exec_module(native_fixture)
ORIGIN = native_fixture.ORIGIN
APPROVED = 'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc'

CACHE_SETUP = r'''() => {
 const f=fixture,pb=pbjs,slot={},owned={pos:0,slot,path:'/123/site/P1',id:'P1',mode:'auto',custom:null,gpid:'publisher:P1',mcm:false};
 f.raw={};f.rawRejected=[];pb.onEvent('bidRejected',bid=>f.rawRejected.push(bid));
 f.cache=createNativeFloorCache(window,{version:'3.32.0',defaultEnabled:true,maxAgeSeconds:120,positions:[['P1',true]]},
  {sizes:()=>[[300,250]],currentAllows:()=>true,floorsRequired:true,floorCurrency:'EUR',floorOwnedBidders:[],placementContext:()=>owned});
 f.cache.install(pb);f.cache.consent(true,1);
 f.startCache=(id,floor,prices,currency='EUR')=>{
  const units=[f.unit('P1',floor,id)];f.offers[id]={prices,currency};
  f.cache.request(units,id);f.done[id]=false;
  pb.requestBids({auctionId:id,adUnits:units,timeout:1000,bidsBackHandler:(bids)=>{
   f.raw[id]=(bids.P1?.bids||[]).filter(bid=>bid.auctionId===id);
   f.cache.auction(['P1'],{P1:{bids:f.raw[id]}},id,1);f.done[id]=true;
  }});
 };
 f.inspect=(a,b)=>{
  const old=f.raw[a].find(bid=>bid.bidderCode==='openx'), current=f.native.find(row=>row.auction===b&&row.bidder==='openx');
  const quote=current.original.getFloor?.({currency:old?.originalCurrency,mediaType:'banner',size:[300,250]});
  const accepted=old ? pb.getConfig('bidCacheFilterFunction')(old) : false;
  const targeting=pb.getAdserverTargetingForAdUnitCode('P1');
  return {old:old&&{adId:old.adId,cpm:old.cpm,currency:old.currency,originalCpm:old.originalCpm,originalCurrency:old.originalCurrency,
    auctionId:old.auctionId,status:old.status},quote,accepted,targeting,cache:f.cache.snapshot(),
   responses:f.responses,rejected:f.rejected,native:f.native.map(({original,...row})=>row),done:f.done};
 };
 return f.cache.snapshot();
}'''


def check(row, label, condition):
    row['checks'].append({'label': label, 'passed': bool(condition)})
    assert condition, label


def run(browser, sdk, cache, name):
    row = {'name': name, 'checks': [], 'wire': [], 'blocked': [], 'errors': [], 'passed': False}
    context = browser.new_context(viewport={'width': 1200, 'height': 900}, timezone_id='UTC', service_workers='block')
    page = context.new_page()
    page.on('pageerror', lambda error: row['errors'].append(str(error)))

    def route(request):
        url = request.request.url
        if url == ORIGIN + '/fixture':
            request.fulfill(content_type='text/html', body='<!doctype html><link rel="icon" href="data:"><div id="P1"></div>')
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            if request.request.method == 'OPTIONS':
                request.fulfill(status=204, headers={'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true',
                    'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST'})
                return
            raw = request.request.post_data_buffer or b''
            body = json.loads(gzip.decompress(raw) if raw[:2] == b'\x1f\x8b' else raw)
            auction = page.evaluate('(id)=>fixture.native.find(row=>row.bidId===id)?.auction', body['imp'][0]['id'])
            offer = page.evaluate('(id)=>fixture.offers[id]', auction)
            bidder = 'openx' if 'openx.net' in url else 'pubmatic'
            row['wire'].append({'bidder': bidder, 'auction': auction, 'body': body})
            bids = [{'id': f'{bidder}-{imp["id"]}-{i}', 'impid': imp['id'], 'price': price,
                     'w': 300, 'h': 250, 'mtype': 1, 'adm': '<div>Local QA only</div>', 'crid': 'local-cache-' + bidder,
                     'adomain': ['example.invalid'], 'ext': {'prebid': {'type': 'banner'}}}
                    for imp in body['imp'] for i, price in enumerate(offer['prices'])]
            request.fulfill(content_type='application/json', headers={'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true'},
                body=json.dumps({'id': body.get('id', 'local'), 'cur': offer['currency'], 'seatbid': [{'seat': bidder, 'bid': bids}]}))
        else:
            row['blocked'].append(url)
            request.abort()

    context.route('**/*', route)
    a, b = '11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'
    try:
        page.goto(ORIGIN + '/fixture')
        page.evaluate('''()=>{window.pbjs={que:[]};window.__tcfapi=(cmd,version,callback)=>{
         if(cmd==='addEventListener'||cmd==='getTCData')callback({gdprApplies:false,eventStatus:'tcloaded',cmpStatus:'loaded',listenerId:1},true);
         else if(cmd==='ping')callback({cmpLoaded:true,gdprApplies:false,cmpStatus:'loaded'},true);else callback(true);};}''')
        page.add_script_tag(content=sdk.decode())
        setup = page.evaluate(native_fixture.SETUP)
        page.add_script_tag(content=cache)
        installed = page.evaluate(CACHE_SETUP)
        check(row, 'unchanged compiled native core and exact existing cache installed',
              setup['version'] == 'v11.34.0' and installed['status'] == 'active')
        if name == 'raises-current-floor':
            first_floor, first_bid, second_floor, currency = 1, 1.5, 2, 'EUR'
        elif name == 'lowers-current-floor':
            first_floor, first_bid, second_floor, currency = 1.5, 2, 1, 'EUR'
        elif name in ['original-currency-below-floor', 'converted-boundary']:
            first_floor, first_bid, second_floor, currency = 1, 2.4, 2.1 if name == 'original-currency-below-floor' else 2, 'USD'
        elif name in ['deleted-current-context', 'already-submitted', 'zero-current-context']:
            first_floor, first_bid, second_floor, currency = 1, 2, 0 if name == 'zero-current-context' else 1, 'EUR'
        elif name == 'rejected-original-never-revived':
            first_floor, first_bid, second_floor, currency = 2, 1, 0.5, 'EUR'
        else:
            raise AssertionError('unknown case')
        if name == 'zero-current-context':
            page.evaluate('fixture.config({floorMin:0})')
        page.evaluate('({id,floor,price,currency})=>fixture.startCache(id,floor,[price],currency)',
                      {'id': a, 'floor': first_floor, 'price': first_bid, 'currency': currency})
        native_fixture.settle(page, a)
        if name == 'already-submitted':
            page.evaluate('(id)=>fixture.cache.applied("P1",{hb_adid:fixture.raw[id][0].adId})', a)
        page.evaluate('({id,floor})=>fixture.startCache(id,floor,[])', {'id': b, 'floor': second_floor})
        native_fixture.settle(page, b)
        if name == 'deleted-current-context':
            # Native 11.34.0 owns a documented 3000ms cleanup timer. Waiting
            # beyond it is the condition under test, not synchronization sleep.
            page.wait_for_timeout(3200)
        state = row['state'] = page.evaluate('({a,b})=>fixture.inspect(a,b)', {'a': a, 'b': b})
        check(row, 'each natural auction made exactly one request from each unchanged adapter',
              len(row['wire']) == 4 and all(sum(wire['auction'] == auction for wire in row['wire']) == 2 for auction in [a, b]))
        check(row, 'new native auction occurs even when an earlier bid can be cached',
              {wire['auction'] for wire in row['wire']} == {a, b} and state['done'][a] and state['done'][b])
        if name == 'rejected-original-never-revived':
            check(row, 'old native rejected bid never enters the cache pool after floor lowering',
                  not state.get('old') and not state['accepted'] and not state['targeting'].get('hb_adid') and len(state['rejected']) == 2)
        else:
            old = state['old']
            check(row, 'cached bid keeps original native auction and exact original currency/CPM',
                  old['auctionId'] == a and old['originalCurrency'] == currency and old['originalCpm'] == first_bid)
            if name == 'lowers-current-floor':
                check(row, 'unused valid native bid can compete under lower current floor',
                      state['accepted'] and state['quote']['floor'] == 1 and old['adId'] in state['targeting'].get('hb_adid_openx', ''))
            elif name == 'converted-boundary':
                # Price Floors enforcement compares native converted/rounded
                # CPM. A cached quote must not bypass that same effective floor.
                check(row, 'native converted CPM rounding cannot admit a cached bid below current effective floor',
                      old['cpm'] >= second_floor or not state['accepted'])
            else:
                check(row, 'ineligible cached native bid is excluded from native targeting',
                      not state['accepted'] and old['adId'] not in state['targeting'].get('hb_adid', ''))
            if name == 'raises-current-floor':
                check(row, 'raised native request floor is the cache authority', state['quote'] == {'floor': 2, 'currency': 'EUR'})
            if name == 'original-currency-below-floor':
                check(row, 'original USD CPM is compared to current converted USD floor rather than EUR numeric value',
                      state['quote'] == {'floor': 2.52, 'currency': 'USD'} and old['originalCpm'] < state['quote']['floor'])
            if name in ['zero-current-context', 'deleted-current-context']:
                check(row, 'empty native quote is conservatively refused and never treated as permission', state['quote'] == {})
            if name == 'already-submitted':
                check(row, 'lowering model cannot reuse a bid already sent to GAM', state['cache']['counters']['filterRejections'].get('used', 0) >= 1)
        check(row, 'no browser execution errors', not row['errors'])
        row['passed'] = True
    except Exception as error:
        row['failure'] = repr(error)
        try:
            row['failureState'] = page.evaluate('fixture.snapshot()')
        except Exception:
            pass
    finally:
        context.close()
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--prebid', type=Path, default=ROOT / 'vendor/prebid/ad-viewability-11.34.0-1')
    parser.add_argument('--cache-source', type=Path, default=ROOT / 'worker/runtime-332/browser-bid-cache.mjs')
    parser.add_argument('--out', type=Path, required=True)
    args = parser.parse_args()
    sdk = (args.prebid.resolve() / 'prebid.js').read_bytes()
    assert hashlib.sha256(sdk).hexdigest() == APPROVED
    original = args.cache_source.resolve().read_text()
    import re
    exports = re.findall(r'export function ([A-Za-z_$][A-Za-z0-9_$]*)\(', original)
    assert len(exports) == 1
    name = exports[0]
    cache = original.replace('export function ' + name + '(', 'function ' + name + '(') + '\nwindow.createNativeFloorCache=' + name + ';'
    cases = ['raises-current-floor', 'lowers-current-floor', 'original-currency-below-floor', 'converted-boundary',
             'deleted-current-context', 'already-submitted', 'zero-current-context', 'rejected-original-never-revived']
    report = {'sdkSha256': APPROVED, 'nativeCompiled': True, 'cacheSource': str(args.cache_source.resolve()), 'cacheSourceSha256': hashlib.sha256(original.encode()).hexdigest(),
              'networkPassThrough': 0, 'cases': [], 'productionReady': False, 'limitations': [__doc__]}
    with sync_playwright() as playwright:
        browser = playwright.chromium.launch(headless=True, executable_path=os.environ.get('CHROMIUM_PATH'), args=['--no-sandbox', '--disable-dev-shm-usage'])
        try:
            for name in cases:
                row = run(browser, sdk, cache, name)
                report['cases'].append(row)
                print(json.dumps({'name': name, 'passed': row['passed'], 'failure': row.get('failure')}), flush=True)
        finally:
            browser.close()
    report['passed'] = bool(report['cases']) and all(row['passed'] for row in report['cases'])
    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(json.dumps(report, indent=2) + '\n')
    return 0 if report['passed'] else 1


if __name__ == '__main__':
    raise SystemExit(main())
