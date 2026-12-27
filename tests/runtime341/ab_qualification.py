"""Independent bounded qualification of original HTML341 A/B native evidence.

The original-input attester is reused only for source/ZIP/record/SDK bytes.
Native predicates and the fixed 120-case release cohort are recomputed here.
Nothing in this module launches a browser, changes an original, or registers a
collector. A successful result qualifies this cohort, never the whole release.
"""
from collections import Counter
from datetime import datetime
import json
from pathlib import Path
import re
from urllib.parse import urlsplit

from artifact_ab import attest_ab_fixtures
from artifact_attestation import (COMMIT, check, exact, git, parsed, proof_json,
                                  read_file, record, same, sha256, valid_hash)
from native_assets import load_gpt
from synthetic_responses import gam_wire_id, gam_wire_path

ENGINES = frozenset(('chromium', 'firefox', 'webkit'))
WEIGHTS = frozenset((0, 50, 100))
MAX_BYTES = 128 * 1024 * 1024
GUARD_MESSAGE = 'A/B startup held: reserved targeting or native ownership conflict. Remove the conflicting integration and reload.'
GUARD_EXPRESSION = re.compile(r'\bvar refresh = (function \(slots\) \{ verifyDispatch\(slots\); return nativeRefresh\.apply\(this, arguments\); \});')
OBSERVATIONS = frozenset(('requestedA', 'requestedB', 'executed', 'fallback', 'loadError', 'excluded', 'terminalFailure'))


def _binding(artifact):
    return {key: artifact[key] for key in ('runtimeSha256', 'sourceKind', 'mode',
        'effectiveConfigSha256', 'originalSnapshotSha256', 'sdkSha256')} | {
        'artifactKey': artifact['key'], 'program': 'ads.min.js',
        'programSha256': artifact['programHashes']['ads.min.js']}


def _identity(bundle):
    return (bundle['metadata']['mode'], bundle['arms']['A']['sdkProfile'],
            bundle['record']['loader']['version'])


def _required(bundle):
    weight, on = bundle['record']['trafficBPercent'], bundle['metadata']['mode'] == 'ON'
    if weight == 50:
        return {'forced-A', 'forced-B'} | ({'foreign-sdk'} if on else set())
    result = {'unforced-positive', 'reserved-identity-hold'}
    if weight == 100:
        result.add('arm-failure-fallback')
    if bundle['record']['loader']['version'] == '1.7.1':
        result.add('counted-audience')
    return result


def _private_network(receipt):
    parent = record(receipt.get('parentIsolation'), 'A/B parent isolation')
    check(parent.get('unchanged') is True and same(parent.get('before'), parent.get('after')),
          'A/B parent namespace/interfaces/routes changed')
    before_parent = record(parent['before'], 'A/B parent namespace')
    for kind, prefix in [('networkNamespace', 'net'), ('userNamespace', 'user')]:
        check(isinstance(before_parent.get(kind), str)
              and re.fullmatch(prefix + r':\[\d+\]', before_parent[kind]),
              'A/B parent namespace identity is malformed or missing')
    network = record(receipt.get('networkIsolation'), 'A/B private network')
    samples = [record(network.get(name), 'A/B network ' + name)
               for name in ('before', 'loopbackEnabled', 'after')]
    for sample, up in zip(samples, (False, True, True)):
        for kind, prefix in [('networkNamespace', 'net'), ('userNamespace', 'user')]:
            value = sample.get(kind)
            check(isinstance(value, str) and re.fullmatch(prefix + r':\[\d+\]', value)
                  and value != before_parent.get(kind) and value == samples[0].get(kind),
                  'A/B process lacks a distinct stable private namespace')
        check(sample.get('interfaces') == ['lo'] and sample.get('loopbackUp') is up
              and type(sample.get('loopbackFlags')) is int and sample['loopbackFlags'] & 8
              and bool(sample['loopbackFlags'] & 1) is up, 'A/B private loopback state differs')
        routes = sample.get('routes'); ipv6 = sample.get('ipv6Routes')
        check(isinstance(routes, str) and isinstance(ipv6, str)
              and sha256(routes.encode()) == sample.get('routesSha256')
              and sha256(ipv6.encode()) == sample.get('ipv6RoutesSha256'), 'A/B route bytes/hash differ')
        for line in routes.splitlines()[1:]:
            values = line.split()
            check(not values or len(values) >= 8 and values[0] == 'lo'
                  and int(values[1], 16) & 255 == 127 and int(values[2], 16) == 0,
                  'A/B process has an external IPv4 route')
        for line in ipv6.splitlines():
            values = line.split()
            if not values:
                continue
            check(len(values) == 10 and values[-1] == 'lo' and int(values[4], 16) == 0,
                  'A/B process has an external IPv6 route')
            destination, prefix, flags = int(values[0], 16), int(values[1], 16), int(values[8], 16)
            check(destination == 1 and prefix == 128 or destination == prefix == 0
                  and flags & 0x200 and not flags & 1, 'A/B process has a forwarding IPv6 route')


def _logical(slot, artifact):
    check(isinstance(slot, dict) and type(slot.get('object')) is int and slot['object'] > 0
          and isinstance(slot.get('nativeId'), str) and slot['nativeId']
          and isinstance(slot.get('ancestorIds'), list), 'A/B actual slot getter/ancestry missing')
    matches = [row for row in artifact['logicalBindings'].values()
               if row['domId'] in slot['ancestorIds'] and row['gamPath'] == slot.get('path')]
    check(len(matches) == 1, 'A/B native slot does not bind exactly one authored DOM/GAM path')
    check(matches[0]['code'] not in artifact['mode']['inactiveFormats'], 'A/B requested an inactive format')
    return matches[0]['code']


def _ledger(state, wire, artifact):
    calls, events = state.get('gamCalls'), state.get('gptEvents')
    check(isinstance(calls, list) and calls and isinstance(events, list) and isinstance(wire, list) and wire,
          'A/B native positive lacks actual handoff/event/wire evidence')
    handed, logical, captured = [], [], []
    native_bids = {}
    for bid in [*state.get('seenNativeBids', []), *state.get('nativeBids', [])]:
        if isinstance(bid.get('adId'), str):
            native_bids.setdefault(bid['adId'], set()).add(bid.get('nativeId'))
    def selectors(targeting, native):
        result = {key: value for key, value in targeting.items() if key.startswith('hb_adid')}
        for values in result.values():
            check(isinstance(values, list) and values and all(isinstance(value, str)
                  and native_bids.get(value) == {native} for value in values),
                  'A/B native bid selector belongs to a different or ambiguous actual native slot')
        return result
    handed_selectors, serialized_selectors = {}, {}
    for call in calls:
        check(call.get('returned') is True and call.get('error') is None
              and isinstance(call.get('slots'), list) and call['slots'], 'A/B native handoff did not return')
        for slot in call['slots']:
            logical.append(_logical(slot, artifact)); handed.append(slot['nativeId']); captured.append(slot)
            handed_selectors.setdefault(slot['nativeId'], []).append(selectors(slot['targeting'], slot['nativeId']))
    requested = [event['slot']['nativeId'] for event in events if event.get('type') == 'slotRequested']
    serialized = []
    for request in wire:
        check(request.get('idEncoding') == 'gpt-dom-id-utf16-prefix-30'
              and request.get('pathEncoding') in ('literal', 'gpt-sra-comma-to-colon')
              and isinstance(request.get('entries'), list) and request['entries'], 'A/B native wire codec missing')
        for entry in request['entries']:
            matches = {(slot['nativeId'], slot['path']) for slot in captured
                       if gam_wire_id(slot['nativeId']) == entry.get('wireId')
                       and gam_wire_path(slot['path'], request['pathEncoding']) == entry.get('wirePath')}
            check(len(matches) == 1, 'A/B wire slot/path is ambiguous or lacks an actual getter')
            native = next(iter(matches))[0]; serialized.append(native)
            serialized_selectors.setdefault(native, []).append(selectors(entry['targeting'], native))
    check(Counter(handed) == Counter(requested) == Counter(serialized),
          'A/B native handoff/requested/wire accounting differs')
    check(same(handed_selectors, serialized_selectors),
          'A/B per-native-slot ordered handoff and wire selector queues differ')
    check(any(event.get('type') == 'slotRenderEnded' and event.get('empty') is False for event in events),
          'A/B positive has no actual filled native GPT render')
    return {'handedSlots': len(handed), 'slotRequested': len(requested),
            'serializedSlots': len(serialized), 'logicalPositions': sorted(set(logical)), 'primaryTakeoverSlots': 0}


def _root_gate(row, bundle):
    source = bundle['original']['ads.js'].decode()
    matches = GUARD_EXPRESSION.findall(source)
    check(len(matches) == 1, 'Original A/B root must contain exactly one complete native dispatch gate')
    expression = matches[0]
    literal = b'A/B startup held: reserved targeting or native ownership conflict.'
    counts = {name: raw.count(literal) for name, raw in bundle['original'].items() if name.endswith('.js')}
    check(counts.get('ads.js') == 1 and all(count == 0 for name, count in counts.items() if name != 'ads.js'),
          'A/B guard literal is not unique to the original root')
    expected = {'rootSha256': sha256(bundle['original']['ads.js']), 'expectedExpression': expression,
        'actualExpression': expression, 'expressionSha256': sha256(expression.encode()), 'literalOccurrences': counts}
    check(same(row.get('rootGateProof'), expected)
          and row['observed'].get('nativeRefreshSource') == expression, 'A/B installed native gate differs from original expression')
    return expected


def _hold(row, bundle, artifact):
    observed, root = row['observed'], row['wrapperUrl']
    state, ab = observed['state'], observed['ab']
    check(row.get('inheritedTargeting') == [bundle['record']['testId']] and ab.get('keyConflict') is True
          and ab.get('exclusionReason') == 'excluded-key-conflict' and not row['wire']
          and all(not call.get('returned') for call in state['gamCalls']), 'A/B inherited identity was not held before GAM wire')
    positions = sorted({_logical(slot, artifact) for slot in state['nativeSlots']})
    check(positions and positions == row.get('logicalPositions'), 'Held A/B has no exact captured original positions')
    proof = _root_gate(row, bundle)
    arm_url = row['wrapperOrigin'] + '/original/' + bundle['record']['arms'][row['binding']['executedArm']]['path']
    details = [(value.get('message') or '') + '\n' + (value.get('stack') or '')
               for value in [*row.get('nativePageErrors', []), *observed['http'].get('exceptions', [])]]
    native_errors = row.get('nativeGuardErrors')
    check(isinstance(native_errors, list) and native_errors, 'A/B hold has no native error evidence')
    full = [detail for detail in details if GUARD_MESSAGE in detail
            and re.search(r'\bverifyDispatch(?:\s*\(|@)' + re.escape(root) + r':\d', detail)
            and re.search(r'\b(?:[A-Za-z_$][\w$]*\.)?refresh(?:\s*\(|@)' + re.escape(root) + r':\d', detail)
            and arm_url + ':' in detail]
    full += [value.get('error', '') for value in native_errors
             if GUARD_MESSAGE in value.get('error', '')
             and re.search(r'\bverifyDispatch(?:\s*\(|@)' + re.escape(root) + r':\d', value['error'])
             and re.search(r'\b(?:[A-Za-z_$][\w$]*\.)?refresh(?:\s*\(|@)' + re.escape(root) + r':\d', value['error'])
             and arm_url + ':' in value['error']]
    evidence = record(row.get('guardEvidence'), 'A/B native guard evidence')
    if evidence.get('evidenceKind') == 'exact-original-root-guard-stack':
        check(evidence.get('fullRootStackAvailable') is True and full, 'Claimed full A/B guard stack is missing')
        return None
    check(row['engine'] == 'webkit' and evidence.get('evidenceKind') == 'exact-root-gate-function-and-native-minarm-rethrow'
          and evidence.get('fullRootStackAvailable') is False and evidence.get('matchedPositiveRequired') is True
          and row.get('timerTransport') == 'unmodified-browser-wall-clock'
          and row.get('pendingElapsedWallClockMilliseconds', 0) >= 500 and not full,
          'Distinct A/B rethrow evidence must remain a truthful real-timer WebKit-only proof')
    rethrows = [detail for detail in details if detail.split('\n', 1)[0] == GUARD_MESSAGE
                and re.search(r'\bat dispatch \(' + re.escape(arm_url) + r':\d+:\d+\)', detail)]
    check(rethrows and any(value.get('channel') == 'native-webkit-minarm-rethrow'
                          and value.get('error') in rethrows for value in native_errors), 'WebKit actual minarm rethrow is missing')
    return {'row': row, 'proof': proof}


def _counting(row, bundle):
    config, measurement = bundle['record']['pageCounting'], row['observed']['measurement']
    meta = bundle['metadata']['counting']
    check(meta.get('registration') == 'unregistered-isolated-preparation-only', 'A/B counting registration scope changed')
    preparation, _ = proof_json(meta['capabilityRef'], Path(bundle['base']), 'Unregistered A/B count preparation')
    prepared = preparation['preparedCollection']
    check(same(preparation['config'], config) and prepared.get('record_id') is None
          and prepared.get('record_sha256') is None and prepared.get('zip_sha256') is None,
          'A/B count preparation was registered or differs from the original capability')
    check(row.get('transport') == 'strict-offline-synthetic-https-fulfill'
          and row['pageOrigin'] in config['origins'] and row['wrapperOrigin'] == row['pageOrigin']
          and row['pageOrigin'] == meta['audienceOrigin'] and urlsplit(config['endpoint']).scheme == 'https',
          'A/B counting lacks its exact declared synthetic HTTPS audience')
    requests = row.get('countingRequests')
    check(isinstance(requests, list) and requests and row['observed']['ab']['pageCounting'].get('acknowledgedSequence') is None
          and row['observed']['ab']['pageCounting'].get('revenueReady') is False, 'Synthetic A/B counting must never claim collector acceptance')
    assigned_at = int(datetime.fromisoformat(measurement['assignment']['at'].replace('Z', '+00:00')).timestamp() * 1000)
    sequences, observations = [], []
    for request in requests:
        payload = record(request.get('payload'), 'A/B browser count payload')
        exact(payload, ('schemaVersion', 'collectionId', 'capability', 'pageId', 'assigned', 'assignedAt', 'sequence', 'observations'), 'A/B count payload')
        check(type(payload['schemaVersion']) is int and payload['schemaVersion'] == 1
              and request.get('url') == config['endpoint'] and request.get('method') == 'POST'
              and request.get('origin') == row['pageOrigin'] and payload['collectionId'] == config['id']
              and payload['capability'] == config['capability'] and payload['pageId'] == measurement['pageId']
              and payload['assigned'] == row['observed']['ab']['originalVariant']
              and type(payload['assignedAt']) is int and payload['assignedAt'] == assigned_at
              and type(payload['sequence']) is int and payload['sequence'] >= 0
              and request.get('response') == {'status': 204, 'synthetic': True, 'collectorRegistered': False},
              'A/B count payload loses exact original capability/page/assignment lineage or synthetic scope')
        obs = payload['observations']; exact(obs, OBSERVATIONS, 'A/B count observations')
        check(all(type(obs[key]) is bool for key in OBSERVATIONS - {'executed'}) and obs['executed'] in (None, 'A', 'B'),
              'A/B count observation types differ')
        check(not any(obs[key] for key in ('fallback', 'loadError', 'excluded', 'terminalFailure')),
              'Healthy counted A/B reported an unrelated failure/fallback')
        sequences.append(payload['sequence']); observations.append(obs)
    selected = row['binding']['executedArm']
    final = {'requestedA': selected == 'A', 'requestedB': selected == 'B', 'executed': selected,
             'fallback': False, 'loadError': False, 'excluded': False, 'terminalFailure': False}
    check(sequences == sorted(sequences) and same(observations[-1], final)
          and all(not value['requested' + ('B' if selected == 'A' else 'A')]
                  and value['executed'] in (None, selected) for value in observations),
          'A/B counted emission never reached the actual native executed arm')


def _row(row, bundle, engine):
    check(row.get('schemaVersion') == 1 and type(row['schemaVersion']) is int
          and row.get('kind') == 'runtime341-original-ab-native-case' and row.get('engine') == engine
          and row.get('scope') == 'partial-original-ab-native' and row.get('fullAcceptance') is False
          and row.get('runtime341Qualified') is False and row.get('passed') is True
          and not row.get('error') and not row.get('nativeRandomSelectionRetries'), 'A/B row is incomplete or wrong-scope')
    check(isinstance(row.get('checks'), list) and row['checks']
          and all(value.get('passed') is True for value in row['checks']), 'A/B driver did not complete its own assertions')
    name, binding = row['case'], row['binding']; selected = binding.get('executedArm')
    check(name in _required(bundle) and selected in ('A', 'B') and row['mode'] == bundle['metadata']['mode'], 'A/B case/mode/executed arm differs')
    expected = {'source': _binding(bundle['arms']['B' if name == 'forced-B' else 'A']),
        'zipSha256': bundle['zipSha256'], 'recordSha256': bundle['recordSha256'],
        'rootSha256': sha256(bundle['original']['ads.js']), 'loader': bundle['record']['loader'],
        'experimentId': bundle['record']['id'], 'testId': bundle['record']['testId'],
        'executedArm': selected, 'executedSource': _binding(bundle['arms'][selected])}
    check(same(binding, expected), 'A/B row does not bind exact original root/record/minified arm/source/SDK')
    check(isinstance(row.get('runId'), str) and row['runId'] and row.get('originalBytesUnchanged') is True
          and row.get('collectorRegistered') is False and row.get('collectorAcceptanceQualified') is False, 'A/B original/run/counting scope differs')
    observed = record(row.get('observed'), 'A/B final native observation'); state = observed['state']; ab = observed['ab']
    pending_snapshot = record(row.get('pending'), 'A/B pending CMP checkpoint'); pending = pending_snapshot['state']
    check(not pending['calls'] and not pending['auctions'] and not pending['gamCalls'], 'A/B pending CMP dispatched native demand')
    if row['mode'] == 'ON':
        pending_root = record(pending_snapshot.get('root'), 'A/B pending root SDK lease')
        check(pending_root['lease'].get('status') == 'idle' and pending_root['lease'].get('requests') == 0
              and not any(load['src'] == row['wrapperOrigin'] + '/original/prebid.js'
                          for load in pending_snapshot['http']['loads']), 'Pending CMP loaded or requested the root native SDK')
    check(ab.get('runtimeStarted') is True and ab.get('executionArm') == selected and ab.get('release') == bundle['record']['id']
          and ab.get('testId') == bundle['record']['testId'] and ab.get('scriptSha256') == binding['executedSource']['programSha256'],
          'A/B native selected runtime identity differs')
    artifact = bundle['arms'][selected]; resources = row.get('resources'); loads = observed['http']['loads']
    check(isinstance(resources, list), 'A/B resource ledger missing')
    for resource in resources:
        if resource.get('kind') in ('root', 'arm', 'sdk', 'foreign-sdk'):
            member = 'prebid.js' if resource['kind'] == 'foreign-sdk' else resource.get('member')
            check(member in bundle['original'] and resource.get('sha256') == sha256(bundle['original'][member])
                  and resource.get('byteSize') == len(bundle['original'][member]), 'A/B resource bytes differ from the exact original member')
    roots = [r for r in resources if r.get('kind') == 'root']; sdks = [r for r in resources if r.get('kind') == 'sdk']
    check(len(roots) == 1 and roots[0]['member'] == 'ads.js' and roots[0]['sha256'] == binding['rootSha256']
          and roots[0]['byteSize'] == len(bundle['original']['ads.js']) and roots[0]['url'] == row['wrapperUrl'], 'A/B root resource is not exact original bytes')
    check(row['wrapperUrl'] == row['wrapperOrigin'] + '/original/ads.js'
          and row.get('nonce') == 'qa341-original-ab-' + name, 'A/B root base URL/declared nonce differs')
    arm_url = row['wrapperOrigin'] + '/original/' + bundle['record']['arms'][selected]['path']
    check(any(value['src'] == arm_url and value['integrity'] == bundle['record']['arms'][selected]['integrity']
              and value['crossOrigin'] == 'anonymous' and value['nonce'] == row['nonce'] for value in loads), 'Actual A/B minarm load lacks exact SRI/CORS/nonce')
    forced = name in ('forced-A', 'forced-B', 'foreign-sdk')
    events = observed['measurement']['events']
    if forced:
        wanted = 'B' if name == 'forced-B' else 'A'
        check(selected == wanted and ab.get('variant') == wanted and ab.get('originalVariant') is None
              and ab.get('status') == 'forced' and not ab.get('fallback') and not ab.get('fallbackRequested')
              and not any(event.get('type') == 'assignment' for event in events)
              and any(event.get('type') == 'qa-forced' and event.get('arm') == wanted for event in events)
              and not row.get('countingRequests'), 'Forced A/B entered random assignment/counting/fallback')
    else:
        wanted = 'A' if bundle['record']['trafficBPercent'] == 0 else 'B'
        check(ab.get('originalVariant') == wanted and observed['measurement']['assignment']['variant'] == wanted
              and len([event for event in events if event.get('type') == 'assignment' and event.get('variant') == wanted]) == 1,
              'Unforced A/B did not retain genuine original weighted assignment')
        _root_gate(row, bundle)
    if name == 'arm-failure-fallback':
        check(selected == 'A' and ab.get('originalVariant') == 'B' and ab.get('fallback') is True and ab.get('fallbackRequested') is True
              and len(row.get('transportFailures', [])) == 1
              and row['transportFailures'][0]['member'] == bundle['record']['arms']['B']['path']
              and row['transportFailures'][0].get('input') == 'actual-arm-network-abort'
              and any(event.get('type') == 'arm-failed' and event.get('arm') == 'B' for event in events), 'A/B actual B failure did not execute original control A')
    elif name not in ('reserved-identity-hold',) and not forced:
        check(selected == wanted and not ab.get('fallback'), 'A/B unforced positive unexpectedly changed arms')
    hold = _hold(row, bundle, artifact) if name == 'reserved-identity-hold' else None
    if name != 'reserved-identity-hold':
        ledger = _ledger(state, row['wire'], artifact)
        check(same(ledger, row.get('nativeLedger')), 'A/B declared native ledger differs from recomputed accounting')
        check(not ab.get('keyConflict') and ab.get('exclusionReason') is None, 'A/B positive has an identity exclusion')
        for wire in row['wire']:
            if forced:
                check('Variant' not in wire['page'] and 'VersionId' not in wire['page'], 'Forced A/B visit polluted measured GAM assignment')
            else:
                check(wire['page'].get('Variant') == [ab['originalVariant']] and wire['page'].get('VersionId') == [binding['testId']], 'A/B GAM page targeting lost original assigned lineage')
    on = bundle['metadata']['mode'] == 'ON'; lease = (state.get('runtime', {}).get('readiness') or {}).get('sdk')
    if on:
        root = record(observed.get('root'), 'A/B shared original SDK root'); sdk = bundle['record']['nativeBootstrap']
        check(root.get('baseUrl') == row['wrapperUrl'] and root.get('nonce') == row['nonce']
              and root.get('frozen') is True and root.get('installedSame') is True and same(root.get('lease'), lease), 'A/B arm lacks immutable shared original root lease')
        for key in ('version', 'sha256', 'byteSize', 'integrity', 'asset', 'namespace'):
            check(lease.get(key) == sdk[key], 'A/B root SDK lease descriptor differs: ' + key)
        check(lease.get('url') == row['wrapperOrigin'] + '/original/prebid.js', 'A/B SDK path is not adjacent to root')
        if name == 'foreign-sdk':
            foreign = [value for value in resources if value.get('kind') == 'foreign-sdk']
            check(not sdks and len(foreign) == 1 and foreign[0]['sha256'] == sdk['sha256']
                  and lease.get('status') == 'unavailable' and lease.get('reason') == 'foreign-sdk' and lease.get('requests') == 0
                  and not state['calls'] and not state['auctions'] and not row['bidderRequests'], 'A/B foreign native SDK was adopted or auctioned')
            readable = read_file(Path(artifact['filesDir'])/'ads.js', expected=artifact['programHashes']['ads.js']).decode()
            puc = re.findall(r'\bvar PUC_VERSION\s*=\s*("[^"\r\n]+")\s*;', readable)
            check(len(puc) == 1 and state.get('prebidVersion') in (sdk['version'], 'v' + sdk['version']), 'Foreign native metadata is not bound to original SDK')
            for wire in row['wire']:
                for entry in wire['entries']:
                    values = {key: value for key, value in entry['targeting'].items() if key.startswith('hb_')}
                    check(set(values) <= {'hb_ver', 'hb_version'} and all(value == ([state['prebidVersion']] if key == 'hb_version' else [json.loads(puc[0])]) for key, value in values.items()), 'Foreign-SDK GAM fallback used fabricated native bid targeting')
        else:
            check(len(sdks) == 1 and sdks[0]['url'] == lease['url'] and sdks[0]['sha256'] == sdk['sha256']
                  and sdks[0]['byteSize'] == sdk['byteSize'] and lease.get('status') == 'ready' and lease.get('requests') == 1,
                  'A/B actual original SDK did not load once from adjacent root')
            check(any(load['src'] == lease['url'] and load['integrity'] == sdk['integrity'] and load['crossOrigin'] == 'anonymous'
                      and load['nonce'] == row['nonce'] for load in loads), 'A/B SDK load event lacks original SRI/CORS/root nonce')
            check(state.get('instrumentation') == {'requestHook': 'actual-native-before', 'nativeRequestPointerUnchanged': True}
                  and state['calls'] and state['auctions'] and state['ends'] and row['bidderRequests'], 'A/B native SDK method or real SSP auction completion is missing')
            if name != 'reserved-identity-hold':
                rendered = {(bid['nativeId'], bid['adId']) for bid in state['seenNativeBids'] if bid.get('status') == 'rendered'}
                actual_renders = {(value['bid']['nativeId'], value['adId']) for value in state['renders']
                                  if value.get('bid', {}).get('adId') == value.get('adId')}
                for call in state['gamCalls']:
                    for slot in call['slots']:
                        selected_ids = slot['targeting'].get('hb_adid')
                        check(isinstance(selected_ids, list) and len(selected_ids) == 1
                              and (slot['nativeId'], selected_ids[0]) in rendered & actual_renders,
                              'A/B GAM selected/rendered native bid identity crosses an actual native slot')
    else:
        check(not sdks and observed.get('root') is None and not state['calls'] and not state['auctions'] and not row['bidderRequests'], 'A/B OFF loaded or waited for native SDK demand')
    if name == 'counted-audience':
        _counting(row, bundle)
    else:
        check(not row.get('countingRequests'), 'A/B undeclared audience emitted collector traffic')
        check(row.get('transport') == 'genuine-two-port-loopback-http', 'A/B ordinary native case lacks genuine HTTP transport')
        page, wrapper = urlsplit(row['pageOrigin']), urlsplit(row['wrapperOrigin'])
        check(page.scheme == wrapper.scheme == 'http' and page.hostname == wrapper.hostname == '127.0.0.1'
              and page.port != wrapper.port, 'A/B native page/CDN transport is not two private origins')
        actual = row['httpRequests']['secondOrigin']
        for resource in resources:
            if resource['kind'] in ('root', 'arm', 'sdk', 'foreign-sdk') and not any(f.get('url') == resource['url'] for f in row['transportFailures']):
                events_http = [event for event in actual if event['path'] == urlsplit(resource['url']).path]
                check(events_http and all(event.get('status') == 200 and event.get('sha256') == resource['sha256']
                      and event.get('byteSize') == resource['byteSize'] and event.get('accessControlAllowOrigin') == row['pageOrigin'] for event in events_http), 'A/B actual HTTP member bytes/CORS do not match original resource')
    check(not [error for error in state['errors'] if name != 'reserved-identity-hold' or 'startup held' not in error]
          and not [error for error in row['errors'] if name != 'reserved-identity-hold' or 'startup held' not in error], 'A/B has an unexpected native error')
    return hold


def _webkit_pairs(holds, rows):
    for hold in holds:
        negative, proof = hold['row'], hold['proof']; binding = negative['binding']
        matches = [positive for positive in rows if positive['engine'] == 'webkit'
            and positive['case'] in ('unforced-positive', 'arm-failure-fallback')
            and positive['transport'] == 'genuine-two-port-loopback-http'
            and all(positive['binding'][key] == binding[key] for key in ('zipSha256', 'recordSha256', 'rootSha256', 'experimentId', 'testId', 'executedArm', 'executedSource'))
            and same(positive.get('rootGateProof'), proof) and positive['observed']['state']['gamCalls'] and positive['wire']]
        check(len(matches) == 1, 'WebKit A/B minarm rethrow lacks one successful same-original native positive')
        positive, evidence = matches[0], negative['guardEvidence']
        check(evidence.get('matchedPositiveRunId') == positive['runId']
              and evidence.get('matchedPositiveWireSha256') == sha256(json.dumps(positive['wire'], sort_keys=True, separators=(',', ':')).encode()), 'WebKit A/B positive run/wire hash pairing differs')


def qualify_runtime341_ab(bundle_fixture_paths, engine_refs, expected_runtime_sha256, *, harness_root, harness_head, private_reference_zip=None):
    """Recompute the fixed three-engine/120-case cohort or fail closed."""
    check(valid_hash(expected_runtime_sha256) and isinstance(harness_head, str) and COMMIT.fullmatch(harness_head), 'Choose exact A/B source/harness pins')
    check(isinstance(bundle_fixture_paths, (list, tuple)) and len(bundle_fixture_paths) == 3, 'All three A/B weight fixture groups are required')
    fixtures = [attest_ab_fixtures(path, private_reference_zip=private_reference_zip) for path in bundle_fixture_paths]
    source = fixtures[0]['arms']['source']; identity = {'runtimeId': source['pin']['runtimeId'], 'version': source['pin']['runtimeVersion'], 'runtimeSha256': source['runtimeSha256'], 'sourceHead': source['sourceHead']}
    check(identity['runtimeId'] == 'ad-runtime-3.41.0' and identity['version'] == '3.41.0' and identity['runtimeSha256'] == expected_runtime_sha256, 'A/B original source differs from expected runtime')
    groups, bundles = {}, {}
    for fixture in fixtures:
        other_source = fixture['arms']['source']
        check(same({key: value for key, value in other_source.items() if key != 'proofs'},
                   {key: value for key, value in source.items() if key != 'proofs'})
              and {key: value['sha256'] for key, value in other_source['proofs'].items()}
              == {key: value['sha256'] for key, value in source['proofs'].items()},
              'A/B original groups have different source witnesses')
        check(all(type(bundle['record']['trafficBPercent']) is int for bundle in fixture['bundles']), 'A/B weights must be exact integers')
        weights = {bundle['record']['trafficBPercent'] for bundle in fixture['bundles']}
        check(len(weights) == 1 and next(iter(weights)) in WEIGHTS, 'A/B fixture has mixed or unsupported original weights')
        weight = next(iter(weights)); check(weight not in groups, 'Duplicate A/B weight fixture group'); groups[weight] = fixture
        expected = {('ON', 'feature1134', loader) for loader in ('1.7.0', '1.7.1')} | {('OFF', None, loader) for loader in ('1.7.0', '1.7.1')}
        if weight == 50:
            expected |= {('ON', 'reference1111', loader) for loader in ('1.7.0', '1.7.1')}
        check(len(fixture['bundles']) == len(expected) and {_identity(bundle) for bundle in fixture['bundles']} == expected, 'A/B public/private/OFF loader obligations differ')
        for bundle in fixture['bundles']:
            key = bundle['metadata']['key']; check(key not in bundles, 'Duplicate original A/B bundle key'); bundles[key] = bundle
    check(set(groups) == WEIGHTS, 'A/B original 0/50/100 cohorts are missing')
    root = Path(harness_root).resolve()
    names = [name for name in git(root, 'ls-tree', '-r', '--name-only', harness_head).decode().splitlines()
             if name.startswith('tests/runtime341/') and name.endswith(('.py', '.js', '.mjs'))
             or name.startswith('scripts/verify-runtime341-') and name.endswith('.py')
             or name in ('scripts/check-runtime341-native-qualification.py', 'scripts/seal-runtime341-native.py')]
    check({'tests/runtime341/artifact_ab.py', 'tests/runtime341/native_observer.js', 'scripts/verify-runtime341-artifact-ab.py'} <= set(names), 'A/B harness closure is incomplete')
    hashes = {name: sha256(read_file(root/name)) for name in sorted(names)}
    for name, digest in hashes.items():
        check(sha256(git(root, 'show', harness_head + ':' + name)) == digest, 'Current A/B harness differs from committed witness: ' + name)
    gpt_assets, gpt_pin = load_gpt(root)
    check(isinstance(engine_refs, (list, tuple)) and len(engine_refs) == 9, 'Nine exact A/B engine/weight receipts are required')
    expected_rows = {(engine, key, case) for engine in ENGINES for key, bundle in bundles.items() for case in _required(bundle)}
    check(len(expected_rows) == 120, 'Validator-owned A/B cohort is not exactly 120 cases')
    consumed, seen_runs, seen_receipts, holds, rows, references = set(), set(), set(), [], [], []
    fixtures_by_hash = {fixture['fixturesSha256']: fixture for fixture in fixtures}
    for reference in engine_refs:
        exact(reference, ('engine', 'path', 'sha256'), 'A/B native receipt reference'); engine = reference['engine']
        check(engine in ENGINES, 'Unknown A/B native browser engine')
        path = Path(reference['path']).resolve(); raw = read_file(path, expected=reference['sha256'], maximum=MAX_BYTES)
        receipt = record(parsed(raw, 'A/B native receipt'), 'A/B native receipt'); fixture = fixtures_by_hash.get(receipt.get('fixturesSha256'))
        check(fixture is not None and receipt.get('armFixturesSha256') == fixture['arms']['fixturesSha256'] and same(receipt.get('source'), identity), 'A/B engine receipt source/original fixture differs')
        weight = fixture['bundles'][0]['record']['trafficBPercent']; pair = (engine, weight)
        check(pair not in seen_receipts, 'Duplicate A/B engine/weight receipt'); seen_receipts.add(pair)
        check(receipt.get('schemaVersion') == 1 and type(receipt['schemaVersion']) is int
              and receipt.get('kind') == 'runtime341-original-ab-native-evidence' and receipt.get('scope') == 'partial-original-ab-native'
              and receipt.get('engine') == engine and receipt.get('status') == 'PASS'
              and type(receipt.get('processExitCode')) is int and receipt['processExitCode'] == 0
              and receipt.get('runtime341Qualified') is False and receipt.get('fullAcceptance') is False
              and receipt.get('collectorRegistered') is False and receipt.get('collectorAcceptanceQualified') is False
              and receipt.get('harnessUnchanged') is True and receipt.get('harnessSha256') == hashes == receipt.get('harnessAfterSha256'), 'A/B receipt scope/process/harness proof differs')
        _private_network(receipt)
        cases = receipt.get('cases'); check(isinstance(cases, list) and len(cases) == {0: 10, 50: 16, 100: 14}[weight]
            and type(receipt.get('total')) is int and type(receipt.get('passed')) is int
            and receipt['total'] == len(cases) == receipt['passed'], 'A/B native engine/weight case count differs')
        for row in cases:
            key, name = row.get('bundleKey'), row.get('case'); obligation = (engine, key, name)
            check(key in bundles and bundles[key] in fixture['bundles'] and obligation in expected_rows and obligation not in consumed,
                  'A/B receipt has an unknown, duplicate or misplaced native case')
            check(row.get('runId') not in seen_runs and row.get('browserVersion') == receipt.get('browserVersion') and receipt.get('browserVersion'), 'A/B native run identity/browser version differs')
            seen_runs.add(row['runId']); consumed.add(obligation)
            check(same(row.get('gptPin'), gpt_pin), 'A/B actual GPT fixture pin differs')
            gpt_resources = [resource for resource in row['resources'] if resource.get('kind') == 'gpt']
            check(gpt_resources and all(resource.get('url') in gpt_assets
                  and resource.get('sha256') == sha256(gpt_assets[resource['url']])
                  and resource.get('byteSize') == len(gpt_assets[resource['url']]) for resource in gpt_resources),
                  'A/B native GPT resource bytes differ from the reviewed offline fixture')
            hold = _row(row, bundles[key], engine)
            if hold:
                holds.append(hold)
            rows.append(row)
        references.append({'engine': engine, 'weight': weight, 'path': str(path), 'sha256': sha256(raw), 'cases': len(cases)})
    check(consumed == expected_rows and seen_receipts == {(engine, weight) for engine in ENGINES for weight in WEIGHTS}, 'A/B fixed native coverage is incomplete')
    _webkit_pairs(holds, rows)
    return {'schemaVersion': 1, 'kind': 'runtime341-ab-cohort-qualification', 'status': 'PASS', 'completed': True,
        'scope': 'independent-original-ab-native-cohort', 'runtime341Qualified': False, 'fullAcceptance': False,
        'source': identity, 'harness': {'sourceRoot': str(root), 'sourceHead': harness_head, 'files': hashes},
        'fixtures': [{'path': fixture['fixturesPath'], 'sha256': fixture['fixturesSha256']} for fixture in fixtures],
        'engines': references, 'total': len(consumed), 'webkitDistinctGuardPairs': len(holds),
        'collectorRegistered': False, 'collectorAcceptanceQualified': False,
        'limits': ['Original root/minified-arm native cohort only; no hosted TEST, publisher deployment, collector acceptance, revenue or whole-version qualification.']}
