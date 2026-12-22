"""Independent raw-evidence gate for the bounded HTML341 identity cohorts.

No scenario predicates or application code are imported. Generated execution
entries were captured before execution and reviewed afterwards, not Git-sealed
before execution. This gate never upgrades that provenance or release scope.
"""
from collections import Counter
import argparse
import copy
import hashlib
import importlib
import json
from pathlib import Path
import re
import subprocess
import sys

HELPER_HEAD = 'c3f6b9b2b1ea04607b9405add129e752a2370697'
MODULES = {
    'epoch': ('4e5a1727ec773bcd0d0a3dcb725ae7f4e9cb4e0f', 'tests/runtime341/identity_scenarios.py',
              '0d39257619b1036a595fcb4f11058558ca93660623909c4d572c24630c8a56bc',
              'identity-4b7-driver.py', 'ace3931f0812c8aece41aaa605c977c3095c5b567fca7cf09faa794f5929a8c0'),
    'binding': ('4810e3573f831ba61e9fa8444c12786fd6c6f7c9', 'tests/runtime341/identity_binding_scenarios.py',
                '9a7995ab655b81779d8a7eb1a9ffeb5ed4d96b636aeeb5e037709bb94d0104d9',
                'identity-binding-4b7-driver.py', '1dc39fcfb505b1915601e527a0801159b72f23dd161d2090cb85d55540d909de')}
ENGINES = {'chromium', 'firefox', 'webkit'}
PROGRAMS = {'ads.js', 'ads.min.js'}


def need(value, message):
    if not value:
        raise ValueError(message)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def raw_file(path, expected=None):
    path = Path(path).resolve()
    need(path.is_file(), 'Evidence file is unavailable: '+str(path))
    raw = path.read_bytes()
    need(expected is None or digest(raw) == expected, 'Evidence checksum differs: '+str(path))
    return raw


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args], stderr=subprocess.DEVNULL)


def read_json(path, expected=None):
    return json.loads(raw_file(path, expected))


def _common(root):
    root = Path(root).resolve()
    # Reconstruct the exact historical inventory from Git, not current globs
    # that would include newly added independent qualification helpers.
    names = git(root, 'ls-tree', '-r', '--name-only', HELPER_HEAD).decode().splitlines()
    names = [name for name in names if
             name in ('scripts/check-runtime341-native-qualification.py', 'scripts/seal-runtime341-native.py') or
             re.fullmatch(r'scripts/verify-runtime341-[^/]+\.py', name) or
             re.fullmatch(r'tests/runtime341/[^/]+\.(py|js)', name)]
    hashes = {name:digest(git(root, 'show', HELPER_HEAD+':'+name)) for name in names}
    need(len(hashes) == 22, 'Unexpected frozen native helper inventory')
    for name, sha in hashes.items():
        raw_file(root/name, sha)
    sys.path.insert(0, str(root/'tests/runtime341'))
    attestation = importlib.import_module('artifact_attestation')
    native = importlib.import_module('native_qualification')
    http = importlib.import_module('native_http')
    for module in list(sys.modules.values()):
        path = getattr(module, '__file__', None)
        if path and '/tests/runtime341/' in str(path):
            relative = 'tests/runtime341/'+Path(path).name
            if relative in hashes:
                raw_file(path, hashes[relative])
    return attestation, native, http, hashes


def _ownership(state, artifact):
    logical = artifact['logicalBindings']
    current = [row for row in state['runtime']['publisher']['slots'] if row.get('current') is True]
    need(len(current) == len(logical) and {row['logicalId'] for row in current} == set(logical),
         'Actual publisher ownership is missing or ambiguous')
    result = {}
    for row in current:
        code = row['logicalId']; binding = logical[code]
        slots = [slot for slot in state['nativeSlots'] if slot['nativeId'] == row['nativeId']]
        need(len(slots) == 1 and row['domId'] == binding['domId'] and
             type(row['generation']) is int and row['generation'] > 0 and
             row['nativeId'] not in set(logical)|{value['domId'] for value in logical.values()},
             'Current N/D/L/generation does not bind the original publisher inventory')
        slot = slots[0]
        need(slot['path'] == binding['gamPath'] and binding['domId'] in slot['ancestorIds'] and
             any(position['policyKey'] == code and position['nativeId'] == row['nativeId']
                 for position in state['positions']), 'Native getter, DOM ancestry or saved GAM path is incorrect')
        result[code] = copy.deepcopy(row)
    need(len({row['nativeId'] for row in current}) == len(logical), 'Current native IDs collide')
    return result


def _requests(state):
    values = state['runtime']['operations']['requests']
    need(len({row['requestId'] for row in values}) == len(values), 'Captured native request IDs are ambiguous')
    return {row['requestId']:row for row in values}


def _cycles(state):
    rows = state['runtime']['revenue']['positions']
    need(len({row['id'] for row in rows}) == len(rows), 'Revenue ownership is ambiguous')
    return {row['id']:(row.get('instance'), row['cycles']) for row in rows}


def _counts(state, artifact, native):
    return Counter(native._logical_slot(slot, artifact, call.get('context', {}))
                   for call in state['gamCalls'] for slot in call['slots'])


def _selected(value):
    result = set()
    if isinstance(value, dict):
        for key, item in value.items():
            if key == 'hb_adid' or key.startswith('hb_adid_'):
                result.update(str(part) for part in (item if isinstance(item, list) else [item]))
            result.update(_selected(item))
    elif isinstance(value, list):
        for item in value:
            result.update(_selected(item))
    return result


def _selection_ledger(state, wire):
    """Bind every bid selector to the real N, and compare handoff to wire."""
    from synthetic_responses import gam_wire_id, gam_wire_path
    calls, serialized = {}, {}
    slots = [slot for call in state['gamCalls'] for slot in call['slots']]
    def selectors(targeting):
        return {key:value for key,value in targeting.items() if key=='hb_adid' or key.startswith('hb_adid_')}
    for slot in slots:
        owned = {bid['adId'] for bid in state['seenNativeBids'] if bid['nativeId']==slot['nativeId']}
        need(_selected(slot['targeting']) <= owned, 'A native GAM selector belongs to another position or unknown native bid')
        calls.setdefault(slot['nativeId'], []).append(selectors(slot['targeting']))
    for request in wire:
        for entry in request['entries']:
            identities = {slot['nativeId'] for slot in slots if gam_wire_id(slot['nativeId'])==entry['wireId'] and
                          gam_wire_path(slot['path'], request['pathEncoding'])==entry['wirePath']}
            need(len(identities)==1, 'Serialized creative targeting has no exact native token/path owner')
            serialized.setdefault(next(iter(identities)), []).append(selectors(entry['targeting']))
    need(calls == serialized, 'Native GAM handoff selectors and actual serialized selectors differ by position/request')


def _checkpoint(point, artifact, native):
    state = point['state']
    need(type(point['at']) is int and not state['errors'], 'Native checkpoint has an error or no timestamp')
    instrumentation = state['instrumentation']
    need(instrumentation['requestHook'] == 'actual-native-before' and
         instrumentation['nativeRequestPointerUnchanged'] is True, 'Actual native request pointer was replaced')
    ledger = native._native_ledger(state, point['wire'], artifact)
    need(ledger['handedSlots'] > 0, 'No actual native GAM handoff was observed')
    _ownership(state, artifact)
    _requests(state)
    _selection_ledger(state, point['wire'])
    return state


def _positive_after(before, after, artifact, native, owned, *, original_auctions=None):
    counts_before, counts_after = _counts(before, artifact, native), _counts(after, artifact, native)
    cycles_before, cycles_after = _cycles(before), _cycles(after)
    calls = after['gamCalls'][len(before['gamCalls']):]
    render_events = {event['adId'] for event in after['renders']}
    for logical, owner in owned.items():
        rendered = {bid['adId'] for bid in after['seenNativeBids'] if bid['nativeId']==owner['nativeId'] and
                    bid.get('status')=='rendered' and (original_auctions is None or bid['auctionId'] not in original_auctions)}
        need(counts_after[logical] > counts_before[logical] and cycles_after[logical][1] > cycles_before[logical][1],
             'A current primary or healthy peer failed to commit a fresh native request')
        need(any(slot['nativeId'] == owner['nativeId'] and set(slot['targeting'].get('hb_adid', [])) & rendered & render_events
                 for call in calls for slot in call['slots']), 'A healthy current peer did not target and render real new native demand')


def _positive_current(state, owners):
    rendered = {event['adId'] for event in state['renders']}
    for logical, owner in owners.items():
        bids = {bid['adId'] for bid in state['seenNativeBids'] if bid['nativeId'] == owner['nativeId'] and bid.get('status') == 'rendered'}
        need(any(slot['nativeId'] == owner['nativeId'] and set(slot['targeting'].get('hb_adid', [])) & bids & rendered
                 for call in state['gamCalls'] for slot in call['slots']), 'Current namespace did not target/render genuine native demand: '+logical)


def _held(row, initial, artifact):
    held = row['heldTransport']
    need(held['bidder'] == 'pubmatic' and held['syntheticResponsePrice'] == 9 and
         held['syntheticResponseCurrency'] == 'EUR' and held['releaseAttempted'] is True and
         held['releaseReturned'] is True and held['responseByteSize'] > 0 and
         re.fullmatch(r'[0-9a-f]{64}', held['responseSha256']), 'Held native SSP transport is incomplete')
    ids = set(held['impressionIds'])
    requests = _requests(initial)
    need(len(ids) == 2 and ids <= requests.keys(), 'Held transport does not bind two actual native requests')
    captured = {key:copy.deepcopy(requests[key]) for key in ids}
    need(set(value['logicalId'] for value in captured.values()) == set(artifact['logicalBindings']) and
         not any(value['ambiguous'] for value in captured.values()) and
         len({value['auctionId'] for value in captured.values()}) ==
         len({value['consentEpoch'] for value in captured.values()}) == 1,
         'Held native requests lack one unambiguous original auction/epoch')
    need(initial['runtime']['readiness']['consent']['ready'] is True and
         all(value['consentEpoch'] == initial['runtime']['readiness']['consent']['epoch'] for value in captured.values()),
         'Old request epoch was not the real original CMP authority')
    owners = _ownership(initial, artifact)
    for value in captured.values():
        owner = owners[value['logicalId']]
        need(value['nativeId'] == owner['nativeId'] and value['generation'] == owner['generation'],
             'Captured old request does not bind its actual native owner/generation')
    auction = next(iter(captured.values()))['auctionId']
    need(any(event['auctionId'] == auction for event in initial['auctions']) and
         any(event['bidder'] == 'pubmatic' and event['auctionId'] == auction and
             {bid['bidId'] for bid in event['bids']} == ids and
             all(bid['nativeId'] == captured[bid['bidId']]['nativeId'] for bid in event['bids']) for event in initial['bidRequests']) and
         any(request['bidder'] == 'pubmatic' and request['requestId'] == held['requestId'] and
             set(request['impressionIds']) == ids and request['held'] is True for request in row['bidderRequests']),
         'Old request diagnostics are not a genuine native auction/adapter transport')
    need(not any(bid.get('requestId') in ids for bid in initial['responses']), 'Held old response arrived before its transport release')
    need(row['capturedOldRequests'] and {value['requestId']:value for value in row['capturedOldRequests']} == captured,
         'Summarized old request contexts differ from raw native request diagnostics')
    return captured, owners


def _abort_evidence(row):
    held = row['heldTransport']
    if held['failureBeforeRelease']:
        need(isinstance(held['failureBeforeRelease'], str) and
             any(failure['heldRequest'] is True and failure['host'] == 'hbopenbid.pubmatic.com' and
                 failure['path'] == '/translator' and failure['error'] == held['failureBeforeRelease']
                 for failure in row['failedRequests']), 'Claimed native abort has no matching actual requestfailed observation')


def _immutable(state, captured):
    actual = _requests(state)
    need(all(actual.get(key) == value for key, value in captured.items()),
         'An old request context was reassigned to a current epoch, identity or generation')


def _old_bids(state, captured, *, reason):
    bids = [bid for bid in state['seenNativeBids'] if bid.get('requestId') in captured]
    for bid in bids:
        request = captured[bid['requestId']]
        need(bid['auctionId'] == request['auctionId'] and bid['nativeId'] == request['nativeId'] and
             bid['bidder'] == 'pubmatic' and bid['cpm'] == 9 and bid['currency'] == 'EUR' and
             bid['width'] == 300 and bid['height'] == 250 and bid['ttl'] == 360 and bid.get('status') != 'rendered',
             'A late native bid changed captured identity, valid high-price demand or render status')
        fields = ('object', 'adId', 'requestId', 'auctionId', 'nativeId', 'bidder', 'cpm', 'currency', 'width', 'height', 'ttl', 'responseTimestamp')
        need(any(all(event.get(key) == bid.get(key) for key in fields) for event in state['responses']),
             'Retained late native object has no corresponding genuine native bidResponse event')
    contexts = [value for value in state['runtime']['operations']['responses'] if value['requestId'] in captured]
    for value in contexts:
        request = captured[value['requestId']]
        need(value['auctionId'] == request['auctionId'] and value['nativeId'] == request['nativeId'] and
             value['consentEpoch'] == request['consentEpoch'] and value['current'] is False and value['reason'] == reason,
             'An actually consumed late response lost its original immutable refusal context')
    return bids, contexts


def _unchanged_delivery(before, after):
    a, b = before['state'], after['state']
    need(a['gamCalls'] == b['gamCalls'] and before['wire'] == after['wire'] and _cycles(a) == _cycles(b) and
         a['runtime']['operations']['counters'] == b['runtime']['operations']['counters'],
         'Late old response changed native GAM, wire, committed cycles or peer accounting')


def _quarantine(point, bids):
    ids = {bid['adId'] for bid in bids}
    state = point['state']
    need(not ids & (_selected(point['wire']) | _selected(state['gamCalls']) | _selected(state['targeting']) |
                    _selected(state['nativeSlots'])), 'A late old adId entered a native selection key or serialized GAM request')
    need(not ids & {event['adId'] for event in state['renders']}, 'A late old adId actually rendered')


def _cache(point, artifact, ready):
    cache = point['state']['runtime']['cache']
    enabled = (artifact['config'].get('bidCache') or {}).get('defaultEnabled', False)
    if enabled:
        need(cache and cache['status'] == 'active' and cache['defaultEnabled'] is True and
             cache['consentReady'] is ready and cache['maxAgeSeconds'] == artifact['config']['bidCache']['maxAgeSeconds'] and
             set(artifact['logicalBindings']) <= {row['code'] for row in cache['positions'] if row['enabled'] is True},
             'Saved cacheON was disabled, inactive or changed during the identity control')
        need(not cache['rejectionDiagnostics']['truncated'] and not cache['rejectionDiagnostics']['saturated'],
             'Cache rejection diagnostics are incomplete')
    return cache


def _epoch(row, artifact, native):
    points = row['checkpoints']
    labels = ['initialHeld', 'consentPending', 'newEpochBeforeOldResponse', 'afterOldResponse', 'followingNaturalRefresh']
    need(set(points) == set(labels), 'Old-epoch native lifecycle checkpoints are incomplete')
    states = [_checkpoint(points[label], artifact, native) for label in labels]
    initial, pending, current, final, following = states
    need([points[label]['at'] for label in labels] == sorted(points[label]['at'] for label in labels), 'Identity actions are out of order')
    captured, owners = _held(row, initial, artifact)
    _abort_evidence(row)
    old_epoch = next(iter(captured.values()))['consentEpoch']; old_auctions = {value['auctionId'] for value in captured.values()}
    need(all(_counts(initial, artifact, native)[logical] == 1 for logical in owners), 'Initial healthy peers did not each serve exactly once')
    need(pending['runtime']['readiness']['consent']['ready'] is False and
         pending['runtime']['readiness']['consent']['epoch'] > old_epoch and
         pending['gamCalls'] == initial['gamCalls'] and points['consentPending']['wire'] == points['initialHeld']['wire'],
         'Actual pending consent did not invalidate old authority without extra GAM requests')
    epoch = current['runtime']['readiness']['consent']['epoch']
    need(current['runtime']['readiness']['consent']['ready'] is True and epoch > pending['runtime']['readiness']['consent']['epoch'],
         'The restored actual consent epoch did not advance')
    actions = row['actions']
    need(len(actions) == 2 and [action['ready'] for action in actions] == [False, True] and
         all(action['kind'] == 'synthetic-tcf-callback' for action in actions) and
         actions[0]['before']['runtime'] == initial['runtime']['readiness']['consent'] and
         actions[0]['after']['runtime'] == pending['runtime']['readiness']['consent'] and
         actions[1]['before']['runtime'] == pending['runtime']['readiness']['consent'] and
         actions[1]['after']['runtime'] == current['runtime']['readiness']['consent'], 'CMP epoch transitions do not bind actual provider callback observations')
    for state in states:
        _immutable(state, captured)
        need(_ownership(state, artifact) == owners, 'Same-N old-epoch control changed publisher identity or generation')
    requests = [value for value in _requests(current).values() if value['consentEpoch'] == epoch and value['auctionId'] not in old_auctions]
    need({value['logicalId'] for value in requests} == set(owners) and requests == row['capturedNewRequests'],
         'New consent did not capture both actual same-N native requests')
    for value in requests:
        owner = owners[value['logicalId']]
        need(value['nativeId'] == owner['nativeId'] and value['generation'] == owner['generation'] and
             any(event['auctionId'] == value['auctionId'] for event in current['auctions']),
             'New actual native auction/request lacks the original same-N ownership')
    _positive_after(initial, current, artifact, native, owners, original_auctions=old_auctions)
    need(row['heldTransport']['releaseAt'] >= points['newEpochBeforeOldResponse']['at'] and
         row['heldTransport']['releaseAt'] <= points['afterOldResponse']['at'], 'Old transport was not released after new consent delivery')
    bids, contexts = _old_bids(final, captured, reason='consent')
    later_bids, later_contexts = _old_bids(following, captured, reason='consent')
    need(bids == later_bids, 'Another selection reset or changed a native old-bid object/status')
    _quarantine(points['afterOldResponse'], bids); _quarantine(points['followingNaturalRefresh'], bids)
    _unchanged_delivery(points['newEpochBeforeOldResponse'], points['afterOldResponse'])
    _positive_after(final, following, artifact, native, owners, original_auctions=old_auctions)
    need(row['state'] == following, 'Final raw state differs from the last actual checkpoint')
    outcome = row['nativeLateOutcome']; held = row['heldTransport']
    current_old = [bid for bid in final['nativeBids'] if bid.get('requestId') in captured]
    path = 'wrapper-rejected-old-epoch' if contexts else 'native-xhr-aborted-before-release' if held['failureBeforeRelease'] else \
           'native-late-bid-excluded-from-current-response-view' if bids and not current_old else \
           'native-late-bid-without-wrapper-context' if bids else 'native-no-late-bidResponse'
    need(outcome['path'] == path and outcome['oldNativeBids'] == bids and outcome['oldResponseContexts'] == contexts and
         outcome['followingOldResponseContexts'] == later_contexts and outcome['oldBidsInCurrentNativeResponseView'] == current_old and
         outcome['requestContextsAloneUsed'] is (not bool(contexts)), 'Late native outcome was misclassified')
    for label in labels:
        _cache(points[label], artifact, label != 'consentPending')
    if bids and (artifact['config'].get('bidCache') or {}).get('defaultEnabled'):
        need(not current_old and all(bid['responseTimestamp']+min(bid['ttl'], artifact['config']['bidCache']['maxAgeSeconds'])*1000 >
             points['followingNaturalRefresh']['at'] for bid in bids), 'Late cache demand expired before its meaningful next-selection control')
        before = final['runtime']['cache']; after = following['runtime']['cache']
        need(after['counters']['filterRejections'].get('untracked', 0) >= before['counters']['filterRejections'].get('untracked', 0)+len(bids),
             'Active cache did not reject the still-live untracked old bid pool on subsequent refresh')
    return {'nativeLatePath':path, 'actualLateNativeBidCount':len(bids), 'wrapperConsumedOldContexts':len(contexts),
            'sameNativeOwnership':True, 'cacheEnabled':bool((artifact['config'].get('bidCache') or {}).get('defaultEnabled'))}


def _retirement(row, artifact, native):
    points = row['checkpoints']; labels = ['initialHeld', 'replacementBeforeOldResponse', 'afterOldResponse']
    need(set(points) == set(labels), 'Retirement lifecycle checkpoints are incomplete')
    initial, current, final = [_checkpoint(points[label], artifact, native) for label in labels]
    captured, owners = _held(row, initial, artifact)
    _abort_evidence(row)
    primary, peer = artifact['roles']['primaryLogicalId'], artifact['roles']['peerLogicalId']
    replacement = _ownership(current, artifact)
    need(replacement[primary]['nativeId'] != owners[primary]['nativeId'] and
         replacement[primary]['generation'] > owners[primary]['generation'] and
         replacement[primary]['domId'] == owners[primary]['domId'] and replacement[peer] == owners[peer],
         'Real authored-container replacement did not create a distinct N/generation with an unchanged healthy peer')
    action = row['replacementAction']; before, after = action['before'], action['after']; proof = row['retirementProof']
    need(action['kind'] == 'replace-authored-container-with-fresh-original-markup' and action['logicalId'] == primary and
         action['domId'] == owners[primary]['domId'] and action['oldNativeId'] == owners[primary]['nativeId'] and
         action['oldGeneration'] == owners[primary]['generation'] and
         before['oldOuterConnected'] is True and before['oldHostConnected'] is True and before['oldSlotRegistered'] is True and
         before['nativeGetter'] == owners[primary]['nativeId'] and after['oldHostConnected'] is False,
         'Retirement action is not actual original owned-D/host removal')
    need(all(proof[key] is False for key in ('oldOuterConnected', 'oldHostConnected', 'oldSlotRegistered')) and
         all(proof[key] is True for key in ('oldGetterPointerUnchanged', 'currentDIsReplacement', 'replacementConnected')) and
         proof['currentLogicalNative'] == replacement[primary]['nativeId'] and
         current['runtime']['publisher']['retired'] > initial['runtime']['publisher']['retired'],
         'Actual old DOM/native GPT slot was not physically retired')
    need(not any(slot['nativeId'] == owners[primary]['nativeId'] for slot in current['nativeSlots']) and
         not any(slot['nativeId'] == owners[primary]['nativeId'] for slot in current['positions']),
         'Retired native slot remains in the actual current GPT/logical inventory')
    for logical, owner in replacement.items():
        need(any(request['logicalId'] == logical and request['nativeId'] == owner['nativeId'] and request['generation'] == owner['generation']
                 for request in _requests(current).values()), 'Replacement/current peer has no exact native request generation context')
    # Independently bind replacement attributes to exact original authored markup.
    from html.parser import HTMLParser
    class Markup(HTMLParser):
        matches = None
        def handle_starttag(self, tag, attrs):
            values = dict(attrs)
            if values.get('id') == owners[primary]['domId']:
                self.matches.append({'tag':tag, 'attributes':values})
    parser = Markup(convert_charrefs=True); parser.matches = []
    parser.feed(raw_file(Path(artifact['filesDir'])/'implementation.html').decode())
    need(parser.matches == [action['originalMarkup']], 'Replacement DOM was not constructed from the exact original authored markup')
    for state in (current, final):
        _immutable(state, captured)
        need(not any(slot['nativeId'] == owners[primary]['nativeId'] for call in state['gamCalls'][len(initial['gamCalls']):] for slot in call['slots']),
             'A retired old native slot received a later GAM request')
    _positive_after(initial, current, artifact, native, replacement,
                    original_auctions={request['auctionId'] for request in captured.values()})
    need(_ownership(final, artifact) == replacement, 'Late transport relabeled the replacement native generation')
    _unchanged_delivery(points['replacementBeforeOldResponse'], points['afterOldResponse'])
    retired = {key:value for key, value in captured.items() if value['logicalId'] == primary}
    bids, contexts = _old_bids(final, retired, reason='retired'); _quarantine(points['afterOldResponse'], bids)
    outcome = row['nativeLateOutcome']; held = row['heldTransport']
    path = 'wrapper-rejected-retired-context' if contexts else 'native-xhr-aborted-before-release' if held['failureBeforeRelease'] else \
           'native-late-old-code-without-wrapper-context' if bids else 'native-no-late-bidResponse'
    need(row['state'] == final and outcome['path'] == path and outcome['oldPrimaryNativeBids'] == bids and
         outcome['oldResponseContexts'] == contexts and outcome['requestContextsAloneUsed'] is (not bool(contexts)),
         'Retired late-response outcome or final snapshot was misclassified')
    return {'nativeLatePath':path, 'actualLateNativeBidCount':len(bids), 'wrapperConsumedOldContexts':len(contexts),
            'physicalOldSlotRetired':True, 'newNativeGeneration':True, 'healthyPeer':True}


def _case(row, artifact, native):
    expected_kind = 'runtime341-native-identity-case' if row['case'] == 'identity-late-old-epoch' else 'runtime341-native-case'
    need(type(row['schemaVersion']) is int and row['schemaVersion'] == 1 and row['kind'] == expected_kind and
         row['passed'] is True and not row['errors'] and not row.get('error') and
         row['engine'] in ENGINES and row['program'] in PROGRAMS and isinstance(row['runId'], str) and row['runId'] and
         row['binding'] == native.case_binding(artifact, row['program']) and row['runtime341Qualified'] is False and row['fullAcceptance'] is False,
         'Native identity row has errors, incorrect binding or an inappropriate qualification scope')
    state = row['state']; point = {'state':state, 'wire':row['wire'], 'at':max([value.get('at', 0) for value in row.get('checkpoints', {}).values()] or [0])}
    # Whole raw wire is the final checkpoint's cumulative ledger in all lanes.
    if row.get('checkpoints'):
        point['wire'] = list(row['checkpoints'].values())[-1]['wire']
    _checkpoint(point, artifact, native)
    need(state['prebidVersion'] in (artifact['nativeBootstrap']['version'], 'v'+artifact['nativeBootstrap']['version']), 'The actual registered native SDK did not initialize')
    for kind, expected in [('wrapper', artifact['programHashes'][row['program']]), ('sdk', artifact['sdkSha256'])]:
        resources = [value for value in row['resources'] if value['kind'] == kind]
        need(len(resources) == 1 and resources[0]['sha256'] == expected, 'Original wrapper/SDK bytes were changed or loaded more than once')
    need(state['calls'] and state['auctions'] and state['ends'] and row['bidderRequests'] and
         any(event.get('empty') is False for event in state['gptEvents'] if event['type'] == 'slotRenderEnded'),
         'No genuine positive native auction/GAM render baseline')
    if row['case'] == 'identity-late-old-epoch':
        return _epoch(row, artifact, native)
    if row['case'] == 'identity-retirement':
        return _retirement(row, artifact, native)
    need(row['case'] == 'identity-cross-namespace', 'Unrecognized identity native scenario')
    bindings = artifact['logicalBindings']; keys = set(bindings)
    need({value['domId'] for value in bindings.values()} == keys and all(key != value['domId'] for key, value in bindings.items()),
         'Cross-namespace evidence has only distinct strings, not actual saved key-set collisions')
    need({value['id'] for value in artifact['config']['core']['explicitUnits']} == keys,
         'Native explicit inventory is not keyed by original saved logical IDs')
    owners = _ownership(state, artifact)
    _positive_current(state, owners)
    for code, owner in owners.items():
        need(any(value['logicalId'] == code and value['nativeId'] == owner['nativeId'] and value['generation'] == owner['generation']
                 for value in _requests(state).values()), 'Hardcross native request lacks exact N→L/generation context')
    need(set(_counts(state, artifact, native)) == keys, 'Hardcross did not actually hand off both independent paths')
    return {'realLogicalDomKeySetCollision':True, 'independentNativeIds':True, 'savedGamPaths':True}


def _driver_provenance(receipt, path, hashes, http, module_path, module_commit, entry_path, expected_entry_sha256):
    need(receipt['schemaVersion'] == 1 and receipt['status'] == 'PASS' and receipt['processExitCode'] == 0 and
         receipt['runtime341Qualified'] is False and receipt['fullAcceptance'] is False,
         'A failed/unfinished or falsely qualified process cannot supply identity evidence')
    parent = receipt['parentIsolation']; network = receipt['networkIsolation']
    need(parent['before'] == parent['after'] and parent['unchanged'] is True and network['before'] == network['after'],
         'Parent or private child network topology changed')
    for sample in (parent['before'], parent['after'], network['before'], network['after']):
        for field, prefix in [('networkNamespace', 'net'), ('userNamespace', 'user')]:
            need(isinstance(sample.get(field), str) and re.fullmatch(prefix+r':\[[0-9]+\]', sample[field]),
                 'Physical namespace identity is absent or invalid')
        for field, source in [('routesSha256', 'routes'), ('ipv6RoutesSha256', 'ipv6Routes')]:
            need(sample[field] == digest(sample[source].encode()), 'Physical route evidence checksum differs')
    for sample in (network['before'], network['after']):
        http.assert_private_network(sample, parent['before'], loopback_up=False)
    module_path, entry_path = Path(module_path).resolve(), Path(entry_path).resolve()
    root = Path(git(module_path.parent, 'rev-parse', '--show-toplevel').decode().strip())
    relative = module_path.relative_to(root).as_posix()
    module_sha = digest(git(root, 'show', module_commit+':'+relative))
    entry_sha = expected_entry_sha256
    need(isinstance(entry_sha, str) and re.fullmatch(r'[0-9a-f]{64}', entry_sha), 'A reviewed captured-entry checksum is mandatory')
    raw_file(module_path, module_sha); raw_file(entry_path, entry_sha)
    need(receipt['harnessSha256'] == {'qa':hashes, 'module':module_sha, 'entry':entry_sha}, 'Executed helper/module/entry closure differs')
    snapshots = Path(path).parent/'harness-snapshot'
    raw_file(snapshots/'entry.py', entry_sha)
    raw_file(snapshots/'identity_scenarios.py', module_sha)
    for relative, sha in hashes.items():
        raw_file(snapshots/relative, sha)
    return {'moduleCommit':module_commit, 'moduleSha256':module_sha, 'entrySha256':entry_sha,
            'entryEvidenceKind':'captured-before-execution-reviewed-afterwards', 'entryPreRunGitSealPresent':False,
            'frozenHelperHead':HELPER_HEAD, 'frozenHelperFiles':len(hashes), 'parentUnchanged':True, 'privateLoopbackDown':True}


def read_driver_envelope(receipt_path, inputs, *, helpers_root, helper_head, module_path,
                         module_commit, entry_path, expected_kind, expected_entry_sha256,
                         expected_receipt_sha256=None):
    """Read a captured original native process, without qualifying its scenario.

    ``inputs`` is the full result of the frozen ``attest_fixtures`` reader.
    The caller must supply the reviewed entry checksum and module Git commit.
    This API deliberately makes no semantic assertion about cache or identity.
    """
    need(helper_head == HELPER_HEAD, 'Only the exact reviewed frozen helper generation is supported')
    attestation, native, http, hashes = _common(helpers_root)
    receipt_path = Path(receipt_path).resolve()
    receipt = read_json(receipt_path, expected_receipt_sha256)
    need(receipt['kind'] == expected_kind and receipt['source'] == native.source_identity(inputs) and
         receipt['fixturesSha256'] == inputs['fixturesSha256'], 'Native process source, fixture or observation kind differs')
    matches = [row for row in inputs['artifacts'] if row['key'] == receipt['artifact']['key']]
    need(len(matches) == 1 and receipt['artifact'] == attestation.public_artifact(matches[0]),
         'Native process does not bind the complete exact original package descriptor')
    provenance = _driver_provenance(receipt, receipt_path, hashes, http, module_path, module_commit, entry_path, expected_entry_sha256)
    return {'receipt':receipt, 'artifact':matches[0], 'provenance':provenance,
            'receiptRef':{'path':str(receipt_path), 'sha256':digest(raw_file(receipt_path))}}


def _negative_controls(raw_by_key, native):
    """Controlled evidence mutations only, never another browser execution."""
    epoch = raw_by_key[('webkit', 'ads.min.js', 'on-cache', 'identity-late-old-epoch')]
    abort = raw_by_key[('chromium', 'ads.js', 'on-refresh', 'identity-late-old-epoch')]
    cross = raw_by_key[('chromium', 'ads.js', 'on-identity-crossed', 'identity-cross-namespace')]
    retire = raw_by_key[('webkit', 'ads.js', 'on-identity', 'identity-retirement')]
    controls = []
    def reject(name, sample, mutate):
        row, artifact = copy.deepcopy(sample[0]), copy.deepcopy(sample[1])
        mutate(row, artifact)
        try:
            _case(row, artifact, native)
        except (ValueError, AssertionError, KeyError) as error:
            controls.append({'control':name, 'rejected':True, 'reason':str(error)})
            return
        raise ValueError('Independent identity checker accepted negative control: '+name)
    def set_value(path, value):
        def change(row, artifact):
            node = row
            for key in path[:-1]:node = node[key]
            node[path[-1]] = value
        return change
    reject('native-request-pointer-replaced', cross, set_value(['state','instrumentation','nativeRequestPointerUnchanged'], False))
    reject('wrong-original-wrapper-hash', cross, lambda row, _: next(value for value in row['resources'] if value['kind']=='wrapper').update(sha256='0'*64))
    reject('wrong-registered-sdk-version', cross, set_value(['state','prebidVersion'], 'v0.0.0'))
    reject('serialized-gam-path-substituted', cross, set_value(['wire',0,'entries',0,'wirePath'], '/other/network/unit'))
    reject('duplicate-native-sdk-resource', cross, lambda row, _: row['resources'].append(copy.deepcopy(next(value for value in row['resources'] if value['kind']=='sdk'))))
    reject('native-getter-relabelled-as-logical', cross, set_value(['state','nativeSlots',0,'nativeId'], 'Primary'))
    reject('saved-hardcross-key-collision-removed', cross, lambda row, artifact: artifact['logicalBindings']['Primary'].update(domId='unrelated-D'))
    reject('old-request-context-epoch-reassigned', epoch, set_value(['checkpoints','followingNaturalRefresh','state','runtime','operations','requests',0,'consentEpoch'], 999))
    reject('captured-old-context-summary-reassigned', epoch, set_value(['capturedOldRequests',0,'nativeId'], 'other-native'))
    reject('pending-consent-marked-ready', epoch, set_value(['checkpoints','consentPending','state','runtime','readiness','consent','ready'], True))
    reject('restored-epoch-not-advanced', epoch, set_value(['checkpoints','newEpochBeforeOldResponse','state','runtime','readiness','consent','epoch'], 2))
    reject('provider-callback-epoch-inconsistent', epoch, set_value(['actions',1,'after','runtime','epoch'], 99))
    reject('claimed-native-abort-without-requestfailed', abort, set_value(['failedRequests'], []))
    old_id = epoch[0]['nativeLateOutcome']['oldNativeBids'][0]['adId']
    reject('late-old-adid-under-bidder-selection-key', epoch, lambda row, _: row['checkpoints']['afterOldResponse']['wire'][0]['entries'][0]['targeting'].update(hb_adid_pubmatic=[old_id]))
    def old_bid(row, checkpoint):
        ids = {value['requestId'] for value in row['capturedOldRequests']}
        return next(value for value in row['checkpoints'][checkpoint]['state']['seenNativeBids'] if value.get('requestId') in ids)
    reject('late-native-bid-status-reset-or-rendered', epoch, lambda row, _: old_bid(row,'followingNaturalRefresh').update(status='rendered'))
    reject('late-native-demand-no-longer-valid-high-price', epoch, lambda row, _: old_bid(row,'afterOldResponse').update(cpm=0))
    def remove_late_event(row, _):
        state = row['checkpoints']['afterOldResponse']['state'];ids = {value['requestId'] for value in row['capturedOldRequests']}
        state['responses'] = [value for value in state['responses'] if value.get('requestId') not in ids]
    reject('late-object-without-real-bidResponse', epoch, remove_late_event)
    reject('active-cache-disabled', epoch, set_value(['checkpoints','followingNaturalRefresh','state','runtime','cache','status'], 'inactive'))
    reject('still-valid-old-cache-pool-not-rejected', epoch, set_value(['checkpoints','followingNaturalRefresh','state','runtime','cache','counters','filterRejections','untracked'], 0))
    reject('late-release-increments-committed-cycles', epoch, set_value(['checkpoints','afterOldResponse','state','runtime','revenue','positions',0,'cycles'], 99))
    reject('replacement-generation-reuses-old-generation', retire, set_value(['checkpoints','replacementBeforeOldResponse','state','runtime','publisher','slots',0,'generation'], 1))
    reject('physical-old-gpt-slot-still-registered', retire, lambda row, _: row['checkpoints']['replacementBeforeOldResponse']['state']['nativeSlots'].append(copy.deepcopy(row['checkpoints']['initialHeld']['state']['nativeSlots'][0])))
    reject('replacement-markup-not-original-authored-D', retire, set_value(['replacementAction','originalMarkup','attributes','id'], 'foreign-D'))
    reject('retirement-late-request-context-remapped-to-new-N', retire, set_value(['checkpoints','afterOldResponse','state','runtime','operations','requests',0,'nativeId'], 'ad-slot-341-3'))
    def swap_native_creatives(row, _):
        for label in ('newEpochBeforeOldResponse','afterOldResponse'):
            point = row['checkpoints'][label]
            for targets in ([slot['targeting'] for slot in point['state']['gamCalls'][-1]['slots']],
                            [entry['targeting'] for entry in point['wire'][-1]['entries']]):
                need(len(targets)==2, 'Swap control requires both real fresh native positions')
                saved = [{key:copy.deepcopy(value) for key,value in target.items() if key=='hb_adid' or key.startswith('hb_adid_')} for target in targets]
                for index,target in enumerate(targets):
                    for key in list(target):
                        if key=='hb_adid' or key.startswith('hb_adid_'):del target[key]
                    target.update(saved[1-index])
    reject('cross-native-creative-swap-with-consistent-wire', epoch, swap_native_creatives)
    reject('serialized-selection-differs-from-native-handoff', cross, set_value(['wire',0,'entries',0,'targeting','hb_adid'], ['foreign-adid']))
    def reuse_submitted_peer(row, artifact):
        initial = row['checkpoints']['initialHeld']; peer = artifact['roles']['peerLogicalId']
        owner = _ownership(initial['state'], artifact)[peer]['nativeId']
        prior = next(slot['targeting'] for call in initial['state']['gamCalls'] for slot in call['slots'] if slot['nativeId']==owner)
        saved = {key:copy.deepcopy(value) for key,value in prior.items() if key=='hb_adid' or key.startswith('hb_adid_')}
        for label in ('replacementBeforeOldResponse', 'afterOldResponse'):
            point = row['checkpoints'][label]
            targets = [slot['targeting'] for call in point['state']['gamCalls'][len(initial['state']['gamCalls']):]
                       for slot in call['slots'] if slot['nativeId']==owner]
            targets += [entry['targeting'] for wire in point['wire'][len(initial['wire']):] for entry in wire['entries'] if entry['wireId']==owner]
            for target in targets:
                for key in list(target):
                    if key=='hb_adid' or key.startswith('hb_adid_'):del target[key]
                target.update(copy.deepcopy(saved))
        row['state'] = copy.deepcopy(row['checkpoints']['afterOldResponse']['state'])
    reject('healthy-peer-reuses-already-submitted-initial-bid', retire, reuse_submitted_peer)
    need(len(controls) == 27, 'Identity negative-control inventory changed')
    return {'kind':'controlled-raw-evidence-calibration', 'nativeBrowserRerun':False,
            'total':len(controls), 'rejected':len(controls), 'controls':controls}


def qualify_runtime341_identity(epoch_summary_path, binding_summary_path, expected_runtime_sha256,
                                expected_source_head=None, *, helpers_root=None, fixtures_path=None,
                                crossed_fixtures_path=None, negative_controls=False):
    """Recompute bounded native identity evidence; never qualify a whole release."""
    epoch_summary_path, binding_summary_path = Path(epoch_summary_path).resolve(), Path(binding_summary_path).resolve()
    root = epoch_summary_path.parent.parent
    need(binding_summary_path.parent.parent == root, 'Identity summary source witnesses must share the reviewed execution root')
    helper = Path(helpers_root).resolve() if helpers_root else Path(__file__).resolve().parents[2]
    attestation, native, http, hashes = _common(helper)
    epoch, binding = read_json(epoch_summary_path), read_json(binding_summary_path)
    need(epoch['kind'] == 'runtime341-same-native-id-old-epoch-summary' and binding['kind'] == 'runtime341-native-identity-binding-summary',
         'Expected both distinct original native identity cohorts')
    source = epoch['source']
    need(source == binding['source'] and source['runtimeId'] == 'ad-runtime-3.41.0' and source['version'] == '3.41.0' and
         source['runtimeSha256'] == expected_runtime_sha256 and
         (expected_source_head is None or source['sourceHead'] == expected_source_head), 'Identity runtime source differs from caller scope')
    for summary in (epoch, binding):
        need(summary['status'] == 'PASS' and summary['runtime341Qualified'] is False and summary['fullAcceptance'] is False and
             len(summary['cases']) == 12 and summary['passed'] == 12, 'Identity summary is incomplete or exceeds its actual scope')
    need(epoch['executedModuleCommit'] == MODULES['epoch'][0] and epoch['executedModuleSha256'] == MODULES['epoch'][2] and
         binding['moduleCommit'] == MODULES['binding'][0] and binding['moduleSha256'] == MODULES['binding'][2], 'Summary scenario source witness differs')
    public = Path(fixtures_path).resolve() if fixtures_path else root.parent/'tessera-341-integration/.generated/runtime341-qa-original-4b7-public/fixtures.json'
    crossed = Path(crossed_fixtures_path).resolve() if crossed_fixtures_path else root.parent/'tessera-341-integration/.generated/runtime341-qa-4b7-identity-crossed/fixtures.json'
    attested = [attestation.attest_fixtures(path) for path in (public, crossed)]
    for item in attested:
        need(native.source_identity(item) == source, 'Actual original fixture source differs from native identity receipts')
    need(epoch['fixturesSha256'] == attested[0]['fixturesSha256'], 'Old-epoch original fixture acquisition differs')
    by_fixture = {item['fixturesSha256']:{row['key']:row for row in item['artifacts']} for item in attested}
    refs = {}
    for row in epoch['cases']:
        key = row['receipt']; sha = row['receiptSha256']
        need(key not in refs or refs[key] == (sha, 'epoch'), 'Conflicting old-epoch native receipt references')
        refs[key] = (sha, 'epoch')
    for row in binding['receipts']:
        need(row['path'] not in refs, 'Duplicate native process evidence')
        refs[row['path']] = (row['sha256'], 'binding')
    need(len(refs) == 12, 'Expected exactly twelve distinct original native process receipts')
    results, coverage, runs, provenance, raw_by_key = [], set(), set(), [], {}
    for path, (sha, family) in refs.items():
        receipt = read_json(path, sha)
        expected_kind = 'runtime341-same-native-id-old-epoch-observations' if family == 'epoch' else 'runtime341-native-identity-binding-observations'
        need(receipt['kind'] == expected_kind, 'Native process observation kind does not match its actual driver')
        commit, module_path, module_sha, entry_name, entry_sha = MODULES[family]
        need(digest(git(root, 'show', commit+':'+module_path)) == module_sha, 'Executed identity module Git checksum differs')
        provenance.append(_driver_provenance(receipt, path, hashes, http, root/module_path, commit, root/'.generated'/entry_name, entry_sha))
        fixture = receipt['fixturesSha256']; need(fixture in by_fixture, 'Unattested native input fixture')
        artifact = by_fixture[fixture][receipt['artifact']['key']]
        need(receipt['source'] == source and receipt['artifact'] == attestation.public_artifact(artifact), 'Receipt original package descriptor differs')
        rows = receipt['cases']; need(len(rows) == 2 and {row['program'] for row in rows} == PROGRAMS, 'Both untouched original programs are mandatory per process')
        for row in rows:
            need(row['engine'] == receipt['engine'] and row['browserVersion'] == receipt['browserVersion'] and row['runId'] not in runs,
                 'Native browser/process identity or run uniqueness differs')
            runs.add(row['runId'])
            key = (row['case'], artifact['key'], row['engine'], row['program'])
            need(key not in coverage, 'Reused native identity case cannot satisfy distinct coverage')
            coverage.add(key)
            raw_by_key[(row['engine'], row['program'], artifact['key'], row['case'])] = (row, artifact, str(Path(path).resolve()), sha, fixture)
            result = _case(row, artifact, native)
            results.append({'case':row['case'], 'artifactKey':artifact['key'], 'engine':row['engine'], 'program':row['program'],
                            'runId':row['runId'], 'receipt':str(Path(path).resolve()), 'receiptSha256':sha, **result})
    expected = {(name, key, engine, program) for name, keys in
                [('identity-late-old-epoch', ('on-refresh', 'on-cache')),
                 ('identity-cross-namespace', ('on-identity-crossed',)), ('identity-retirement', ('on-identity',))]
                for key in keys for engine in ENGINES for program in PROGRAMS}
    need(coverage == expected, 'Mandatory old-epoch/cache/hardcross/retirement browser and original-program coverage differs')
    need(len([row for row in results if row.get('nativeLatePath') == 'native-xhr-aborted-before-release']) == 16 and
         any(row.get('nativeLatePath') == 'native-late-bid-excluded-from-current-response-view' and row.get('cacheEnabled') for row in results) and
         any(row.get('nativeLatePath') == 'native-late-old-code-without-wrapper-context' for row in results),
         'Expected actual native abort and positive late-bid branches are not both independently demonstrated')
    # Summary rows are cross-references, never substitute native raw values.
    actual = {(row['engine'], row['program'], row['artifactKey'], row['case']):row for row in results}
    for row in epoch['cases']:
        result = actual[(row['engine'], row['program'], row['artifactKey'], 'identity-late-old-epoch')]
        original, artifact, path, sha, fixture = raw_by_key[(row['engine'], row['program'], row['artifactKey'], 'identity-late-old-epoch')]
        need(row['nativeLatePath'] == result['nativeLatePath'] and row['actualLateNativeBidCount'] == result['actualLateNativeBidCount'] and
             row['requestContextsAloneUsed'] is (result['wrapperConsumedOldContexts'] == 0) and
             row['actualWrapperOldResponseContexts'] == original['nativeLateOutcome']['oldResponseContexts'] and
             row['sourceFingerprint'] == original['binding'] and row['receipt'] == path and row['receiptSha256'] == sha and
             row['browserVersion'] == original['browserVersion'], 'Old-epoch summary overstates the actual late native path/source')
    for row in binding['cases']:
        artifact_key = row['binding']['artifactKey']
        original, artifact, path, sha, fixture = raw_by_key[(row['engine'], row['program'], artifact_key, row['case'])]
        need(row['binding'] == original['binding'] and row['receipt'] == path and
             row['fixturesSha256'] == fixture and row['browserVersion'] == original['browserVersion'] and
             row['namespace'] == original['namespaceProof'],
             'Identity-binding summary misstates the actual original acquisition/process')
        if row['case'] == 'identity-retirement':
            need(row['nativeLateOutcome'] == original['nativeLateOutcome']['path'] and row['retirementProof'] == original['retirementProof'] and
                 row['replacementNamespace'] == original['replacementNamespaceProof'],
                 'Retirement summary misstates actual physical retirement or native late outcome')
    own = Path(__file__).resolve(); own_root = own.parents[2]
    head = git(own_root, 'rev-parse', 'HEAD').decode().strip()
    relative = own.relative_to(own_root).as_posix(); own_sha = digest(raw_file(own))
    try:
        committed = digest(git(own_root, 'show', head+':'+relative)) == own_sha
    except subprocess.CalledProcessError:
        committed = False
    calibration = _negative_controls(raw_by_key, native) if negative_controls else None
    return {'schemaVersion':1, 'kind':'runtime341-independent-identity-qualification', 'status':'PASS',
            'scope':'bounded-native-identity-old-epoch-hardcross-retirement', 'runtime341Qualified':False, 'fullAcceptance':False,
            'source':source, 'cases':results, 'total':len(results), 'passed':len(results), 'processProvenance':provenance,
            'summaryRefs':[{'path':str(path), 'sha256':digest(raw_file(path))} for path in (epoch_summary_path, binding_summary_path)],
            'checker':{'sourceRoot':str(own_root), 'sourceHead':head, 'path':relative, 'sha256':own_sha, 'committed':committed},
            'negativeControls':calibration,
            'limits':['Independent raw-evidence checks of exact original local-parity packages, not hosted ZIP, publisher traffic or revenue proof.',
                      'Scenario modules have exact Git witnesses; generated entries were captured before execution and independently reviewed later, with no pre-run Git seal claim.',
                      'Eleven old-epoch and five retirement paths are real native aborts; other paths preserve native late objects. No wrapper-consumed response context is inferred from an empty observation.',
                      'No application changes, native execution reruns, HTTP/CORS, storage/ID synchronization or whole-version release qualification.']}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--epoch-summary', type=Path, required=True)
    parser.add_argument('--binding-summary', type=Path, required=True)
    parser.add_argument('--expected-runtime-sha256', required=True)
    parser.add_argument('--expected-source-head')
    parser.add_argument('--helpers-root', type=Path)
    parser.add_argument('--fixtures', type=Path)
    parser.add_argument('--crossed-fixtures', type=Path)
    parser.add_argument('--negative-controls', action='store_true')
    parser.add_argument('--output', type=Path, required=True)
    args = parser.parse_args()
    try:
        result = qualify_runtime341_identity(args.epoch_summary, args.binding_summary, args.expected_runtime_sha256,
            args.expected_source_head, helpers_root=args.helpers_root, fixtures_path=args.fixtures, crossed_fixtures_path=args.crossed_fixtures,
            negative_controls=args.negative_controls)
    except Exception as error:
        result = {'schemaVersion':1, 'kind':'runtime341-independent-identity-qualification', 'status':'FAIL',
                  'runtime341Qualified':False, 'fullAcceptance':False, 'error':str(error)}
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2)+'\n')
    print(json.dumps({'status':result['status'], 'total':result.get('total'), 'error':result.get('error')}))
    return 0 if result['status'] == 'PASS' else 1


if __name__ == '__main__':
    raise SystemExit(main())
