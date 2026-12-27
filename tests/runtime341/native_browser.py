"""Native environment calibration; never substitutes for generated341 acceptance."""
import base64
import hashlib
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit

from native_assets import load_gpt, load_sdk
from synthetic_responses import decode_gam_request, filled_gam_response, ortb_banner_response, ortb_request

ORIGIN = 'https://qa341-native.example.invalid'
OBSERVER = Path(__file__).with_name('native_observer.js').read_text()
CONSENT = r'''(() => {
  const listeners = []; let ready = true, epoch = 1;
  const state = () => ready ? {gdprApplies:false,cmpStatus:'loaded',eventStatus:'tcloaded',listenerId:1}
    : {gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown',listenerId:1};
  window.__qa341Consent = () => ({ready,epoch});
  window.__qa341SetConsent = value => {ready=!!value;epoch++;for(const callback of listeners)callback(state(),true);};
  window.__tcfapi = (command,version,callback) => {
    if(command==='addEventListener'){listeners.push(callback);callback(state(),true);}
    else if(command==='getTCData')callback(state(),true);
    else if(command==='ping')callback({cmpLoaded:true,cmpStatus:'loaded',gdprApplies:!ready},true);
    else if(callback)callback(true);
  };
})();'''


def advance(page, milliseconds):
    while milliseconds:
        step = min(milliseconds, 50)
        page.clock.run_for(step)
        page.wait_for_timeout(3)
        milliseconds -= step


def until(page, condition, message, limit=15000):
    for _ in range(limit // 50):
        if condition():
            return
        advance(page, 50)
    raise AssertionError(message)


def calibrate(browser, root, profile, reference_zip, response):
    sdk = load_sdk(root, profile, reference_zip)
    gpt, manifest = load_gpt(root)
    record = {'kind': 'native-environment-calibration', 'runtime341Qualified': False,
              'sdkProfile': sdk.label, 'sdkVersion': sdk.version, 'sdkSha256': sdk.sha256,
              'sdkModules': sdk.modules, 'privateSdkBytesPersisted': False,
              'response': response, 'gptPin': manifest, 'wire': [], 'bidderRequests': [],
              'blocked': [], 'errors': [], 'checks': [], 'passed': False}
    context = browser.new_context(viewport={'width':1280,'height':900}, service_workers='block')
    page = context.new_page()
    page.on('pageerror', lambda error: record['errors'].append(str(error)))
    integrity = 'sha384-' + base64.b64encode(hashlib.sha384(sdk.data).digest()).decode()
    html = ('<!doctype html><html><head><link rel="icon" href="data:,">'
            '<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>'
            '<script src="/prebid.js" integrity="' + integrity + '" crossorigin="anonymous"></script>'
            '</head><body style="margin:0"><div id="publisher-panel"><div id="qa341-native-1" '
            'style="width:300px;height:250px"></div></div></body></html>')

    def check(value, message):
        record['checks'].append({'passed':bool(value),'message':message})
        if not value:
            raise AssertionError(message)

    def route(intercepted):
        request = intercepted.request
        url = request.url
        if url == ORIGIN + '/':
            intercepted.fulfill(content_type='text/html', body=html)
        elif url == ORIGIN + '/prebid.js':
            intercepted.fulfill(content_type='application/javascript', body=sdk.data)
        elif url in gpt:
            intercepted.fulfill(content_type='application/javascript', body=gpt[url])
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            headers = {'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true',
                       'access-control-allow-headers':'*','access-control-allow-methods':'POST'}
            if request.method == 'OPTIONS':
                intercepted.fulfill(status=204, headers=headers)
                return
            body = ortb_request(request)
            bidder = 'openx' if 'openx.net' in url else 'pubmatic'
            record['bidderRequests'].append({'bidder':bidder,'requestId':body.get('id'),
                                             'impressionIds':[i['id'] for i in body['imp']]})
            intercepted.fulfill(content_type='application/json', headers=headers,
                body=json.dumps(ortb_banner_response(body,bidder=bidder,price=1.5 if bidder=='openx' else 1.25,
                                                     empty=response=='empty')))
        elif '/gampad/ads' in urlsplit(url).path:
            wire = decode_gam_request(request)
            record['wire'].append(wire)
            if response == 'empty':
                intercepted.fulfill(status=204, body='')
            else:
                paths = page.evaluate('Object.fromEntries(googletag.pubads().getSlots().map(s=>[s.getSlotElementId(),s.getAdUnitPath()]))')
                ads = {code: values.get('hb_adid',[None])[0] for code,values in wire['slots'].items()}
                intercepted.fulfill(status=200, content_type='text/plain; charset=utf-8',
                    headers={'access-control-allow-origin':ORIGIN,'access-control-allow-credentials':'true'},
                    body=filled_gam_response(wire['ids'],paths=paths,ad_ids=ads))
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file'):
            intercepted.fulfill(content_type='application/json',headers={'access-control-allow-origin':'*'},
                body=json.dumps({'dataAsOf':'2026-12-21','conversions':{'EUR':{'EUR':1,'USD':1.2},'USD':{'USD':1,'EUR':1/1.2}}}))
        else:
            record['blocked'].append({'host':urlsplit(url).hostname,'path':urlsplit(url).path})
            intercepted.abort()

    context.route('**/*', route)
    if hasattr(context, 'route_web_socket'):
        context.route_web_socket('**/*', lambda socket: socket.close())
    context.add_init_script(CONSENT)
    context.add_init_script(OBSERVER)
    now = datetime(2026,12,21,12,tzinfo=timezone.utc)
    page.clock.install(time=now)
    page.clock.pause_at(now + timedelta(seconds=1))
    try:
        page.goto(ORIGIN + '/', wait_until='domcontentloaded')
        until(page,lambda:page.evaluate('!!window.googletag?.apiReady&&typeof window.pbjs?.requestBids==="function"'),
              'Actual native SDK/GPT did not initialize')
        check(page.evaluate('pbjs.version') == 'v' + sdk.version, 'Actual native SDK version initialized')
        page.evaluate(r'''() => {
          googletag.cmd.push(() => {
            const g=googletag,p=g.pubads(),code='qa341-native-1';
            p.disableInitialLoad();window.__qa341Slot=g.defineSlot('/12345/qa341/logical-alpha',[[300,250]],code).addService(p);
            g.enableServices();g.display(code);
          });
        }''')
        until(page,lambda:page.evaluate('!!window.googletag?.pubadsReady&&!!window.__qa341Slot'),
              'Actual native GPT services did not initialize after enableServices')
        check(page.evaluate('googletag.apiReady===true&&googletag.pubadsReady===true'), 'Actual pinned GPT initialized')
        page.evaluate(r'''() => {
          const p=googletag.pubads(),code='qa341-native-1';
          pbjs.setConfig({bidderTimeout:1000,useBidCache:false,userSync:{syncEnabled:false,syncsPerBidder:0,userIds:[]},
            currency:{adServerCurrency:'EUR'},consentManagement:{gdpr:{cmpApi:'iab',timeout:1000,defaultGdprScope:true}}});
          const unit={code,mediaTypes:{banner:{sizes:[[300,250]]}},bids:[
            {bidder:'openx',params:{unit:'10001',delDomain:'synthetic.example.invalid'}},
            {bidder:'pubmatic',params:{publisherId:'20002',adSlot:'30003@300x250'}}]};
          pbjs.addAdUnits([unit]);window.__qa341Calibration={completed:false};
          pbjs.requestBids({auctionId:crypto.randomUUID(),adUnits:[unit],adUnitCodes:[code],bidsBackHandler:function(bids,timedOut,id){
            __qa341Calibration.callback={timedOut,id};pbjs.setTargetingForGPTAsync([code]);p.refresh([__qa341Slot]);__qa341Calibration.completed=true;
          }});
        }''')
        until(page,lambda:page.evaluate('__qa341Calibration.completed&&__qa341.gptEvents.some(e=>e.type==="slotRenderEnded")'),
              'Native auction/GAM did not complete')
        advance(page,300)
        state = page.evaluate('__qa341.read()')
        record['state'] = state
        check(not record['errors'] and not state['errors'], 'No uncaught browser error')
        check(len(state['calls']) == len(state['auctions']) == len(state['ends']) == 1, 'One actual native request and completed auction')
        check(len(record['wire']) == len(state['gamCalls']) == 1, 'One actual native GPT handoff and wire')
        check({r['bidder'] for r in record['bidderRequests']} == {'openx','pubmatic'}, 'Both unmodified native SSP adapters serialized requests')
        check(all(b['nativeId']=='qa341-native-1' for b in state['responses']), 'Native response codes remain actual native N')
        rendered = [e for e in state['gptEvents'] if e['type']=='slotRenderEnded']
        if response == 'filled':
            check(len(state['responses']) == 2 and len(state['renders']) == 1, 'Actual native responses and renderAd success observed')
            check(rendered[0]['empty'] is False, 'Pinned GPT accepted a local filled creative')
            ad_id = record['wire'][0]['slots']['qa341-native-1']['hb_adid'][0]
            check(state['renders'][0]['adId'] == ad_id, 'Native rendered adId equals actual GAM targeting')
            check(any(b['adId']==ad_id and b['status']=='rendered' for b in state['nativeBids']), 'Native SDK rendered status is retained unchanged')
        else:
            check(not state['responses'] and not state['renders'], 'Empty native transport does not invent bids/render success')
            check(rendered[0]['empty'] is True, 'Pinned GPT naturally reported no-fill')
        record['passed'] = True
    except Exception as error:
        record['error'] = str(error)
        try:
            record['failureState'] = page.evaluate('__qa341.read()')
        except Exception as capture:
            record['captureError'] = str(capture)
    finally:
        context.close()
    if load_sdk(root, profile, reference_zip).data != sdk.data or load_gpt(root)[0] != gpt:
        raise AssertionError('Native source bytes changed during calibration')
    record['allNativeBytesUnchanged'] = True
    return record
