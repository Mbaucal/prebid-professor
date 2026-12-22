"""Real original-wrapper same-N/old-consent-epoch transport control.

Only synthetic TCF callbacks and one remote SSP response's delivery time change.
Original package bytes and actual SDK methods, callbacks, bids and statuses stay
unchanged. A native timeout/abort/filter is an explicit outcome, not a fabricated
late bid or a claim that the wrapper consumed a response the SDK declined.
"""
from collections import Counter
from datetime import datetime, timedelta, timezone
from pathlib import Path
from urllib.parse import urlsplit
import copy
import json
import uuid
import time

from artifact_attestation import read_file, sha256
from artifact_browser import ORIGIN, PAGE, fixture_page
from native_assets import load_gpt
from native_browser import CONSENT, OBSERVER, advance, until
from native_qualification import case_binding, _logical_slot
from synthetic_responses import (bind_gam_wire, decode_gam_request,
                                 filled_gam_response, ortb_banner_response, ortb_request)

CASE = 'identity-late-old-epoch'


def checkpoint(page, row):
    return {'at': page.evaluate('Date.now()'), 'state': page.evaluate('__qa341.read()'),
            'wire': copy.deepcopy(row['wire']),
            'bidderRequests': copy.deepcopy(row['bidderRequests'])}


def operations(state):
    return state['runtime']['operations']


def owned(state, logical):
    rows = [value for value in state['runtime']['publisher']['slots']
            if value['logicalId'] == logical and value['current'] is True]
    if len(rows) != 1:
        raise AssertionError('Expected one current real publisher binding for ' + logical)
    return rows[0]


def handoffs(state, artifact):
    return Counter(_logical_slot(slot, artifact, call.get('context', {}))
                   for call in state['gamCalls'] for slot in call['slots'])


def cycles(state):
    return {value['id']: value['cycles'] for value in state['runtime']['revenue']['positions']}


def assert_active_cache(checkpoints, logical_ids, max_age, check):
    for label in ('initialHeld', 'newEpochBeforeOldResponse', 'afterOldResponse', 'followingNaturalRefresh'):
        cache = checkpoints[label]['state']['runtime']['cache']
        enabled = {value['code'] for value in cache.get('positions', []) if value.get('enabled') is True}
        check(cache.get('status') == 'active' and cache.get('defaultEnabled') is True and
              cache.get('consentReady') is True and cache.get('maxAgeSeconds') == max_age and
              set(logical_ids) <= enabled,
              'Actual saved cacheON remains active for both real peers at ' + label)


def run_identity_case(browser, root, artifact, program, engine):
    """Execute unchanged on-refresh originals with one held real PubMatic POST.

    This route-fulfilled, physically offline case does not test HTTP/CORS/SRI.
    QA owns the independent evidence validator and release-wide harness seal.
    """
    assert artifact['key'] in ('on-refresh', 'on-cache') and artifact['mode']['effectivePrebid'] is True
    assert program in ('ads.js', 'ads.min.js')
    files = Path(artifact['filesDir'])
    original = {name: read_file(files / name, expected=proof['sha256'])
                for name, proof in artifact['files'].items()}
    assert original['prebid.js'] == artifact['sdk'].data
    html = fixture_page(original['implementation.html'], program, artifact['logicalBindings'])
    gpt, gpt_pin = load_gpt(root)
    row = {'schemaVersion': 1, 'kind': 'runtime341-native-identity-case',
           'scope': 'partial-first-refresh-same-native-id-old-consent-epoch',
           'runtime341Qualified': False, 'fullAcceptance': False,
           'runId': str(uuid.uuid4()), 'engine': engine, 'program': program, 'case': CASE,
           'binding': case_binding(artifact, program), 'passed': False,
           'savedCacheEnabled': bool((artifact['config'].get('bidCache') or {}).get('defaultEnabled')),
           'checks': [], 'errors': [], 'resources': [], 'bidderRequests': [],
           'wire': [], 'blocked': [], 'failedRequests': [], 'gptPin': gpt_pin,
           'actions': [], 'checkpoints': {},
           'fixturePage': {'originalHtmlSha256': sha256(original['implementation.html']),
                           'servedHtmlSha256': sha256(html.encode()),
                           'changes': ['select-original-readable-or-minified-program',
                                       'synthetic-container-geometry']},
           'transport': 'route.fulfill/abort; one actual native SSP POST held; no HTTP/CORS claim'}
    context = browser.new_context(viewport={'width': 1280, 'height': 900}, service_workers='block')
    page = context.new_page()
    held = {}
    wall_start = time.monotonic_ns()
    row['transportProfile'] = 'hold-first-natural-refresh-v1'
    row['transportTimeline'] = []

    def check(value, message):
        row['checks'].append({'passed': bool(value), 'message': message})
        if not value:
            raise AssertionError(message)

    def resource(kind, url, data):
        row['resources'].append({'kind': kind, 'url': url, 'sha256': sha256(data), 'byteSize': len(data)})

    def route(intercepted):
        request, url = intercepted.request, intercepted.request.url
        parsed = urlsplit(url)
        if url == PAGE:
            intercepted.fulfill(content_type='text/html', body=html)
        elif url == ORIGIN + '/original/' + program:
            resource('wrapper', url, original[program])
            intercepted.fulfill(content_type='application/javascript', body=original[program])
        elif url == ORIGIN + '/original/prebid.js':
            resource('sdk', url, original['prebid.js'])
            intercepted.fulfill(content_type='application/javascript', body=original['prebid.js'])
        elif url in gpt:
            resource('gpt', url, gpt[url])
            intercepted.fulfill(content_type='application/javascript', body=gpt[url])
        elif url.startswith(ORIGIN + '/original/') and parsed.path.rsplit('/', 1)[-1] in original:
            member = parsed.path.rsplit('/', 1)[-1]
            resource('package-asset', url, original[member])
            intercepted.fulfill(content_type='text/css' if member.endswith('.css') else 'application/json', body=original[member])
        elif url.startswith('https://rtb.openx.net/openrtbb/prebidjs') or url.startswith('https://hbopenbid.pubmatic.com/translator'):
            headers = {'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true',
                       'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST'}
            if request.method == 'OPTIONS':
                intercepted.fulfill(status=204, headers=headers)
                return
            body = ortb_request(request)
            bidder = 'openx' if 'openx.net' in url else 'pubmatic'
            entry = {'bidder': bidder, 'requestId': body.get('id'),
                     'impressionIds': [value['id'] for value in body['imp']],
                     'held': bidder == 'pubmatic' and not held and any(
                       previous['bidder']=='pubmatic' for previous in row['bidderRequests'])}
            row['bidderRequests'].append(entry)
            response = json.dumps(ortb_banner_response(body, bidder=bidder,
                price=9.0 if entry['held'] else 1.5,empty=bidder=='pubmatic' and not entry['held']))
            entry['syntheticEmpty']=bidder=='pubmatic' and not entry['held']
            entry['responseSha256']=sha256(response.encode())
            entry['responseByteSize']=len(response.encode())
            if entry['held']:
                # Keep the actual Playwright route privately; receipts contain
                # only bounded actual IDs, never request/user/TC payloads.
                row['transportTimeline'].append({'kind':'held-natural-refresh-post',
                    'wallMs':(time.monotonic_ns()-wall_start)/1e6,'at':page.evaluate('Date.now()')})
                held.update(route=intercepted, request=request, response=response,
                            headers=headers, entry=entry)
                row['heldTransport'] = {'bidder': bidder, 'requestId': entry['requestId'],
                    'impressionIds': entry['impressionIds'], 'syntheticResponsePrice': 9.0,
                    'syntheticResponseCurrency': 'EUR', 'responseSha256': sha256(response.encode()),
                    'responseByteSize': len(response.encode()), 'releaseAttempted': False}
                return
            intercepted.fulfill(content_type='application/json', headers=headers, body=response)
        elif '/gampad/ads' in parsed.path:
            wire = decode_gam_request(request)
            row['wire'].append(wire)
            captured = page.evaluate('''() => Object.fromEntries(googletag.pubads().getSlots().map(s=>
              [s.getSlotElementId(),{path:s.getAdUnitPath(),sizes:s.getSizes().filter(z=>
                typeof z.getWidth==='function').map(z=>[z.getWidth(),z.getHeight()])}]))''')
            bids = {value.get('adId'): value for value in page.evaluate('__qa341.read()')['seenNativeBids']}
            responses = []
            for native_id, entry in bind_gam_wire(wire, captured):
                ad_id = entry['targeting'].get('hb_adid', [None])[0]
                bid = bids.get(ad_id)
                size = ([bid['width'], bid['height']] if bid else next(iter(captured[native_id]['sizes']), [300, 250]))
                responses.append(filled_gam_response([native_id], paths={native_id: captured[native_id]['path']},
                    ad_ids={native_id: ad_id}, sizes={native_id: size}))
            intercepted.fulfill(status=200, content_type='text/plain; charset=utf-8',
                headers={'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true'},
                body=''.join(responses))
        elif url.startswith('https://cdn.jsdelivr.net/gh/prebid/currency-file') or url == artifact['config'].get('options', {}).get('currencyConversion', {}).get('url'):
            intercepted.fulfill(content_type='application/json', headers={'access-control-allow-origin': '*'},
                body=json.dumps({'dataAsOf': '2026-12-21', 'conversions': {
                    'EUR': {'EUR': 1, 'USD': 1.2}, 'USD': {'USD': 1, 'EUR': 1 / 1.2}}}))
        else:
            row['blocked'].append({'host': parsed.hostname, 'path': parsed.path})
            intercepted.abort()

    def failure(request):
        parsed = urlsplit(request.url)
        if held and request == held['request']:
            row['transportTimeline'].append({'kind':'held-native-request-failed',
                'wallMs':(time.monotonic_ns()-wall_start)/1e6,'at':page.evaluate('Date.now()'),'error':request.failure})
        row['failedRequests'].append({'host': parsed.hostname, 'path': parsed.path,
            'error': request.failure, 'heldRequest': bool(held and request == held['request'])})

    context.route('**/*', route)
    if hasattr(context, 'route_web_socket'):
        context.route_web_socket('**/*', lambda connection: connection.close())
    context.add_init_script(CONSENT)
    context.add_init_script(OBSERVER)
    page.on('pageerror', lambda error: row['errors'].append(str(error)))
    page.on('requestfailed', failure)
    now = datetime(2026, 12, 21, 12, tzinfo=timezone.utc)
    page.clock.install(time=now)
    page.clock.pause_at(now + timedelta(seconds=1))
    primary = artifact['roles']['primaryLogicalId']
    peer = artifact['roles']['peerLogicalId']
    try:
        for logical in (primary, peer):
            core = artifact['config']['core']
            rules = core.get('adUnitRules', {})
            refresh = rules.get(logical, rules.get('__DEFAULT__', {})).get('refresh', core.get('globalRefresh', {}))
            check(refresh.get('enabled') is True and refresh.get('minSeconds') == 30,
                  'Original primary/peer retain saved natural30-second refresh policy')
        page.goto(PAGE, wait_until='domcontentloaded')
        until(page, lambda: bool(held) and page.evaluate('''() => {
          const s=__qa341.read();return s.nativeSlots.length===2&&s.nativeSlots.every(slot=>
            s.gptEvents.some(e=>e.type==='slotRenderEnded'&&e.slot.nativeId===slot.nativeId&&!e.empty));
        }'''), 'Initial normal delivery and held first natural refresh did not materialize',limit=45000)
        initial = checkpoint(page, row)
        row['checkpoints']['initialHeld'] = initial
        state = initial['state']
        check(handoffs(state, artifact)[primary] == handoffs(state, artifact)[peer] == 1,
              'Both real owned slots completed one initial GAM handoff while old SSP transport remained held')
        check(state['instrumentation']['nativeRequestPointerUnchanged'] is True and
              state['instrumentation']['requestHook'] == 'actual-native-before',
              'Actual native auction observer preserves the SDK method pointer')
        old_ids = set(held['entry']['impressionIds'])
        captured = [value for value in operations(state)['requests'] if value['requestId'] in old_ids]
        check(len(captured) == len(old_ids) and {value['logicalId'] for value in captured} == {primary, peer},
              'Held real ORTB impression IDs bind exactly to original wrapper request diagnostics')
        row['capturedOldRequests'] = copy.deepcopy(captured)
        old_auction = {value['auctionId'] for value in captured}
        old_epoch = {value['consentEpoch'] for value in captured}
        check(len(old_auction) == len(old_epoch) == 1 and not any(value['ambiguous'] for value in captured),
              'Old native bidder requests have one immutable unambiguous auction and consent epoch')
        native_requests = [value for value in state['bidRequests'] if value['bidder'] == 'pubmatic'
                           and value['auctionId'] in old_auction and
                           {bid['bidId'] for bid in value['bids']} == old_ids]
        check(len(native_requests) == 1 and any(value['auctionId'] in old_auction for value in state['auctions']),
              'Captured old requests match actual native bidRequested and auctionInit events')
        check(not any(value.get('requestId') in old_ids for value in state['responses']),
              'The held native SSP response has not been fabricated or delivered early')
        old_owned = {logical: owned(state, logical) for logical in (primary, peer)}
        for value in captured:
            binding = old_owned[value['logicalId']]
            check(value['nativeId'] == binding['nativeId'] and value['generation'] == binding['generation'],
                  'Old request binds the actual current N and publisher generation')
        def consent(value):
            action = page.evaluate('''value=>{
              const before={fixture:__qa341Consent(),runtime:__AD_READINESS.snapshot().consent};
              __qa341.phase=value?'new-consent-natural-refresh':'consent-pending';
              __qa341SetConsent(value);
              return {kind:'synthetic-tcf-callback',ready:value,at:Date.now(),before,
                after:{fixture:__qa341Consent(),runtime:__AD_READINESS.snapshot().consent}};
            }''', value)
            row['actions'].append(action)
        consent(False)
        pending = checkpoint(page, row)
        row['checkpoints']['consentPending'] = pending
        check(pending['state']['runtime']['readiness']['consent']['ready'] is False,
              'Real TCF callback revokes wrapper readiness before restoring consent')
        advance(page, 50)
        consent(True)
        until(page, lambda: page.evaluate('__AD_READINESS.snapshot().consent.ready===true'),
              'Wrapper did not recover from real TCF consent callback')
        def newer_delivery():
            check(not held['request'].failure,'Old held native transport aborted before new-epoch delivery')
            observed=page.evaluate('__qa341.read()')
            epoch=observed['runtime']['readiness']['consent']['epoch']
            requests=[value for value in operations(observed)['requests']
                      if value['consentEpoch']==epoch and value['auctionId'] not in old_auction]
            return ({value['logicalId'] for value in requests}=={primary,peer} and
                    all(handoffs(observed,artifact)[logical]>handoffs(state,artifact)[logical]
                        for logical in (primary,peer)) and
                    all(any(slot['nativeId']==old_owned[logical]['nativeId'] and
                        set(slot['targeting'].get('hb_adid',[])) &
                        {bid['adId'] for bid in observed['seenNativeBids'] if bid.get('status')=='rendered'} &
                        {event['adId'] for event in observed['renders']}
                        for call in observed['gamCalls'][len(state['gamCalls']):] for slot in call['slots'])
                        for logical in (primary,peer)))
        until(page,newer_delivery,'New epoch did not naturally deliver before old native transport deadline',limit=2500)
        refreshed = checkpoint(page, row)
        row['checkpoints']['newEpochBeforeOldResponse'] = refreshed
        current = refreshed['state']
        check(all(owned(current, logical) == old_owned[logical] for logical in (primary, peer)),
              'CMP epoch change and new auction preserve the SAME current N, D, L and generation')
        current_epoch = current['runtime']['readiness']['consent']['epoch']
        check(current_epoch not in old_epoch and current['runtime']['readiness']['consent']['ready'],
              'Recovered CMP authority advances to a distinct current consent epoch')
        new_requests = [value for value in operations(current)['requests']
                        if value['consentEpoch'] == current_epoch and value['auctionId'] not in old_auction]
        check({value['logicalId'] for value in new_requests} == {primary, peer} and
              all(value['nativeId'] == old_owned[value['logicalId']]['nativeId'] and
                  value['generation'] == old_owned[value['logicalId']]['generation'] for value in new_requests),
              'A distinct genuine automatic auction requests both same-N slots under the new consent epoch')
        row['capturedNewRequests'] = copy.deepcopy(new_requests)
        new_auctions = {value['auctionId'] for value in new_requests}
        check(new_auctions and all(any(a['auctionId'] == auction for a in current['auctions']) for auction in new_auctions),
              'New captured request context corresponds to real native auctionInit events')
        check(all(handoffs(current, artifact)[logical] > handoffs(state, artifact)[logical] for logical in (primary, peer)) and
              all(cycles(current)[logical] > cycles(state)[logical] for logical in (primary, peer)),
              'Both same-N primary and healthy peer complete new real GAM handoffs and committed accounting')
        check(any(value['bidder'] == 'openx' and value['auctionId'] in new_auctions for value in current['seenNativeBids']),
              'New epoch includes a genuine positive native OpenX response')
        new_rendered = {value['adId'] for value in current['seenNativeBids']
                        if value['auctionId'] in new_auctions and value.get('status') == 'rendered'}
        native_render_events = {value['adId'] for value in current['renders']}
        new_calls = current['gamCalls'][len(state['gamCalls']):]
        check(all(any(slot['nativeId'] == old_owned[logical]['nativeId'] and
                      set(slot['targeting'].get('hb_adid', [])) & new_rendered & native_render_events
                      for call in new_calls for slot in call['slots']) for logical in (primary, peer)),
              'Primary and healthy peer both GAM-target and actually render a new-auction native adId before old delivery')
        check(not held['request'].failure,'Actual old natural-refresh native transport aborted before newer delivery')
        row['transportTimeline'].append({'kind':'release-after-new-delivery',
            'wallMs':(time.monotonic_ns()-wall_start)/1e6,'at':page.evaluate('Date.now()')})
        row['heldTransport']['releaseAttempted'] = True
        row['heldTransport']['releaseAt'] = page.evaluate('Date.now()')
        row['heldTransport']['failureBeforeRelease'] = held['request'].failure
        try:
            held['route'].fulfill(content_type='application/json', headers=held['headers'], body=held['response'])
            row['heldTransport']['releaseReturned'] = True
        except Exception as error:
            row['heldTransport']['releaseReturned'] = False
            row['heldTransport']['releaseError'] = str(error)
            # An actual browser request abort is a bounded native outcome; any
            # unrelated transport failure remains a failing harness execution.
            check(bool(held['request'].failure), 'Held route release failed without an actual browser request failure')
        advance(page, 1500)
        final = checkpoint(page, row)
        row['checkpoints']['afterOldResponse'] = final
        row['state'] = final['state']
        row['heldTransport']['failureAfterRelease'] = held['request'].failure
        final_state = final['state']
        final_requests = {value['requestId']: value for value in operations(final_state)['requests']}
        check(all(final_requests.get(value['requestId']) == value for value in captured),
              'Old request diagnostics retain original auction, epoch, N and generation after new same-N requests and late release')
        check(all(owned(final_state, logical) == old_owned[logical] for logical in (primary, peer)),
              'Late original SSP delivery does not retire or relabel the same current publisher binding')
        old_bids = [value for value in final_state['seenNativeBids'] if value.get('requestId') in old_ids]
        check(bool(old_bids),'Required actual late old native bidResponse did not materialize')
        old_response_contexts = [value for value in operations(final_state)['responses'] if value['requestId'] in old_ids]
        current_old_bids = [value for value in final_state['nativeBids'] if value.get('requestId') in old_ids]
        row['nativeLateOutcome'] = {'oldNativeBids': copy.deepcopy(old_bids),
            'oldResponseContexts': copy.deepcopy(old_response_contexts),
            'oldBidsInCurrentNativeResponseView': copy.deepcopy(current_old_bids),
            'path': 'wrapper-rejected-old-epoch' if old_response_contexts else
                    'native-xhr-aborted-before-release' if row['heldTransport']['failureBeforeRelease'] else
                    'native-late-bid-excluded-from-current-response-view' if old_bids and not current_old_bids else
                    'native-late-bid-without-wrapper-context' if old_bids else
                    'native-no-late-bidResponse',
            'requestContextsAloneUsed': not bool(old_response_contexts)}
        by_old_id = {value['requestId']: value for value in captured}
        check(all(value['auctionId'] == by_old_id[value['requestId']]['auctionId'] and
                  value['nativeId'] == by_old_id[value['requestId']]['nativeId'] and
                  value['cpm'] == 9 and value['currency'] == 'EUR' and value['width'] == 300 and
                  value['height'] == 250 and value['ttl'] > 0 for value in old_bids),
              'Any actual late native bid retains its original auction/request/N and valid higher-value demand')
        check(all(value['auctionId'] in old_auction and value['consentEpoch'] in old_epoch and
                  value['current'] is False and value['reason'] == 'consent' for value in old_response_contexts),
              'Any wrapper-consumed late native response keeps its old immutable context and is refused for consent')
        old_adids = {value['adId'] for value in old_bids}
        selected = {value for call in final_state['gamCalls'] for slot in call['slots']
                    for value in slot['targeting'].get('hb_adid', [])}
        wired = {value for wire in final['wire'] for entry in wire['entries']
                 for value in entry['targeting'].get('hb_adid', [])}
        check(not old_adids & (selected | wired) and not any(value.get('status') == 'rendered' for value in old_bids),
              'No old-response adId is targeted on an actual native GAM handoff/wire or marked rendered')
        check(len(final_state['gamCalls']) == len(current['gamCalls']) and final['wire'] == refreshed['wire'] and
              cycles(final_state) == cycles(current) and operations(final_state)['counters'] == operations(current)['counters'],
              'Late old response creates no GAM request, committed cycle, refresh accounting or peer side effect')
        # One more configured automatic refresh proves a genuine late native
        # bid cannot become stale demand at the next selection opportunity.
        advance(page, 37000)
        following = checkpoint(page, row)
        row['checkpoints']['followingNaturalRefresh'] = following
        following_state = following['state']
        row['state'] = following_state
        check(all(owned(following_state, logical) == old_owned[logical] for logical in (primary, peer)) and
              all(handoffs(following_state, artifact)[logical] > handoffs(final_state, artifact)[logical] and
                  cycles(following_state)[logical] > cycles(final_state)[logical] for logical in (primary, peer)),
              'Both same-N primary and healthy peer positively refresh again after delayed old delivery')
        following_requests = {value['requestId']: value for value in operations(following_state)['requests']}
        check(all(following_requests.get(value['requestId']) == value for value in captured),
              'Another natural selection opportunity still never reassigns the old request context')
        following_old = [value for value in following_state['seenNativeBids'] if value.get('requestId') in old_ids]
        check(following_old == old_bids,
              'A late native bid retains its real object, status and fields; the driver/wrapper never resets it')
        following_old_contexts = [value for value in operations(following_state)['responses'] if value['requestId'] in old_ids]
        check(all(value['auctionId'] in old_auction and value['consentEpoch'] in old_epoch and
                  value['current'] is False and value['reason'] == 'consent' for value in following_old_contexts),
              'Any later wrapper inspection of an old bid still observes its original disallowed consent epoch')
        following_selected = {value for call in following_state['gamCalls'] for slot in call['slots']
                              for value in slot['targeting'].get('hb_adid', [])}
        following_wired = {value for wire in following['wire'] for entry in wire['entries']
                           for value in entry['targeting'].get('hb_adid', [])}
        check(not old_adids & (following_selected | following_wired),
              'No higher-value old-auction adId is reused at the following actual GAM handoff or serialized wire')
        following_native_rendered = {value['adId'] for value in following_state['seenNativeBids']
                                     if value['auctionId'] not in old_auction and value.get('status') == 'rendered'}
        following_calls = following_state['gamCalls'][len(final_state['gamCalls']):]
        check(all(any(slot['nativeId'] == old_owned[logical]['nativeId'] and
                      set(slot['targeting'].get('hb_adid', [])) & following_native_rendered
                      for call in following_calls for slot in call['slots']) for logical in (primary, peer)),
              'Following primary and healthy-peer delivery renders current native demand rather than GAM fallback')
        row['nativeLateOutcome']['followingOldResponseContexts'] = copy.deepcopy(following_old_contexts)
        if row['savedCacheEnabled']:
            assert_active_cache(row['checkpoints'], (primary, peer), artifact['config']['bidCache']['maxAgeSeconds'], check)
        check(not row['errors'] and not following_state['errors'], 'No uncaught browser error')
        check(following_state['instrumentation']['nativeRequestPointerUnchanged'] is True,
              'Native SDK request method remained unchanged through the full epoch scenario')
        check(all(sha256(read_file(files / name)) == proof['sha256'] for name, proof in artifact['files'].items()),
              'Every original package member remains byte-for-byte unchanged')
        check(len([value for value in row['resources'] if value['kind'] == 'wrapper']) == 1 and
              len([value for value in row['resources'] if value['kind'] == 'sdk']) == 1,
              'Only one unchanged original wrapper and one unchanged actual native SDK executed')
        row['originalPackageUnchanged'] = True
        row['passed'] = True
    except Exception as error:
        row['error'] = str(error)
        try:
            row['failureState'] = page.evaluate('__qa341.read()')
        except Exception as capture:
            row['captureError'] = str(capture)
    finally:
        context.close()
    return row
