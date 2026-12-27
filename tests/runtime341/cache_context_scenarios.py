"""Original native responsive-size and time-floor cache contexts only.

The transport design derives from reviewed cache_scenarios.py@2b876a9b,
without importing or changing that immutable baseline. Real native SDK/GPT
methods, callbacks, bid objects and statuses remain untouched.
"""


from collections import Counter


from datetime import datetime, timedelta, timezone


from pathlib import Path


from urllib.parse import urlsplit


import copy


import json


import re


import uuid


from artifact_attestation import read_file, sha256


from artifact_browser import ORIGIN, PAGE, fixture_page


from native_assets import load_gpt


from native_browser import CONSENT, OBSERVER, advance, until


from native_qualification import case_binding, _logical_slot


from synthetic_responses import (bind_gam_wire, decode_gam_request,
                                 filled_gam_response, gam_wire_id, ortb_banner_response, ortb_request)


CASES = frozenset(('cache-context',))


def assert_fixture(artifact, name, variant):
    expected = {'device':'on-cache-responsive', 'floor':'on-cache-time-floor'}
    if name != 'cache-context' or variant not in expected or artifact['key'] != expected[variant]:
        raise AssertionError('Select the exact genuine supplemental cache context original')
    config = artifact['config']; cache = config.get('bidCache') or {}
    roles = (artifact['roles']['primaryLogicalId'], artifact['roles']['peerLogicalId'])
    if artifact['mode']['effectivePrebid'] is not True or artifact['inactiveOnly'] or cache.get('defaultEnabled') is not True or \
       cache.get('maxAgeSeconds', 0) < 180 or not all(cache.get('positions', {}).get(key) is True for key in roles):
        raise AssertionError('Original active cacheON and both saved long-lived peers are required')
    core = config['core']
    for logical in roles:
        rules = core.get('adUnitRules', {}); refresh = rules.get(logical, rules.get('__DEFAULT__', {})).get('refresh', core.get('globalRefresh', {}))
        if refresh.get('enabled') is not True or refresh.get('minSeconds') != 30 or refresh.get('minViewPct') != 70:
            raise AssertionError('Original peers must retain natural30-second/70-percent refresh')
    if variant == 'device':
        rows = {unit['id']:core['sizeMapsRaw'][unit['sizeMapName']] for unit in core['explicitUnits']}
        if rows[roles[0]] != [{'viewport':[0,0], 'sizes':[[320,50]]}, {'viewport':[768,0], 'sizes':[[300,250]]}] or \
           rows[roles[1]] != [{'viewport':[0,0], 'sizes':[[300,250]]}]:
            raise AssertionError('Saved Primary responsive sizes and unchanged Peer sizes differ from this control')
    else:
        options = config['options']; floors = options['floors']
        if floors['enabled'] is not True or floors['hardFloor'] != 0.2 or floors['currency'] != 'EUR' or \
           floors['rules'] != {'banner|300x250|desktop|*|morning':0.2, 'banner|300x250|desktop|*|afternoon':2} or \
           options['currencyConversion']['enabled'] is not True or (config.get('dynamicFloors') or {}).get('enabled') is True:
            raise AssertionError('Saved manual EUR morning/afternoon floor and native currency settings are required')
    return roles


def geometry(page, artifact):
    return page.evaluate(r'''bindings=>({viewport:{width:innerWidth,height:innerHeight},visibility:document.visibilityState,
      positions:Object.keys(bindings).map(code=>{
        const slot=window.adSlots[code],nativeId=slot?.getSlotElementId(),host=document.getElementById(nativeId),
          outer=document.getElementById(bindings[code].domId),r=host?.getBoundingClientRect(),s=host&&getComputedStyle(host);
        const area=r&&r.width*r.height,visible=r&&Math.max(0,Math.min(r.right,innerWidth)-Math.max(r.left,0))*
          Math.max(0,Math.min(r.bottom,innerHeight)-Math.max(r.top,0));
        return {logicalId:code,domId:bindings[code].domId,nativeId,connected:!!host&&host.isConnected,
          ownedAncestry:!!outer&&outer.contains(host),rect:r&&{x:r.x,y:r.y,width:r.width,height:r.height,bottom:r.bottom},
          display:s?.display,visibility:s?.visibility,opacity:s&&Number(s.opacity),visiblePct:area>0?100*visible/area:0};
      })})''', artifact['logicalBindings'])


def visible_peers(page, artifact, check):
    observed = geometry(page, artifact)
    check(observed['visibility'] == 'visible' and all(value['connected'] and value['ownedAncestry'] and
        value['display'] != 'none' and value['visibility'] == 'visible' and value['opacity'] > 0 and value['visiblePct'] >= 70
        for value in observed['positions']), 'Both real owned peers remain physically visible above the saved refresh threshold')
    return observed


class CacheScenario:
    def __init__(self, name, variant):
        self.name, self.variant, self.stage = name, variant, 'initial'

    def response(self, body, bidder):
        response = ortb_banner_response(body, bidder=bidder, price=1.5 if bidder=='openx' else 1.25, empty=self.stage!='initial')
        for seat in response['seatbid']:
            for bid in list(seat['bid']):
                bid['exp'] = 360
                if bidder == 'pubmatic':
                    reserve = copy.deepcopy(bid); reserve.update(id=bid['id']+'-unused-reserve', price=1.0)
                    seat['bid'].append(reserve)
        return response

    def perform(self, page, row, artifact, check):
        primary, peer = assert_fixture(artifact, self.name, self.variant); roles = (primary, peer)
        initial = checkpoint(page, row); row['checkpoints'] = {'initial':initial}; state = initial['state']
        owners = {code:native_owner(state, code) for code in roles}; row['owners'] = copy.deepcopy(owners)
        row['initialGeometry'] = visible_peers(page, artifact, check)
        check(all(counts(state, artifact)[code] == cycles(state)[code] == 1 for code in roles), 'Both peers complete one real initial native request/cycle')
        initial_ids = {value for call in state['gamCalls'] for slot in call['slots'] for value in adids(slot['targeting'])} | \
                      {value for wire in initial['wire'] for entry in wire['entries'] for value in adids(entry['targeting'])}
        reserves = {}
        for code in roles:
            candidates = [bid for bid in state['seenNativeBids'] if bid['nativeId']==owners[code]['nativeId'] and bid['bidder']=='pubmatic' and bid['cpm']==1]
            check(len(candidates)==1, 'Native PubMatic emits exactly one distinct unused same-impression reserve for '+code)
            bid = candidates[0]; reserves[code] = bid
            check(bid['currency']=='EUR' and bid['ttl']==360 and [bid['width'],bid['height']]==[300,250] and
                  bid['adId'] not in initial_ids and bid.get('status') not in ('rendered','targetingSet'),
                  'Native reserve is valid long-lived300x250 EUR demand never submitted under any initial selection key')
        row['initialNativeReserves'] = copy.deepcopy(reserves); row['initialSubmittedAdIds'] = sorted(initial_ids)
        metadata = {key:state['gamCalls'][0]['slots'][0]['targeting'][key] for key in ('hb_ver','hb_version')}
        self.stage='refresh-empty'; page.evaluate("__qa341.phase='changed-cache-context';__qa341CacheStage='refresh-empty'")
        if self.variant=='device':
            before = page.viewport_size; page.set_viewport_size({'width':390,'height':900});advance(page,1000)
            row['actions']=[{'kind':'actual-viewport-resize','before':before,'after':page.viewport_size,
                             'geometry':visible_peers(page, artifact, check)}]
        else:
            row['actions']=[{'kind':'natural-UTC-noon-floor-boundary','before':page.evaluate('({now:Date.now(),hour:new Date().getUTCHours()})')}]
            check(row['actions'][0]['before']['hour']==11, 'Real initial native requests occur before the saved noon boundary')
        advance(page,37000); first=checkpoint(page,row); row['checkpoints']['firstEmptyRefresh']=first; current=first['state']
        row['refreshGeometry']=visible_peers(page,artifact,check)
        check(all(native_owner(current,code)==owners[code] for code in roles), 'Changed native contexts preserve original L/D/N and generations')
        check(all(counts(current,artifact)[code]==cycles(current)[code]==2 for code in roles) and
              len(current['auctions'])>len(state['auctions']) and len(first['bidderRequests'])>len(initial['bidderRequests']),
              'Both visible peers perform genuine natural refresh/empty SSP auctions and retain GAM request quality')
        for point in (initial,first):
            cache=point['state']['runtime']['cache']
            check(cache['status']=='active' and cache['consentReady'] is True and cache['defaultEnabled'] is True and
                  cache['maxAgeSeconds']==artifact['config']['bidCache']['maxAgeSeconds'] and
                  set(roles)<={value['code'] for value in cache['positions'] if value['enabled'] is True}, 'Cache remains genuinely active for both saved peers')
        calls=current['gamCalls'][len(state['gamCalls']):]; wire=first['wire'][len(initial['wire']):]
        selection={value for call in calls for slot in call['slots'] for value in adids(slot['targeting'])} | \
                  {value for request in wire for entry in request['entries'] for value in adids(entry['targeting'])}
        check(not initial_ids & selection, 'No already-submitted/rendered initial winner or bidder selector is reused')
        check(first['at']-initial['at']<180000 and all(bid['responseTimestamp']+(bid['ttl']-1)*1000>first['at'] for bid in reserves.values()),
              'Actual context rejection is tested while reserve cache age and native TTL remain valid')
        if self.variant=='device':
            rejected=reserves[primary]['adId']; allowed=reserves[peer]['adId']
            check(rejected not in selection and allowed in selection, 'New Primary mobile size rejects only its old300x250 reserve; unchanged Peer legitimately selects its reserve')
            check(any(slot['nativeId']==owners[peer]['nativeId'] and slot['targeting'].get('hb_adid')==[allowed] and
                      slot['targeting'].get('aq_bid_origin')==['cached'] for call in calls for slot in call['slots']) and
                  any(bid['adId']==allowed and bid['status']=='rendered' for bid in current['seenNativeBids']) and
                  any(event['adId']==allowed for event in current['renders']), 'Eligible Peer cached reserve reaches native GAM and genuinely renders once')
            primary_calls=[dict(call,slots=[slot for slot in call['slots'] if slot['nativeId']==owners[primary]['nativeId']]) for call in calls]
            primary_calls=[call for call in primary_calls if call['slots']]
            primary_wire=[dict(request,entries=[entry for entry in request['entries'] if entry['wireId']==gam_wire_id(owners[primary]['nativeId'])]) for request in wire]
            primary_wire=[request for request in primary_wire if request['entries']]
            assert_fallback(primary_calls,primary_wire,check,metadata)
            units={unit['nativeId']:unit for call in current['calls'][len(state['calls']):] for unit in call['units']}
            check(units[owners[primary]['nativeId']]['mediaTypes']['banner']['sizes']==[[320,50]] and
                  units[owners[peer]['nativeId']]['mediaTypes']['banner']['sizes']==[[300,250]], 'Actual native refresh requests use saved newPrimary size and unchangedPeer size')
            check(cache_delta(state,current,'cachedWins')==1 and cache_delta(state,current,'freshWins')==0 and
                  current['runtime']['cache']['counters']['filterRejections'].get('size',0)>state['runtime']['cache']['counters']['filterRejections'].get('size',0),
                  'Native cache reports size rejection and commits exactly the one eligible Peer reserve')
            old_primary=next(bid for bid in current['seenNativeBids'] if bid['adId']==rejected)
            check(old_primary==reserves[primary], 'Rejected Primary reserve retains its exact real object/status')
            self.stage='following-empty';page.evaluate("__qa341CacheStage='following-empty'");advance(page,37000);final=checkpoint(page,row);row['checkpoints']['followingEmptyRefresh']=final;finish=final['state']
            assert_fallback(finish['gamCalls'][len(current['gamCalls']):],final['wire'][len(first['wire']):],check,metadata)
            check(cache_delta(current,finish,'cachedWins')==0 and all(counts(finish,artifact)[code]==cycles(finish)[code]==3 for code in roles),
                  'Consumed Peer reserve wins only once while both eligible peers continue actual GAM delivery')
            unchanged_native(current,finish,check);row['state']=finish
        else:
            assert_fallback(calls,wire,check,metadata)
            check(not selection and cache_delta(state,current,'cachedWins')==0 and cache_delta(state,current,'freshWins')==0,
                  'Raised manual floor rejects both live reserves without counting an ineligible cache win')
            check(current['runtime']['cache']['counters']['filterRejections'].get('floor',0)>=
                  state['runtime']['cache']['counters']['filterRejections'].get('floor',0)+2, 'Actual native cache rejects both reserves specifically for floor')
            quotes=page.evaluate('__qa341FloorQuotes.slice()');row['nativeFloorQuotes']=quotes
            for stage,expected in [('initial',0.2),('refresh-empty',2)]:
                observed=[value for value in quotes if value['stage']==stage]
                check({value['nativeId'] for value in observed}>={owners[code]['nativeId'] for code in roles} and
                      all(value['EUR'].get('currency')=='EUR' and abs(value['EUR'].get('floor',-1)-expected)<1e-8 and
                          value['USD'].get('currency')=='USD' and abs(value['USD'].get('floor',-1)-expected*1.2)<1e-8 for value in observed),
                      'Real native getFloor quotes demonstrate exact saved EUR floor and controlled USD conversion at '+stage)
            check(row['fxResponses'] and all(value['sha256']==row['fxResponses'][0]['sha256'] for value in row['fxResponses']),
                  'Actual native currency transport received the recorded exact controlled conversion bytes')
            check(page.evaluate('new Date().getUTCHours()')==12, 'Natural browser clock crossed the saved afternoon floor boundary')
            unchanged_native(state,current,check);row['state']=current


def adids(targeting):
    return {str(value) for key, values in targeting.items()
            if key == 'hb_adid' or key.startswith('hb_adid_')
            for value in (values if isinstance(values, list) else [values]) if value not in (None, '')}


def checkpoint(page, row):
    return {'at': page.evaluate('Date.now()'), 'state': page.evaluate('__qa341.read()'),
            'wire': copy.deepcopy(row['wire']), 'bidderRequests': copy.deepcopy(row['bidderRequests'])}


def counts(state, artifact):
    return Counter(_logical_slot(slot, artifact, call.get('context', {}))
                   for call in state['gamCalls'] for slot in call['slots'])


def cycles(state):
    return {value['id']: value['cycles'] for value in state['runtime']['revenue']['positions']}


def native_owner(state, logical):
    selected = [value for value in state['runtime']['publisher']['slots']
                if value['logicalId'] == logical and value['current'] is True]
    if len(selected) != 1:
        raise AssertionError('Expected one actual current publisher owner for ' + logical)
    return selected[0]


def cache_delta(before, after, key):
    return after['runtime']['cache']['counters'][key] - before['runtime']['cache']['counters'][key]


def assert_fallback(calls, wire, check, static_metadata):
    def safe(targeting):
        fields = {key: value for key, value in targeting.items() if key.startswith('hb_')}
        return all(key in static_metadata and value == static_metadata[key] and isinstance(value, list) and
                   len(value) == 1 and isinstance(value[0], str) and
                   re.fullmatch(r'v?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?', value[0])
                   for key, value in fields.items())
    check(bool(calls) and bool(wire) and all(safe(slot['targeting']) and slot['targeting'].get('aq_bid_origin') == ['none']
          for call in calls for slot in call['slots']) and all(safe(entry['targeting']) and entry['targeting'].get('aq_bid_origin') == ['none']
          for request in wire for entry in request['entries']),
          'Actual native GAM fallback and independently decoded wire carry no stale bid-selection targeting')


def unchanged_native(before, after, check):
    lookup = {value['adId']: value for value in after['seenNativeBids']}
    check(all(lookup.get(value['adId']) == value for value in before['seenNativeBids']),
          'Previously observed actual native bid objects/statuses stay unchanged; no driver or wrapper reset occurs')


def run_cache_case(browser, root, artifact, program, name, engine, *, variant=None):
    """Genuine supplemental originals; independent QA owns final acceptance."""
    assert_fixture(artifact, name, variant)
    scenario = CacheScenario(name, variant)
    if program not in ('ads.js', 'ads.min.js'):
        raise AssertionError('Select an exact original program')
    files = Path(artifact['filesDir'])
    original = {member: read_file(files / member, expected=proof['sha256']) for member, proof in artifact['files'].items()}
    if original['prebid.js'] != artifact['sdk'].data:
        raise AssertionError('Original SDK differs from the independently attested native SDK')
    html = fixture_page(original['implementation.html'], program, artifact['logicalBindings'])
    selectors = ['#' + ''.join('\\%06x' % ord(char) for char in row['domId']) for row in artifact['logicalBindings'].values()]
    html = html.replace('</head>', '<style>body{width:100%}' + ','.join(selectors) +
                        '{width:320px;min-height:260px;display:block}</style></head>')
    gpt, gpt_pin = load_gpt(root)
    row = {'schemaVersion': 1, 'kind': 'runtime341-native-cache-case', 'scope': 'partial-native-cache-controls',
           'runtime341Qualified': False, 'fullAcceptance': False, 'runId': str(uuid.uuid4()),
           'engine': engine, 'program': program, 'case': name, 'contextVariant': variant,
           'binding': case_binding(artifact, program), 'passed': False, 'checks': [], 'errors': [],
           'resources': [], 'wire': [], 'bidderRequests': [], 'blocked': [], 'gptPin': gpt_pin, 'fxResponses':[],
           'fixturePage': {'originalHtmlSha256': sha256(original['implementation.html']), 'servedHtmlSha256': sha256(html.encode()),
                           'changes': ['select-original-program', 'synthetic-two-peer-responsive-geometry']}}
    def check(value, message):
        row['checks'].append({'passed': bool(value), 'message': message})
        if not value:
            raise AssertionError(message)
    context = browser.new_context(viewport={'width': 1280, 'height': 900}, timezone_id='UTC', service_workers='block')
    page = context.new_page()
    def route(intercepted):
        request, url = intercepted.request, intercepted.request.url
        parsed = urlsplit(url)
        if url == PAGE:
            intercepted.fulfill(content_type='text/html', body=html)
        elif url.startswith(ORIGIN + '/original/') and parsed.path.rsplit('/', 1)[-1] in original:
            member = parsed.path.rsplit('/', 1)[-1]
            row['resources'].append({'kind': 'wrapper' if member == program else 'sdk' if member == 'prebid.js' else 'package-asset',
                                     'sha256': sha256(original[member]), 'url': url, 'byteSize': len(original[member])})
            intercepted.fulfill(content_type='application/javascript' if member.endswith('.js') else
                                'text/css' if member.endswith('.css') else 'application/json', body=original[member])
        elif url in gpt:
            row['resources'].append({'kind': 'gpt', 'url': url, 'sha256': sha256(gpt[url]), 'byteSize': len(gpt[url])})
            intercepted.fulfill(content_type='application/javascript', body=gpt[url])
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            headers = {'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true',
                       'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST'}
            if request.method == 'OPTIONS':
                intercepted.fulfill(status=204, headers=headers); return
            body = ortb_request(request); bidder = 'openx' if 'openx.net' in url else 'pubmatic'
            response = scenario.response(body, bidder); encoded = json.dumps(response)
            row['bidderRequests'].append({'bidder': bidder, 'stage': scenario.stage, 'requestId': body.get('id'),
                'impressions': [{'id': value['id'], 'bidfloor': value.get('bidfloor'), 'bidfloorcur': value.get('bidfloorcur')} for value in body['imp']],
                'responseSha256': sha256(encoded.encode()), 'responseBidCount': sum(len(seat['bid']) for seat in response['seatbid']),
                'responseExpirySeconds': 5 if name == 'cache-expiry' else 360})
            intercepted.fulfill(content_type='application/json', headers=headers, body=encoded)
        elif '/gampad/ads' in parsed.path:
            wire = decode_gam_request(request); row['wire'].append(wire)
            captured = page.evaluate('''() => Object.fromEntries(googletag.pubads().getSlots().map(s=>[s.getSlotElementId(),
              {path:s.getAdUnitPath(),sizes:s.getSizes().filter(z=>typeof z.getWidth==='function').map(z=>[z.getWidth(),z.getHeight()])}]))''')
            bids = {value['adId']: value for value in page.evaluate('__qa341.read()')['seenNativeBids']}; replies = []
            for native, entry in bind_gam_wire(wire, captured):
                ad_id = entry['targeting'].get('hb_adid', [None])[0]; bid = bids.get(ad_id)
                size = [bid['width'], bid['height']] if bid else next(iter(captured[native]['sizes']), [300, 250])
                replies.append(filled_gam_response([native], paths={native: captured[native]['path']}, ad_ids={native: ad_id}, sizes={native: size}))
            intercepted.fulfill(content_type='text/plain; charset=utf-8', body=''.join(replies),
                headers={'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true'})
        elif url==artifact['config']['options']['currencyConversion']['url']:
            encoded=json.dumps({'dataAsOf':'2026-12-21','conversions':{'EUR':{'EUR':1,'USD':1.2},'USD':{'USD':1,'EUR':1/1.2}}})
            row['fxResponses'].append({'url':url,'sha256':sha256(encoded.encode()),'byteSize':len(encoded.encode()),
                'rates':{'EURtoUSD':1.2,'USDtoEUR':1/1.2},'stage':scenario.stage})
            intercepted.fulfill(content_type='application/json',headers={'access-control-allow-origin':'*'},body=encoded)
        else:
            row['blocked'].append({'host': parsed.hostname, 'path': parsed.path}); intercepted.abort()
    context.route('**/*', route)
    if hasattr(context, 'route_web_socket'):
        context.route_web_socket('**/*', lambda connection: connection.close())
    context.add_init_script(CONSENT); context.add_init_script(OBSERVER)
    context.add_init_script(r'''window.__qa341FloorQuotes=[];window.__qa341CacheStage='initial';
      pbjs.que.push(()=>pbjs.onEvent('bidRequested',event=>{
        for(const bid of event.bids||[]){
          function quote(currency){try{const value=typeof bid.getFloor==='function'?bid.getFloor({currency,mediaType:'banner',size:[300,250]}):null;
            return value?{floor:value.floor,currency:value.currency}:{unavailable:true};}catch(error){return {error:String(error)};}}
          __qa341FloorQuotes.push({at:Date.now(),stage:__qa341CacheStage,auctionId:event.auctionId,bidder:event.bidderCode,
            requestId:bid.bidId,nativeId:bid.adUnitCode,EUR:quote('EUR'),USD:quote('USD')});
        }
      }));''')
    page.on('pageerror', lambda error: row['errors'].append(str(error)))
    now = datetime(2026, 12, 21, 11, 59, 45, tzinfo=timezone.utc) if variant == 'floor' else datetime(2026, 12, 21, 12, tzinfo=timezone.utc)
    row['clockInput'] = {'timezone': 'UTC', 'start': now.isoformat()}
    page.clock.install(time=now); page.clock.pause_at(now + timedelta(seconds=1))
    try:
        page.goto(PAGE, wait_until='domcontentloaded')
        until(page, lambda: page.evaluate('''() => {const s=__qa341.read();return s.nativeSlots.length===2&&s.nativeSlots.every(slot=>
          s.gptEvents.some(e=>e.type==='slotRenderEnded'&&e.slot.nativeId===slot.nativeId&&!e.empty));}'''),
          'Original native cache positive control did not render both real peers')
        advance(page, 250)
        scenario.perform(page, row, artifact, check)
        check(not row['errors'] and not row['state']['errors'], 'No uncaught browser error')
        check(row['state']['instrumentation']['nativeRequestPointerUnchanged'] is True,
              'Actual native SDK method pointer remains unchanged throughout the cache control')
        check(all(sha256(read_file(files / member)) == proof['sha256'] for member, proof in artifact['files'].items()),
              'Every original packaged member remains byte-for-byte unchanged')
        check(len([value for value in row['resources'] if value['kind'] == 'wrapper']) == 1 and
              len([value for value in row['resources'] if value['kind'] == 'sdk']) == 1,
              'Exactly one unchanged original wrapper and actual packaged native SDK execute')
        row['originalPackageUnchanged'] = True; row['passed'] = True
    except Exception as error:
        row['error'] = str(error)
        try:
            row['failureState'] = page.evaluate('__qa341.read()')
        except Exception as capture:
            row['captureError'] = str(capture)
    finally:
        context.close()
    return row
