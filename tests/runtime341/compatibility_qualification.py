"""Independent original-program/native publisher compatibility cohort reader.

Only byte/source attesters and pure wire helpers are reused. Driver predicates,
passed/proof summaries and native-ID naming conventions cannot establish a case.
"""
from collections import Counter
import json
import math
from pathlib import Path
import re

from artifact_attestation import (COMMIT, attest_fixtures, check, exact, git,
    parsed, read_file, record, same, sha256, valid_hash)
from native_assets import load_gpt
from synthetic_responses import gam_wire_id, gam_wire_path

ENGINES = frozenset(('chromium', 'firefox', 'webkit'))
PROGRAMS = frozenset(('ads.js', 'ads.min.js'))
CASES = frozenset(('publisher-keywords-tags', 'publisher-branding-layout',
    'publisher-visible-duplicates', 'publisher-zero-width-recovery'))
ARTIFACTS = frozenset(('on-publisher-compatibility', 'off-publisher-compatibility'))
ENTRY_PATHS = ('scripts/verify-runtime341-compatibility-native.py', 'tests/runtime341/compatibility_scenarios.py')
ORIGIN = 'https://qa341-compatibility.example.invalid'
INITIAL_TAGS = ['First', 'Second', 'false', '0', 'null']
FALLBACK_TAGS = ['FallbackOne', 'FallbackTwo']


def _number(value):
    return type(value) in (int, float) and math.isfinite(value)


def _network(receipt):
    parent = record(receipt.get('parentIsolation'), 'Compatibility parent isolation')
    check(parent.get('unchanged') is True and same(parent.get('before'), parent.get('after')), 'Compatibility parent network changed')
    network = record(receipt.get('networkIsolation'), 'Compatibility private network')
    samples = [record(network.get(key), 'Compatibility network ' + key) for key in ('before', 'after')]
    check(same(samples[0], samples[1]), 'Compatibility private network changed during execution')
    for kind, prefix in [('networkNamespace', 'net'), ('userNamespace', 'user')]:
        value = parent['before'].get(kind)
        check(isinstance(value, str) and re.fullmatch(prefix + r':\[\d+\]', value), 'Compatibility parent namespace malformed')
        check(samples[0].get(kind) != value and isinstance(samples[0].get(kind), str)
              and re.fullmatch(prefix + r':\[\d+\]', samples[0][kind]), 'Compatibility lacks a distinct stable private namespace')
    for sample in samples:
        check(sample.get('interfaces') == ['lo'] and sample.get('loopbackUp') is False
              and type(sample.get('loopbackFlags')) is int and sample['loopbackFlags'] & 8
              and not sample['loopbackFlags'] & 1, 'Compatibility private loopback must stay DOWN')
        for key, digest in [('routes', 'routesSha256'), ('ipv6Routes', 'ipv6RoutesSha256')]:
            check(isinstance(sample.get(key), str) and sha256(sample[key].encode()) == sample.get(digest), 'Compatibility route bytes/hash differ')
        for line in sample['routes'].splitlines()[1:]:
            values = line.split()
            check(not values or len(values) >= 8 and values[0] == 'lo' and int(values[1], 16) & 255 == 127
                  and int(values[2], 16) == 0, 'Compatibility has a foreign IPv4 route')
        for line in sample['ipv6Routes'].splitlines():
            values = line.split()
            if values:
                check(len(values) == 10 and values[-1] == 'lo' and int(values[4], 16) == 0, 'Compatibility has an external IPv6 route')
                destination, prefix, flags = int(values[0], 16), int(values[1], 16), int(values[8], 16)
                check(destination == 1 and prefix == 128 or destination == prefix == 0 and flags & 0x200 and not flags & 1,
                      'Compatibility has a forwarding IPv6 route')


def _binding(artifact, program):
    return {key: artifact[key] for key in ('runtimeSha256', 'sourceKind', 'mode',
        'effectiveConfigSha256', 'originalSnapshotSha256', 'sdkSha256')} | {
        'artifactKey': artifact['key'], 'program': program, 'programSha256': artifact['programHashes'][program]}


def _admit(artifact):
    roles = artifact['roles']; check(set(roles) == {'primaryLogicalId', 'peerLogicalId', 'brandingLogicalId'}, 'Compatibility exact three saved roles missing')
    primary, peer, brand = [roles[key] for key in ('primaryLogicalId', 'peerLogicalId', 'brandingLogicalId')]
    check(len({primary, peer, brand}) == 3 and set(artifact['logicalBindings']) == {primary, peer, brand}
          and artifact['mode']['effectivePrebid'] is artifact['key'].startswith('on-')
          and not artifact['mode']['inactiveFormats'], 'Compatibility original mode/inventory differs')
    config = artifact['config']; policy = config['publisherCompatibility']; layouts = config['layoutPolicies']
    check(policy['enabled'] is True and policy['keywordSource'] == 'global-binding' and policy['duplicateDomIds'] == 'visible-only'
          and policy['sendPosition'] is True and policy['articleTagsMode'] == 'multiple' and policy['fallbackToTags'] is True,
          'Compatibility original publisher keyword/duplicate policy is not material')
    check(config['containerRecovery']['enabled'] is True and layouts[primary]['recoverEmptyFixedParent'] is True
          and layouts[primary]['centering'] == layouts[peer]['centering'] == 'center'
          and layouts[brand]['centering'] == 'publisher-css' and layouts[brand]['recoverEmptyFixedParent'] is True,
          'Compatibility original recovery and per-unit Branding/centering settings differ')
    for logical, binding in artifact['logicalBindings'].items():
        check(same(config['publisherBindings'][binding['domId']], binding), 'Compatibility saved logical/D/GAM binding differs')
        ids = (logical, binding['domId']); units = [unit for unit in config['core']['explicitUnits'] if unit['id'] in ids]
        size = [160, 600] if logical == brand else [300, 250]
        check(len(units) == 1 and size in units[0]['sizes'], 'Compatibility original creative size is missing')
    return primary, peer, brand


def _fixture_html(raw, artifact, program, case):
    """Rebuild only the declared surrounding publisher INPUT, never an ad program."""
    primary, peer, brand = _admit(artifact); bindings = artifact['logicalBindings']; text = raw.decode()
    expression = r'(<script\b[^>]*\bsrc=[\'\"])(?:\./)?ads(?:\.min)?\.js([\'\"])'
    text, count = re.subn(expression, lambda match: match[1] + './' + program + match[2], text)
    check(count == 1 and text.count('</head>') == 1, 'Compatibility original HTML program boundary differs')
    selector = lambda value: '#' + ''.join('\\%06x' % ord(char) for char in value)
    ordinary = [selector(bindings[key]['domId']) for key in (primary, peer) if not (case == 'publisher-zero-width-recovery' and key == primary)]
    css = 'body{margin:0;width:1800px;min-height:1000px}' + ','.join(ordinary) + '{width:600px;min-height:320px;display:inline-block;vertical-align:top;text-align:left;box-sizing:border-box}'
    css += selector(bindings[brand]['domId']) + '{position:absolute;left:1250px;top:20px;width:400px;min-height:620px;display:block;text-align:right;transform:translateX(7px);margin:3px 13px 5px 11px}'
    dom = bindings[primary]['domId']; matches = list(re.finditer(r'<div\b[^>]*\bid=[\'\"]' + re.escape(dom) + r'[\'\"][^>]*>\s*</div>', text))
    check(len(matches) == 1, 'Compatibility original Primary host is ambiguous'); match = matches[0]; markup = match[0]
    if case == 'publisher-visible-duplicates':
        replacement = '<section data-qa-copy="first" style="display:none">' + markup + '</section><section data-qa-copy="second" style="display:inline-block">' + markup + '</section>'
        text = text[:match.start()] + replacement + text[match.end():]
    elif case == 'publisher-zero-width-recovery':
        css += selector(dom) + '{display:block;position:relative;width:auto;margin:0;transform:none;min-height:320px}'
        text = text[:match.start()] + '<aside data-qa-fixed style="position:fixed;left:20px;top:20px;overflow:hidden;width:auto">' + markup + '</aside>' + text[match.end():]
    text = text.replace('</head>', '<style data-qa-publisher-geometry>' + css + '</style></head>')
    script = """<script data-qa-publisher-input>
let adsKeywords={category:'lexical-one',articleId:[341,342],articleTags:['First',' Second ',false,0,null,''],publisherMarker:'keep-me',position:'foreign-position',refresh_count:999};
window.adsKeywords={category:'window-wrong',articleTags:['window-wrong']};
window.__qaCompatBefore=Array.from(document.querySelectorAll('[id]')).map(n=>({id:n.id,width:n.getBoundingClientRect().width,parentWidth:n.parentElement.getBoundingClientRect().width,style:n.getAttribute('style')}));
</script>"""
    needle = '<script src="./' + program + '"'; check(text.count(needle) == 1, 'Compatibility original input placement differs')
    return text.replace(needle, script + needle)


def _slot(slot, artifact):
    check(type(slot.get('object')) is int and slot['object'] > 0 and isinstance(slot.get('nativeId'), str) and slot['nativeId']
          and isinstance(slot.get('ancestorIds'), list), 'Compatibility native getter object/ancestry missing')
    matches = [value['code'] for value in artifact['logicalBindings'].values()
               if value['domId'] in slot['ancestorIds'] and value['gamPath'] == slot.get('path')]
    check(len(matches) == 1, 'Compatibility actual native slot is not one exact saved D/GAM path')
    return matches[0]


def _slot_identity(slot):
    return (slot.get('object'), slot.get('nativeId'), slot.get('path'), tuple(slot.get('ancestorIds', [])))


def _current(publisher, logical, artifact):
    on = artifact['mode']['effectivePrebid']; key = 'logicalId' if on else 'code'
    rows = [row for row in publisher['slots'] if row.get(key) == logical and (not on or row.get('current') is True)]
    check(len(rows) == 1 and rows[0].get('domId') == artifact['logicalBindings'][logical]['domId'], 'Compatibility current position ownership is missing/ambiguous')
    if on: check(type(rows[0].get('generation')) is int and rows[0]['generation'] > 0, 'Compatibility current native generation missing')
    return rows[0]


def _page(send, wire, artifact):
    on = artifact['mode']['effectivePrebid']; changed = send['phase'] == 'publisher-tags-fallback'
    tags = (FALLBACK_TAGS + INITIAL_TAGS if on else FALLBACK_TAGS) if changed else INITIAL_TAGS
    category = (['lexical-two', 'lexical-one'] if on else ['lexical-two']) if changed else ['lexical-one']
    lexical = {'category': 'lexical-two', 'articleTags': None, 'tags': 'FallbackOne, FallbackTwo'} if changed else {
        'category': 'lexical-one', 'articleTags': ['First', ' Second ', False, 0, None, ''], 'tags': None}
    check(same(send.get('lexical'), lexical) and send.get('windowFallback') == 'window-wrong', 'Compatibility actual lexical source/window conflict differs')
    check(send['page'].get('articleTags') == tags and send['page'].get('category') == category
          and wire['page'].get('articleTags') == [','.join(tags)] and wire['page'].get('category') == [','.join(category)],
          'Compatibility mode-specific tag/category merge differs at actual native send/wire')
    for page in (send['page'], wire['page']):
        check('tags' not in page and page.get('articleId') == ['341,342'] and page.get('publisherMarker') == ['keep-me'], 'Compatibility fallback/unrelated targeting changed')
        if on:
            check(('position' not in page or page['position'] == ['foreign-position'])
                  and ('refresh_count' not in page or page['refresh_count'] == ['999']), 'Compatibility ON publisher page metadata was rewritten')
        else:
            check('position' not in page and 'refresh_count' not in page, 'OFF page metadata contains a reserved position/count key')


def _ledger(point, artifact):
    state, wire, sends = point['state'], point['wire'], point['sends']; on = artifact['mode']['effectivePrebid']
    check(not state.get('errors') and state['gamCalls'] and len(state['gamCalls']) == len(wire) == len(sends), 'Compatibility native send/wire groups incomplete')
    check(all(_number(value.get('at')) and value['at'] <= point['at'] for key in ('calls', 'auctions', 'ends', 'gamCalls',
          'gptEvents', 'definitions', 'responses', 'renders') for value in state[key]), 'Compatibility checkpoint contains malformed or future native events')
    definitions = {_slot_identity(slot) for slot in state['definitions'] if slot.get('kind') == 'in-page'}
    auction_epochs, native_auctions, bids = {}, {}, {}
    if on:
        check(same(state.get('instrumentation'), {'requestHook': 'actual-native-before', 'nativeRequestPointerUnchanged': True}), 'Compatibility native SDK method changed')
        lease = state['runtime']['readiness']['sdk']; expected = artifact['nativeBootstrap']
        check(lease.get('status') == 'ready' and type(lease.get('requests')) is int and lease['requests'] == 1
              and state.get('prebidVersion') in (expected['version'], 'v' + expected['version']) and lease.get('url') == ORIGIN + '/original/prebid.js'
              and all(lease.get(key) == expected[key] for key in ('version', 'sha256', 'byteSize', 'integrity')), 'Compatibility exact adjacent owned SDK lease differs')
        ids = [call['auctionId'] for call in state['calls']]
        check(ids and len(ids) == len(set(ids)) and Counter(row['auctionId'] for row in state['auctions']) == Counter(ids)
              and Counter(row['auctionId'] for row in state['ends']) == Counter(ids), 'Compatibility actual native auction/end identities differ')
        auctions = {row['auctionId']: row for row in state['auctions']}; ends = {row['auctionId']: row for row in state['ends']}
        for call in state['calls']:
            auction, end = auctions[call['auctionId']], ends[call['auctionId']]
            units = [unit['nativeId'] for unit in call['units']]; consent = call['context']['readiness']['consent']
            check(units and len(units) == len(set(units)) and units == auction['nativeIds'] == end['nativeIds']
                  and call['at'] <= auction['at'] <= end['at'] and consent.get('ready') is True and consent.get('phase') == 'decision-ready'
                  and type(consent.get('epoch')) is int and consent['epoch'] > 0, 'Compatibility native auction membership/consent/clock differs')
            auction_epochs[call['auctionId']] = consent['epoch']
            for native in units:
                owned = [value for value in state['definitions'] if value.get('nativeId') == native and value.get('kind') == 'in-page']
                check(len(owned) == 1 and _current(call['context']['publisher'], _slot(owned[0], artifact), artifact)['nativeId'] == native,
                      'Compatibility native auction began on a retired/foreign position generation')
                native_auctions.setdefault(native, []).append((call['auctionId'], end['at']))
        identity = lambda bid: tuple(bid.get(key) for key in ('object', 'nativeId', 'adId', 'auctionId', 'requestId', 'bidder'))
        responses = {identity(bid) for bid in state['responses']}
        check(responses and state['seenNativeBids'] and all(identity(bid) in responses for bid in state['seenNativeBids']), 'Compatibility native bid object differs from actual SDK response')
        for bid in [*state['seenNativeBids'], *state['nativeBids']]: bids.setdefault(bid['adId'], set()).add(bid['nativeId'])
        seen_rendered = {(bid['nativeId'], bid['adId']) for bid in state['seenNativeBids'] if bid.get('status') == 'rendered'}
        actual_rendered = {(value['bid']['nativeId'], value['adId']) for value in state['renders']
                           if value.get('hasDocument') is True and value.get('bid', {}).get('adId') == value.get('adId') and identity(value['bid']) in responses}
        by_ad = {bid['adId']: bid for bid in state['seenNativeBids']}
    else:
        check(not state.get('prebidVersion') and all(not state.get(key) for key in ('calls', 'auctions', 'bidRequests', 'responses', 'renders',
              'wins', 'ends', 'noBids', 'timeouts', 'nativeBids', 'seenNativeBids')) and state['runtime']['readiness'].get('sdk') is None
              and state.get('instrumentation') == {'requestHook': 'waiting', 'nativeRequestPointerUnchanged': None}, 'OFF compatibility loaded/waited/dispatched native SDK demand')
        current_consent = state['runtime']['readiness']['consent']
        check(current_consent.get('ready') is True and current_consent.get('phase') == 'decision-ready'
              and type(current_consent.get('epoch')) is int and current_consent['epoch'] > 0,
              'OFF compatibility fixed-cohort current CMP decision is not ready')
    def selection(targeting, native):
        values = {key: value for key, value in targeting.items() if key.startswith('hb_adid')}
        if on:
            check(values and all(isinstance(value, list) and value and all(bids.get(ad_id) == {native} for ad_id in value) for value in values.values()),
                  'Compatibility actual native bid selector belongs to another N')
        else: check(not any(key.startswith('hb_') for key in targeting), 'OFF compatibility includes Prebid targeting')
        return {'position': targeting.get('position'), 'refresh_count': targeting.get('refresh_count'), **values}
    counts, logical_counts, native_logical, sent_maps, captured, handed_auctions = Counter(), Counter(), {}, {}, {}, {}
    for call, send, request in zip(state['gamCalls'], sends, wire):
        consent = call['context']['readiness']['consent']
        check(call.get('returned') is True and call.get('error') is None and call.get('slots')
              and consent.get('ready') is True and consent.get('phase') == 'decision-ready'
              and type(consent.get('epoch')) is int and consent['epoch'] > 0 and call['at'] == send['at']
              and call['phase'] == send['phase'], 'Compatibility native GAM boundary lacks ready consent or exact send clock/phase')
        if not on: check(consent['epoch'] == current_consent['epoch'], 'OFF compatibility GAM decision epoch differs from the unchanged current decision')
        _page(send, request, artifact)
        check(request.get('idEncoding') == 'gpt-dom-id-utf16-prefix-30' and request.get('pathEncoding') in ('literal', 'gpt-sra-comma-to-colon')
              and len(call['slots']) == len(send['slots']) == len(request['entries']), 'Compatibility native wire codec/group membership differs')
        for slot, observed, entry in zip(call['slots'], send['slots'], request['entries']):
            logical = _slot(slot, artifact); native = slot['nativeId']; binding = artifact['logicalBindings'][logical]
            check(_slot_identity(slot) in definitions and _current(call['context']['publisher'], logical, artifact)['nativeId'] == native,
                  'Compatibility historical handoff was not its actual current owned native generation')
            check(native not in captured or captured[native] == _slot_identity(slot), 'Compatibility native getter object/D/path mutated')
            captured[native] = _slot_identity(slot); native_logical[native] = logical
            selected = selection(slot['targeting'], native)
            check(selected['position'] == [binding['position']] and selected['refresh_count'] == [str(counts[native])], 'Compatibility native position/count lost per-N ownership')
            check(observed.get('nativeId') == native and observed.get('path') == slot['path'] and same(selection(observed['targeting'], native), selected), 'Compatibility observed send differs from actual native getter/slot targeting')
            check(entry.get('wireId') == gam_wire_id(native) and entry.get('wirePath') == gam_wire_path(slot['path'], request['pathEncoding'])
                  and same(selection(entry['targeting'], native), selected), 'Compatibility ordered wire N/path/selectors differ from actual handoff')
            if on:
                chosen = selected.get('hb_adid'); check(isinstance(chosen, list) and len(chosen) == 1
                    and (native, chosen[0]) in seen_rendered & actual_rendered, 'Compatibility same-N actual selected/rendered SDK bid missing')
                bid = by_ad[chosen[0]]; check(consent['epoch'] == auction_epochs.get(bid['auctionId']), 'Compatibility consent changed between native auction and GAM')
                handed_auctions.setdefault(native, []).append((bid['auctionId'], call['at']))
            counts[native] += 1; logical_counts[logical] += 1; sent_maps.setdefault(native, []).append(selected)
    requested, filled = {}, {}
    for event in state['gptEvents']:
        slot = event['slot']; _slot(slot, artifact); native = slot['nativeId']
        check(captured.get(native) == _slot_identity(slot), 'Compatibility actual GPT event getter object/N/path/ancestry differs from handoff')
        if event['type'] == 'slotRequested': requested.setdefault(native, []).append(selection(slot['targeting'], native))
        if event['type'] == 'slotRenderEnded' and event.get('empty') is False: filled.setdefault(native, []).append(selection(slot['targeting'], native))
    check(same(sent_maps, requested) and same(sent_maps, filled), 'Compatibility ordered same-N actual requested/filled/handed selectors differ')
    if on:
        check(set(native_auctions) == set(handed_auctions) and all(len(native_auctions[native]) == len(handed_auctions[native])
              and all(auction == chosen and ended <= sent for (auction, ended), (chosen, sent) in zip(native_auctions[native], handed_auctions[native]))
              for native in native_auctions), 'Compatibility per-N native auction/end and GAM handoff sequence differs')
    live = state['nativeSlots']; check(len(live) == len(artifact['logicalBindings']) == 3 and len({slot['nativeId'] for slot in live}) == 3, 'Compatibility live actual native slots are missing/duplicated')
    for logical, binding in artifact['logicalBindings'].items():
        current = _current(state['runtime']['publisher'], logical, artifact); native = current['nativeId']
        matches = [slot for slot in live if slot['nativeId'] == native]
        check(len(matches) == 1 and captured.get(native) == _slot_identity(matches[0]) and point['geometry'][logical]['nativeId'] == native
              and point['geometry'][logical]['path'] == binding['gamPath'], 'Compatibility current native object/geometry/GAM ownership differs')
        key = logical if on else binding['domId']; positions = [row for row in state['runtime']['revenue']['positions'] if row['id'] == key]
        check(len(positions) == 1 and type(positions[0].get('cycles')) is int and positions[0]['cycles'] == counts[native], 'Compatibility current-generation cycle count differs from actual native handoffs')
    return counts, logical_counts


def _rect(value):
    check(isinstance(value, dict) and all(_number(value.get(key)) for key in ('x', 'y', 'width', 'height', 'right', 'bottom'))
          and value['width'] >= 0 and value['height'] >= 0
          and abs(value['x'] + value['width'] - value['right']) <= .02 and abs(value['y'] + value['height'] - value['bottom']) <= .02,
          'Compatibility actual DOM rectangle is malformed/incoherent')
    return value


def _geometry(point, artifact):
    primary, peer, brand = _admit(artifact); geometry = point['geometry']
    check(set(geometry) == set(artifact['logicalBindings']), 'Compatibility actual geometry inventory differs')
    for logical, item in geometry.items():
        binding = artifact['logicalBindings'][logical]
        check(item['domId'] == binding['domId'] and item['path'] == binding['gamPath'] and item['frame']
              and item['frame']['id'].startswith('google_ads_iframe_' + binding['gamPath'] + '_'), 'Compatibility native frame/DOM/GAM identity differs')
        outer, host, parent, frame = [_rect(value) for value in (item['outer'], item['host'], item['parent'], item['frame']['rect'])]
        check(all(value['width'] > 0 and value['height'] > 0 for value in (outer, host, parent, frame))
              and frame['x'] >= outer['x'] - 2 and frame['right'] <= outer['right'] + 2
              and frame['y'] >= outer['y'] - 2 and frame['bottom'] <= outer['bottom'] + 2, 'Compatibility native creative escapes its positive authored host')
        copies = item['copies']; check(copies and all(value.get('connected') is True for value in copies), 'Compatibility authored DOM copy disconnected')
        for value in copies: _rect(value['rect'])
        active = [value for value in copies if value['copy'] == item['copy'] and same(value['rect'], outer)]
        check(len(active) == 1, 'Compatibility actual native host does not belong to one selected authored copy')
        layout = item['layout']
        check(layout['code'] == logical and layout['domId'] == binding['domId'] and layout['enabled'] is True
              and layout['effectiveCentering'] == artifact['config']['layoutPolicies'][logical]['centering'], 'Compatibility per-position effective layout policy differs')
        if logical == brand:
            style = item['publisherStyle']
            check(style['textAlign'] == 'right' and style['transform'] == 'matrix(1, 0, 0, 1, 7, 0)'
                  and [style[key] for key in ('marginTop', 'marginRight', 'marginBottom', 'marginLeft')] == ['3px', '13px', '5px', '11px']
                  and item['nativeStyle'] == {'marginLeft': '', 'marginRight': '', 'textAlign': ''}, 'Branding publisher CSS/margins/transform or released native centering changed')
            check((frame['width'], frame['height']) == (160, 600) and abs(frame['right'] - host['right']) <= 2
                  and frame['x'] >= 0 and frame['y'] >= 0 and frame['right'] <= 1800 and frame['bottom'] <= 900,
                  'Branding saved 160x600 creative is not physically visible and publisher-right-aligned')
        else:
            check((frame['width'], frame['height']) == (300, 250)
                  and item['nativeStyle'] == {'marginLeft': 'auto', 'marginRight': 'auto', 'textAlign': 'center'}
                  and abs(frame['x'] + frame['width']/2 - host['x'] - host['width']/2) <= 2,
                  'Ordinary native creative lost saved 300x250 horizontal centering')


def _resources(row, artifact, gpt, pin):
    on = artifact['mode']['effectivePrebid']; expected = {'wrapper': row['program'], **({'sdk': 'prebid.js'} if on else {})}
    check(same(row.get('gptPin'), pin), 'Compatibility native GPT pin differs')
    for kind, member in expected.items():
        values = [value for value in row['resources'] if value.get('kind') == kind]
        check(len(values) == 1 and values[0] == {'kind': kind, 'url': ORIGIN + '/original/' + member, **artifact['files'][member]}, 'Compatibility resource differs from exact original member: ' + member)
    values = [value for value in row['resources'] if value.get('kind') == 'gpt']
    check({value['url'] for value in values} == set(gpt) and all(value['sha256'] == sha256(gpt[value['url']])
          and value['byteSize'] == len(gpt[value['url']]) for value in values), 'Compatibility actual GPT resource bytes differ')
    for value in row['resources']:
        if value.get('kind') in expected or value.get('kind') == 'gpt': continue
        prefix = ORIGIN + '/original/'; url = value.get('url', ''); member = url[len(prefix):] if isinstance(url, str) and url.startswith(prefix) else None
        check(value.get('kind') == 'package-asset' and member in artifact['files'] and member != 'prebid.js'
              and value.get('sha256') == artifact['files'][member]['sha256'] and value.get('byteSize') == artifact['files'][member]['byteSize'], 'Compatibility resource is not original package/GPT bytes')
    if on:
        requests = {(value['bidder'], impression) for value in row['bidderRequests'] for impression in value['impressionIds']}
        check(requests and all((value['bidder'], value['requestId']) in requests for value in row['state']['responses']), 'Compatibility native responses lack actual serialized SSP impressions')
    else:
        check(not row['bidderRequests'] and len(artifact['files']) == 11 and artifact['nativeBootstrap'] is None
              and not any(value.get('host') in ('rtb.openx.net', 'hbopenbid.pubmatic.com')
                          or str(value.get('path', '')).rstrip('/').endswith('/prebid.js') for value in row['blocked']), 'OFF compatibility requested SDK/SSP transport')


def _case(row, artifact, engine, gpt, pin):
    name, program = row.get('case'), row.get('program'); on = artifact['mode']['effectivePrebid']
    check(type(row.get('schemaVersion')) is int and row['schemaVersion'] == 1 and row.get('kind') == 'runtime341-native-case'
          and row.get('scope') == 'partial-publisher-compatibility' and row.get('engine') == engine and name in CASES and program in PROGRAMS
          and row.get('passed') is True and row.get('fullAcceptance') is False and row.get('runtime341Qualified') is False
          and not row.get('errors') and not row.get('error'), 'Compatibility native row is incomplete/wrong-scope')
    check(same(row.get('binding'), _binding(artifact, program)) and row.get('expectedKeywordMerge') == (
          'documented333-additive-new-first' if on else 'qualified3401-publisher-replacement'), 'Compatibility exact original source/mode/program/SDK binding differs')
    check(row.get('checks') and all(value.get('passed') is True for value in row['checks']), 'Compatibility producer did not complete its assertions')
    primary, peer, brand = _admit(artifact)
    html = read_file(Path(artifact['filesDir'])/'implementation.html', expected=artifact['files']['implementation.html']['sha256'])
    check(row.get('fixturePage') == {'originalHtmlSha256': sha256(html), 'servedHtmlSha256': sha256(_fixture_html(html, artifact, program, name).encode()),
          'changes': ['select-original-program', 'publisher-lexical-globals', 'publisher-layout-css', 'case-specific-surrounding-dom']}, 'Compatibility original-bound publisher HTML/global/CSS input differs')
    expected_points = ['initial', 'startup-poll-finished', 'updated-input-before-refresh', 'final'] if name == 'publisher-keywords-tags' else ['initial', 'final'] if name == 'publisher-visible-duplicates' else ['initial']
    check(list(row['checkpoints']) == expected_points, 'Compatibility exact native checkpoints differ')
    ledgers = {}; previous = None; first = row['checkpoints']['initial']
    transition = 'publisher-tags-fallback' if name == 'publisher-keywords-tags' else 'publisher-duplicate-switch' if name == 'publisher-visible-duplicates' else None
    for key in expected_points:
        point = row['checkpoints'][key]; check(_number(point.get('at')), 'Compatibility native checkpoint clock missing')
        phase = transition if key in ('updated-input-before-refresh', 'final') and transition else 'initial'
        check(point['state'].get('phase') == phase, 'Compatibility checkpoint phase contradicts the declared publisher input action')
        for field in ('calls', 'gamCalls'):
            check(all(value.get('phase') == ('initial' if index < len(first['state'][field]) else transition)
                      for index, value in enumerate(point['state'][field])), 'Compatibility native request phase contradicts initial/changed publisher input chronology')
        check(all(value.get('phase') == ('initial' if index < len(first['sends']) else transition)
                  for index, value in enumerate(point['sends'])), 'Compatibility send phase contradicts initial/changed publisher input chronology')
        if previous is not None:
            check(point['at'] >= previous['at'] and same(point['wire'][:len(previous['wire'])], previous['wire'])
                  and same(point['sends'][:len(previous['sends'])], previous['sends']), 'Compatibility native send/wire history rewrote its earlier prefix')
            for field in ('calls', 'gamCalls', 'auctions', 'ends', 'gptEvents', 'definitions'):
                check(same(point['state'][field][:len(previous['state'][field])], previous['state'][field]), 'Compatibility native observation history rewrote its earlier prefix: ' + field)
        ledgers[key] = _ledger(point, artifact); _geometry(point, artifact); previous = point
    initial, final = row['checkpoints']['initial'], previous
    check(same(row['state'], final['state']) and same(row['sends'], final['sends']) and same(row['wire'], final['wire']), 'Compatibility final native state/send/wire differs from exact last checkpoint')
    _resources(row, artifact, gpt, pin)
    check(ledgers['initial'][1] == Counter({primary: 1, peer: 1, brand: 1}), 'Compatibility initial actual native three-position request baseline differs')
    if name == 'publisher-keywords-tags':
        settled, updated = [row['checkpoints'][key] for key in ('startup-poll-finished', 'updated-input-before-refresh')]
        check(settled['at'] - initial['at'] == 5000 and updated['at'] - settled['at'] == 500 and final['at'] - updated['at'] == 37000
              and row['actions'] == [{'kind': 'publisher-lexical-reassignment', 'at': settled['at'], 'articleTags': None, 'tags': 'FallbackOne, FallbackTwo'}], 'Compatibility lexical reassignment did not follow the bounded startup poll/refresh clocks')
        for point in (settled, updated):
            check(same(point['wire'], initial['wire']) and same(point['sends'], initial['sends'])
                  and all(same(point['state'][key], initial['state'][key]) for key in ('calls', 'gamCalls', 'auctions', 'ends', 'responses')),
                  'Changing publisher keywords alone emitted native auction/GAM/wire')
        check(ledgers['final'][1] == Counter({primary: 2, peer: 2, brand: 2})
              and any(send['phase'] == 'publisher-tags-fallback' for send in final['sends']), 'Compatibility lexical fallback did not reach exactly one natural refresh per position')
    elif name == 'publisher-visible-duplicates':
        old, new = initial['geometry'][primary], final['geometry'][primary]; old_id, new_id = old['nativeId'], new['nativeId']
        check(row['actions'] == [{'kind': 'publisher-duplicate-visibility-switch', 'at': initial['at']}]
              and old['copy'] == 'second' and new['copy'] == 'first' and old_id != new_id
              and len(old['copies']) == len(new['copies']) == 2, 'Compatibility duplicate visibility switch did not select a distinct current native identity')
        for geometry, selected, hidden in ((old, 'second', 'first'), (new, 'first', 'second')):
            active = [value for value in geometry['copies'] if value['copy'] == selected]; inactive = [value for value in geometry['copies'] if value['copy'] == hidden]
            check(len(active) == len(inactive) == 1 and active[0]['rect']['width'] > 0 and active[0]['rect']['height'] > 0
                  and inactive[0]['rect']['width'] == inactive[0]['rect']['height'] == 0, 'Compatibility hidden ancestor/copy geometry does not prove visible-only selection')
        check(same(row.get('heldIdentity'), {'nativeId': old_id, 'frameId': old['frame']['id'], 'connected': True})
              and same(row.get('retirement'), {'oldGetter': old_id, 'getterUnchanged': True, 'oldSlotStillRegistered': False,
                'oldHostConnected': False, 'oldFrameConnected': False, 'newHostDistinct': True, 'newFrameDistinct': True, 'oldFrameInNewHost': False}),
              'Compatibility old native getter/slot/host/creative was altered, retained or moved')
        check(old_id not in {slot['nativeId'] for slot in final['state']['nativeSlots']}
              and ledgers['final'][1] == Counter({primary: 2, peer: 1, brand: 1})
              and ledgers['final'][0][old_id] == ledgers['final'][0][new_id] == 1, 'Compatibility old N remained active or a duplicate switch affected healthy peers/per-N counters')
        for logical in (peer, brand):
            check(initial['geometry'][logical]['nativeId'] == final['geometry'][logical]['nativeId']
                  and initial['geometry'][logical]['frame']['id'] == final['geometry'][logical]['frame']['id'], 'Compatibility duplicate switch replaced a healthy peer/creative')
        if on:
            before = _current(initial['state']['runtime']['publisher'], primary, artifact); after = _current(final['state']['runtime']['publisher'], primary, artifact)
            check(after['generation'] > before['generation'], 'Compatibility duplicate did not retire the old ON generation')
    else:
        check(not row['actions'], 'Compatibility no-action geometry case unexpectedly changed input')
        if name == 'publisher-zero-width-recovery':
            dom = artifact['logicalBindings'][primary]['domId']; before = [value for value in row['before'] if value['id'] == dom]
            check(len(before) == 1 and _number(before[0].get('width')) and _number(before[0].get('parentWidth'))
                  and before[0]['width'] == before[0]['parentWidth'] == 0, 'Compatibility pre-wrapper fixed parent/host was not really 0px')
            item = initial['geometry'][primary]; candidates = item['recovery']['candidates']
            eligible = [value for value in candidates if value.get('code') == primary and value.get('domId') == dom and value.get('current') is True
                        and value.get('state') == 'recovered' and value.get('ownedMinWidth') is True]
            check(eligible and any(isinstance(value.get('fixedParentMeasurement'), dict)
                  and all(_number(value['fixedParentMeasurement'].get(key)) for key in ('beforeWidth', 'parentBeforeWidth', 'afterWidth'))
                  and value['fixedParentMeasurement'].get('phase') == 'remeasured'
                  and value['fixedParentMeasurement']['beforeWidth'] == value['fixedParentMeasurement']['parentBeforeWidth'] == 0
                  and value['fixedParentMeasurement']['afterWidth'] > 0 for value in eligible), 'Compatibility zero-width recovery lacks a real positive remeasurement')
            frame, parent = item['frame']['rect'], item['parent']
            check(item['outer']['width'] > 0 and parent['width'] > 0 and frame['x'] >= parent['x'] - 2 and frame['right'] <= parent['right'] + 2
                  and frame['y'] >= parent['y'] - 2 and frame['bottom'] <= parent['bottom'] + 2, 'Compatibility recovered creative escapes the formerly empty clipping parent')
    return {'engine': engine, 'case': name, 'mode': 'ON' if on else 'OFF', 'program': program, 'runId': row['runId'],
            'binding': row['binding'], 'nativeHandoffs': dict(ledgers[expected_points[-1]][0])}


def qualify_runtime341_compatibility(fixtures_path, engine_refs, expected_runtime_sha256, *, harness_root, harness_head, helper_root, helper_head):
    """Recompute the fixed four-case/two-mode/two-program/three-engine cohort."""
    check(valid_hash(expected_runtime_sha256) and COMMIT.fullmatch(harness_head) and COMMIT.fullmatch(helper_head), 'Choose exact compatibility runtime/driver/helper pins')
    fixture = attest_fixtures(fixtures_path); source = fixture['source']
    identity = {'runtimeId': source['pin']['runtimeId'], 'version': source['pin']['runtimeVersion'], 'runtimeSha256': source['runtimeSha256'], 'sourceHead': source['sourceHead']}
    check(identity['runtimeId'] == 'ad-runtime-3.41.0' and identity['version'] == '3.41.0' and identity['runtimeSha256'] == expected_runtime_sha256, 'Compatibility original source differs')
    artifacts = {value['key']: value for value in fixture['artifacts'] if value['key'] in ARTIFACTS}; check(set(artifacts) == ARTIFACTS, 'Both original compatibility modes are mandatory')
    for artifact in artifacts.values(): _admit(artifact)
    root, helper = Path(harness_root).resolve(), Path(helper_root).resolve()
    entries = {str(root/name): sha256(read_file(root/name)) for name in ENTRY_PATHS}
    for name in ENTRY_PATHS: check(sha256(git(root, 'show', harness_head + ':' + name)) == entries[str(root/name)], 'Compatibility runner differs from committed witness')
    names = sorted(name for name in git(helper, 'ls-tree', '-r', '--name-only', helper_head).decode().splitlines()
        if name.startswith('tests/runtime341/') and name.endswith(('.py', '.js', '.mjs'))
        or name.startswith('scripts/verify-runtime341-') and name.endswith('.py')
        or name in ('scripts/check-runtime341-native-qualification.py', 'scripts/seal-runtime341-native.py'))
    helpers = {name: sha256(read_file(helper/name)) for name in names}
    for name, digest in helpers.items(): check(sha256(git(helper, 'show', helper_head + ':' + name)) == digest, 'Compatibility helper differs from exact committed bytes: ' + name)
    gpt, pin = load_gpt(helper)
    check(isinstance(engine_refs, (list, tuple)) and len(engine_refs) == 3, 'Compatibility requires all three native engines')
    expected = {(engine, key, program, name) for engine in ENGINES for key in ARTIFACTS for program in PROGRAMS for name in CASES}
    seen, engines, runs, rows, references = set(), set(), set(), [], []
    public = [{key: value for key, value in artifact.items() if key not in ('sdk', 'config', 'snapshot')} for artifact in artifacts.values()]
    for reference in engine_refs:
        exact(reference, ('engine', 'path', 'sha256'), 'Compatibility receipt reference'); engine = reference['engine']
        check(engine in ENGINES and engine not in engines, 'Duplicate/unknown compatibility engine'); engines.add(engine)
        path = Path(reference['path']).resolve(); raw = read_file(path, expected=reference['sha256'], maximum=128*1024*1024)
        receipt = record(parsed(raw, 'Compatibility native receipt'), 'Compatibility native receipt')
        check(type(receipt.get('schemaVersion')) is int and receipt['schemaVersion'] == 1 and receipt.get('kind') == 'runtime341-publisher-compatibility-observations'
              and receipt.get('scope') == 'partial-publisher-compatibility' and receipt.get('completed') is True and receipt.get('status') == 'PASS'
              and receipt.get('engine') == engine and receipt.get('runtime341Qualified') is False and receipt.get('fullAcceptance') is False
              and type(receipt.get('processExitCode')) is int and receipt['processExitCode'] == 0 and same(receipt.get('source'), identity)
              and receipt.get('fixturesSha256') == fixture['fixturesSha256'] and same(receipt.get('artifacts'), public), 'Compatibility completion/source/original artifact binding differs')
        check(receipt.get('harness') == {'head': harness_head, 'driver': entries, 'helper': {'root': str(helper), 'head': helper_head, 'files': helpers}}, 'Compatibility pre-import driver/helper witness differs')
        snapshot = path.parent/'harness-snapshot'
        files = {str(index) + '-' + Path(name).name: entries[str(root/name)] for index, name in enumerate(ENTRY_PATHS)}
        files.update({'helpers/' + name: digest for name, digest in helpers.items()})
        check({item.relative_to(snapshot).as_posix() for item in snapshot.rglob('*') if item.is_file()} == set(files)
              and all(sha256(read_file(snapshot/name)) == digest for name, digest in files.items()), 'Compatibility captured executable closure differs from committed pre-import bytes')
        _network(receipt)
        cases = receipt.get('cases'); check(isinstance(cases, list) and len(cases) == 16 and type(receipt.get('total')) is int
              and type(receipt.get('passed')) is int and receipt['total'] == receipt['passed'] == 16
              and isinstance(receipt.get('browserVersion'), str) and receipt['browserVersion'], 'Compatibility exact engine matrix missing')
        for row in cases:
            key = (engine, row.get('binding', {}).get('artifactKey'), row.get('program'), row.get('case'))
            check(key in expected and key not in seen and isinstance(row.get('runId'), str) and row['runId'] and row['runId'] not in runs, 'Compatibility case/run identity duplicated or unrecognized')
            seen.add(key); runs.add(row['runId']); rows.append(_case(row, artifacts[key[1]], engine, gpt, pin))
        references.append({'engine': engine, 'path': str(path), 'sha256': sha256(raw)})
    check(seen == expected and engines == ENGINES, 'Compatibility fixed 48-case native cohort incomplete')
    return {'schemaVersion': 1, 'kind': 'runtime341-compatibility-cohort-qualification', 'status': 'PASS', 'completed': True,
        'scope': 'independent-original-native-publisher-compatibility-cohort', 'runtime341Qualified': False, 'fullAcceptance': False,
        'source': identity, 'sourceCommit': source['sourceCommit'], 'fixtures': {'path': fixture['fixturesPath'], 'sha256': fixture['fixturesSha256']},
        'engines': references, 'total': len(rows), 'cases': rows,
        'harness': {'sourceRoot': str(root), 'sourceHead': harness_head, 'files': entries},
        'helper': {'sourceRoot': str(helper), 'sourceHead': helper_head, 'files': helpers},
        'limits': ['Original generated directory bytes and native observations only; these local-parity inputs do not claim original ZIP acquisition.',
                   'No hosted TEST, active publisher mutation, server campaign acceptance, revenue uplift or whole-release qualification.']}
