"""Prepared native cache controls; browser execution waits attested new originals.

Only synthetic SSP response bodies, real DOM/viewport inputs, synthetic TCF
callbacks and the browser clock change. No SDK auction/completion callback is
called by this driver, and no native bid field/status is fabricated or reset.
Independent QA owns final validators and the release-wide harness seal.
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
from refresh_scenarios import RefreshGeometryScenario
from synthetic_responses import (bind_gam_wire, decode_gam_request,
                                 filled_gam_response, ortb_banner_response, ortb_request)

CASES = frozenset(('cache-expiry', 'cache-context', 'cache-targeted-consumed', 'cache-cancelled-accounting'))
CONTEXTS = frozenset(('consent', 'device', 'floor'))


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


def assert_fixture(artifact, name, variant=None):
    if name not in CASES or (variant not in CONTEXTS if name == 'cache-context' else variant is not None):
        raise AssertionError('Select an exact cache case and context variant')
    if not artifact['mode']['effectivePrebid'] or artifact['inactiveOnly']:
        raise AssertionError('Native cache case requires a genuine active ON original')
    config = artifact['config']; cache = config.get('bidCache') or {}
    roles = (artifact['roles']['primaryLogicalId'], artifact['roles']['peerLogicalId'])
    if cache.get('defaultEnabled') is not True or not all(cache.get('positions', {}).get(key) is True for key in roles):
        raise AssertionError('Original cache policy must enable both real peers')
    if name in ('cache-targeted-consumed', 'cache-cancelled-accounting') and cache.get('maxAgeSeconds', 0) < 180:
        raise AssertionError('A genuine long-cache original (maxAgeSeconds>=180) is required; expiry must not mask consumption')
    for logical in roles:
        core = config['core']; rules = core.get('adUnitRules', {})
        refresh = rules.get(logical, rules.get('__DEFAULT__', {})).get('refresh', core.get('globalRefresh', {}))
        if refresh.get('enabled') is not True or refresh.get('minSeconds') != 30:
            raise AssertionError('Original primary/peer must retain natural30-second refresh')
    if variant == 'device':
        core = config['core']
        for logical in roles:
            unit = next((value for value in core['explicitUnits'] if value['id'] == logical), None)
            rows = core.get('sizeMapsRaw', {}).get((unit or {}).get('sizeMapName'), [])
            if len({json.dumps(value.get('sizes'), sort_keys=True) for value in rows}) < 2:
                raise AssertionError('Device context requires saved materially different responsive sizes for both peers')
    if variant == 'floor':
        floors = config.get('options', {}).get('floors', {})
        text = json.dumps(floors.get('rules', {})).lower()
        if floors.get('enabled') is not True or 'morning' not in text or 'afternoon' not in text:
            raise AssertionError('Floor context requires saved morning/afternoon manual floor rules')
    return roles


class CacheScenario:
    def __init__(self, name, variant=None):
        if name not in CASES or (variant not in CONTEXTS if name == 'cache-context' else variant is not None):
            raise AssertionError('Select an exact cache case and context variant')
        self.name, self.variant, self.stage = name, variant, 'initial'

    def response(self, body, bidder):
        """Actual native adapters interpret these synthetic ORTB transport bytes.

        Send-all-bids submits the best bid of EACH bidder. A valid unused reserve
        therefore comes from a SECOND lower PubMatic bid for the same real imp;
        it is never created by changing an SDK bid or calling an SDK callback.
        """
        if bidder not in ('openx', 'pubmatic'):
            raise AssertionError('Only the exact synthetic native SSP transports are allowed')
        response = ortb_banner_response(body, bidder=bidder,
            price=1.5 if bidder == 'openx' else 1.25, empty=self.stage != 'initial')
        expiry = 5 if self.name == 'cache-expiry' else 360
        for seat in response['seatbid']:
            originals = list(seat['bid'])
            for bid in originals:
                bid['exp'] = expiry
                if bidder == 'pubmatic':
                    reserve = copy.deepcopy(bid)
                    reserve.update(id=bid['id'] + '-unused-reserve', price=1.0)
                    seat['bid'].append(reserve)
        return response

    def perform(self, page, row, artifact, check):
        primary, peer = assert_fixture(artifact, self.name, self.variant)
        roles = (primary, peer)
        initial = checkpoint(page, row); state = initial['state']
        row['checkpoints'] = {'initial': initial}
        cache = state['runtime']['cache']
        check(cache['status'] == 'active' and cache['defaultEnabled'] is True and cache['consentReady'] is True and
              set(roles) <= {value['code'] for value in cache['positions'] if value['enabled'] is True},
              'Original runtime owns an actual active native cache before the control')
        check(all(counts(state, artifact)[key] == cycles(state)[key] == 1 for key in roles),
              'Both real peers completed one initial native GAM handoff and committed cycle')
        owners = {key: native_owner(state, key) for key in roles}
        initial_targeted = {value for call in state['gamCalls'] for slot in call['slots'] for value in adids(slot['targeting'])}
        initial_wire = {value for wire in initial['wire'] for entry in wire['entries'] for value in adids(entry['targeting'])}
        expected_ttl = 5 if self.name == 'cache-expiry' else 360
        reserves = {}
        for logical in roles:
            native = owners[logical]['nativeId']
            candidates = [value for value in state['seenNativeBids']
                          if value['nativeId'] == native and value['bidder'] == 'pubmatic' and value['cpm'] == 1.0]
            check(len(candidates) == 1, 'Actual native SDK produced one distinct lower PubMatic reserve for ' + logical)
            reserve = candidates[0]; reserves[logical] = reserve
            check(reserve['ttl'] == expected_ttl and reserve['currency'] == 'EUR' and reserve.get('status') not in ('rendered', 'targetingSet') and
                  reserve['adId'] not in initial_targeted | initial_wire,
                  'Native reserve has the transport-defined TTL and was neither rendered nor submitted under ANY hb_adid key')
        static_metadata = {key: state['gamCalls'][0]['slots'][0]['targeting'][key] for key in ('hb_ver', 'hb_version')}
        check(static_metadata['hb_version'] == ['v' + artifact['nativeBootstrap']['version']],
              'Fallback metadata baseline matches the selected actual native SDK version')
        row['initialNativeReserves'] = copy.deepcopy(reserves)
        row['initialSubmittedAdIds'] = sorted(initial_targeted | initial_wire)
        row['actions'] = []
        self.stage = 'refresh-empty'
        if self.name == 'cache-cancelled-accounting':
            race = RefreshGeometryScenario('refresh-after-targeting-hidden')
            race.run(page, row, artifact, check)
            first = row['checkpoints']['final']
            row['checkpoints']['firstEmptyRefresh'] = first
        else:
            page.evaluate('name=>{__qa341.phase=name}', self.name + (':' + self.variant if self.variant else ''))
            if self.variant == 'consent':
                row['actions'].append(page.evaluate('''() => {
                  const before=__AD_READINESS.snapshot().consent;__qa341SetConsent(false);
                  return {kind:'synthetic-tcf-callback',ready:false,before,after:__AD_READINESS.snapshot().consent};
                }'''))
                advance(page, 500)
                check(page.evaluate('__AD_READINESS.snapshot().consent.ready') is False,
                      'Actual TCF callback invalidates consent before recovery')
                row['actions'].append(page.evaluate('''() => {
                  const before=__AD_READINESS.snapshot().consent;__qa341SetConsent(true);
                  return {kind:'synthetic-tcf-callback',ready:true,before,after:__AD_READINESS.snapshot().consent};
                }'''))
            if self.variant == 'device':
                before = page.viewport_size
                page.set_viewport_size({'width': 390, 'height': 900})
                row['actions'].append({'kind': 'actual-viewport-resize', 'before': before, 'after': page.viewport_size})
            if self.variant == 'floor':
                row['actions'].append({'kind': 'natural-UTC-noon-floor-boundary',
                    'before': page.evaluate('({now:Date.now(),hour:new Date().getUTCHours()})')})
            advance(page, 37000)
            first = checkpoint(page, row)
            row['checkpoints']['firstEmptyRefresh'] = first
        current = first['state']
        check(current['runtime']['cache']['status'] == 'active', 'Cache control never silently degrades to fresh-only')
        check(all(native_owner(current, key) == owners[key] for key in roles),
              'Cache control keeps each actual current L/D/N/generation binding')
        check(len(current['auctions']) > len(state['auctions']) and len(first['bidderRequests']) > len(initial['bidderRequests']),
              'Configured automatic refresh still runs a genuine native auction and actual empty SSP transport')
        later_calls = current['gamCalls'][len(state['gamCalls']):]
        later_wire = first['wire'][len(initial['wire']):]
        check(not (initial_targeted | initial_wire) &
              {value for call in later_calls for slot in call['slots'] for value in adids(slot['targeting'])},
              'No previously submitted or rendered initial native adId is reused')
        if self.name == 'cache-targeted-consumed':
            check(all(any(slot['nativeId'] == owners[key]['nativeId'] and slot['targeting'].get('hb_adid') == [reserves[key]['adId']]
                          and slot['targeting'].get('aq_bid_origin') == ['cached'] for call in later_calls for slot in call['slots'])
                      for key in roles), 'Previously unsubmitted native reserve is selected once at the actual cached GAM handoff')
            check(cache_delta(state, current, 'cachedWins') == 2 and cache_delta(state, current, 'freshWins') == 0,
                  'Exactly two eligible cached native handoffs commit cache selection accounting')
            check(all(counts(current, artifact)[key] == cycles(current)[key] == 2 for key in roles),
                  'Both cached reserve handoffs commit real request/cycle accounting')
            rendered = {value['adId'] for value in current['seenNativeBids'] if value.get('status') == 'rendered'}
            check(all(value['adId'] in rendered for value in reserves.values()), 'Both actual cached native reserves render without resetting statuses')
            self.stage = 'following-empty'
            advance(page, 37000)
            final = checkpoint(page, row); row['checkpoints']['followingEmptyRefresh'] = final
            finish = final['state']; final_calls = finish['gamCalls'][len(current['gamCalls']):]
            final_wire = final['wire'][len(first['wire']):]
            assert_fallback(final_calls, final_wire, check, static_metadata)
            check(cache_delta(current, finish, 'cachedWins') == 0 and
                  all(counts(finish, artifact)[key] == cycles(finish)[key] == 3 for key in roles),
                  'Consumed reserves cannot win again while both eligible positions continue GAM delivery')
            elapsed = final['at'] - initial['at']
            check(elapsed < artifact['config']['bidCache']['maxAgeSeconds'] * 1000 and
                  all(elapsed < (value['ttl'] - 1) * 1000 for value in reserves.values()),
                  'Third refresh occurs before both cache age and actual native TTL expire, isolating consumption')
            unchanged_native(current, finish, check)
            row['state'] = finish
        elif self.name == 'cache-cancelled-accounting':
            check(counts(current, artifact)[primary] == counts(state, artifact)[primary] and
                  cycles(current)[primary] == cycles(state)[primary] and
                  counts(current, artifact)[peer] > counts(state, artifact)[peer] and cycles(current)[peer] > cycles(state)[peer],
                  'Actual targeting race cancels only primary handoff/accounting and preserves healthy peer')
            event = row['actions'][0]['event']
            check(reserves[primary]['adId'] in adids(event['slot']['targeting']),
                  'Cancellation was triggered by the actual cached primary reserve, not a clear or unrelated fresh bid')
            check(cache_delta(state, current, 'cachedWins') == 1 and cache_delta(state, current, 'freshWins') == 0 and
                  cache_delta(state, current, 'noBid') == 0,
                  'Only the eligible peer commits its staged cached selection; cancelled primary commits no cache counter')
            check(not any(reserves[primary]['adId'] in adids(slot['targeting']) for call in later_calls for slot in call['slots']) and
                  not any(reserves[primary]['adId'] in adids(entry['targeting']) for wire in later_wire for entry in wire['entries']),
                  'Cancelled cached primary adId never reaches actual GAM handoff or decoded wire')
            trigger = row['trigger']['triggerState']; old = next(value for value in trigger['seenNativeBids'] if value['adId'] == reserves[primary]['adId'])
            final_bid = next(value for value in current['seenNativeBids'] if value['adId'] == old['adId'])
            # JSON.stringify at the synchronous trigger omits undefined status;
            # Playwright's later value bridge reports that same value as None.
            check({key: value for key, value in old.items() if key != 'status'} ==
                  {key: value for key, value in final_bid.items() if key != 'status'} and
                  old.get('status') == final_bid.get('status'),
                  'Cancelled native reserve object/status remains unchanged after the actual targeting race')
            row['state'] = current
        else:
            assert_fallback(later_calls, later_wire, check, static_metadata)
            check(all(counts(current, artifact)[key] == cycles(current)[key] == 2 for key in roles),
                  'Both eligible positions retain real GAM delivery after cache rejection')
            check(cache_delta(state, current, 'cachedWins') == 0, 'Rejected native reserves never increment cached-win accounting')
            if self.name == 'cache-expiry':
                check(all(first['at'] >= value['responseTimestamp'] + (value['ttl'] - 1) * 1000 for value in reserves.values()),
                      'Actual transport-defined native TTL elapsed before the next selection opportunity')
            elif self.variant == 'consent':
                check(current['runtime']['readiness']['consent']['epoch'] != state['runtime']['readiness']['consent']['epoch'],
                      'Real CMP callback changed the cache consent epoch')
            elif self.variant == 'device':
                new_calls = current['calls'][len(state['calls']):]
                check(all(any(unit['nativeId'] == owners[key]['nativeId'] and
                              [reserves[key]['width'], reserves[key]['height']] not in unit['mediaTypes'].get('banner', {}).get('sizes', [])
                              for call in new_calls for unit in call['units']) for key in roles),
                      'Actual new native request materially changes responsive sizes and excludes each old reserve size')
            elif self.variant == 'floor':
                initial_quotes = [value for request in initial['bidderRequests'] for value in request['impressions']]
                fresh_quotes = [value for request in first['bidderRequests'][len(initial['bidderRequests']):]
                                for value in request['impressions']]
                check(initial_quotes and fresh_quotes and all(value.get('bidfloorcur') == 'EUR' for value in initial_quotes + fresh_quotes),
                      'Floor evidence uses the actual reserve currency; unknown conversion quotes are not compared')
                check(all(isinstance(value.get('bidfloor'), (int, float)) and value['bidfloor'] < 1 for value in initial_quotes) and
                      all(isinstance(value.get('bidfloor'), (int, float)) and value['bidfloor'] > 1 for value in fresh_quotes),
                      'Actual native SSP wire proves saved time context raises the floor above untouched reserve CPM')
            unchanged_native(state, current, check)
            row['state'] = current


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
    """Prepared original-byte runner. Independent final QA must seal and execute."""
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
                        '{width:320px;min-height:250px;display:block}</style></head>')
    gpt, gpt_pin = load_gpt(root)
    row = {'schemaVersion': 1, 'kind': 'runtime341-native-cache-case', 'scope': 'partial-native-cache-controls',
           'runtime341Qualified': False, 'fullAcceptance': False, 'runId': str(uuid.uuid4()),
           'engine': engine, 'program': program, 'case': name, 'contextVariant': variant,
           'binding': case_binding(artifact, program), 'passed': False, 'checks': [], 'errors': [],
           'resources': [], 'wire': [], 'bidderRequests': [], 'blocked': [], 'gptPin': gpt_pin,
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
        else:
            row['blocked'].append({'host': parsed.hostname, 'path': parsed.path}); intercepted.abort()
    context.route('**/*', route)
    if hasattr(context, 'route_web_socket'):
        context.route_web_socket('**/*', lambda connection: connection.close())
    context.add_init_script(CONSENT); context.add_init_script(OBSERVER)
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
