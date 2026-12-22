"""New precommitted original-wrapper hardcross and physical-retirement control.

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

from html.parser import HTMLParser
from identity_scenarios import checkpoint, operations, owned, handoffs, cycles

CASES = frozenset(('identity-cross-namespace', 'identity-retirement'))

def run_retirement_case(browser, root, artifact, program, engine):
    """Execute unchanged on-refresh originals with one held real PubMatic POST.

    This route-fulfilled, physically offline case does not test HTTP/CORS/SRI.
    QA owns the independent evidence validator and release-wide harness seal.
    """
    assert artifact['key'] == 'on-identity' and artifact['mode']['effectivePrebid'] is True
    assert program in ('ads.js', 'ads.min.js')
    files = Path(artifact['filesDir'])
    original = {name: read_file(files / name, expected=proof['sha256'])
                for name, proof in artifact['files'].items()}
    assert original['prebid.js'] == artifact['sdk'].data
    html = fixture_page(original['implementation.html'], program, artifact['logicalBindings'])
    gpt, gpt_pin = load_gpt(root)
    row = {'schemaVersion': 1, 'kind': 'runtime341-native-case',
           'scope': 'partial-first-refresh-real-native-generation-retirement',
           'runtime341Qualified': False, 'fullAcceptance': False,
           'runId': str(uuid.uuid4()), 'engine': engine, 'program': program, 'case': 'identity-retirement',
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
        row['namespaceProof'] = namespace(state, artifact)
        class OriginalMarkup(HTMLParser):
            def __init__(self):super().__init__(convert_charrefs=True);self.matches=[]
            def handle_starttag(self, tag, attrs):
                values=dict(attrs)
                if values.get('id')==artifact['logicalBindings'][primary]['domId']:
                    self.matches.append({'tag':tag,'attributes':values})
        parser=OriginalMarkup();parser.feed(original['implementation.html'].decode())
        check(len(parser.matches)==1,'One exact original authored primary element is required')
        markup=parser.matches[0];owner=old_owned[primary]
        row['replacementAction']=page.evaluate(r'''input=>{
          const outer=document.getElementById(input.domId),host=document.getElementById(input.nativeId);
          const slots=googletag.pubads().getSlots(),slot=slots.find(s=>s.getSlotElementId()===input.nativeId);
          if(!outer||!host||!outer.contains(host)||!slot)throw Error('Actual old owned DOM/GPT slot missing');
          const getter=slot.getSlotElementId,replacement=document.createElement(input.markup.tag);
          for(const[key,value]of Object.entries(input.markup.attributes))replacement.setAttribute(key,value??'');
          const before={oldOuterConnected:outer.isConnected,oldHostConnected:host.isConnected,
            oldSlotRegistered:slots.includes(slot),nativeGetter:getter.call(slot)};
          window.__qa341Retirement={outer,host,slot,getter,replacement};
          outer.replaceWith(replacement);
          return {kind:'replace-authored-container-with-fresh-original-markup',logicalId:input.logicalId,
            domId:input.domId,oldNativeId:input.nativeId,oldGeneration:input.generation,
            originalMarkup:input.markup,before,after:{oldHostConnected:host.isConnected}};
        }''',{'domId':owner['domId'],'nativeId':owner['nativeId'],'generation':owner['generation'],
              'logicalId':primary,'markup':markup})
        # The original MutationObserver alone retires/redefines this slot.
        # A saved ordinary refresh also positively serves the unchanged peer.
        def newer_delivery():
            check(not held['request'].failure,'Old held native transport aborted before replacement delivery')
            observed=page.evaluate('__qa341.read()')
            try:current_owner=owned(observed,primary)
            except AssertionError:return False
            return (current_owner['nativeId']!=owner['nativeId'] and
                    all(handoffs(observed,artifact)[logical]>handoffs(state,artifact)[logical]
                        for logical in (primary,peer)))
        until(page,newer_delivery,'Replacement/healthy peer did not naturally deliver before old transport deadline',limit=2500)
        current_point=checkpoint(page,row);current=current_point['state']
        row['checkpoints']['replacementBeforeOldResponse']=current_point
        row['replacementNamespaceProof']=namespace(current,artifact)
        replacement={logical:owned(current,logical) for logical in (primary,peer)}
        check(replacement[primary]['nativeId']!=owner['nativeId'] and
              replacement[primary]['generation']>owner['generation'] and replacement[peer]==old_owned[peer],
              'Real DOM replacement creates a fresh native generation with unchanged peer ownership')
        row['retirementProof']=page.evaluate(r'''input=>{
          const s=__qa341Retirement,current=__AD_PUBLISHER_INTEGRATION.snapshot().slots.find(s=>s.logicalId===input.logicalId&&s.current);
          return {oldOuterConnected:s.outer.isConnected,oldHostConnected:s.host.isConnected,
            oldSlotRegistered:googletag.pubads().getSlots().includes(s.slot),
            oldGetterPointerUnchanged:s.slot.getSlotElementId===s.getter&&s.getter.call(s.slot)===input.oldNativeId,
            currentDIsReplacement:document.getElementById(input.domId)===s.replacement,
            replacementConnected:s.replacement.isConnected,currentLogicalNative:current?.nativeId??null};
        }''',{'logicalId':primary,'oldNativeId':owner['nativeId'],'domId':owner['domId']})
        check(all(row['retirementProof'][key] is False for key in ('oldOuterConnected','oldHostConnected','oldSlotRegistered')),
              'Old authored DOM, child host and physical native GPT slot are retired')
        check(all(handoffs(current,artifact)[logical]>handoffs(state,artifact)[logical] for logical in (primary,peer)),
              'Both replacement and healthy peer positively commit new native GAM delivery')
        check(not held['request'].failure,'Actual old natural-refresh native transport aborted before newer delivery')
        row['transportTimeline'].append({'kind':'release-after-new-delivery',
            'wallMs':(time.monotonic_ns()-wall_start)/1e6,'at':page.evaluate('Date.now()')})
        row['heldTransport']['releaseAttempted']=True
        row['heldTransport']['releaseAt']=page.evaluate('Date.now()')
        row['heldTransport']['failureBeforeRelease']=held['request'].failure
        try:
            held['route'].fulfill(content_type='application/json',headers=held['headers'],body=held['response'])
            row['heldTransport']['releaseReturned']=True
        except Exception as error:
            row['heldTransport']['releaseReturned']=False;row['heldTransport']['releaseError']=str(error)
            check(bool(held['request'].failure),'Held transport failed without an actual native request abort')
        advance(page,1500)
        final_point=checkpoint(page,row);final=final_point['state']
        row['checkpoints']['afterOldResponse']=final_point;row['state']=final
        row['heldTransport']['failureAfterRelease']=held['request'].failure
        retired_ids={v['requestId'] for v in captured if v['logicalId']==primary}
        old_bids=[v for v in final['seenNativeBids'] if v.get('requestId') in retired_ids]
        check(bool(old_bids),'Required actual late retired native bidResponse did not materialize')
        contexts=[v for v in operations(final)['responses'] if v['requestId'] in retired_ids]
        row['nativeLateOutcome']={'oldPrimaryNativeBids':copy.deepcopy(old_bids),'oldResponseContexts':copy.deepcopy(contexts),
          'requestContextsAloneUsed':not bool(contexts),'path':'wrapper-rejected-retired-context' if contexts else
          'native-xhr-aborted-before-release' if row['heldTransport']['failureBeforeRelease'] else
          'native-late-old-code-without-wrapper-context' if old_bids else 'native-no-late-bidResponse'}
        check(final['gamCalls']==current['gamCalls'] and final_point['wire']==current_point['wire'] and
              operations(final)['counters']==operations(current)['counters'] and cycles(final)==cycles(current),
              'Late retired transport creates no native GAM request, committed cycle or peer accounting change')
        advance(page,37000)
        following=checkpoint(page,row);following_state=following['state']
        row['checkpoints']['followingNaturalRefresh']=following;row['state']=following_state
        check(all(owned(following_state,logical)==replacement[logical] and
                  handoffs(following_state,artifact)[logical]>handoffs(final,artifact)[logical]
                  for logical in (primary,peer)),
              'Replacement and healthy peer naturally refresh after actual old delivery')
        check([v for v in following_state['seenNativeBids'] if v.get('requestId') in retired_ids]==old_bids,
              'Following selection preserves original native late bid objects and status')
        old_adids={v['adId'] for v in old_bids}
        selected={v for call in following_state['gamCalls'] for slot in call['slots']
                  for key,values in slot['targeting'].items() if key=='hb_adid' or key.startswith('hb_adid_') for v in values}
        wired={v for wire in following['wire'] for entry in wire['entries']
               for key,values in entry['targeting'].items() if key=='hb_adid' or key.startswith('hb_adid_') for v in values}
        check(not old_adids & (selected|wired),'No old retired adId is selected or wired at the next natural opportunity')
        check(not row['errors'] and not following_state['errors'],'No native or uncaught browser error')
        check(all(sha256(read_file(files/name))==proof['sha256'] for name,proof in artifact['files'].items()),
              'Every original package member remains unchanged')
        row['originalPackageUnchanged']=True;row['passed']=True
    except Exception as error:
        row['error']=str(error)
        try:row['failureState']=page.evaluate('__qa341.read()')
        except Exception as capture:row['captureError']=str(capture)
    finally:context.close()
    return row


def namespace(state,artifact):
    return {'bindings':copy.deepcopy(artifact['logicalBindings']),
            'publisherSlots':copy.deepcopy(state['runtime']['publisher']['slots']),
            'nativeGetters':copy.deepcopy(state['nativeSlots']),
            'positions':copy.deepcopy(state['positions'])}


class Hardcross:
    def run(self,page,row,artifact,check):
        bindings=artifact['logicalBindings'];keys=set(bindings)
        check({v['domId'] for v in bindings.values()}==keys and all(k!=v['domId'] for k,v in bindings.items()),
              'Original saved logical and DOM key sets really collide in opposite directions')
        until(page,lambda:page.evaluate(r'''() => {
          const s=__qa341.read();return s.nativeSlots.length===2&&s.nativeSlots.every(slot=>
            s.gptEvents.some(e=>e.type==='slotRenderEnded'&&e.slot.nativeId===slot.nativeId&&!e.empty));
        }'''),'Both hardcross positions did not complete actual native renders')
        row['namespaceProof']=namespace(page.evaluate('__qa341.read()'),artifact)
    def validate(self,row,artifact,engine):
        return {'scope':'native-observations-only','independentIdentityQualificationRequired':True}


def run_identity_binding_case(browser,root,artifact,program,name,engine):
    assert name in CASES and artifact['mode']['effectivePrebid'] is True
    if name=='identity-retirement':return run_retirement_case(browser,root,artifact,program,engine)
    assert artifact['key']=='on-identity-crossed'
    from artifact_browser import run_artifact_case
    row=run_artifact_case(browser,root,artifact,program,name,engine,scenario=Hardcross())
    row.update(runtime341Qualified=False,fullAcceptance=False,scope='partial-real-logical-DOM-key-set-collision')
    return row
