"""Prepared policy controls over unchanged originals and actual native adapters.

Native bidder events, ORTB HTTP input/output and real GPT targeting are independent
observations. Raw EID/user IDs and account parameter values never enter receipts.
Missing material fixtures or a supported native renderer remain coverage pending.
No SDK method, callback, bid, readiness flag or status is fabricated or replaced.
"""
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit
import copy
import hashlib
import json
import uuid

from artifact_attestation import read_file, sha256
from artifact_browser import ORIGIN, PAGE, fixture_page
from native_assets import load_gpt
from native_browser import CONSENT, OBSERVER, advance, until
from native_qualification import case_binding, harness_files, _logical_slot
from synthetic_responses import bind_gam_wire, decode_gam_request, filled_gam_response, ortb_banner_response, ortb_request

CASES = frozenset(('bidder-overrides-rules', 'price-floors-currency', 'user-id-schain', 'deals', 'native-feedback-v1'))
FEEDBACK_ORIGIN = 'https://qa341-feedback.example.invalid'
APPROVED_V1_SDK = 'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc'
RATES = {'EUR': {'EUR': 1, 'USD': 1.2}, 'USD': {'USD': 1, 'EUR': 1 / 1.2}}
RULE_VARIANTS = {'desktop': ('desktop', 'DE'), 'desktop-DE': ('desktop', 'DE'),
                 'desktop-RS': ('desktop', 'RS'), 'mobile': ('mobile', 'RS'),
                 'mobile-RS': ('mobile', 'RS'), 'desktop-unknown': ('desktop', None)}


class CoveragePending(Exception):
    pass


def digest(value):
    return hashlib.sha256(str(value).encode()).hexdigest()


def value_hash(value):
    return sha256(json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode())


def eid_proof(eids):
    result = []
    for entry in eids if isinstance(eids, list) else []:
        ids = entry.get('uids', [])
        result.append({'source': entry.get('source'), 'uidHashes': sorted(digest(uid['id']) for uid in ids
                       if isinstance(uid, dict) and isinstance(uid.get('id'), str) and uid['id'])})
    return result


def chain_proof(chain):
    if not isinstance(chain, dict):
        return None
    return {'sha256': value_hash(chain), 'ver': chain.get('ver'), 'complete': chain.get('complete'),
            'nodes': [{'asiHash': digest(node.get('asi')), 'sidHash': digest(node.get('sid')), 'hp': node.get('hp')}
                      for node in chain.get('nodes', []) if isinstance(node, dict)]}


def require_fixture(artifact, name, variant=None):
    if name not in CASES or not artifact['mode']['effectivePrebid'] or artifact['inactiveOnly']:
        raise CoveragePending('An exact active native policy original is required')
    config = artifact['config']; core = config['core']; modules = set(artifact['sdk'].modules)
    accounts = {row['bidder']: row for row in config.get('bidderAccounts', [])}
    if not {'openxBidAdapter', 'pubmaticBidAdapter', 'consentManagementTcf', 'tcfControl'} <= modules:
        raise CoveragePending('Actual selected SDK lacks the exact native policy adapter/TCF modules')
    if name == 'bidder-overrides-rules':
        variant = variant or 'desktop-DE'
        policy = config.get('bidderRules') or {}
        restrictive = [row for row in policy.get('rules', []) if row.get('enabled') and
            (len(row.get('devices', [])) < 3 or row.get('countries', {}).get('mode') in ('include', 'exclude'))]
        if variant not in RULE_VARIANTS or not core.get('bidderDeviceParams') or not core.get('bidderAdUnitParams') or not accounts or not policy.get('enabled') or not restrictive:
            raise CoveragePending('Need actual saved unit/device overrides, accounts and materially restrictive country/device rules with a healthy peer')
        endpoint = (config.get('countrySignal') or {}).get('endpoint')
        if not isinstance(endpoint, str) or urlsplit(endpoint).scheme != 'https' or urlsplit(endpoint).path != '/geo/v1/country':
            raise CoveragePending('Need the original bounded credential-free GEO input endpoint')
    elif name == 'price-floors-currency':
        floors = config.get('options', {}).get('floors', {})
        if variant not in (None, 'mixed-currency') or not {'priceFloors', 'currency'} <= modules or not floors.get('enabled') or floors.get('currency') != 'USD' or not floors.get('hardFloor', 0) > 0 or not config['options'].get('currencyConversion', {}).get('enabled'):
            raise CoveragePending('Need saved positive USD floors, currency conversion and actual native floor/currency modules')
        variant = 'mixed-currency'
    elif name == 'user-id-schain':
        sync = core.get('userSync') or {}
        if variant not in (None, 'shared-id') or not {'userId', 'sharedIdSystem', 'schain'} <= modules or not sync.get('syncEnabled') or not any(row.get('name') == 'sharedId' for row in sync.get('userIds', [])):
            raise CoveragePending('Need genuinely enabled sharedId storage/sync and native identity/SChain modules')
        if not config.get('options', {}).get('schain') or not any(row.get('schain', {}).get('mode') == 'custom' for row in accounts.values()) or not any(row.get('schain', {}).get('mode') == 'inherit' for row in accounts.values()):
            raise CoveragePending('Need distinct saved custom-account and inherited-site SChains')
        variant = 'shared-id'
    elif name == 'deals':
        if variant not in (None, 'price') or not any(row.get('enabled') and row.get('mode') == 'price' and row.get('positions') and
                row['startsAt'] <= '2026-12-21T12:00:00.000Z' < row['endsAt'] for row in config.get('deals', {}).get('entries', [])):
            raise CoveragePending('Need an actual enabled position-scoped saved price deal active at the test clock')
        variant = 'price'
    else:
        variant = variant or 'pixels-off'
        feedback = config.get('bidViewability') or {}
        if variant not in ('pixels-off', 'pixels-on') or not feedback.get('enabled') or feedback.get('firePixels') is not (variant == 'pixels-on') or 'adViewability' not in modules or artifact['sdkSha256'] != APPROVED_V1_SDK:
            raise CoveragePending('Need the exact registered standardHTML ad-viewability-1 SDK and explicitly matching saved pixel intent; managed v2 is unsupported here')
    return variant


# Passive native event observers. SHA projection runs asynchronously after the
# real event; no native bidder method or its completion pipeline is intercepted.
POLICY_OBSERVER = r'''(() => {
 const requests=[],viewables=[],tasks=[];
 const stable=value=>value===null||typeof value!=='object'?value:Array.isArray(value)?value.map(stable):
   Object.fromEntries(Object.keys(value).sort().map(key=>[key,stable(value[key])]));
 const hash=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))))
   .map(n=>n.toString(16).padStart(2,'0')).join('');
 const eidProof=async list=>Promise.all((Array.isArray(list)?list:[]).map(async row=>({source:row.source,
   uidHashes:(await Promise.all((row.uids||[]).filter(uid=>typeof uid.id==='string'&&uid.id).map(uid=>hash(uid.id)))).sort()})));
 const own=window.pbjs=window.pbjs||{que:[]};own.que=own.que||[];
 own.que.push(()=>{
  const pb=window.pbjs;
  pb.onEvent('bidRequested',request=>{
   const auctionId=request.auctionId,bidder=request.bidderCode;
   for(const bid of request.bids||[]){
    const captured={auctionId,bidder,bidId:bid.bidId,nativeId:bid.adUnitCode,paramHashes:{}};
    const params=bid.params||{};
    const values=Object.keys(params).map(key=>[key,Object.getOwnPropertyDescriptor(params,key)]);
    tasks.push(Promise.all(values.map(async([key,property])=>{
     if(!property||!Object.prototype.hasOwnProperty.call(property,'value'))throw Error('Unhashable native params');
     captured.paramHashes[key]=await hash(JSON.stringify(stable(property.value)));
    })).then(()=>requests.push(captured)));
   }
  });
  pb.onEvent('bidViewable',bid=>viewables.push({adId:bid.adId,requestId:bid.requestId,
    auctionId:bid.auctionId,nativeId:bid.adUnitCode,bidder:bid.bidderCode||bid.bidder}));
 });
 window.__qa341Policy={flush:async()=>{
  await Promise.all(tasks);
  const pb=window.pbjs,rows=typeof pb?.getBidResponses==='function'?Object.values(pb.getBidResponses()).flatMap(row=>row.bids||[]):[];
  const bids=await Promise.all(rows.map(async bid=>({adId:bid.adId,requestId:bid.requestId,auctionId:bid.auctionId,
    nativeId:bid.adUnitCode,bidder:bid.bidderCode||bid.bidder,cpm:bid.cpm,currency:bid.currency,
    originalCpm:bid.originalCpm,originalCurrency:bid.originalCurrency,status:bid.status,
    dealIdPresent:typeof bid.dealId==='string'&&!!bid.dealId,
    dealIdHash:typeof bid.dealId==='string'&&bid.dealId?await hash(bid.dealId):null,
    eventtrackers:await Promise.all((bid.eventtrackers||[]).map(async row=>({event:row.event,method:row.method,
      urlHash:typeof row.url==='string'?await hash(row.url):null}))),
  })));
  const descriptor=Object.getOwnPropertyDescriptor(pb||{},'adViewability'),api=descriptor&&descriptor.value;
  const feedbackApi=api?{protocol:api.protocol,prebidVersion:api.prebidVersion,frozen:Object.isFrozen(api),
    ownData:!!descriptor&&Object.prototype.hasOwnProperty.call(descriptor,'value'),
    nonwritable:descriptor.writable===false,nonconfigurable:descriptor.configurable===false}:null;
  const nativeEids=typeof pb?.getUserIdsAsEids==='function'?await eidProof(pb.getUserIdsAsEids()):[];
  const currency=typeof pb?.getConfig==='function'?pb.getConfig('currency'):null;
  return {requests:requests.slice(),viewables:viewables.slice(),bids,nativeEids,feedbackApi,
    adServerCurrency:currency&&currency.adServerCurrency};
 }};
})();'''


def sanitized_request(body, state, adapter):
    contexts = {row['requestId']: row for row in state['runtime']['operations']['requests']}
    bidders = {bid['bidId']: row['bidder'] for row in state['bidRequests'] for bid in row['bids']}
    impressions = []
    for imp in body['imp']:
        context = contexts.get(imp['id'])
        if not context or context['ambiguous']:
            raise AssertionError('Native ORTB impression cannot be bound to an unambiguous actual captured request')
        impressions.append({'requestId': imp['id'], 'auctionId': context['auctionId'], 'logicalId': context['logicalId'],
            'nativeId': context['nativeId'], 'generation': context['generation'], 'consentEpoch': context['consentEpoch'],
            'bidder': bidders.get(imp['id']), 'tagidPresent': 'tagid' in imp,
            'tagidHash': digest(imp['tagid']) if 'tagid' in imp else None,
            'bidfloor': imp.get('bidfloor'), 'bidfloorcur': imp.get('bidfloorcur'),
            'dealIdHashes': sorted(digest(row['id']) for row in imp.get('pmp', {}).get('deals', []) if 'id' in row)})
    source = body.get('source') or {}
    chains = [value for value in (source.get('schain'), (source.get('ext') or {}).get('schain')) if value is not None]
    if len(chains) > 1:
        raise AssertionError('Native ORTB request has ambiguous SChain ownership')
    return {'baseAdapter': adapter, 'requestId': body.get('id'), 'impressions': impressions,
            'schain': chain_proof(chains[0]) if chains else None,
            'eids': eid_proof((body.get('user', {}).get('ext') or {}).get('eids'))}


def selected_rule(config, bidder, logical):
    fallback = None
    for row in config.get('bidderRules', {}).get('rules', []):
        if not row.get('enabled') or row['bidder'] != bidder:
            continue
        if not row['positions']:
            fallback = row
        elif logical in row['positions']:
            return row
    return fallback


def rule_allows(rule, device, country):
    if not rule:
        return True
    if device not in rule['devices']:
        return False
    policy = rule['countries']
    if policy['mode'] == 'all':
        return True
    if country is None:
        return policy['unknown'] == 'allow'
    found = country in policy['values']
    return found if policy['mode'] == 'include' else not found


def effective_params(config, bidder, logical, device):
    base = next(row['params'] for row in config['core']['bidders'] if row['bidder'] == bidder)
    result = copy.deepcopy(base)
    device_rows = config['core'].get('bidderDeviceParams', {}).get(bidder, {})
    result.update(device_rows.get(device) or device_rows.get('desktop') or device_rows.get('mobile') or {})
    unit = next(row for row in config['core']['explicitUnits'] if row['id'] == logical)
    result.update(config['core'].get('bidderSlotParams', {}).get(bidder, {}).get(unit['type'].upper(), {}))
    result.update(config['core'].get('bidderAdUnitParams', {}).get(bidder, {}).get(logical, {}))
    return result


def active_deals(config, bidder, logical):
    clock = '2026-12-21T12:00:00.000Z'
    return [row for row in config.get('deals', {}).get('entries', []) if row.get('enabled') and row['mode'] == 'price' and
            row['bidder'] == bidder and (not row['positions'] or logical in row['positions']) and row['startsAt'] <= clock < row['endsAt']]


def response_for(body, adapter, proof, config, name):
    currency = 'EUR' if name == 'price-floors-currency' and adapter == 'openx' else config.get('options', {}).get('floors', {}).get('currency', 'EUR')
    response = ortb_banner_response(body, bidder=adapter, currency=currency,
        price=1.0 if name == 'price-floors-currency' and adapter == 'openx' else 1.1 if name == 'price-floors-currency' else 1.5 if adapter == 'openx' else 1.25)
    by_imp = {row['requestId']: row for row in proof['impressions']}
    for seat in response['seatbid']:
        for bid in list(seat['bid']):
            bid['exp'] = 360
            imp = by_imp[bid['impid']]
            if name == 'deals':
                deals = active_deals(config, imp['bidder'], imp['logicalId'])
                if deals:
                    if len(deals) != 1 or digest(deals[0]['dealId']) not in imp['dealIdHashes']:
                        raise CoveragePending('Active saved deal was not serialized by the actual native adapter')
                    bid.update(dealid=deals[0]['dealId'], price=2.5)
            if name == 'native-feedback-v1':
                bid.setdefault('ext', {})['eventtrackers'] = [{'event': 2, 'method': 1,
                    'url': FEEDBACK_ORIGIN + '/v1/view/' + bid['impid']}]
            if name == 'price-floors-currency' and adapter == 'openx':
                low = copy.deepcopy(bid); low.update(id=bid['id'] + '-below-floor', price=0.05)
                seat['bid'].append(low)
    return response


def validate_policy(row, artifact, check):
    name, variant, config = row['case'], row['variant'], artifact['config']
    state, policy, requests = row['state'], row['nativePolicy'], row['bidderRequests']
    check(state['instrumentation']['nativeRequestPointerUnchanged'] is True, 'Passive observations preserve the actual SDK request method')
    check(state['gamCalls'] and row['wire'] and state['renders'], 'Actual SDK, GPT, decoded wire and native render positives exist')
    if name == 'bidder-overrides-rules':
        device, country = RULE_VARIANTS[variant]
        expected_geo = {'version': 1, 'status': 'known' if country else 'unknown', 'country': country, 'source': 'cloudflare'}
        check(len(row['geoRequests']) == 1 and row['geoRequests'][0]['response'] == expected_geo
              and row['geoRequests'][0]['method'] == 'GET' and row['geoObserved']['status'] == expected_geo['status']
              and row['geoObserved']['country'] == country, 'The unchanged wrapper derives its country from one actual controlled GEO HTTP response')
        native = {(item['bidder'], item['nativeId']): item for item in policy['requests']}
        wire = {(imp['bidder'], imp['logicalId']): imp for request in requests for imp in request['impressions']}
        negative = 0
        for logical in artifact['roles'].values():
            for bidder in (value['bidder'] for value in config['core']['bidders']):
                rule = selected_rule(config, bidder, logical)
                allowed = rule_allows(rule, device, country)
                imp = wire.get((bidder, logical))
                if not allowed:
                    negative += 1; check(imp is None, 'Saved country/device rule excludes its exact bidder/logical position at actual SSP transport'); continue
                check(imp is not None, 'Healthy allowed saved bidder/logical position reaches actual native SSP transport')
                observed = native[(bidder, imp['nativeId'])]
                params = effective_params(config, bidder, logical, device)
                check(all(observed['paramHashes'].get(key) == value_hash(value) for key, value in params.items()),
                      'Actual native bidRequested parameters match saved unit/device/base override precedence via hashes')
                key = 'adSlot' if next(value['baseAdapter'] for value in config['bidderAccounts'] if value['bidder'] == bidder) == 'pubmatic' else 'unit'
                expected = str(params[key]).split('@')[0]
                check(imp['tagidPresent'] and imp['tagidHash'] == digest(expected), 'Native adapter serializes the effective saved placement parameter')
        row['materialRuleExclusionsObserved'] = negative
        check(negative > 0 or variant == 'desktop-RS', 'A material negative rule case must exclude actual SSP transport, with desktop-RS as its explicit healthy counterpart')
    elif name == 'price-floors-currency':
        check(policy['adServerCurrency'] == 'USD' and row['currencyResponses'], 'Actual native currency module loads the controlled conversion quote and uses saved USD server currency')
        converted = [bid for bid in policy['bids'] if bid['bidder'] == 'openx' and bid.get('originalCurrency') == 'EUR' and bid.get('originalCpm') == 1]
        check(converted and all(bid['currency'] == 'USD' and abs(bid['cpm'] - 1.2) < 1e-8 for bid in converted),
              'Actual native bid conversion agrees with the exact served EUR→USD1.2 quote')
        for request in requests:
            for imp in request['impressions']:
                floor, currency = imp['bidfloor'], imp['bidfloorcur']
                check(currency in RATES and isinstance(floor, (int, float)) and floor > 0,
                      'Actual native SSP floor is finite and carries an explicit supported quote currency')
                usd = floor * RATES[currency]['USD']
                check(usd >= config['options']['floors']['hardFloor'] - 1e-8, 'Floor comparison uses one explicit common currency and respects saved hard minimum')
        check(not any(bid.get('originalCurrency') == 'EUR' and bid.get('originalCpm') == 0.05 and bid['cpm'] > 0 for bid in policy['bids']),
              'Below-floor EUR transport input never becomes admitted positive native demand')
        converted_ids = {bid['adId'] for bid in converted}
        check(any(slot['targeting'].get('hb_adid', [None])[0] in converted_ids for call in state['gamCalls'] for slot in call['slots']),
              'Actual GAM adId selects converted native demand, not an invented currency-only diagnostic')
    elif name == 'user-id-schain':
        native_ids = {value for entry in policy['nativeEids'] for value in entry['uidHashes']}
        check(native_ids, 'Actual configured user ID module produces real native EIDs (hashes only)')
        for request in requests:
            wire_ids = {value for entry in request['eids'] for value in entry['uidHashes']}
            check(wire_ids & native_ids, 'Actual native SSP ORTB carries a configured native EID hash; raw user IDs are never recorded')
            bidders = {value['bidder'] for value in request['impressions']}
            check(len(bidders) == 1, 'One adapter request has one exact native account identity')
            account = next(value for value in config['bidderAccounts'] if value['bidder'] in bidders)
            mode = account['schain']['mode']; expected = account['schain']['config'] if mode == 'custom' else config['options']['schain']
            check(request['schain'] and request['schain']['sha256'] == value_hash(expected),
                  'Actual outgoing native SChain matches the saved account-specific or inherited chain by hash')
    elif name == 'deals':
        deal_bids = [bid for bid in policy['bids'] if bid['dealIdPresent']]
        check(deal_bids, 'Actual native adapter returns a real deal-bearing bid')
        for bid in deal_bids:
            imp = next(value for request in requests for value in request['impressions'] if value['requestId'] == bid['requestId'])
            expected = active_deals(config, bid['bidder'], imp['logicalId'])
            check(len(expected) == 1 and bid['dealIdHash'] == digest(expected[0]['dealId']), 'Returned native deal identity matches the exact active saved bidder/position deal')
            check(any(slot['nativeId'] == bid['nativeId'] and slot['targeting'].get('hb_adid') == [bid['adId']] and
                      slot['targeting'].get('hb_bidder') == [bid['bidder']] and
                      digest(expected[0]['dealId']) in {digest(value) for key, values in slot['targeting'].items() if key.startswith('hb_deal') for value in values}
                      for call in state['gamCalls'] for slot in call['slots']), 'Actual GAM targeting carries the returned native deal bid/adId/bidder')
        for call in state['gamCalls']:
            for slot in call['slots']:
                logical = _logical_slot(slot, artifact, call.get('context', {}))
                if not any(active_deals(config, account['bidder'], logical) for account in config['bidderAccounts']):
                    check(not any(key.startswith('hb_deal') for key in slot['targeting']),
                          'A position outside every saved deal scope receives no leaked native deal targeting')
    else:
        api = policy['feedbackApi']; native = (state['runtime']['feedback'] or {}).get('native') or {}
        check(api and api['protocol'] == 'ad-viewability-1' and api['prebidVersion'] == '11.34.0' and
              all(api[key] for key in ('frozen', 'ownData', 'nonwritable', 'nonconfigurable')),
              'Actual selected SDK exposes the exact immutable native v1 API; no managed-v2 acceptance')
        if native.get('protocol') != 'ad-viewability-1' or native.get('counts', {}).get('nativeFrames', 0) < len(state['nativeSlots']):
            raise CoveragePending('Actual pinned modern display renderer/owned frame proof was not established')
        check(native.get('counts', {}).get('localEvents', 0) >= len(state['nativeSlots']) and
              {value['nativeId'] for value in policy['viewables']} == {value['nativeId'] for value in state['nativeSlots']},
              'Real native renderer visibility produces actual native bidViewable events for both current native positions')
        rendered = {bid['adId'] for bid in state['seenNativeBids'] if bid.get('status') == 'rendered'}
        check(all(value['adId'] in rendered for value in policy['viewables']), 'Native viewability event binds an actually rendered native bid')
        native_trackers = {bid['adId'] for bid in policy['bids'] if any(value['event'] == 2 and value['method'] == 1 and
                           value['urlHash'] == digest(FEEDBACK_ORIGIN + '/v1/view/' + bid['requestId']) for value in bid['eventtrackers'])}
        check(all(value['adId'] in native_trackers for value in policy['viewables']),
              'Actual native adapter retains the SSP-provided standard viewability tracker input on each observed rendered bid')
        check(bool(row['feedbackRequests']) is (variant == 'pixels-on'), 'Actual native tracker endpoint transport respects explicitly saved pixel intent')
        if variant == 'pixels-on':
            check({value['requestIdHash'] for value in row['feedbackRequests']} == {digest(value['requestId']) for value in policy['viewables']},
                  'Actual native v1 endpoint requests bind exactly to the rendered viewable native bid requests')


def run_policy_case(browser, root, artifact, program, name, engine, variant=None):
    if program not in ('ads.js', 'ads.min.js'):
        raise AssertionError('Select an exact original program')
    row = {'schemaVersion': 1, 'kind': 'runtime341-native-policy-case', 'scope': 'partial-native-policy-controls',
           'runtime341Qualified': False, 'fullAcceptance': False, 'runId': str(uuid.uuid4()), 'engine': engine,
           'program': program, 'case': name, 'variant': variant, 'binding': case_binding(artifact, program),
           'passed': False, 'coveragePending': False, 'checks': [], 'errors': [], 'resources': [],
           'bidderRequests': [], 'wire': [], 'blocked': [], 'feedbackRequests': [], 'currencyResponses': [], 'geoRequests': [],
           'harnessBinding': {'policyModule': sha256(Path(__file__).read_bytes()), 'helpers': harness_files(root)},
           'limits': ['Partial policy control only; independent QA validation and whole-release gate are separate.',
                      'Client native ORTB/SDK/GPT observations cannot establish SSP acceptance, ID match rate, billing or revenue.',
                      'Only EID, SChain identity and bidder-parameter hashes are persisted; raw user IDs and native object handles are private.']}
    try:
        row['variant'] = require_fixture(artifact, name, variant)
    except CoveragePending as error:
        row.update(coveragePending=True, error=str(error)); return row
    if program not in ('ads.js', 'ads.min.js'):
        raise AssertionError('Select an exact original program')
    files = Path(artifact['filesDir']); original = {key: read_file(files / key, expected=proof['sha256']) for key, proof in artifact['files'].items()}
    if original['prebid.js'] != artifact['sdk'].data:
        raise AssertionError('Original native SDK differs from the independently attested bytes')
    html = fixture_page(original['implementation.html'], program, artifact['logicalBindings'])
    selectors = ['#' + ''.join('\\%06x' % ord(char) for char in value['domId']) for value in artifact['logicalBindings'].values()]
    html = html.replace('</head>', '<style>body{width:100%}' + ','.join(selectors) + '{width:320px;min-height:250px;display:block}</style></head>')
    gpt, pin = load_gpt(root); row['gptPin'] = pin
    row['fixturePage'] = {'originalHtmlSha256': sha256(original['implementation.html']), 'servedHtmlSha256': sha256(html.encode()),
                          'changes': ['select-original-program', 'synthetic-responsive-two-peer-geometry']}
    harness = row['harnessBinding']
    device = RULE_VARIANTS[row['variant']][0] if name == 'bidder-overrides-rules' else 'desktop'
    country = RULE_VARIANTS[row['variant']][1] if name == 'bidder-overrides-rules' else 'RS'
    geo_response = {'version': 1, 'status': 'known' if country else 'unknown', 'country': country, 'source': 'cloudflare'}
    context = browser.new_context(viewport={'width': 390 if device == 'mobile' else 1280, 'height': 900}, timezone_id='UTC', service_workers='block')
    page = context.new_page(); route_error = []
    def check(value, message):
        row['checks'].append({'passed': bool(value), 'message': message})
        if not value: raise AssertionError(message)
    def route(intercepted):
        request, url = intercepted.request, intercepted.request.url; parsed = urlsplit(url)
        try:
            if url == PAGE:
                intercepted.fulfill(content_type='text/html', body=html)
            elif url.startswith(ORIGIN + '/original/') and parsed.path.rsplit('/', 1)[-1] in original:
                member = parsed.path.rsplit('/', 1)[-1]
                row['resources'].append({'kind': 'wrapper' if member == program else 'sdk' if member == 'prebid.js' else 'package-asset', 'sha256': sha256(original[member])})
                intercepted.fulfill(content_type='application/javascript' if member.endswith('.js') else 'text/css' if member.endswith('.css') else 'application/json', body=original[member])
            elif url in gpt:
                row['resources'].append({'kind': 'gpt', 'sha256': sha256(gpt[url])}); intercepted.fulfill(content_type='application/javascript', body=gpt[url])
            elif url == (artifact['config'].get('countrySignal') or {}).get('endpoint'):
                encoded = json.dumps(geo_response, sort_keys=True, separators=(',', ':'))
                row['geoRequests'].append({'endpointSha256': digest(url), 'method': request.method,
                    'response': geo_response, 'responseSha256': sha256(encoded.encode())})
                intercepted.fulfill(content_type='application/json', headers={'access-control-allow-origin': '*', 'cache-control': 'no-store'}, body=encoded)
            elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
                headers = {'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true', 'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST'}
                if request.method == 'OPTIONS': intercepted.fulfill(status=204, headers=headers); return
                body = ortb_request(request); adapter = 'openx' if 'openx.net' in url else 'pubmatic'
                proof = sanitized_request(body, page.evaluate('__qa341.read()'), adapter)
                response = response_for(body, adapter, proof, artifact['config'], name); encoded = json.dumps(response)
                proof.update(responseSha256=sha256(encoded.encode()), responseCurrency=response['cur']); row['bidderRequests'].append(proof)
                intercepted.fulfill(content_type='application/json', headers=headers, body=encoded)
            elif '/gampad/ads' in parsed.path:
                wire = decode_gam_request(request); row['wire'].append(wire)
                slots = page.evaluate('''() => Object.fromEntries(googletag.pubads().getSlots().map(s=>[s.getSlotElementId(),{path:s.getAdUnitPath(),sizes:s.getSizes().filter(z=>typeof z.getWidth==='function').map(z=>[z.getWidth(),z.getHeight()])}]))''')
                bids = {value['adId']: value for value in page.evaluate('__qa341.read()')['seenNativeBids']}; replies = []
                for native, entry in bind_gam_wire(wire, slots):
                    ad_id = entry['targeting'].get('hb_adid', [None])[0]; bid = bids.get(ad_id)
                    size = [bid['width'], bid['height']] if bid else next(iter(slots[native]['sizes']), [300, 250])
                    replies.append(filled_gam_response([native], paths={native: slots[native]['path']}, ad_ids={native: ad_id}, sizes={native: size}))
                intercepted.fulfill(content_type='text/plain; charset=utf-8', body=''.join(replies), headers={'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true'})
            elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file') or url == artifact['config'].get('options', {}).get('currencyConversion', {}).get('url'):
                encoded = json.dumps({'dataAsOf': '2026-12-21', 'conversions': RATES}); row['currencyResponses'].append({'sha256': sha256(encoded.encode()), 'quote': RATES})
                intercepted.fulfill(content_type='application/json', headers={'access-control-allow-origin': '*'}, body=encoded)
            elif url.startswith(FEEDBACK_ORIGIN + '/v1/view/'):
                row['feedbackRequests'].append({'urlHash': digest(url), 'requestIdHash': digest(parsed.path.rsplit('/', 1)[-1]), 'method': request.method})
                intercepted.fulfill(status=204, body='', headers={'access-control-allow-origin': '*'})
            else:
                row['blocked'].append({'host': parsed.hostname, 'pathHash': digest(parsed.path)}); intercepted.abort()
        except Exception as error:
            route_error.append(error)
            try: intercepted.abort()
            except Exception: pass
    context.route('**/*', route)
    if hasattr(context, 'route_web_socket'): context.route_web_socket('**/*', lambda connection: connection.close())
    context.add_init_script(CONSENT + '\n__qa341SetConsent(false);'); context.add_init_script(OBSERVER); context.add_init_script(POLICY_OBSERVER)
    page.on('pageerror', lambda error: row['errors'].append({'messageSha256': digest(str(error))}))
    now = datetime(2026, 12, 21, 12, tzinfo=timezone.utc); page.clock.install(time=now); page.clock.pause_at(now + timedelta(seconds=1))
    try:
        page.goto(PAGE, wait_until='domcontentloaded')
        until(page, lambda: page.evaluate('''() => window.__AD_GEO?.getSnapshot().status!=='pending'&&
              ['known','unknown'].includes(window.__AD_GEO?.getSnapshot().status)'''), 'Original policy GEO client did not consume its actual controlled HTTP response')
        row['geoObserved'] = page.evaluate('window.__AD_GEO.getSnapshot()')
        pending = page.evaluate('__qa341.read()')
        check(not pending['calls'] and not pending['auctions'] and not pending['gamCalls']
              and not any(resource['kind'] == 'sdk' for resource in row['resources']), 'Pending authoritative CMP input gates the original SDK and native demand while GEO resolves')
        row['pendingCounts'] = {key: len(pending[key]) for key in ('calls', 'auctions', 'gamCalls')}
        page.evaluate('__qa341SetConsent(true)')
        until(page, lambda: page.evaluate('''() => {const s=__qa341.read();return s.nativeSlots.length===2&&s.nativeSlots.every(slot=>s.gptEvents.some(e=>e.type==='slotRenderEnded'&&e.slot.nativeId===slot.nativeId&&!e.empty));}'''),
              'Original policy runtime did not complete both real native GAM render positives')
        advance(page, 2500 if name == 'native-feedback-v1' else 500)
        if route_error: raise route_error[0]
        row['nativePolicy'] = page.evaluate('__qa341Policy.flush()')
        state = page.evaluate('__qa341.read()'); state['errors'] = [{'messageSha256': digest(value)} for value in state['errors']]; row['state'] = state
        validate_policy(row, artifact, check)
        check(not row['errors'] and not state['errors'], 'No uncaught browser error (message hashes only)')
        check(all(sha256(read_file(files / key)) == proof['sha256'] for key, proof in artifact['files'].items()), 'Every original package member remains byte-for-byte unchanged')
        check({'policyModule': sha256(Path(__file__).read_bytes()), 'helpers': harness_files(root)} == harness, 'Native execution preserves exact harness input bytes')
        row['originalPackageUnchanged'] = True; row['passed'] = True
    except CoveragePending as error:
        row.update(coveragePending=True, error=str(error))
    except Exception as error:
        row['error'] = str(error) if isinstance(error, AssertionError) else type(error).__name__ + ':' + digest(str(error))
    finally:
        try:
            state = page.evaluate('__qa341.read()'); state['errors'] = [{'messageSha256': digest(value)} for value in state['errors']]
            if not row['passed']: row['failureState'] = state
        except Exception: pass
        context.close()
    return row
