"""Independent original-program/native revenue cohort qualification.

No runner predicate is imported. Source, original packages, captured harness
bytes, native slot/bid/wire identities, response metadata, counters, clocks and
geometry are recomputed. This bounded cohort never establishes revenue uplift.
"""
from collections import Counter
import json
import math
from pathlib import Path
import re

from artifact_attestation import (COMMIT, attest_artifact, attest_fixtures, attest_source, check, exact, git,
    parsed, read_file, record, same, sha256, valid_hash)
from artifact_browser import fixture_page
from native_assets import load_gpt
from synthetic_responses import filled_gam_response, gam_wire_id, gam_wire_path

ENGINES = frozenset(('chromium', 'firefox', 'webkit'))
PROGRAMS = frozenset(('ads.js', 'ads.min.js'))
CASES = {'revenue-advertiser-exclusion': 'on-refresh-exclude-advertiser',
    'revenue-line-item-exclusion': 'on-refresh-exclude-line-item',
    'revenue-unknown-metadata': 'on-refresh-exclude-advertiser',
    'revenue-batch-window': 'on-refresh', 'revenue-adaptive-lazy': 'on-lazy'}
ENTRY_PATHS = ('scripts/verify-runtime341-revenue-native.py', 'tests/runtime341/revenue_scenarios.py')
ORIGIN = 'https://qa341-artifact.example.invalid'
METADATA_FIELDS = {'creativeId': 14, 'lineItemId': 15, 'advertiserId': 16, 'campaignId': 17}
OFF_CASES = {'off-revenue-advertiser-exclusion': 'off-refresh-exclude-advertiser',
    'off-revenue-line-item-exclusion': 'off-refresh-exclude-line-item',
    'off-revenue-unknown-metadata': 'off-refresh-exclude-advertiser'}
OFF_ENTRY_PATHS = ('scripts/verify-runtime341-revenue-off-native.py', 'tests/runtime341/revenue_off_scenarios.py')


def _number(value):
    return type(value) in (int, float) and math.isfinite(value)


def _binding(artifact, program):
    return {key: artifact[key] for key in ('runtimeSha256', 'sourceKind', 'mode',
        'effectiveConfigSha256', 'originalSnapshotSha256', 'sdkSha256')} | {
        'artifactKey': artifact['key'], 'program': program, 'programSha256': artifact['programHashes'][program]}


def _network(receipt):
    parent = record(receipt.get('parentIsolation'), 'Revenue parent isolation')
    check(parent.get('unchanged') is True and same(parent.get('before'), parent.get('after')), 'Revenue parent network changed')
    network = record(receipt.get('networkIsolation'), 'Revenue private network')
    samples = [record(network.get(key), 'Revenue network ' + key) for key in ('before', 'after')]
    for kind, prefix in [('networkNamespace', 'net'), ('userNamespace', 'user')]:
        value = parent['before'].get(kind)
        check(isinstance(value, str) and re.fullmatch(prefix + r':\[\d+\]', value), 'Revenue parent namespace malformed')
        check(samples[0].get(kind) == samples[1].get(kind) != value and isinstance(samples[0].get(kind), str)
              and re.fullmatch(prefix + r':\[\d+\]', samples[0][kind]), 'Revenue process lacks distinct stable private namespaces')
    for sample in samples:
        check(sample.get('interfaces') == ['lo'] and sample.get('loopbackUp') is False
              and type(sample.get('loopbackFlags')) is int and sample['loopbackFlags'] & 8
              and not sample['loopbackFlags'] & 1, 'Revenue process must retain loopback DOWN')
        for key, digest in [('routes', 'routesSha256'), ('ipv6Routes', 'ipv6RoutesSha256')]:
            check(isinstance(sample.get(key), str) and sha256(sample[key].encode()) == sample.get(digest), 'Revenue route bytes/hash disagree')
        for line in sample['routes'].splitlines()[1:]:
            values = line.split()
            check(not values or len(values) >= 8 and values[0] == 'lo' and int(values[1], 16) & 255 == 127
                  and int(values[2], 16) == 0, 'Revenue process has a foreign IPv4 route')
        for line in sample['ipv6Routes'].splitlines():
            values = line.split()
            if values:
                check(len(values) == 10 and values[-1] == 'lo' and int(values[4], 16) == 0, 'Revenue process has an external IPv6 route')
                destination, prefix, flags = int(values[0], 16), int(values[1], 16), int(values[8], 16)
                check(destination == 1 and prefix == 128 or destination == prefix == 0 and flags & 0x200 and not flags & 1,
                      'Revenue process has a forwarding IPv6 route')


def _logical(slot, artifact):
    check(type(slot.get('object')) is int and slot['object'] > 0 and isinstance(slot.get('nativeId'), str)
          and isinstance(slot.get('ancestorIds'), list), 'Revenue actual native slot getter/ancestry missing')
    matches = [value['code'] for value in artifact['logicalBindings'].values()
               if value['domId'] in slot['ancestorIds'] and value['gamPath'] == slot.get('path')]
    check(len(matches) == 1 and matches[0] not in artifact['mode']['inactiveFormats'], 'Revenue native slot does not bind an active original D/GAM path')
    return matches[0]


def _slot_identity(slot):
    return (slot.get('object'), slot.get('nativeId'), slot.get('path'), tuple(slot.get('ancestorIds', [])))


def _owned(state, logical):
    rows = [row for row in state['runtime']['publisher']['slots'] if row.get('logicalId') == logical and row.get('current') is True]
    check(len(rows) == 1 and type(rows[0].get('generation')) is int and rows[0]['generation'] > 0, 'Revenue current native generation is ambiguous')
    return rows[0]['nativeId']


def _cycles(state, logical):
    rows = [row for row in state['runtime']['revenue']['positions'] if row.get('id') == logical]
    check(len(rows) == 1 and type(rows[0].get('cycles')) is int and rows[0]['cycles'] >= 0, 'Revenue cycle counter missing')
    return rows[0]['cycles']


def _native(state, wire, artifact, bidder_requests):
    check(not state.get('errors') and state.get('instrumentation') ==
          {'requestHook': 'actual-native-before', 'nativeRequestPointerUnchanged': True}, 'Revenue native observer replaced SDK method or recorded errors')
    check(state.get('calls') and state.get('auctions') and state.get('ends'), 'Revenue actual native auction did not complete')
    sdk = state['runtime']['readiness']['sdk']; expected = artifact['nativeBootstrap']
    check(sdk.get('status') == 'ready' and sdk.get('requests') == 1 and sdk.get('url') == ORIGIN + '/original/prebid.js'
          and all(sdk.get(key) == expected[key] for key in ('version', 'sha256', 'byteSize', 'integrity')), 'Revenue native lease differs from exact original SDK')
    auction_ids = [call.get('auctionId') for call in state['calls']]
    check(len(auction_ids) == len(set(auction_ids)) and all(isinstance(value, str) and value for value in auction_ids)
          and [value.get('auctionId') for value in state['auctions']] == auction_ids
          and [value.get('auctionId') for value in state['ends']] == auction_ids,
          'Revenue actual request/auction/end identities differ')
    native_auctions, auction_epochs = {}, {}
    for call, auction, end in zip(state['calls'], state['auctions'], state['ends']):
        ids = [unit['nativeId'] for unit in call['units']]
        consent = call['context']['readiness']['consent']
        check(ids and len(ids) == len(set(ids)) and ids == auction.get('nativeIds') == end.get('nativeIds')
              and all(_number(value.get('at')) for value in (call, auction, end))
              and call['at'] <= auction['at'] <= end['at'] and consent.get('ready') is True and consent.get('phase') == 'decision-ready'
              and type(consent.get('epoch')) is int and consent['epoch'] > 0,
              'Revenue real native auction membership/clock/consent differs')
        auction_epochs[call['auctionId']] = consent['epoch']
        for native in ids: native_auctions.setdefault(native, []).append((call['auctionId'], end['at']))
    bid_requests = {(request.get('bidder'), impression) for request in bidder_requests
                    for impression in request.get('impressionIds', [])}
    check(bid_requests and state['responses'] and all((bid.get('bidder'), bid.get('requestId')) in bid_requests
          and bid.get('auctionId') in auction_ids for bid in state['responses']),
          'Revenue actual native responses lack corresponding serialized SSP impressions')
    response_identity = lambda bid: tuple(bid.get(key) for key in ('object', 'nativeId', 'adId', 'auctionId', 'requestId', 'bidder'))
    responses = {response_identity(bid) for bid in state['responses']}
    check(state['seenNativeBids'] and all(response_identity(bid) in responses for bid in state['seenNativeBids']),
          'Revenue native bid object/identity differs from actual SDK response event')
    bids = {}; rendered = {(bid.get('nativeId'), bid.get('adId')) for bid in state['seenNativeBids'] if bid.get('status') == 'rendered'}
    by_ad = {bid['adId']: bid for bid in state['seenNativeBids']}
    actual_rendered = {(render.get('bid', {}).get('nativeId'), render.get('adId')) for render in state['renders']
                       if render.get('bid', {}).get('adId') == render.get('adId') and render.get('hasDocument') is True
                       and response_identity(render['bid']) in responses}
    for bid in [*state.get('seenNativeBids', []), *state.get('nativeBids', [])]:
        if isinstance(bid.get('adId'), str): bids.setdefault(bid['adId'], set()).add(bid.get('nativeId'))
    def selectors(targeting, native):
        result = {key: value for key, value in targeting.items() if key.startswith('hb_adid')}
        for values in result.values():
            check(isinstance(values, list) and values and all(isinstance(value, str) and bids.get(value) == {native} for value in values), 'Revenue native bid selector crosses actual native identity')
        return result
    handed, native_slots, counts, handed_maps, handed_auctions = [], [], Counter(), {}, {}
    for call in state['gamCalls']:
        consent = call['context']['readiness']['consent']
        check(call.get('returned') is True and call.get('error') is None and call.get('slots'), 'Revenue native GAM handoff did not return')
        check(consent.get('ready') is True and consent.get('phase') == 'decision-ready'
              and type(consent.get('epoch')) is int and consent['epoch'] > 0, 'Revenue native GAM handoff lacks a ready actual CMP decision')
        for slot in call['slots']:
            logical = _logical(slot, artifact); native = slot['nativeId']
            check(_owned(state, logical) == native, 'Revenue handoff references a retired native generation')
            handed.append(native); native_slots.append(slot); counts[logical] += 1
            chosen = slot['targeting'].get('hb_adid')
            check(isinstance(chosen, list) and len(chosen) == 1 and (native, chosen[0]) in rendered & actual_rendered,
                  'Revenue actual GAM selection/rendered native bid belongs to another N')
            selected = by_ad[chosen[0]]
            check(consent['epoch'] == auction_epochs.get(selected['auctionId']), 'Revenue consent changed between actual native auction and GAM handoff')
            handed_auctions.setdefault(native, []).append((selected['auctionId'], call['at']))
            handed_maps.setdefault(native, []).append(selectors(slot['targeting'], native))
    check(handed, 'Revenue positive lacks native GAM handoffs')
    requested, requested_maps, filled_maps = [], {}, {}
    captured_identities = {_slot_identity(slot) for slot in native_slots}
    for event in state['gptEvents']:
        _logical(event['slot'], artifact)
        check(_slot_identity(event['slot']) in captured_identities,
              'Revenue actual GPT event getter object/native/path/ancestry differs from its handoff')
        if event.get('type') == 'slotRequested':
            native = event['slot']['nativeId']; requested.append(native)
            requested_maps.setdefault(native, []).append(selectors(event['slot']['targeting'], native))
        if event.get('type') == 'slotRenderEnded' and event.get('empty') is False:
            native = event['slot']['nativeId']
            filled_maps.setdefault(native, []).append(selectors(event['slot']['targeting'], native))
    serialized, wire_maps, wire_slots = [], {}, []
    for request in wire:
        check(request.get('idEncoding') == 'gpt-dom-id-utf16-prefix-30'
              and request.get('pathEncoding') in ('literal', 'gpt-sra-comma-to-colon') and request.get('entries'), 'Revenue actual GAM wire codec missing')
        for entry in request['entries']:
            matches = {(slot['nativeId'], slot['path']) for slot in native_slots
                if gam_wire_id(slot['nativeId']) == entry.get('wireId') and gam_wire_path(slot['path'], request['pathEncoding']) == entry.get('wirePath')}
            check(len(matches) == 1, 'Revenue serialized native ID/path is ambiguous')
            native, path = next(iter(matches)); serialized.append(native); wire_slots.append((native, path, entry))
            wire_maps.setdefault(native, []).append(selectors(entry['targeting'], native))
    check(Counter(handed) == Counter(requested) == Counter(serialized) and same(handed_maps, wire_maps)
          and same(handed_maps, requested_maps) and same(handed_maps, filled_maps),
          'Revenue same-N handoff/requested/wire selectors or accounting disagree')
    check(set(native_auctions) == set(handed_auctions) and all(
          len(native_auctions[native]) == len(handed_auctions[native])
          and all(auction == selected and ended_at <= handed_at for (auction, ended_at), (selected, handed_at)
                  in zip(native_auctions[native], handed_auctions[native])) for native in native_auctions),
          'Revenue same-N actual native auctions and selected GAM handoff sequence differ')
    for logical, count in counts.items():
        check(_cycles(state, logical) == count, 'Revenue cycle counter differs from actual same-position handoffs')
    filled = Counter(event['slot']['nativeId'] for event in state['gptEvents'] if event.get('type') == 'slotRenderEnded' and event.get('empty') is False)
    check(filled == Counter(handed), 'Revenue actual filled native renders differ from same-N handoffs')
    return counts, wire_slots


def _checkpoint(row, key, artifact):
    value = record(row['checkpoints'].get(key), 'Revenue checkpoint ' + key)
    check(_number(value.get('at')) and _number(value.get('performanceNow')) and value['performanceNow'] >= 0, 'Revenue simultaneous clocks missing')
    counts, slots = _native(value['state'], value['wire'], artifact, value['bidderRequests'])
    return value, counts, slots


def _metadata(row, artifact, wire_slots):
    records = row['metadataResponses']; events = row['metadataEvents']; primary = artifact['roles']['primaryLogicalId']
    check(len(records) == len(wire_slots) == len(events), 'Revenue actual metadata response/getter/event counts differ')
    by_ad = {bid['adId']: bid for bid in row['state']['seenNativeBids']}
    for response, (native, path, entry), event in zip(records, wire_slots, events):
        logical = next(key for key, binding in artifact['logicalBindings'].items() if binding['gamPath'] == path)
        values = {'creativeId': 717171, 'campaignId': 616161,
                  'advertiserId': 424242 if logical == primary else 424243,
                  'lineItemId': 515151 if logical == primary else 515152}
        check(response.get('nativeId') == event.get('nativeId') == native and response.get('path') == event.get('path') == path
              and same(response.get('values'), values) and event.get('empty') is False
              and all(event['event'].get(key) == event['response'].get(key) == value for key, value in values.items()),
              'Revenue native response-information/render event did not parse exact serialized metadata')
        bid_id = entry['targeting']['hb_adid'][0]; bid = by_ad[bid_id]
        text = filled_gam_response([native], paths={native: path}, ad_ids={native: bid_id}, sizes={native: [bid['width'], bid['height']]})
        lines = text.splitlines(); first = json.loads(lines[0]); check(len(first) == 1, 'Revenue GAM response shape differs')
        metadata = next(iter(first.values())); check(len(metadata) == 34, 'Revenue native GAM metadata vector differs')
        for key, index in METADATA_FIELDS.items(): metadata[index] = [values[key]]
        raw = json.dumps(first, separators=(',', ':')) + '\n' + lines[1] + '\n'
        check(sha256(raw.encode()) == response.get('bodySha256'), 'Revenue actual GAM metadata body does not reconstruct from same-N selected native bid')


def _case(row, artifact, engine, gpt, gpt_pin):
    name, program = row.get('case'), row.get('program')
    check(name in CASES and program in PROGRAMS and row.get('engine') == engine
          and row.get('kind') == 'runtime341-native-case' and row.get('scope') == 'partial-native-revenue'
          and type(row.get('schemaVersion')) is int and row['schemaVersion'] == 1
          and row.get('passed') is True and row.get('fullAcceptance') is False and row.get('runtime341Qualified') is False
          and not row.get('errors') and not row.get('error') and row.get('nativeMetadataGettersUnchanged') is True,
          'Revenue row incomplete/wrong-scope or actual native metadata getter changed')
    check(same(row.get('binding'), _binding(artifact, program)), 'Revenue case original source/mode/program/SDK binding differs')
    check(isinstance(row.get('checks'), list) and row['checks'] and all(value.get('passed') is True for value in row['checks']), 'Revenue producer did not complete its assertions')
    for kind, member in [('wrapper', program), ('sdk', 'prebid.js')]:
        resources = [resource for resource in row['resources'] if resource.get('kind') == kind]
        check(len(resources) == 1 and resources[0].get('sha256') == artifact['files'][member]['sha256']
              and resources[0].get('byteSize') == artifact['files'][member]['byteSize']
              and resources[0].get('url') == ORIGIN + '/original/' + member, 'Revenue resource differs from original packaged ' + kind)
    check(same(row.get('gptPin'), gpt_pin), 'Revenue native GPT fixture pin differs')
    gpt_resources = [resource for resource in row['resources'] if resource.get('kind') == 'gpt']
    check({resource.get('url') for resource in gpt_resources} == set(gpt)
          and all(resource.get('sha256') == sha256(gpt[resource['url']]) and resource.get('byteSize') == len(gpt[resource['url']]) for resource in gpt_resources), 'Revenue native GPT resource bytes differ')
    html_raw = read_file(Path(artifact['filesDir'])/'implementation.html', expected=artifact['files']['implementation.html']['sha256'])
    html = fixture_page(html_raw, program, artifact['logicalBindings'])
    primary, peer = [artifact['roles'][key] for key in ('primaryLogicalId', 'peerLogicalId')]
    if name == 'revenue-adaptive-lazy':
        dom = artifact['logicalBindings'][peer]['domId']; selector = '#' + ''.join('\\%06x' % ord(char) for char in dom)
        html = html.replace('</head>', '<style>' + selector + '{position:absolute;top:2500px;left:0}body{min-height:4000px}</style></head>')
    check(row.get('fixturePage') == {'originalHtmlSha256': sha256(html_raw), 'servedHtmlSha256': sha256(html.encode()),
          'changes': ['select-original-readable-or-minified-program', 'synthetic-container-geometry']}, 'Revenue actual page geometry differs from original-bound synthetic input')
    initial, before_counts, _ = _checkpoint(row, 'initial', artifact)
    final, after_counts, wire_slots = _checkpoint(row, 'final', artifact)
    check(final['at'] >= initial['at'] and final['performanceNow'] >= initial['performanceNow']
          and abs((final['at'] - initial['at']) - (final['performanceNow'] - initial['performanceNow'])) <= 2,
          'Revenue simultaneous epoch/performance clock progress disagrees')
    state = row['state']; check(same(state, final['state']) and same(row['wire'], final['wire'])
          and same(row['metadataEvents'], final['metadata']) and same(row['bidderRequests'], final['bidderRequests']),
          'Revenue final state/wire/getter/SSP checkpoints disagree')
    for key in ('calls', 'gamCalls', 'auctions', 'gptEvents'):
        check(same(state[key][:len(initial['state'][key])], initial['state'][key]), 'Revenue native observation history rewrote its initial prefix')
    policies = artifact['config']['revenueOptimization']['units']
    check(all(policies[key]['refreshBatchWindowMs'] == 250 for key in (primary, peer))
          and before_counts[primary] == 1, 'Revenue original batch policy/initial Primary handoff differs')
    if name == 'revenue-adaptive-lazy':
        check(set(row['checkpoints']) == {'initial', 'primed', 'final'}, 'Adaptive revenue lacks exact three checkpoints')
        primed, primed_counts, _ = _checkpoint(row, 'primed', artifact)
        native = _owned(state, peer); rule = policies[peer]['desktop']; scroll = row.get('scrollInput')
        check(rule == {'mode': 'lazy', 'distancePx': 100, 'adaptive': True, 'maxPx': 800, 'estimateMs': 500}, 'Revenue original adaptive policy is not material')
        check(before_counts[peer] == primed_counts[peer] == 0 and after_counts[peer] == after_counts[primary] == 1
              and not any(native == unit['nativeId'] for snapshot in (initial, primed) for call in snapshot['state']['calls'] for unit in call['units']),
              'Adaptive Peer auctioned/requested before real material scroll or duplicated Primary')
        check(primed['at'] - initial['at'] == 100 and scroll.get('kind') == 'actual-window-scroll'
              and scroll.get('at') == primed['at'] and scroll.get('beforeTop') == 2300 and scroll.get('scrollY') == 1100
              and scroll.get('top') == 1400 and scroll.get('viewportHeight') == 900,
              'Adaptive real prime/scroll/DOM geometry differs')
        distance = scroll['top'] - scroll['viewportHeight']
        check(distance == 500 and distance > 400 and distance > rule['distancePx'] and distance <= rule['maxPx'], 'Adaptive activation remains inside static/pre-fetch margin or exceeds saved cap')
        events = [event for event in state['runtime']['revenue']['events'] if event.get('id') == peer and event.get('reason') == 'adaptive-request']
        check(events and all(event.get('distancePx') == distance for event in events)
              and any(call.get('phase') == 'adaptive-scroll' and call['at'] >= scroll['at']
                      and any(unit['nativeId'] == native for unit in call['units']) for call in state['calls']), 'Adaptive runtime event does not cause an actual same-N native auction')
    else:
        check(set(row['checkpoints']) == {'initial', 'final'} and before_counts[peer] == 1
              and final['at'] - initial['at'] == 37000, 'Revenue natural refresh clock/control baseline differs')
        excluded = name in ('revenue-advertiser-exclusion', 'revenue-line-item-exclusion')
        if name in ('revenue-advertiser-exclusion', 'revenue-line-item-exclusion', 'revenue-unknown-metadata'):
            expected = ([], [515151]) if name == 'revenue-line-item-exclusion' else ([424242], [])
            check((policies[primary]['advertiserIds'], policies[primary]['lineItemIds']) == expected
                  and not policies[peer]['advertiserIds'] and not policies[peer]['lineItemIds'], 'Revenue original exclusion/healthy-peer settings differ')
        if excluded:
            _metadata(row, artifact, wire_slots)
            key, value = ('lineItemId', 515151) if name == 'revenue-line-item-exclusion' else ('advertiserId', 424242)
            initial_native = _owned(initial['state'], primary)
            matching = [event for event in initial['metadata'] if event.get('nativeId') == initial_native]
            check(matching and all(event['event'][key] == event['response'][key] == value for event in matching)
                  and after_counts[primary] == before_counts[primary] == 1 and after_counts[peer] == 2
                  and not any(initial_native == unit['nativeId'] for call in state['calls'][len(initial['state']['calls']):] for unit in call['units']),
                  'Real native excluded Primary refreshed/auctioned or suppressed its healthy Peer')
        else:
            check(after_counts[primary] == after_counts[peer] == 2, 'Eligible revenue peers lost or duplicated the one expected quality refresh')
            if name == 'revenue-unknown-metadata':
                check(not row['metadataResponses'] and initial['metadata']
                      and all(event['response'].get(key) in (None, 0) and event['event'].get(key) in (None, 0)
                              for event in row['metadataEvents'] for key in ('advertiserId', 'lineItemId')), 'Revenue unknown native metadata was fabricated or converted into an exclusion')
            else:
                events = state['runtime']['revenue']['events']
                queued = [event for event in events if event.get('reason') == 'refresh-queued']
                sent = [event for event in events if event.get('reason') == 'refresh-dispatched']
                check(len(queued) == len(sent) == 2 and {event['id'] for event in queued} == {primary, peer}
                      and all(event.get('waitMs') == 250 for event in queued)
                      and {event['id'] for event in sent} == {primary, peer}, 'Revenue configured 250ms native grouping reservation differs')
                for event in sent:
                    matches = [queued_event for queued_event in queued if all(queued_event[key] == event[key] for key in ('id', 'instance', 'cycle'))]
                    check(len(matches) == 1 and _number(event.get('queueMs')) and event['queueMs'] >= 250
                          and event['atMs'] - matches[0]['atMs'] == event['queueMs'], 'Revenue same-instance/cycle dispatch clock does not honor 250ms queue')
                offset = initial['at'] - initial['performanceNow']; calls = state['calls'][len(initial['state']['calls']):]
                check(calls and min(call['at'] for call in calls) + 2 >= max(event['atMs'] for event in queued) + offset + 250,
                      'Revenue actual native auction started before the configured batch window')
                natives = {_owned(state, primary), _owned(state, peer)}
                check(any({unit['nativeId'] for unit in call['units']} == natives for call in calls)
                      and any({slot['nativeId'] for slot in call['slots']} == natives for call in state['gamCalls'][len(initial['state']['gamCalls']):]),
                      'Revenue batch did not group the same two actual native peers for both auction and GAM')
    return {'engine': engine, 'case': name, 'program': program, 'runId': row['runId'],
            'binding': row['binding'], 'nativeHandoffs': dict(after_counts)}


def _on_manifest_paths(fixture_paths, original_manifest_layout):
    counts = {'legacy-split-v1': 2, 'unified-original-manifest-v1': 1}
    check(isinstance(original_manifest_layout, str) and original_manifest_layout in counts,
          'Choose an explicit supported revenue original-manifest layout')
    check(isinstance(fixture_paths, (list, tuple)) and len(fixture_paths) == counts[original_manifest_layout],
          'Revenue original manifest count differs from the explicit layout')
    check(all(isinstance(path, (str, Path)) and str(path) for path in fixture_paths),
          'Revenue original manifest paths must be explicit')
    paths = [Path(path).resolve() for path in fixture_paths]
    check(len(set(paths)) == len(paths), 'Revenue original manifest paths are duplicated aliases')
    return paths


def qualify_runtime341_revenue(fixture_paths, engine_refs, expected_runtime_sha256, *, harness_root, harness_head, helper_root, helper_head,
                               original_manifest_layout='legacy-split-v1'):
    """Recompute the validator-owned five-case/two-program/three-engine matrix."""
    check(valid_hash(expected_runtime_sha256) and COMMIT.fullmatch(harness_head) and COMMIT.fullmatch(helper_head), 'Choose exact revenue runtime/driver/helper pins')
    fixture_paths = _on_manifest_paths(fixture_paths, original_manifest_layout)
    inputs = [attest_fixtures(path) for path in fixture_paths]; source = inputs[0]['source']; artifacts = {}
    check(len({fixture['fixturesSha256'] for fixture in inputs}) == len(inputs),
          'Revenue original manifests are identical copies')
    identity = {'runtimeId': source['pin']['runtimeId'], 'version': source['pin']['runtimeVersion'],
                'runtimeSha256': source['runtimeSha256'], 'sourceHead': source['sourceHead']}
    check(identity['runtimeId'] == 'ad-runtime-3.41.0' and identity['version'] == '3.41.0'
          and identity['runtimeSha256'] == expected_runtime_sha256, 'Revenue original source differs from requested runtime')
    for fixture in inputs:
        other = fixture['source']
        check(all(same(other[key], source[key]) for key in ('pin', 'sourceRoot', 'sourceHead', 'runtimeSha256', 'sourceCommit', 'componentCount'))
              and {key: value['sha256'] for key, value in other['proofs'].items()} == {key: value['sha256'] for key, value in source['proofs'].items()}, 'Revenue originals have different committed source witnesses')
        for artifact in fixture['artifacts']:
            if artifact['key'] in artifacts: check(same(artifact['programHashes'], artifacts[artifact['key']]['programHashes']), 'Revenue original artifact key conflicts')
            artifacts[artifact['key']] = artifact
    check(set(CASES.values()) <= set(artifacts) and all(artifacts[key]['mode']['effectivePrebid'] is True for key in set(CASES.values())), 'Revenue required genuine active native originals missing')
    root, helper = Path(harness_root).resolve(), Path(helper_root).resolve()
    entries = {str(root/name): sha256(read_file(root/name)) for name in ENTRY_PATHS}
    for name in ENTRY_PATHS: check(sha256(git(root, 'show', harness_head + ':' + name)) == entries[str(root/name)], 'Revenue runner differs from committed witness')
    names = sorted(name for name in git(helper, 'ls-tree', '-r', '--name-only', helper_head).decode().splitlines()
        if name.startswith('tests/runtime341/') and name.endswith(('.py', '.js', '.mjs'))
        or name.startswith('scripts/verify-runtime341-') and name.endswith('.py')
        or name in ('scripts/check-runtime341-native-qualification.py', 'scripts/seal-runtime341-native.py'))
    helpers = {name: sha256(read_file(helper/name)) for name in names}
    for name, digest in helpers.items(): check(sha256(git(helper, 'show', helper_head + ':' + name)) == digest, 'Revenue helper differs from committed witness: ' + name)
    gpt, gpt_pin = load_gpt(helper)
    expected_fixtures = sorted([{'path': str(Path(path).resolve()), 'sha256': sha256(read_file(Path(path).resolve()))} for path in fixture_paths], key=lambda value: value['path'])
    check(isinstance(engine_refs, (list, tuple)) and len(engine_refs) == 3, 'All three revenue engine receipts are mandatory')
    expected = {(engine, name, program) for engine in ENGINES for name in CASES for program in PROGRAMS}
    seen, runs, engines, rows, references = set(), set(), set(), [], []
    for reference in engine_refs:
        exact(reference, ('engine', 'path', 'sha256'), 'Revenue receipt reference'); engine = reference['engine']
        check(engine in ENGINES and engine not in engines, 'Duplicate/unknown revenue engine receipt'); engines.add(engine)
        path = Path(reference['path']).resolve(); raw = read_file(path, expected=reference['sha256'], maximum=128*1024*1024)
        receipt = record(parsed(raw, 'Revenue native receipt'), 'Revenue native receipt')
        check(type(receipt.get('schemaVersion')) is int and receipt['schemaVersion'] == 1 and receipt.get('kind') == 'runtime341-native-revenue-observations'
              and receipt.get('scope') == 'partial-native-revenue' and receipt.get('fullAcceptance') is False and receipt.get('runtime341Qualified') is False
              and receipt.get('status') == 'PASS' and receipt.get('engine') == engine and type(receipt.get('processExitCode')) is int and receipt['processExitCode'] == 0
              and same(receipt.get('source'), identity) and isinstance(receipt.get('fixtures'), list)
              and same(sorted(receipt['fixtures'], key=lambda value: value['path']), expected_fixtures), 'Revenue receipt completion/source/originals differ')
        check(receipt.get('entryWitness') == {'head': harness_head, 'files': entries}
              and receipt.get('helperWitness') == {'root': str(helper), 'head': helper_head, 'files': helpers}, 'Revenue executable pre-import witness differs')
        snapshot = path.parent/'harness-snapshot'; expected_snapshots = {}
        for index, name in enumerate(ENTRY_PATHS): expected_snapshots[str(index) + '-' + Path(name).name] = entries[str(root/name)]
        for index, (name, digest) in enumerate(helpers.items()): expected_snapshots['helper-' + str(index) + '-' + Path(name).name] = digest
        check({item.name for item in snapshot.iterdir()} == set(expected_snapshots)
              and all(sha256(read_file(snapshot/name)) == digest for name, digest in expected_snapshots.items()), 'Revenue captured executable snapshot differs from committed pre-import witness')
        _network(receipt)
        cases = receipt.get('cases'); check(isinstance(cases, list) and len(cases) == 10
              and type(receipt.get('total')) is int and type(receipt.get('passed')) is int and receipt['total'] == receipt['passed'] == 10
              and isinstance(receipt.get('browserVersion'), str) and receipt['browserVersion'], 'Revenue exact engine case coverage differs')
        for row in cases:
            key = (engine, row.get('case'), row.get('program')); check(key in expected and key not in seen, 'Duplicate/unknown revenue native scenario')
            check(isinstance(row.get('runId'), str) and row['runId'] and row['runId'] not in runs, 'Revenue native run identity reused')
            seen.add(key); runs.add(row['runId']); rows.append(_case(row, artifacts[CASES[row['case']]], engine, gpt, gpt_pin))
        references.append({'engine': engine, 'path': str(path), 'sha256': sha256(raw)})
    check(seen == expected and engines == ENGINES, 'Revenue fixed native cohort is incomplete')
    for engine in ENGINES:
        for program in PROGRAMS:
            pair = [row['binding'] for row in rows if row['engine'] == engine and row['program'] == program
                    and row['case'] in ('revenue-advertiser-exclusion', 'revenue-unknown-metadata')]
            check(len(pair) == 2 and same(pair[0], pair[1]), 'Unknown metadata control did not use the exact same genuine advertiser-exclusion original')
    return {'schemaVersion': 1, 'kind': 'runtime341-revenue-cohort-qualification', 'status': 'PASS', 'completed': True,
        'scope': 'independent-original-native-revenue-cohort', 'runtime341Qualified': False, 'fullAcceptance': False,
        'source': identity, 'engines': references, 'total': len(rows), 'cases': rows,
        'originalManifestLayout': original_manifest_layout,
        'harness': {'sourceRoot': str(root), 'sourceHead': harness_head, 'files': entries},
        'helper': {'sourceRoot': str(helper), 'sourceHead': helper_head, 'files': helpers},
        'limits': ['Native revenue-control behavior only; no hosted TEST, active publishers, SSP billing, RPM uplift or whole-release qualification.']}


def _off_native(state, wire, artifact):
    check(not state.get('errors') and not state.get('prebidVersion')
          and all(not state.get(key) for key in ('calls', 'auctions', 'bidRequests', 'responses', 'renders',
                  'wins', 'ends', 'noBids', 'timeouts', 'nativeBids', 'seenNativeBids'))
          and state.get('instrumentation') == {'requestHook': 'waiting', 'nativeRequestPointerUnchanged': None}
          and state['runtime']['readiness'].get('sdk') is None, 'OFF revenue loaded, awaited or dispatched native Prebid')
    current_consent = state['runtime']['readiness']['consent']
    check(current_consent.get('ready') is True and current_consent.get('phase') == 'decision-ready'
          and type(current_consent.get('epoch')) is int and current_consent['epoch'] > 0,
          'OFF revenue fixed-cohort current CMP decision is not ready')
    counts, handed, captured, selectors = Counter(), [], [], {}
    for call in state['gamCalls']:
        consent = call['context']['readiness']['consent']
        check(call.get('returned') is True and call.get('error') is None and call.get('slots')
              and consent.get('ready') is True and consent.get('phase') == 'decision-ready'
              and type(consent.get('epoch')) is int and consent['epoch'] == current_consent['epoch'],
              'OFF revenue native GAM handoff lacks real consent or did not complete')
        for slot in call['slots']:
            logical = _logical(slot, artifact); binding = artifact['logicalBindings'][logical]; native = slot['nativeId']
            check(native == binding['domId'] and not any(key.startswith('hb_') for key in slot['targeting'])
                  and slot['targeting'].get('refresh_count') == [str(counts[logical])]
                  and (binding['position'] is None or slot['targeting'].get('position') == [binding['position']]),
                  'OFF revenue native getter D, saved L/position, refresh count or no-Prebid targeting differs')
            counts[logical] += 1; handed.append(native); captured.append(slot)
            selectors.setdefault(native, []).append({key: value for key, value in slot['targeting'].items() if key != 'aq_page_request'})
    check(handed, 'OFF revenue lacks actual native GAM handoffs')
    requested, requested_maps, filled_maps = [], {}, {}
    captured_identities = {_slot_identity(slot) for slot in captured}
    for event in state['gptEvents']:
        _logical(event['slot'], artifact)
        check(_slot_identity(event['slot']) in captured_identities,
              'OFF actual GPT event getter object/native/path/ancestry differs from its handoff')
        if event.get('type') == 'slotRequested':
            native = event['slot']['nativeId']; requested.append(native)
            requested_maps.setdefault(native, []).append({key: value for key, value in event['slot']['targeting'].items() if key != 'aq_page_request'})
        if event.get('type') == 'slotRenderEnded' and event.get('empty') is False:
            native = event['slot']['nativeId']
            filled_maps.setdefault(native, []).append({key: value for key, value in event['slot']['targeting'].items() if key != 'aq_page_request'})
    serialized, wire_maps, wire_slots = [], {}, []
    for request in wire:
        check(request.get('idEncoding') == 'gpt-dom-id-utf16-prefix-30'
              and request.get('pathEncoding') in ('literal', 'gpt-sra-comma-to-colon') and request.get('entries')
              and not any(key.startswith('hb_') for key in request['page']), 'OFF revenue actual wire codec/no-Prebid page keys differ')
        for entry in request['entries']:
            matches = {(slot['nativeId'], slot['path']) for slot in captured
                if gam_wire_id(slot['nativeId']) == entry.get('wireId') and gam_wire_path(slot['path'], request['pathEncoding']) == entry.get('wirePath')}
            check(len(matches) == 1 and not any(key.startswith('hb_') for key in entry['targeting']), 'OFF wire escaped actual original D/GAM path or gained native Prebid selectors')
            native, path = next(iter(matches)); serialized.append(native); wire_slots.append((native, path, entry))
            wire_maps.setdefault(native, []).append({key: value for key, value in entry['targeting'].items() if key != 'aq_page_request'})
    check(Counter(handed) == Counter(requested) == Counter(serialized) and same(selectors, wire_maps)
          and same(selectors, requested_maps) and same(selectors, filled_maps), 'OFF per-D native handoff/requested/wire targeting queues or counts differ')
    for logical, count in counts.items():
        check(_cycles(state, artifact['logicalBindings'][logical]['domId']) == count, 'OFF D cycle count differs from actual same-position GAM handoffs')
    filled = Counter(event['slot']['nativeId'] for event in state['gptEvents'] if event.get('type') == 'slotRenderEnded' and event.get('empty') is False)
    check(filled == Counter(handed), 'OFF actual filled native render count differs from same-D handoffs')
    return counts, wire_slots


def _off_metadata(row, artifact, wire_slots):
    check(len(row['metadataResponses']) == len(wire_slots) == len(row['metadataEvents']), 'OFF metadata input/getter/event count differs')
    primary = artifact['roles']['primaryLogicalId']
    for response, (native, path, _), event in zip(row['metadataResponses'], wire_slots, row['metadataEvents']):
        logical = next(key for key, value in artifact['logicalBindings'].items() if value['domId'] == native)
        values = {'creativeId': 717171, 'campaignId': 616161, 'advertiserId': 424242 if logical == primary else 424243,
                  'lineItemId': 515151 if logical == primary else 515152}
        check(response.get('nativeId') == event.get('nativeId') == native and response.get('path') == event.get('path') == path
              and same(response.get('values'), values) and event.get('empty') is False
              and all(event['event'].get(key) == event['response'].get(key) == value for key, value in values.items()),
              'OFF metadata real getter/render event differs from exact serialized input')
        units = [unit for unit in artifact['config']['core']['explicitUnits'] if unit['id'] == native]
        check(len(units) == 1 and units[0]['sizes'], 'OFF metadata creative lacks exact original effective size')
        lines = filled_gam_response([native], paths={native: path}, sizes={native: units[0]['sizes'][0]}).splitlines()
        first = json.loads(lines[0]); check(len(first) == 1, 'OFF native metadata response shape differs')
        vector = next(iter(first.values())); check(len(vector) == 34, 'OFF native metadata response vector differs')
        for key, index in METADATA_FIELDS.items(): vector[index] = [values[key]]
        raw = json.dumps(first, separators=(',', ':')) + '\n' + lines[1] + '\n'
        check(sha256(raw.encode()) == response.get('bodySha256'), 'OFF actual metadata body differs from exact original D/path/size/input')


def _off_case(row, artifact, engine, gpt, gpt_pin):
    name, program = row.get('case'), row.get('program')
    check(name in OFF_CASES and program in PROGRAMS and row.get('engine') == engine
          and type(row.get('schemaVersion')) is int and row['schemaVersion'] == 1
          and row.get('kind') == 'runtime341-native-case' and row.get('scope') == 'partial-native-revenue-off'
          and row.get('passed') is True and row.get('fullAcceptance') is False and row.get('runtime341Qualified') is False
          and not row.get('errors') and not row.get('error') and row.get('nativeMetadataGettersUnchanged') is True,
          'OFF revenue row incomplete/wrong-scope or native metadata getters changed')
    check(same(row.get('binding'), _binding(artifact, program)) and artifact['mode']['effectivePrebid'] is False
          and artifact['nativeBootstrap'] is None and artifact['sdkSha256'] is None and len(artifact['files']) == 11
          and not row['bidderRequests'] and not any(resource.get('kind') in ('sdk', 'foreign-sdk') for resource in row['resources']),
          'OFF revenue exact original mode/source/program/no-SDK binding differs')
    check(row.get('checks') and all(value.get('passed') is True for value in row['checks']), 'OFF revenue producer did not complete its assertions')
    for resource in row['resources']:
        if resource.get('kind') not in ('wrapper', 'gpt'):
            prefix = ORIGIN + '/original/'; url = resource.get('url', '')
            member = url[len(prefix):] if isinstance(url, str) and url.startswith(prefix) else None
            check(resource.get('kind') == 'package-asset' and member in artifact['files']
                  and resource.get('sha256') == artifact['files'][member]['sha256']
                  and resource.get('byteSize') == artifact['files'][member]['byteSize'],
                  'OFF revenue resource is not exact native GPT or an original no-SDK package member')
    check(not any(value.get('host') in ('rtb.openx.net', 'hbopenbid.pubmatic.com')
                  or str(value.get('path', '')).rstrip('/').endswith('/prebid.js') for value in row['blocked']),
          'OFF revenue attempted a blocked native SDK or SSP transport')
    wrappers = [value for value in row['resources'] if value.get('kind') == 'wrapper']
    check(len(wrappers) == 1 and wrappers[0] == {'kind': 'wrapper', 'url': ORIGIN + '/original/' + program,
          **artifact['files'][program]}, 'OFF revenue wrapper is not exact original packaged bytes')
    resources = [value for value in row['resources'] if value.get('kind') == 'gpt']
    check(same(row.get('gptPin'), gpt_pin) and {value['url'] for value in resources} == set(gpt)
          and all(value['sha256'] == sha256(gpt[value['url']]) and value['byteSize'] == len(gpt[value['url']]) for value in resources),
          'OFF revenue actual native GPT bytes differ')
    html_raw = read_file(Path(artifact['filesDir'])/'implementation.html', expected=artifact['files']['implementation.html']['sha256'])
    html = fixture_page(html_raw, program, artifact['logicalBindings'])
    check(row.get('fixturePage') == {'originalHtmlSha256': sha256(html_raw), 'servedHtmlSha256': sha256(html.encode()),
          'changes': ['select-original-readable-or-minified-program', 'synthetic-container-geometry']}, 'OFF revenue original-bound synthetic page differs')
    check(set(row['checkpoints']) == {'initial', 'final'}, 'OFF revenue requires exact before/after refresh checkpoints')
    initial, final = [row['checkpoints'][key] for key in ('initial', 'final')]
    check(all(_number(value.get('at')) and _number(value.get('performanceNow')) for value in (initial, final))
          and final['at'] - initial['at'] == 37000 and abs(final['performanceNow'] - initial['performanceNow'] - 37000) <= 2,
          'OFF revenue simultaneous real refresh clocks differ')
    before_counts, _ = _off_native(initial['state'], initial['wire'], artifact)
    after_counts, wire_slots = _off_native(final['state'], final['wire'], artifact)
    check(same(row['state'], final['state']) and same(row['wire'], final['wire'])
          and same(row['metadataEvents'], final['metadata']) and not initial['bidderRequests'] and not final['bidderRequests'],
          'OFF final native state/wire/getter/no-SSP checkpoints differ')
    for key in ('gamCalls', 'gptEvents', 'definitions'):
        check(same(final['state'][key][:len(initial['state'][key])], initial['state'][key]), 'OFF native history rewrote its initial prefix')
    primary, peer = [artifact['roles'][key] for key in ('primaryLogicalId', 'peerLogicalId')]
    physical = lambda key: artifact['logicalBindings'][key]['domId']
    policies = artifact['config']['revenueOptimization']['units']; expected = ([], [515151]) if name == 'off-revenue-line-item-exclusion' else ([424242], [])
    check((policies[physical(primary)]['advertiserIds'], policies[physical(primary)]['lineItemIds']) == expected
          and not policies[physical(peer)]['advertiserIds'] and not policies[physical(peer)]['lineItemIds']
          and before_counts == Counter({primary: 1, peer: 1}), 'OFF original saved exclusion or real initial two-position baseline differs')
    if name == 'off-revenue-unknown-metadata':
        check(not row['metadataResponses'] and initial['metadata'] and all(
              event['response'].get(key) in (None, 0) and event['event'].get(key) in (None, 0)
              for event in row['metadataEvents'] for key in METADATA_FIELDS)
              and after_counts[primary] == after_counts[peer] == 2,
              'Unknown OFF metadata fabricated an exclusion or suppressed eligible quality requests')
    else:
        _off_metadata(row, artifact, wire_slots)
        key, value = ('lineItemId', 515151) if name == 'off-revenue-line-item-exclusion' else ('advertiserId', 424242)
        actual = [event for event in initial['metadata'] if event.get('nativeId') == physical(primary)]
        check(actual and all(event['response'][key] == event['event'][key] == value for event in actual)
              and after_counts[primary] == 1 and after_counts[peer] == 2,
              'OFF excluded Primary refreshed or suppressed the healthy Peer')
    return {'engine': engine, 'case': name, 'program': program, 'runId': row['runId'], 'binding': row['binding'], 'nativeHandoffs': dict(after_counts)}


def qualify_runtime341_revenue_off(fixture_paths, engine_refs, expected_runtime_sha256, *, harness_root, harness_head, helper_root, helper_head):
    """Attest only two exact OFF originals inside the unchanged full manifest; require all eighteen native cases."""
    check(valid_hash(expected_runtime_sha256) and COMMIT.fullmatch(harness_head) and COMMIT.fullmatch(helper_head), 'Choose exact OFF revenue runtime/driver/helper pins')
    check(isinstance(fixture_paths, (list, tuple)) and len(fixture_paths) == 1, 'OFF revenue requires its one unchanged original manifest')
    fixture_path = Path(fixture_paths[0]).resolve(); raw = read_file(fixture_path)
    metadata = record(parsed(raw, 'OFF original manifest'), 'OFF original manifest')
    check(type(metadata.get('schemaVersion')) is int and metadata['schemaVersion'] == 1 and metadata.get('kind') == 'runtime341-native-fixtures', 'OFF original manifest schema/kind differs')
    source = attest_source(metadata['source'], fixture_path.parent)
    identity = {'runtimeId': source['pin']['runtimeId'], 'version': source['pin']['runtimeVersion'], 'runtimeSha256': source['runtimeSha256'], 'sourceHead': source['sourceHead']}
    check(identity['runtimeId'] == 'ad-runtime-3.41.0' and identity['version'] == '3.41.0' and identity['runtimeSha256'] == expected_runtime_sha256, 'OFF revenue source differs')
    keys = [value.get('key') for value in metadata['artifacts']]
    check(len(keys) == len(set(keys)) and set(OFF_CASES.values()) <= set(keys), 'OFF original manifest required rows missing or ambiguous')
    artifacts = {value['key']: attest_artifact(value, fixture_path.parent, source) for value in metadata['artifacts'] if value['key'] in OFF_CASES.values()}
    check(all(artifact['mode']['effectivePrebid'] is False for artifact in artifacts.values()), 'OFF revenue original is active native Prebid')
    root, helper = Path(harness_root).resolve(), Path(helper_root).resolve()
    entries = {str(root/name): sha256(read_file(root/name)) for name in OFF_ENTRY_PATHS}
    for name in OFF_ENTRY_PATHS: check(sha256(git(root, 'show', harness_head + ':' + name)) == entries[str(root/name)], 'OFF runner differs from committed witness')
    names = sorted(name for name in git(helper, 'ls-tree', '-r', '--name-only', helper_head).decode().splitlines()
        if name.startswith('tests/runtime341/') and name.endswith(('.py', '.js', '.mjs'))
        or name.startswith('scripts/verify-runtime341-') and name.endswith('.py')
        or name in ('scripts/check-runtime341-native-qualification.py', 'scripts/seal-runtime341-native.py'))
    helpers = {name: sha256(read_file(helper/name)) for name in names}
    for name, digest in helpers.items(): check(sha256(git(helper, 'show', helper_head + ':' + name)) == digest, 'OFF revenue helper differs from committed bytes: ' + name)
    gpt, gpt_pin = load_gpt(helper); fixture_refs = [{'path': str(fixture_path), 'sha256': sha256(raw)}]
    check(isinstance(engine_refs, (list, tuple)) and len(engine_refs) == 3, 'OFF revenue requires all three engines')
    expected = {(engine, name, program) for engine in ENGINES for name in OFF_CASES for program in PROGRAMS}
    seen, runs, engines, rows, references = set(), set(), set(), [], []
    for reference in engine_refs:
        exact(reference, ('engine', 'path', 'sha256'), 'OFF native receipt reference'); engine = reference['engine']
        check(engine in ENGINES and engine not in engines, 'Duplicate/unknown OFF revenue engine'); engines.add(engine)
        path = Path(reference['path']).resolve(); raw = read_file(path, expected=reference['sha256'], maximum=128*1024*1024)
        receipt = record(parsed(raw, 'OFF revenue native receipt'), 'OFF revenue native receipt')
        check(type(receipt.get('schemaVersion')) is int and receipt['schemaVersion'] == 1 and receipt.get('kind') == 'runtime341-native-revenue-off-observations'
              and receipt.get('scope') == 'partial-native-revenue-off' and receipt.get('fullAcceptance') is False and receipt.get('runtime341Qualified') is False
              and receipt.get('status') == 'PASS' and receipt.get('engine') == engine and type(receipt.get('processExitCode')) is int and receipt['processExitCode'] == 0
              and same(receipt.get('source'), identity) and same(receipt.get('fixtures'), fixture_refs), 'OFF revenue header/source/full-manifest binding differs')
        check(receipt.get('entryWitness') == {'head': harness_head, 'files': entries}
              and receipt.get('helperWitness') == {'root': str(helper), 'head': helper_head, 'files': helpers}, 'OFF revenue pre-import committed witness differs')
        expected_snapshots = {str(index) + '-' + Path(name).name: entries[str(root/name)] for index, name in enumerate(OFF_ENTRY_PATHS)}
        expected_snapshots.update({'helper-' + str(index) + '-' + Path(name).name: digest for index, (name, digest) in enumerate(helpers.items())})
        snapshot = path.parent/'harness-snapshot'
        check({item.name for item in snapshot.iterdir()} == set(expected_snapshots)
              and all(sha256(read_file(snapshot/name)) == digest for name, digest in expected_snapshots.items()), 'OFF captured executable snapshot differs from pre-import witness')
        _network(receipt)
        cases = receipt.get('cases'); check(isinstance(cases, list) and len(cases) == 6
              and type(receipt.get('total')) is int and type(receipt.get('passed')) is int and receipt['total'] == receipt['passed'] == 6
              and isinstance(receipt.get('browserVersion'), str) and receipt['browserVersion'], 'OFF exact native engine case coverage differs')
        for row in cases:
            key = (engine, row.get('case'), row.get('program')); check(key in expected and key not in seen, 'Duplicate/unknown OFF native case')
            check(isinstance(row.get('runId'), str) and row['runId'] and row['runId'] not in runs, 'OFF revenue run identity reused')
            seen.add(key); runs.add(row['runId']); rows.append(_off_case(row, artifacts[OFF_CASES[row['case']]], engine, gpt, gpt_pin))
        references.append({'engine': engine, 'path': str(path), 'sha256': sha256(raw)})
    check(seen == expected and engines == ENGINES, 'OFF revenue fixed eighteen-case matrix incomplete')
    for engine in ENGINES:
        for program in PROGRAMS:
            pair = [row['binding'] for row in rows if row['engine'] == engine and row['program'] == program
                    and row['case'] in ('off-revenue-advertiser-exclusion', 'off-revenue-unknown-metadata')]
            check(len(pair) == 2 and same(pair[0], pair[1]), 'OFF unknown metadata control changed the saved excluded original')
    return {'schemaVersion': 1, 'kind': 'runtime341-revenue-off-cohort-qualification', 'status': 'PASS', 'completed': True,
        'scope': 'independent-original-native-revenue-off-cohort', 'runtime341Qualified': False, 'fullAcceptance': False,
        'source': identity, 'fixtures': fixture_refs, 'engines': references, 'total': len(rows), 'cases': rows,
        'harness': {'sourceRoot': str(root), 'sourceHead': harness_head, 'files': entries},
        'helper': {'sourceRoot': str(helper), 'sourceHead': helper_head, 'files': helpers},
        'limits': ['Only exact requested OFF originals are attested/executed inside unchanged full manifest bytes; other sibling rows are outside this cohort.',
                   'Local synthetic GAM response inputs only; no hosted TEST, publisher-wide revenue uplift or whole-release qualification.']}
