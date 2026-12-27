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


def _retirement(row, artifact, native, *, first_refresh=False):
    points = row['checkpoints']; labels = ['initialHeld', 'replacementBeforeOldResponse', 'afterOldResponse']
    if first_refresh: labels.append('followingNaturalRefresh')
    need(set(points) == set(labels), 'Retirement lifecycle checkpoints are incomplete')
    states = [_checkpoint(points[label], artifact, native) for label in labels]
    initial, current, final = states[:3]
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
    original_auctions={request['auctionId'] for request in captured.values()}
    if first_refresh:
        need(_counts(current,artifact,native)[primary]>_counts(initial,artifact,native)[primary] and
             _cycles(current)[primary][0]!=_cycles(initial)[primary][0] and _cycles(current)[primary][1]==1,
             'The new physical primary generation did not commit exactly its own initial cycle')
        _fresh_peer(initial,current,artifact,primary,replacement[primary],excluded_auctions=original_auctions)
        _positive_after(initial,current,artifact,native,{peer:replacement[peer]})
        _fresh_peer(initial,current,artifact,peer,replacement[peer])
    else:
        _positive_after(initial,current,artifact,native,replacement,original_auctions=original_auctions)
    need(_ownership(final, artifact) == replacement, 'Late transport relabeled the replacement native generation')
    _unchanged_delivery(points['replacementBeforeOldResponse'], points['afterOldResponse'])
    retired = {key:value for key, value in captured.items() if value['logicalId'] == primary}
    bids, contexts = _old_bids(final, retired, reason='retired'); _quarantine(points['afterOldResponse'], bids)
    outcome = row['nativeLateOutcome']; held = row['heldTransport']
    path = 'wrapper-rejected-retired-context' if contexts else 'native-xhr-aborted-before-release' if held['failureBeforeRelease'] else \
           'native-late-old-code-without-wrapper-context' if bids else 'native-no-late-bidResponse'
    need(row['state'] == states[-1] and outcome['path'] == path and outcome['oldPrimaryNativeBids'] == bids and
         outcome['oldResponseContexts'] == contexts and outcome['requestContextsAloneUsed'] is (not bool(contexts)),
         'Retired late-response outcome or final snapshot was misclassified')
    if first_refresh:
        following=states[-1]
        need([points[label]['at'] for label in labels]==sorted(points[label]['at'] for label in labels),
             'First-refresh retirement lifecycle is out of order')
        _immutable(following,captured)
        need(_ownership(following,artifact)==replacement,'Following refresh changed replacement ownership')
        following_bids,following_contexts=_old_bids(following,retired,reason='retired')
        need(following_bids==bids and following_contexts==contexts,'Following refresh changed the real retired bid/context')
        _quarantine(points['followingNaturalRefresh'],bids)
        _positive_after(final,following,artifact,native,replacement,original_auctions=original_auctions)
        need(not any(slot['nativeId']==owners[primary]['nativeId']
                     for call in following['gamCalls'][len(initial['gamCalls']):] for slot in call['slots']),
             'Following refresh requested the retired old physical slot')
    return {'nativeLatePath':path, 'actualLateNativeBidCount':len(bids), 'wrapperConsumedOldContexts':len(contexts),
            'physicalOldSlotRetired':True, 'newNativeGeneration':True, 'healthyPeer':True}


def _fresh_peer(before,after,artifact,logical,owner,excluded_auctions=()):
    prior={value for call in before['gamCalls'] for slot in call['slots']
           if slot['nativeId']==owner['nativeId'] for value in slot['targeting'].get('hb_adid',[])}
    epoch=after['runtime']['readiness']['consent']['epoch'];requests=_requests(after)
    fresh={bid['adId'] for bid in after['seenNativeBids'] if bid['nativeId']==owner['nativeId'] and
           bid.get('status')=='rendered' and bid['adId'] not in prior and bid['auctionId'] not in excluded_auctions and bid.get('requestId') in requests and
           requests[bid['requestId']]['nativeId']==owner['nativeId'] and
           requests[bid['requestId']]['logicalId']==logical and
           requests[bid['requestId']]['generation']==owner['generation'] and
           requests[bid['requestId']]['consentEpoch']==epoch and
           requests[bid['requestId']]['auctionId']==bid['auctionId'] and not requests[bid['requestId']]['ambiguous']}
    rendered={event['adId'] for event in after['renders']}
    need(any(slot['nativeId']==owner['nativeId'] and set(slot['targeting'].get('hb_adid',[])) & fresh & rendered
             for call in after['gamCalls'][len(before['gamCalls']):] for slot in call['slots']),
         'Healthy peer reused its initial adId or lacks fresh current native demand')


def _case(row, artifact, native, *, first_refresh_retirement=False):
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
        return _retirement(row, artifact, native,first_refresh=first_refresh_retirement)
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


def _negative_controls(raw_by_key, native, case_validator=None):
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
            (case_validator or _case)(row, artifact, native)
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
    def captured_request(row,label):
        ids={request['requestId'] for request in row['capturedOldRequests']}
        return next(request for request in row['checkpoints'][label]['state']['runtime']['operations']['requests'] if request['requestId'] in ids)
    reject('old-request-context-epoch-reassigned', epoch, lambda row,_:captured_request(row,'followingNaturalRefresh').update(consentEpoch=999))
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
    def old_generation(row,artifact):
        logical=artifact['roles']['primaryLogicalId']
        old=next(slot for slot in row['checkpoints']['initialHeld']['state']['runtime']['publisher']['slots'] if slot['logicalId']==logical and slot['current'])
        current=next(slot for slot in row['checkpoints']['replacementBeforeOldResponse']['state']['runtime']['publisher']['slots'] if slot['logicalId']==logical and slot['current'])
        current['generation']=old['generation']
    reject('replacement-generation-reuses-old-generation', retire, old_generation)
    reject('physical-old-gpt-slot-still-registered', retire, lambda row, _: row['checkpoints']['replacementBeforeOldResponse']['state']['nativeSlots'].append(copy.deepcopy(row['checkpoints']['initialHeld']['state']['nativeSlots'][0])))
    reject('replacement-markup-not-original-authored-D', retire, set_value(['replacementAction','originalMarkup','attributes','id'], 'foreign-D'))
    reject('retirement-late-request-context-remapped-to-new-N', retire, lambda row,_:captured_request(row,'afterOldResponse').update(nativeId='ad-slot-341-3'))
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
        labels=['replacementBeforeOldResponse','afterOldResponse']
        if 'followingNaturalRefresh' in row['checkpoints']:labels.append('followingNaturalRefresh')
        for label in labels:
            point = row['checkpoints'][label]
            targets = [slot['targeting'] for call in point['state']['gamCalls'][len(initial['state']['gamCalls']):]
                       for slot in call['slots'] if slot['nativeId']==owner]
            targets += [entry['targeting'] for wire in point['wire'][len(initial['wire']):] for entry in wire['entries'] if entry['wireId']==owner]
            for target in targets:
                for key in list(target):
                    if key=='hb_adid' or key.startswith('hb_adid_'):del target[key]
                target.update(copy.deepcopy(saved))
        row['state'] = copy.deepcopy(row['checkpoints'][labels[-1]]['state'])
    reject('healthy-peer-reuses-already-submitted-initial-bid', retire, reuse_submitted_peer)
    need(len(controls) == 27, 'Identity negative-control inventory changed')
    return {'kind':'controlled-raw-evidence-calibration', 'nativeBrowserRerun':False,
            'total':len(controls), 'rejected':len(controls), 'controls':controls}


def qualify_runtime341_identity(epoch_summary_path, binding_summary_path, expected_runtime_sha256,
                                expected_source_head=None, *, helpers_root=None, fixtures_path=None,
                                crossed_fixtures_path=None, negative_controls=False, modern_execution=None):
    """Recompute bounded native identity evidence; never qualify a whole release."""
    if modern_execution is not None:
        if isinstance(modern_execution,dict) and modern_execution.get('kind')=='first-refresh-native-identity-28':
            return qualify_runtime341_identity_material_refresh(epoch_summary_path,binding_summary_path,
                expected_runtime_sha256,expected_source_head,helpers_root=helpers_root,
                fixtures_path=fixtures_path,crossed_fixtures_path=crossed_fixtures_path,
                execution=modern_execution,negative_controls=negative_controls)
        return qualify_runtime341_identity_precommitted(epoch_summary_path,binding_summary_path,
            expected_runtime_sha256,expected_source_head,helpers_root=helpers_root,
            fixtures_path=fixtures_path,crossed_fixtures_path=crossed_fixtures_path,
            execution=modern_execution,negative_controls=negative_controls)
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


def modern_execution_contract(value):
    """Pins come from the independently selected release inputs, not receipts."""
    keys={'helper_head','driver_root','entry_commit','epoch_module_commit','binding_module_commit'}
    need(isinstance(value,dict) and set(value)==keys,'Exact precommitted identity caller witness required')
    for key in keys-{'driver_root'}:
        need(isinstance(value[key],str) and re.fullmatch(r'[a-f0-9]{40}',value[key]),'Full reviewed identity commit required: '+key)
    need(isinstance(value['driver_root'],str) and value['driver_root'] and '\0' not in value['driver_root'],
         'Explicit precommitted identity driver root required')
    return value


def modern_identity_refs(path,family):
    from artifact_attestation import parsed,read_file,schema_one
    value=parsed(read_file(path),'Precommitted identity references')
    need(isinstance(value,dict) and set(value)=={'schemaVersion','kind','receipts'} and
         schema_one(value['schemaVersion']) and value['kind']=='runtime341-precommitted-identity-'+family+'-refs',
         'Distinct precommitted identity reference envelope required')
    refs=value['receipts'];need(isinstance(refs,list) and len(refs)==6,'Six actual identity processes required per family')
    for ref in refs:
        need(isinstance(ref,dict) and set(ref)=={'engine','path','sha256'} and ref['engine'] in ENGINES and
             isinstance(ref['path'],str) and ref['path'] and re.fullmatch(r'[a-f0-9]{64}',str(ref['sha256'])),
             'Exact engine/path/checksum identity reference required')
    need(len({ref['path'] for ref in refs})==6,'Identity process reference reused')
    return refs


def modern_identity_row(row,artifact,engine,native,helper,case_validator=None):
    """Reuse every independent identity assertion, add exact modern resources."""
    from artifact_attestation import read_file,sha256
    from artifact_browser import fixture_page,ORIGIN
    from native_assets import load_gpt
    need(row.get('engine')==engine,'Identity process/row engine differs')
    result=(case_validator or _case)(row,artifact,native)
    html=fixture_page(read_file(Path(artifact['filesDir'])/'implementation.html',expected=artifact['files']['implementation.html']['sha256']),row['program'],artifact['logicalBindings']).encode()
    need(row.get('fixturePage')=={'originalHtmlSha256':artifact['files']['implementation.html']['sha256'],
         'servedHtmlSha256':sha256(html),'changes':['select-original-readable-or-minified-program','synthetic-container-geometry']},
         'Identity original/canonical surrounding fixture bytes differ')
    gpt,pin=load_gpt(helper);need(row.get('gptPin')==pin,'Identity native GPT reference differs')
    expected=[{'kind':'wrapper','url':ORIGIN+'/original/'+row['program'],**artifact['files'][row['program']]},
              {'kind':'sdk','url':ORIGIN+'/original/prebid.js',**artifact['files']['prebid.js']}]
    expected += [{'kind':'gpt','url':url,'sha256':sha256(data),'byteSize':len(data)} for url,data in gpt.items()]
    actual=[]
    for resource in row['resources']:
        need(isinstance(resource,dict) and set(resource)=={'kind','url','sha256','byteSize'},'Unknown identity resource fields')
        if resource['kind'] in ('wrapper','sdk','gpt'):actual.append(resource);continue
        prefix=ORIGIN+'/original/';need(resource['kind']=='package-asset' and resource['url'].startswith(prefix),'Unknown identity executed resource')
        member=resource['url'][len(prefix):]
        need(member in artifact['files'] and member not in PROGRAMS|{'prebid.js'} and
             resource=={'kind':'package-asset','url':prefix+member,**artifact['files'][member]},'Identity package asset bytes differ')
    sort=lambda rows:sorted(rows,key=lambda r:(r['kind'],r['url']))
    need(sort(actual)==sort(expected),'Identity wrapper/SDK/GPT URL, multiplicity or bytes differ')
    return result


def qualify_runtime341_identity_precommitted(epoch_summary_path,binding_summary_path,expected_runtime_sha256,
        expected_source_head=None,*,helpers_root,fixtures_path,crossed_fixtures_path,execution,negative_controls=False):
    """New raw runs only; historical captured-entry admission stays unchanged."""
    execution=modern_execution_contract(execution)
    need(helpers_root is not None and fixtures_path is not None and crossed_fixtures_path is not None,
         'Explicit helper and both genuine original fixture paths required')
    from artifact_attestation import attest_fixtures,read_file,sha256,parsed
    import native_qualification as native
    from bounded_qualification import read_bounded_receipt
    helper=Path(helpers_root).resolve()
    need(Path(native.__file__).resolve()==helper/'tests/runtime341/native_qualification.py','Foreign modern identity neutral helper')
    inputs=[attest_fixtures(path) for path in (fixtures_path,crossed_fixtures_path)]
    source=native.source_identity(inputs[0])
    need(source['runtimeSha256']==expected_runtime_sha256 and
         (expected_source_head is None or source['sourceHead']==expected_source_head) and
         native.source_identity(inputs[1])==source,'Precommitted identity original source differs')
    refs={'epoch':modern_identity_refs(epoch_summary_path,'epoch'),
          'binding':modern_identity_refs(binding_summary_path,'binding')}
    expected={(engine,program,key,name) for engine in ENGINES for program in PROGRAMS for key,name in
              [('on-refresh','identity-late-old-epoch'),('on-cache','identity-late-old-epoch'),
               ('on-identity-crossed','identity-cross-namespace'),('on-identity','identity-retirement')]}
    coverage=[];seen=set();runs=set();processes=set();raw_by_key={};provenance=[]
    for family,values in refs.items():
        for ref in values:
            # Original crossed key collisions have their own genuine snapshot.
            # Select from the fixed expected original identities using the raw
            # receipt only to locate input, then rejoin its entire descriptor.
            raw=read_file(ref['path'],expected=ref['sha256'],maximum=128*1024*1024)
            record=parsed(raw,'Precommitted identity native process');key=record.get('artifact',{}).get('key')
            allowed={'on-refresh','on-cache'} if family=='epoch' else {'on-identity','on-identity-crossed'}
            need(key in allowed,'Unknown identity process original')
            original=inputs[1] if key=='on-identity-crossed' else inputs[0]
            need(any(a['key']==key for a in original['artifacts']),'Identity process original is unavailable')
            receipt,artifact,pin=read_bounded_receipt(ref,original,family,
                helper_root=helper,helper_head=execution['helper_head'],driver_root=execution['driver_root'],
                entry_commit=execution['entry_commit'],module_path='tests/runtime341/identity_'+('scenarios.py' if family=='epoch' else 'binding_scenarios.py'),
                module_commit=execution[family+'_module_commit'])
            process=(family,ref['engine'],key)
            need(process not in processes and len(receipt['cases'])==2,'Identity process is duplicate or lacks both original programs')
            processes.add(process);provenance.append(pin)
            for row in receipt['cases']:
                obligation=(ref['engine'],row.get('program'),key,row.get('case'))
                need(obligation in expected and obligation not in seen and row.get('runId') not in runs,
                     'Identity raw coverage is missing, duplicate or unexpected')
                proof=modern_identity_row(row,artifact,ref['engine'],native,helper)
                seen.add(obligation);runs.add(row['runId'])
                coverage.append({'engine':ref['engine'],'program':row['program'],'artifactKey':key,'case':row['case'],
                                 'runId':row['runId'],'receipt':ref['path'],'receiptSha256':ref['sha256'],**proof})
                raw_by_key[(ref['engine'],row['program'],key,row['case'])]=(row,artifact)
            need(sha256(read_file(ref['path'],maximum=128*1024*1024))==ref['sha256'],'Identity raw receipt changed during reading')
    need(seen==expected and len(processes)==12,'Precommitted identity coverage is incomplete')
    need(len([r for r in coverage if r.get('nativeLatePath')=='native-xhr-aborted-before-release'])==16 and
         any(r.get('nativeLatePath')=='native-late-bid-excluded-from-current-response-view' and r.get('cacheEnabled') for r in coverage) and
         any(r.get('nativeLatePath')=='native-late-old-code-without-wrapper-context' for r in coverage),
         'Actual native abort and positive late-bid branches are both mandatory')
    # The new admission always replays the existing27 raw mutation controls.
    controls=_negative_controls(raw_by_key,native)
    final=[attest_fixtures(path) for path in (fixtures_path,crossed_fixtures_path)]
    need(all(a['fixturesSha256']==b['fixturesSha256'] and native.source_identity(b)==source for a,b in zip(inputs,final)),
         'Identity source or original fixture acquisition changed during qualification')
    return {'schemaVersion':1,'kind':'runtime341-precommitted-identity-qualification','status':'PASS',
            'scope':'bounded-native-identity-old-epoch-hardcross-retirement','runtime341Qualified':False,'fullAcceptance':False,
            'source':source,'coverage':{'total':len(coverage),'rows':coverage},'processProvenance':provenance,
            'callerExecutionWitness':execution,'negativeControls':controls,
            'limits':['New original native runs with precommitted entry/module/helper witnesses; historical captured-entry receipts are not reconstructed.',
                      'Same fixed24 native obligations and independent row assertions; controlled browser clock and synthetic demand only.']}


def material_execution_contract(value):
    need(isinstance(value,dict) and set(value)=={'kind','baseline','material'} and
         value['kind']=='first-refresh-native-identity-28','Distinct fixed28 identity caller plan required')
    baseline=modern_execution_contract(value['baseline'])
    material=value['material']
    keys={'driver_root','entry_commit','epoch_module_commit','binding_module_commit','refs_path','refs_sha256'}
    need(isinstance(material,dict) and set(material)==keys,'Exact first-refresh source/reference profile required')
    modern_execution_contract({'helper_head':baseline['helper_head'],
        **{key:material[key] for key in keys-{'refs_path','refs_sha256'}}})
    need(isinstance(material['refs_path'],str) and material['refs_path'] and '\0' not in material['refs_path'] and
         isinstance(material['refs_sha256'],str) and re.fullmatch('[a-f0-9]{64}',material['refs_sha256']),
         'First-refresh references require an independent path/checksum pin')
    return value


def material_refs(profile):
    from artifact_attestation import read_file,parsed,schema_one
    value=parsed(read_file(profile['refs_path'],expected=profile['refs_sha256']),'First-refresh native references')
    need(isinstance(value,dict) and set(value)=={'schemaVersion','kind','receipts'} and
         schema_one(value['schemaVersion']) and value['kind']=='runtime341-precommitted-identity-first-refresh-material-refs',
         'Distinct material first-refresh reference envelope required')
    refs=value['receipts'];need(isinstance(refs,list) and len(refs)==4,'Four material native processes required')
    for ref in refs:
        need(isinstance(ref,dict) and set(ref)=={'family','engine','program','path','sha256'} and
             ref['family'] in {'epoch','binding'} and ref['engine']=='webkit' and ref['program'] in PROGRAMS and
             isinstance(ref['path'],str) and ref['path'] and '\0' not in ref['path'] and
             isinstance(ref['sha256'],str) and re.fullmatch('[a-f0-9]{64}',ref['sha256']),
             'Exact material engine/family/program/path/checksum reference required')
    need({(ref['family'],ref['program']) for ref in refs}=={(family,program) for family in ['epoch','binding'] for program in PROGRAMS} and
         len({ref['path'] for ref in refs})==4,'Material native program/family coverage is incomplete or reused')
    return refs


def first_refresh_identity_row(row,artifact,engine,native,helper):
    need(engine=='webkit' and row.get('transportProfile')=='hold-first-natural-refresh-v1' and
         (artifact['key'],row.get('case')) in {('on-cache','identity-late-old-epoch'),('on-identity','identity-retirement')},
         'Unknown first-refresh material native source profile')
    result=modern_identity_row(row,artifact,engine,native,helper,
        case_validator=lambda r,a,n:_case(r,a,n,first_refresh_retirement=True))
    _material_accounting(row,artifact)
    initial=row['checkpoints']['initialHeld'];state=initial['state']
    captured,owners=_held(row,state,artifact)
    old_auction=next(iter(captured.values()))['auctionId']
    auctions=[event for event in state['auctions'] if event['auctionId']==old_auction]
    need(len(auctions)==1,'Held refresh auction has no unique actual native start')
    initial_calls=state['gamCalls'];need(initial_calls,'Initial genuine GAM request is missing')
    first_at=max(call['at'] for call in initial_calls)
    for logical in owners:
        core=artifact['config']['core'];rule=core.get('adUnitRules',{}).get(logical,core.get('adUnitRules',{}).get('__DEFAULT__',{}))
        policy=rule.get('refresh',core.get('globalRefresh',{}))
        need(policy.get('enabled') is True and policy.get('minSeconds')==30 and
             auctions[0]['at']-first_at>=policy['minSeconds']*1000,
             'Held POST is not a genuine post-initial saved30-second natural refresh')
    ops=state['runtime']['operations']['operations']
    need(any(op['kind']=='refresh' and op['phase']=='auction-captured' and
             op['consentEpoch']==state['runtime']['readiness']['consent']['epoch'] and
             {(position['logicalId'],position['nativeId'],position['generation'],position['status']) for position in op['positions']}==
             {(logical,owner['nativeId'],owner['generation'],'reserved') for logical,owner in owners.items()} for op in ops),
         'Held demand lacks an actual pending refresh reservation for both current owners')
    first_auctions={bid['auctionId'] for bid in state['seenNativeBids'] if bid.get('status')=='rendered'}
    need(first_auctions and old_auction not in first_auctions,'Held demand was the initial-render auction')
    pubmatic=[request for request in row['bidderRequests'] if request['bidder']=='pubmatic']
    held=row['heldTransport']
    need(len(pubmatic)>=2 and pubmatic[0]['held'] is False and pubmatic[1]['held'] is True and
         pubmatic[1]['requestId']==held['requestId'] and sum(request['held'] is True for request in pubmatic)==1,
         'Held POST is not exactly the first actual post-initial PubMatic request')
    for request in pubmatic:
        need(set(request)=={'bidder','requestId','impressionIds','held','syntheticEmpty','responseSha256','responseByteSize'} and
             type(request['held']) is bool and type(request['syntheticEmpty']) is bool,
             'Unknown material synthetic transport observation')
        need(request.get('syntheticEmpty') is (request['held'] is not True),'Unexpected synthetic PubMatic reserve demand')
        if request['held'] is not True:
            raw=json.dumps({'id':request['requestId'],'cur':'EUR','seatbid':[]}).encode()
            need(request.get('responseSha256')==digest(raw) and request.get('responseByteSize')==len(raw),
                 'Unheld PubMatic response is not the exact genuine ORTB no-bid')
    first_ids=set(pubmatic[0]['impressionIds'])
    need(len(first_ids)==2 and all(any(event['bidId']==request_id and event['bidder']=='pubmatic'
         for event in state['noBids']) for request_id in first_ids) and
         not any(bid.get('requestId') in first_ids for bid in state['seenNativeBids']),
         'Initial native no-bid evidence does not rule out an unused PubMatic cache reserve')
    timeline=row.get('transportTimeline')
    need(isinstance(timeline,list) and len(timeline)==2 and
         [event.get('kind') for event in timeline]==['held-natural-refresh-post','release-after-new-delivery'] and
         all(type(event.get('at')) is int and isinstance(event.get('wallMs'),(int,float)) and
             not isinstance(event['wallMs'],bool) and 0<=event['wallMs']<1e9 for event in timeline) and
         0<=initial['at']-timeline[0]['at']<=50 and timeline[0]['wallMs']<timeline[1]['wallMs'] and
         auctions[0]['at']<=timeline[0]['at']<=timeline[1]['at']<auctions[0]['at']+3000 and
         timeline[1]['at']==held['releaseAt'] and held['failureBeforeRelease'] is None and held['failureAfterRelease'] is None and
         not any(failure.get('heldRequest') is True for failure in row['failedRequests']),
         'Material old transport was not genuinely alive within the native fetch timeout window')
    label='newEpochBeforeOldResponse' if row['case']=='identity-late-old-epoch' else 'replacementBeforeOldResponse'
    need(row['checkpoints'][label]['at']<=held['releaseAt'] and
         all(call['at']<=held['releaseAt'] for call in row['checkpoints'][label]['state']['gamCalls']),
         'Old response was released before the new actual native delivery')
    need(result['actualLateNativeBidCount']==(2 if row['case']=='identity-late-old-epoch' else 1) and
         result['nativeLatePath'] in {'native-late-bid-excluded-from-current-response-view','wrapper-rejected-old-epoch',
                                      'native-late-old-code-without-wrapper-context','wrapper-rejected-retired-context'},
         'Required material native late responses did not actually occur')
    old_ids=set(captured)
    late=[bid for bid in row['checkpoints']['afterOldResponse']['state']['seenNativeBids'] if bid.get('requestId') in old_ids]
    need(late and all(held['releaseAt']<=bid['responseTimestamp']<=row['checkpoints']['afterOldResponse']['at'] for bid in late),
         'Native old response timestamp precedes its actual transport release')
    return {**result,'materialFirstNaturalRefresh':True,'nativeTransportAliveAtRelease':True,
            'holdVirtualMs':timeline[1]['at']-timeline[0]['at'],
            'holdWallMs':timeline[1]['wallMs']-timeline[0]['wallMs']}


def _material_accounting(row,artifact):
    """Join actual cumulative per-N handoffs to each current revenue instance."""
    instances={};native_by_label={}
    for label,point in row['checkpoints'].items():
        state=point['state'];owners=_ownership(state,artifact);metrics=_cycles(state)
        counts=Counter(slot['nativeId'] for call in state['gamCalls'] for slot in call['slots'])
        native_by_label[label]=counts
        for logical,owner in owners.items():
            native_id=owner['nativeId'];instance,cycles=metrics[logical]
            need(type(instance) is int and instance>0 and type(cycles) is int and cycles==counts[native_id],
                 'Material per-instance cycle count differs from actual physical native handoffs')
            if native_id in instances:
                need(instances[native_id]==instance,'Same physical native slot acquired another revenue instance')
            else:
                need(instance not in instances.values(),'New physical native slot reused another revenue instance')
                instances[native_id]=instance
    label='newEpochBeforeOldResponse' if row['case']=='identity-late-old-epoch' else 'replacementBeforeOldResponse'
    current=_ownership(row['checkpoints'][label]['state'],artifact)
    initial=_ownership(row['checkpoints']['initialHeld']['state'],artifact)
    for logical,owner in current.items():
        native_id=owner['nativeId'];before=native_by_label['initialHeld'][native_id]
        need(native_by_label[label][native_id]==before+1,
             'Before old release a current physical slot did not commit exactly one new native handoff')
        need(native_by_label['followingNaturalRefresh'][native_id]==native_by_label['afterOldResponse'][native_id]+1,
             'Following control did not commit exactly one natural handoff per current physical slot')
        if native_id!=initial[logical]['nativeId']:
            need(native_by_label[label][native_id]==1,'Replacement physical slot has duplicate initial native handoffs')


def _material_negative_controls(raw_by_key,native,helper):
    epoch=raw_by_key[('webkit','ads.min.js','on-cache','identity-late-old-epoch')]
    retire=raw_by_key[('webkit','ads.js','on-identity','identity-retirement')]
    controls=[]
    def reject(name,sample,mutate):
        row,artifact=copy.deepcopy(sample[0]),copy.deepcopy(sample[1]);mutate(row,artifact)
        try:first_refresh_identity_row(row,artifact,'webkit',native,helper)
        except (ValueError,AssertionError,KeyError) as error:
            controls.append({'control':name,'rejected':True,'reason':str(error)});return
        raise ValueError('Material identity checker accepted negative control: '+name)
    reject('material-profile-not-explicit',epoch,lambda r,a:r.pop('transportProfile'))
    reject('held-post-is-initial-auction',epoch,lambda r,a:next(e for e in r['checkpoints']['initialHeld']['state']['auctions']
        if e['auctionId']==r['capturedOldRequests'][0]['auctionId']).update(at=r['checkpoints']['initialHeld']['state']['gamCalls'][0]['at']))
    reject('held-operation-not-refresh',epoch,lambda r,a:r['checkpoints']['initialHeld']['state']['runtime']['operations']['operations'][0].update(kind='initial'))
    reject('initial-pubmatic-reserve-present',epoch,lambda r,a:next(q for q in r['bidderRequests'] if q['bidder']=='pubmatic').update(syntheticEmpty=False))
    reject('native-initial-no-bid-evidence-missing',epoch,lambda r,a:r['checkpoints']['initialHeld']['state'].update(noBids=[]))
    reject('initial-sspresponses-not-exact-nobid',epoch,lambda r,a:next(q for q in r['bidderRequests'] if q['bidder']=='pubmatic').update(responseSha256='0'*64))
    reject('material-held-request-already-aborted',epoch,lambda r,a:r['heldTransport'].update(failureBeforeRelease='Load request cancelled'))
    def late_release(row,artifact):
        auction=row['capturedOldRequests'][0]['auctionId']
        at=next(e['at'] for e in row['checkpoints']['initialHeld']['state']['auctions'] if e['auctionId']==auction)+3000
        row['heldTransport']['releaseAt']=at;row['transportTimeline'][1]['at']=at
    reject('release-after-native-fetch-deadline',epoch,late_release)
    reject('following-selection-control-missing',retire,lambda r,a:r['checkpoints'].pop('followingNaturalRefresh'))
    def wrong_instance(row,artifact):
        logical=artifact['roles']['primaryLogicalId'];initial=next(p for p in row['checkpoints']['initialHeld']['state']['runtime']['revenue']['positions'] if p['id']==logical)
        next(p for p in row['checkpoints']['replacementBeforeOldResponse']['state']['runtime']['revenue']['positions'] if p['id']==logical)['instance']=initial['instance']
    reject('new-physical-generation-reuses-old-revenue-instance',retire,wrong_instance)
    reject('cancelled-old-refresh-counted-as-new-primary-cycle',retire,lambda r,a:next(p for p in r['checkpoints']['replacementBeforeOldResponse']['state']['runtime']['revenue']['positions']
        if p['id']==a['roles']['primaryLogicalId']).update(cycles=2))
    def following_selection(row,artifact):
        old=row['nativeLateOutcome']['oldPrimaryNativeBids'][0]['adId']
        row['checkpoints']['followingNaturalRefresh']['wire'][-1]['entries'][0]['targeting']['hb_adid_pubmatic']=[old]
    reject('following-retirement-selection-targets-old-native-adid',retire,following_selection)
    def duplicate_replacement_handoff(row,artifact):
        from synthetic_responses import gam_wire_id
        primary=artifact['roles']['primaryLogicalId']
        for label in ['replacementBeforeOldResponse','afterOldResponse','followingNaturalRefresh']:
            point=row['checkpoints'][label];state=point['state']
            native_id=_ownership(state,artifact)[primary]['nativeId']
            call=next(call for call in state['gamCalls'] if len(call['slots'])==1 and call['slots'][0]['nativeId']==native_id)
            state['gamCalls'].insert(state['gamCalls'].index(call)+1,copy.deepcopy(call))
            event=next(event for event in state['gptEvents'] if event['type']=='slotRequested' and event['slot']['nativeId']==native_id)
            state['gptEvents'].insert(state['gptEvents'].index(event)+1,copy.deepcopy(event))
            wire=next(wire for wire in point['wire'] if len(wire['entries'])==1 and wire['entries'][0]['wireId']==gam_wire_id(native_id))
            point['wire'].insert(point['wire'].index(wire)+1,copy.deepcopy(wire))
        row['state']=copy.deepcopy(row['checkpoints']['followingNaturalRefresh']['state'])
        row['wire']=copy.deepcopy(row['checkpoints']['followingNaturalRefresh']['wire'])
    reject('coherent-duplicate-new-primary-handoff-without-new-cycle',retire,duplicate_replacement_handoff)
    return controls


def qualify_runtime341_identity_material_refresh(epoch_summary_path,binding_summary_path,expected_runtime_sha256,
        expected_source_head=None,*,helpers_root,fixtures_path,crossed_fixtures_path,execution,negative_controls=False):
    """Fixed28: retain all24 abort/hardcross controls and add four real late positives."""
    execution=material_execution_contract(execution);base=execution['baseline'];profile=execution['material']
    from artifact_attestation import attest_fixtures,read_file,sha256,parsed
    import native_qualification as native
    from bounded_qualification import read_bounded_receipt
    helper=Path(helpers_root).resolve()
    need(Path(native.__file__).resolve()==helper/'tests/runtime341/native_qualification.py','Foreign modern identity neutral helper')
    inputs=[attest_fixtures(path) for path in (fixtures_path,crossed_fixtures_path)]
    source=native.source_identity(inputs[0])
    need(source['runtimeSha256']==expected_runtime_sha256 and
         (expected_source_head is None or source['sourceHead']==expected_source_head) and
         native.source_identity(inputs[1])==source,'Material identity original source differs')
    refs={'epoch':modern_identity_refs(epoch_summary_path,'epoch'),'binding':modern_identity_refs(binding_summary_path,'binding')}
    expected={(engine,program,key,name) for engine in ENGINES for program in PROGRAMS for key,name in
              [('on-refresh','identity-late-old-epoch'),('on-cache','identity-late-old-epoch'),
               ('on-identity-crossed','identity-cross-namespace'),('on-identity','identity-retirement')]}
    coverage=[];seen=set();runs=set();processes=set();raw_by_key={};provenance=[];paths=set()
    for family,values in refs.items():
        for ref in values:
            record=parsed(read_file(ref['path'],expected=ref['sha256'],maximum=128*1024*1024),'Identity baseline process')
            key=record.get('artifact',{}).get('key');allowed={'on-refresh','on-cache'} if family=='epoch' else {'on-identity','on-identity-crossed'}
            need(key in allowed,'Unknown identity baseline original')
            original=inputs[1] if key=='on-identity-crossed' else inputs[0]
            receipt,artifact,pin=read_bounded_receipt(ref,original,family,helper_root=helper,helper_head=base['helper_head'],
                driver_root=base['driver_root'],entry_commit=base['entry_commit'],
                module_path='tests/runtime341/identity_'+('scenarios.py' if family=='epoch' else 'binding_scenarios.py'),
                module_commit=base[family+'_module_commit'])
            process=(family,ref['engine'],key)
            need(process not in processes and ref['path'] not in paths and len(receipt['cases'])==2,'Duplicate/incomplete baseline process')
            processes.add(process);paths.add(ref['path']);provenance.append(pin)
            for row in receipt['cases']:
                obligation=(ref['engine'],row.get('program'),key,row.get('case'))
                need(obligation in expected and obligation not in seen and row.get('runId') not in runs and
                     'transportProfile' not in row,'Unknown, reused or relabeled baseline identity row')
                proof=modern_identity_row(row,artifact,ref['engine'],native,helper)
                seen.add(obligation);runs.add(row['runId']);raw_by_key[obligation]=(row,artifact)
                coverage.append({'engine':ref['engine'],'program':row['program'],'artifactKey':key,'case':row['case'],
                    'runId':row['runId'],'receipt':ref['path'],'receiptSha256':ref['sha256'],'profile':'initial-held-abort-control',**proof})
            need(sha256(read_file(ref['path'],maximum=128*1024*1024))==ref['sha256'],'Baseline receipt changed during qualification')
    need(seen==expected and len(processes)==12 and
         sum(row.get('nativeLatePath')=='native-xhr-aborted-before-release' for row in coverage)==18 and
         sum(row.get('realLogicalDomKeySetCollision') is True for row in coverage)==6,
         'All24 original controls with18 actual aborts and6 hardcross cases remain mandatory')
    material=material_refs(profile)
    for ref in material:
        family=ref['family'];key='on-cache' if family=='epoch' else 'on-identity'
        selected={name:ref[name] for name in ['engine','path','sha256']}
        receipt,artifact,pin=read_bounded_receipt(selected,inputs[0],family,helper_root=helper,helper_head=base['helper_head'],
            driver_root=profile['driver_root'],entry_commit=profile['entry_commit'],
            module_path='tests/runtime341/identity_refresh_'+('epoch' if family=='epoch' else 'binding')+'_scenarios.py',
            module_commit=profile[family+'_module_commit'])
        need(ref['path'] not in paths and artifact['key']==key and len(receipt['cases'])==1,'Reused or wrong material process original')
        paths.add(ref['path']);provenance.append(pin);row=receipt['cases'][0]
        need(row.get('program')==ref['program'] and row.get('runId') not in runs,'Material program/run identity differs')
        proof=first_refresh_identity_row(row,artifact,'webkit',native,helper);runs.add(row['runId'])
        coverage.append({'engine':'webkit','program':row['program'],'artifactKey':key,'case':row['case'],
            'runId':row['runId'],'receipt':ref['path'],'receiptSha256':ref['sha256'],'profile':'first-natural-refresh-material-positive',**proof})
        raw_by_key[('webkit',row['program'],key,row['case'])]=(row,artifact)
        need(sha256(read_file(ref['path'],maximum=128*1024*1024))==ref['sha256'],'Material receipt changed during qualification')
    need(len(coverage)==28 and len(runs)==28,'Fixed28 identity coverage is incomplete')
    def validate_control(row,artifact,native):
        if row.get('transportProfile')=='hold-first-natural-refresh-v1':
            return first_refresh_identity_row(row,artifact,row['engine'],native,helper)
        return modern_identity_row(row,artifact,row['engine'],native,helper)
    original_controls=_negative_controls(raw_by_key,native,case_validator=validate_control)
    extra_controls=_material_negative_controls(raw_by_key,native,helper)
    all_controls=original_controls['controls']+extra_controls
    controls={'kind':'controlled-raw-evidence-calibration','nativeBrowserRerun':False,
              'total':len(all_controls),'rejected':len(all_controls),'controls':all_controls}
    final=[attest_fixtures(path) for path in (fixtures_path,crossed_fixtures_path)]
    need(all(a['fixturesSha256']==b['fixturesSha256'] and native.source_identity(b)==source for a,b in zip(inputs,final)),
         'Material identity source or original inputs changed')
    material_refs(profile)
    return {'schemaVersion':1,'kind':'runtime341-first-refresh-material-identity-qualification','status':'PASS',
        'scope':'bounded-native-identity-fixed28-abort-hardcross-and-material-late-demand',
        'runtime341Qualified':False,'fullAcceptance':False,'source':source,
        'coverage':{'total':28,'rows':coverage},'processProvenance':provenance,'callerExecutionWitness':execution,
        'negativeControls':controls,'limits':['All24 abort/hardcross originals retained unchanged; four additional real first-refresh late-positive cases.',
            'Native SDK/GPT with controlled browser clock and synthetic demand; no HTTP/CORS or paid-demand claim.',
            'Actual response context is reported only if observed; native late bidResponse alone is never relabeled as wrapper consumption.']}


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
