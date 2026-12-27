"""Independent, offline qualification of original HTML341 consent observations.

The observer/driver is a committed input, not an acceptance oracle. This checker
does not import consent_scenarios, its predicates, or its claimed proof/passed
fields. It reads original package lineage, the captured native ledgers, provider
events, and serialized requests. It never executes a browser or an auction.
"""
import argparse
import base64
from collections import Counter
import copy
from datetime import datetime, timezone
import hashlib
import importlib
import json
from pathlib import Path
import re
import subprocess
import sys

ENGINES = ('chromium', 'firefox', 'webkit')
PROGRAMS = ('ads.js', 'ads.min.js')
CASES = ('cmp-missing-late', 'cmp-unknown-error', 'cmp-api-replacement',
         'cmp-valid-denied-permissions', 'cmp-revoked-deferred-auction')
DRIVER = 'tests/runtime341/consent_scenarios.py'
HASH = re.compile(r'[0-9a-f]{64}\Z')
COMMIT = re.compile(r'[0-9a-f]{40}\Z')
UUID = re.compile(r'[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}\Z')
TC_HASHES = ('d9230f2daaeec4a237faa0cdd0755d51d10e509121e18d83334c965eb713d6d8',
             '86bbf7bb82d5b0f2edad60b6906dd4f5057152325bddd265131eade31be3e7cc',
             '04e62d264919026bd73de8a9ba36a159b27f18a403eafcabde83ace7cb3af2de')


class ConsentQualificationError(AssertionError):
    pass


def require(value, message):
    if not value:
        raise ConsentQualificationError(message)


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def read(path, expected=None, maximum=32 * 1024 * 1024):
    path = Path(path)
    require(path.is_file() and not path.is_symlink(), 'Ordinary evidence file required: ' + str(path))
    size = path.stat().st_size
    require(0 < size <= maximum, 'Evidence size is out of bounds: ' + str(path))
    raw = path.read_bytes()
    require(len(raw) == size, 'Evidence changed during read: ' + str(path))
    if expected is not None:
        require(isinstance(expected, str) and HASH.fullmatch(expected) and digest(raw) == expected,
                'Evidence checksum differs: ' + str(path))
    return raw


def parse(raw):
    def pairs(items):
        result = {}
        for key, value in items:
            require(key not in result, 'Duplicate JSON member: ' + key)
            result[key] = value
        return result
    return json.loads(raw, object_pairs_hook=pairs,
                      parse_constant=lambda _: require(False, 'Nonfinite JSON value'))


def git(root, *arguments):
    result = subprocess.run(['git', *arguments], cwd=root, capture_output=True, check=False)
    require(result.returncode == 0, 'Unavailable committed witness: ' + str(root))
    return result.stdout


def integer(value, minimum=0):
    return type(value) is int and value >= minimum


def codec_vectors():
    """Encode the fixed synthetic core with integer packing; decode byte offsets.

    This is a separate codec from the driver's string-slicing implementation.
    Actual observations contain only hashes; these public synthetic vectors are
    reconstructed in memory and never written as raw TC/user data.
    """
    stamp = int(datetime(2026, 12, 21, 12, tzinfo=timezone.utc).timestamp()) * 10
    proofs = []
    for revision in range(3):
        granted = revision != 2
        fields = [(2, 6), (stamp, 36), (stamp, 36), (42, 12), (revision + 1, 12),
                  (0, 6), (4, 6), (13, 6), (100, 12), (4, 6), (1, 1), (0, 1),
                  (3 << 10 if granted else 0, 12),
                  (((1 << 10) - 1) << 14 if granted else 0, 24),
                  (((1 << 10) - 1) << 14 if granted else 0, 24),
                  (0, 1), (6, 6), (1, 6)]
        for _ in range(2):
            fields.extend([(1000, 16), (0, 1), ((1 << 1000) - 1 if granted else 0, 1000)])
        fields.append((0, 12))
        value, width = 0, 0
        for number, bits in fields:
            require(integer(number) and number < 1 << bits, 'Invalid synthetic TCF field')
            value = (value << bits) | number
            width += bits
        # TCF uses six-bit base64url characters, not ordinary byte padding.
        pad = (-width) % 24
        encoded = base64.urlsafe_b64encode((value << pad).to_bytes((width + pad) // 8, 'big')).decode()
        token = encoded[:(width + 5) // 6]
        # A core segment can end after a single six-bit character; append zero
        # sextets for byte decoding, then validate every trailing bit below.
        raw = base64.urlsafe_b64decode(token + 'A' * (-len(token) % 4))
        number = int.from_bytes(raw, 'big')
        cursor = 0
        def field(bits):
            nonlocal cursor
            cursor += bits
            return (number >> (len(raw) * 8 - cursor)) & ((1 << bits) - 1)
        require([field(bits) for bits in (6, 36, 36, 12, 12, 6, 6, 6, 12, 6, 1, 1)] ==
                [2, stamp, stamp, 42, revision + 1, 0, 4, 13, 100, 4, 1, 0], 'TCF core identity differs')
        require(field(12) == (3072 if granted else 0), 'TCF special features differ')
        for _ in range(2):
            require(field(24) == (16760832 if granted else 0), 'TCF purposes/LI differ')
        require([field(1), field(6), field(6)] == [0, 6, 1], 'TCF publisher scope differs')
        for _ in range(2):
            require([field(16), field(1)] == [1000, 0], 'TCF vendor encoding differs')
            permissions = field(1000)
            require(permissions == ((1 << 1000) - 1 if granted else 0), 'TCF vendor permissions differ')
            require(all(bool((permissions >> (1000 - vendor)) & 1) == granted for vendor in (69, 76, 755)),
                    'TCF actual bidder vendor permissions differ')
        require(field(12) == 0 and number & ((1 << (len(raw) * 8 - cursor)) - 1) == 0,
                'TCF restrictions/trailing bits differ')
        require(digest(token.encode()) == TC_HASHES[revision], 'Independent TCF vector hash differs')
        proofs.append({'revision':revision, 'sha256':TC_HASHES[revision], 'version':2,
                       'cmpId':42, 'cmpVersion':revision + 1, 'gvl':100, 'policy':4,
                       'purposeConsents':list(range(1, 11)) if granted else [],
                       'vendorConsentSamples':{str(v):granted for v in (69, 76, 755)}})
    return proofs


def helper_files(root):
    paths = list((root / 'scripts').glob('verify-runtime341-*.py'))
    paths += [root / 'scripts/check-runtime341-native-qualification.py', root / 'scripts/seal-runtime341-native.py']
    paths += list((root / 'tests/runtime341').glob('*.py')) + list((root / 'tests/runtime341').glob('*.js')) + list((root / 'tests/runtime341').glob('*.mjs'))
    return {p.relative_to(root).as_posix():digest(read(p)) for p in sorted(paths)}


def committed_inputs(driver_root, driver_commit, helper_root, helper_head):
    # Check executable dependencies before importing even neutral input readers.
    require(git(driver_root, 'rev-parse', 'HEAD').decode().strip() == driver_commit and
            git(helper_root, 'rev-parse', 'HEAD').decode().strip() == helper_head, 'Driver/helper HEAD differs')
    require(git(driver_root, 'show', driver_commit + ':' + DRIVER) == read(driver_root / DRIVER),
            'Uncommitted consent driver bytes')
    for path, sha in helper_files(helper_root).items():
        require(digest(git(helper_root, 'show', helper_head + ':' + path)) == sha, 'Uncommitted helper: ' + path)


def provenance(receipt, directory, driver_root, driver_commit, helper_root, helper_head):
    require(git(driver_root, 'rev-parse', 'HEAD').decode().strip() == driver_commit and
            git(helper_root, 'rev-parse', 'HEAD').decode().strip() == helper_head, 'Driver/helper HEAD differs')
    driver_raw = read(driver_root / DRIVER)
    require(git(driver_root, 'show', driver_commit + ':' + DRIVER) == driver_raw, 'Uncommitted consent driver bytes')
    files = helper_files(helper_root)
    expected = {'runner':{'sourceRoot':str(driver_root), 'sourceHead':driver_commit, 'path':DRIVER,
                           'sha256':digest(driver_raw)},
                'helpers':{'sourceRoot':str(helper_root), 'sourceHead':helper_head, 'files':files}}
    require(receipt.get('harness') == expected, 'Captured runner/helper closure differs')
    if helper_head != 'c3f6b9b2b1ea04607b9405add129e752a2370697':
        require(receipt.get('helperGeneration') == 'modern-precommitted-helper',
                'Modern consent run lacks its explicit precommitted helper admission')
    read(directory / 'harness-snapshot/consent-runner.py', digest(driver_raw))
    for path, sha in files.items():
        require(digest(git(helper_root, 'show', helper_head + ':' + path)) == sha, 'Uncommitted helper: ' + path)
        read(directory / 'harness-snapshot' / path, sha)
    return expected


def isolation(receipt):
    parent = receipt.get('parentIsolation', {})
    require(parent.get('unchanged') is True and parent.get('before') == parent.get('after') and parent.get('before'),
            'Parent namespace/interfaces/routes changed or are unproven')
    samples = receipt.get('networkIsolation', {})
    before, after = samples.get('before'), samples.get('after')
    require(isinstance(before, dict) and before == after, 'Child isolation changed during native execution')
    for key, prefix in [('networkNamespace', 'net'), ('userNamespace', 'user')]:
        require(re.fullmatch(prefix + r':\[\d+\]', str(parent['before'].get(key))) and
                re.fullmatch(prefix + r':\[\d+\]', str(before.get(key))) and
                before[key] != parent['before'].get(key), 'Child inherited its parent namespace')
    require(before.get('interfaces') == ['lo'] and before.get('loopbackUp') is False and
            integer(before.get('loopbackFlags')) and before['loopbackFlags'] & 8 and not before['loopbackFlags'] & 1,
            'Route-fulfilled consent cohort must retain only DOWN loopback')
    rows = [line.split() for line in before.get('routes', '').splitlines() if line.strip()]
    require(not rows or len(rows) == 1 and rows[0][0] == 'Iface', 'External IPv4 route')
    for line in before.get('ipv6Routes', '').splitlines():
        parts = line.split()
        require(len(parts) == 10 and parts[-1] == 'lo' and int(parts[4], 16) == 0,
                'External IPv6 interface/gateway')
        dest, prefix, flags = int(parts[0], 16), int(parts[1], 16), int(parts[8], 16)
        require(dest == prefix == 0 and flags & 0x200 and not flags & 1, 'Forwardable IPv6 route')
    for text, key in [('routes', 'routesSha256'), ('ipv6Routes', 'ipv6RoutesSha256')]:
        require(digest(before[text].encode()) == before.get(key), 'Route evidence digest differs')
    return {'networkNamespace':before['networkNamespace'], 'userNamespace':before['userNamespace'],
            'parentUnchanged':True, 'loopbackUp':False}


def no_private_tc(value):
    if isinstance(value, dict):
        require(not {'tcString', 'gdpr_consent', 'rawTC', 'rawTcString'} & value.keys(), 'Raw TC data in consent receipt')
        for item in value.values():
            no_private_tc(item)
    elif isinstance(value, list):
        for item in value:
            no_private_tc(item)


def readiness(point):
    return point['state']['runtime']['readiness']


def operations(point):
    return point['state']['runtime']['operations']


def provider_event(point, mode, *, api=None, stale=False):
    events = [event for event in point['provider']['trace'] if event.get('mode') == mode and
              event.get('command') == ('queued-former-api-callback' if stale else 'provider-event') and
              (api is None or event.get('api') == api)]
    require(events, 'Missing actual provider event: ' + mode)
    return events


def decision(point, token, api=None):
    events = provider_event(point, token, api=api)
    require(all(event.get('success') is True and event.get('gdprScope') == 'true' and
                event.get('cmpStatus') == 'loaded' and event.get('token') == token and
                event.get('eventStatus') == ('tcloaded' if token == 'grant1' else 'useractioncomplete')
                for event in events), 'Provider decision lacks valid true-GDPR completed authority')
    rd = readiness(point)
    require(rd['consent'].get('ready') is True and rd['consent'].get('phase') == 'decision-ready' and
            integer(rd['consent'].get('epoch'), 1), 'Runtime did not accept a completed real decision')
    return min(event['at'] for event in events)


def pending(point):
    state = point['state']
    require(readiness(point)['consent'].get('ready') is False and
            readiness(point)['consent'].get('epoch') == 0, 'Pending startup acquired consent authority')
    require(all(state.get(key) == [] for key in ['calls', 'auctions', 'bidRequests', 'responses', 'gamCalls',
                'seenNativeBids', 'renders', 'ends']) and point['wire'] == [] and point['bidderRequests'] == [] and
            not any(item['kind'] == 'sdk' for item in point['resources']),
            'Pending/unknown/error CMP started SDK, demand, or native GAM')


def logical(slot, artifact, context):
    require(isinstance(slot.get('nativeId'), str) and slot['nativeId'] and integer(slot.get('object'), 1),
            'Native GPT slot getter/object identity missing')
    rows = [row for row in artifact['logicalBindings'].values() if row['domId'] in slot.get('ancestorIds', [])]
    require(len(rows) == 1 and slot.get('path') == rows[0]['gamPath'], 'Native getter/DOM/GAM path lacks original ownership')
    row = rows[0]
    if artifact['mode']['effectivePrebid']:
        require(slot['nativeId'] not in set(artifact['logicalBindings']) |
                {binding['domId'] for binding in artifact['logicalBindings'].values()}, 'Native and authored namespaces were conflated')
        matches = [p for p in (context.get('publisher') or {}).get('slots', []) if
                   p.get('nativeId') == slot['nativeId'] and p.get('logicalId') == row['code'] and
                   p.get('domId') == row['domId'] and p.get('current') is True and integer(p.get('generation'), 1)]
        require(len(matches) == 1, 'Missing current original native publisher binding/generation')
    else:
        require(slot['nativeId'] == row['domId'], 'Ordinary OFF getter differs from original authored D')
    return row['code']


def selected(value):
    result = set()
    if isinstance(value, dict):
        for key, item in value.items():
            if key == 'hb_adid' or key.startswith('hb_adid_'):
                result.update(str(v) for v in (item if isinstance(item, list) else [item]))
            result.update(selected(item))
        if str(value.get('key', '')).startswith('hb_adid'):
            item = value.get('value', [])
            result.update(str(v) for v in (item if isinstance(item, list) else [item]))
    elif isinstance(value, list):
        for item in value:
            result.update(selected(item))
    return result


def hb_selection(target):
    return tuple(sorted((key, tuple(value)) for key, value in target.items() if key.startswith('hb_')))


def native_ledger(point, artifact):
    """Independently join actual getter → native handoff/event → serialized wire."""
    state = point['state']
    handed, logical_counts, wire_counts, event_counts = Counter(), Counter(), Counter(), Counter()
    native = {}
    for call in state['gamCalls']:
        require(call.get('returned') is True and call.get('error') is None and call.get('slots'), 'Native GAM handoff failed/was empty')
        consent = call['context']['readiness']['consent']
        require(consent.get('ready') is True and integer(consent.get('epoch'), 1), 'GAM handoff used pending consent')
        for slot in call['slots']:
            code = logical(slot, artifact, call['context'])
            identity = (slot['nativeId'], slot['path'])
            require(identity not in native or native[identity] == code, 'Native identity changed logical owner')
            native[identity] = code
            handed[(identity, hb_selection(slot['targeting']))] += 1
            logical_counts[code] += 1
    for event in state['gptEvents']:
        if event['type'] == 'slotRequested':
            slot = event['slot']
            event_counts[((slot['nativeId'], slot['path']), hb_selection(slot['targeting']))] += 1
    require(handed and handed == event_counts, 'Native GPT handoff and slotRequested disagree')
    for wire in point['wire']:
        require(wire.get('method') in ('GET', 'POST') and wire.get('idEncoding') == 'gpt-dom-id-utf16-prefix-30' and
                wire.get('pathEncoding') in ('literal', 'gpt-sra-comma-to-colon') and wire.get('entries'), 'Missing native GAM wire codec')
        for entry in wire['entries']:
            # These fixtures' real N/D are ASCII and shorter than GPT's30-code-unit prefix.
            matches = [identity for identity in native if identity[0] == entry.get('wireId') and
                       (identity[1].replace(',', ':') if wire['pathEncoding'] == 'gpt-sra-comma-to-colon' else identity[1]) == entry.get('wirePath')]
            require(len(matches) == 1, 'Wire ID/path is not an unambiguous captured native getter')
            wire_counts[(matches[0], hb_selection(entry['targeting']))] += 1
        require(wire['ids'] == [entry['wireId'] for entry in wire['entries']] and
                all(wire['slots'].get(entry['wireId']) == entry['targeting'] for entry in wire['entries']), 'Wire duplicate views differ')
    require(handed == wire_counts, 'Actual handoff/event/wire selected bids or counts differ')
    for code, count in logical_counts.items():
        key = code if artifact['mode']['effectivePrebid'] else artifact['logicalBindings'][code]['domId']
        rows = [p for p in state['runtime']['revenue']['positions'] if p.get('id') == key]
        require(len(rows) == 1 and rows[0].get('cycles') == count, 'Committed cycles differ from real GAM requests: ' + code)
    return logical_counts


def wire_consent(point, hashes):
    require(point['wire'], 'No actual GAM consent wire')
    for wire in point['wire']:
        require(wire['consent'].get('gdpr') == ['1'] and len(wire['consent'].get('tcStringSha256', [])) == 1 and
                wire['consent']['tcStringSha256'][0] in hashes, 'Serialized GAM lacks the exact true-GDPR TC decision')


def native_demands(point, artifact, denied=False):
    state = point['state']
    on = artifact['mode']['effectivePrebid']
    if not on:
        require(not any(r['kind'] == 'sdk' for r in point['resources']) and
                all(state.get(key) == [] for key in ['calls', 'auctions', 'bidRequests', 'responses', 'seenNativeBids', 'renders', 'ends']) and
                not point['bidderRequests'], 'OFF started Prebid demand')
        return
    require(state['prebidVersion'] == 'v' + artifact['nativeBootstrap']['version'] and
            state['instrumentation'] == {'requestHook':'actual-native-before', 'nativeRequestPointerUnchanged':True},
            'Native SDK version or unchanged real request.before observation missing')
    require(state['calls'], 'ON never called actual native requestBids')
    calls = {call['auctionId']:call for call in state['calls']}
    require(len(calls) == len(state['calls']), 'Native auction request ID reused')
    for auction_id, call in calls.items():
        require(call['context']['readiness']['consent'].get('ready') is True and
                integer(call['context']['readiness']['consent'].get('epoch'), 1), 'Native request started without valid consent epoch')
        ids = [unit['nativeId'] for unit in call['units']]
        require(len(ids) == 2 and len(set(ids)) == 2 and all(set(unit['bidders']) == {'openx', 'pubmatic'} for unit in call['units']),
                'Actual native request lost a configured position/bidder')
        owners = [p for p in call['context']['publisher']['slots'] if p.get('current') is True and p.get('nativeId') in ids]
        require(len(owners) == len(ids) and {p['logicalId'] for p in owners} == set(artifact['logicalBindings']) and
                all(p.get('domId') == artifact['logicalBindings'][p['logicalId']]['domId'] and
                    integer(p.get('generation'), 1) for p in owners), 'Native request IDs do not belong to both original current hosts')
        require(any(end['auctionId'] == auction_id and sorted(end['nativeIds']) == sorted(ids) and
                    end['at'] >= call['at'] for end in state['ends']), 'Actual native request lacks same-ID/native-unit auctionEnd')
    if denied:
        require(not point['bidderRequests'] and all(state[key] == [] for key in ['bidRequests', 'responses', 'seenNativeBids', 'nativeBids', 'renders', 'wins']),
                'Native denied vendor/purpose produced actual SSP transport/bid/render')
        blocked = {bidder for event in point['nativeTcfEnforcement'] for bidder in event.get('biddersBlocked', [])}
        require({'openx', 'pubmatic'} <= blocked, 'Actual native TCF2 enforcement did not block both vendors')
        return
    require(state['auctions'] and state['bidRequests'] and state['responses'] and state['renders'], 'Native positive demand/result/render witness missing')
    for call in state['calls']:
        require(any(event['auctionId'] == call['auctionId'] and
                    sorted(event['nativeIds']) == sorted(unit['nativeId'] for unit in call['units'])
                    for event in state['auctions']), 'Positive native call lacks real auctionInit')
    transports = Counter((r['bidder'], tuple(sorted(r['impressionIds']))) for r in point['bidderRequests'])
    requested = Counter((r['bidder'], tuple(sorted(b['bidId'] for b in r['bids']))) for r in state['bidRequests'])
    require(transports and transports == requested and all(r.get('gdpr') == 1 and r.get('consentSha256') in TC_HASHES[:2]
                for r in point['bidderRequests']), 'Real ORTB bidder request IDs/consent do not match native bidRequested')
    for transport in point['bidderRequests']:
        decisions = [e for e in point['provider']['trace'] if e.get('at', 0) <= transport['at'] and
                     e.get('command') in ('provider-event', 'addEventListener') and e.get('success') is True and
                     e.get('gdprScope') == 'true' and e.get('token') in ('grant1', 'grant2')]
        require(decisions and transport['consentSha256'] == TC_HASHES[0 if decisions[-1]['token'] == 'grant1' else 1],
                'Actual ORTB transport consent does not match its contemporaneous provider decision')
    requests = state['runtime']['operations']['requests']
    by_request = {r['requestId']:r for r in requests}
    require(len(by_request) == len(requests), 'Native captured request ID is ambiguous/reused')
    for event in state['bidRequests']:
        require(event['auctionId'] in calls, 'Unrequested native auction')
        call = calls[event['auctionId']]
        epoch = call['context']['readiness']['consent']['epoch']
        for bid in event['bids']:
            record = by_request.get(bid['bidId'], {})
            slots = [p for p in call['context']['publisher']['slots'] if p['nativeId'] == bid['nativeId'] and p['current']]
            require(len(slots) == 1 and record.get('nativeId') == bid['nativeId'] and record.get('auctionId') == event['auctionId'] and
                    record.get('consentEpoch') == epoch and record.get('generation') == slots[0]['generation'] and
                    record.get('logicalId') == slots[0]['logicalId'] and record.get('ambiguous') is False,
                    'Actual native request lost its captured auction/epoch/N/generation')
    bids = {bid['adId']:bid for bid in state['seenNativeBids']}
    require(len(bids) == len(state['seenNativeBids']), 'Actual native adId reused')
    for bid in state['responses']:
        record = by_request.get(bid.get('requestId'), {})
        require(record.get('nativeId') == bid.get('nativeId') and record.get('auctionId') == bid.get('auctionId') and
                bid.get('adId') in bids and bid.get('object') == bids[bid['adId']].get('object'), 'Native bidResponse lost real request/object identity')
    for call in state['gamCalls']:
        epoch = call['context']['readiness']['consent']['epoch']
        for slot in call['slots']:
            require(slot['targeting'].get('aq_bid_origin') == ['fresh'], 'Positive native handoff was not fresh demand')
            require(slot['targeting'].get('hb_adid'), 'Positive handoff lacks actual native creative')
            for ad_id in selected(slot['targeting']):
                bid = bids.get(ad_id, {})
                record = by_request.get(bid.get('requestId'), {})
                require(bid.get('nativeId') == slot['nativeId'] and record.get('consentEpoch') == epoch and
                        bid.get('cpm', 0) > 0 and bid.get('currency') == 'EUR', 'GAM selected stale/foreign native bid or epoch')
    for render in state['renders']:
        bid = bids.get(render.get('adId'), {})
        require(bid and render['bid'].get('object') == bid.get('object') and bid.get('status') == 'rendered' and
                render.get('hasDocument') is True, 'Actual native render lost its native bid/document')


def validate_case(row, artifact, engine, gpt_assets, gpt_pin):
    require(row.get('schemaVersion') == 1 and row.get('kind') == 'runtime341-native-case' and
            row.get('engine') == engine and row.get('program') in PROGRAMS and row.get('case') in CASES and
            UUID.fullmatch(str(row.get('runId'))), 'Invalid native consent case identity')
    require(not row.get('error') and row.get('errors') == [] and row.get('nativeErrorDetails') == [] and
            row['state'].get('errors') == [], 'Native/browser error in consent evidence')
    binding = {key:artifact[key] for key in ['runtimeSha256', 'sourceKind', 'mode', 'effectiveConfigSha256',
                                             'originalSnapshotSha256', 'sdkSha256']}
    binding.update(artifactKey=artifact['key'], program=row['program'], programSha256=artifact['programHashes'][row['program']])
    require(row.get('binding') == binding, 'Case is not bound to the exact original package/program/mode')
    no_private_tc(row)
    require(row.get('runtime341Qualified') is False and row.get('fullAcceptance') is False, 'Observation falsely claims whole-version acceptance')
    require(row.get('gptPin') == gpt_pin, 'Native GPT declared pin differs')
    resources = row['resources']
    require(Counter(r['kind'] for r in resources) == Counter({'wrapper':1, 'gpt':2, **({'sdk':1} if artifact['mode']['effectivePrebid'] else {})}),
            'Unexpected wrapper/native SDK/GPT resource count')
    for item in resources:
        if item['kind'] == 'gpt':
            require(item['url'] in gpt_assets and digest(gpt_assets[item['url']]) == item['sha256'] and
                    len(gpt_assets[item['url']]) == item['byteSize'], 'Native GPT resource bytes differ')
        else:
            name = row['program'] if item['kind'] == 'wrapper' else 'prebid.js'
            require(item['sha256'] == artifact['files'][name]['sha256'] and item['byteSize'] == artifact['files'][name]['byteSize'] and
                    item['url'].endswith('/original/' + name), 'Original wrapper/native SDK resource bytes differ')
    for diagnostic in row['auxiliaryResponses']:
        require(diagnostic.get('kind') == 'gpt-diagnostic-204' and diagnostic.get('host') == 'pagead2.googlesyndication.com' and
                diagnostic.get('path') == '/pagead/gen_204' and diagnostic.get('method') == 'GET' and
                diagnostic.get('status') == 204 and diagnostic.get('byteSize') == 0, 'Unreviewed synthetic diagnostic response')
    require(all(event.get('gdprScope') != 'false' for event in row['provider']['trace']), 'Out-of-scope GDPR was manufactured')
    checkpoints = row['checkpoints']
    expected_labels = {
        'cmp-missing-late':['initial-pending', 'late-api-still-pending', 'healthy-first-decision'],
        'cmp-unknown-error':['initial-pending', 'error-callback', 'true-scope-empty-tc', 'healthy-first-decision'],
        'cmp-api-replacement':['initial-pending', 'new-api-pending', 'former-api-stale-grant', 'healthy-first-decision',
                               'before-native-api-replacement', 'native-api-replacement-held'],
        'cmp-valid-denied-permissions':['initial-pending', 'denied-completed-decision', 'denied-native-settled'],
        'cmp-revoked-deferred-auction':['initial-pending', 'healthy-first-decision', 'before-deferred-refresh', 'deferred-native-auction',
                                      'consent-revoked', 'old-responses-settled', 'fresh-native-recovery'],
    }[row['case']]
    require(list(checkpoints) == expected_labels, 'Missing/extra/reordered consent checkpoints')
    last_time = 0
    for label, point in checkpoints.items():
        require(integer(point['at'], last_time), 'Consent checkpoint clock regressed')
        last_time = point['at']
        for key in ['wire', 'resources', 'bidderRequests']:
            require(point[key] == row[key][:len(point[key])], 'Checkpoint external ledger is not an original prefix')
        for key in ['calls', 'auctions', 'ends', 'bidRequests', 'responses', 'gamCalls', 'gptEvents']:
            require(point['state'][key] == row['state'][key][:len(point['state'][key])], 'Checkpoint native ledger was rewritten')
        require(point['provider']['trace'] == row['provider']['trace'][:len(point['provider']['trace'])], 'Provider history was rewritten')
        # The provider's first add_init_script installation precedes Playwright
        # Clock's document hook, so that non-decision marker uses wall time.
        # Every real callback/decision and every later physical swap uses the
        # controlled page clock and must already exist at this checkpoint.
        require(all(integer(event.get('at')) and (event['at'] <= point['at'] or
                    index == 0 and event.get('command') == 'physical-api-install' and
                    event.get('gdprScope') == 'not-a-decision')
                    for index, event in enumerate(point['provider']['trace'])),
                'Provider event lies after its captured checkpoint')
        require(not point['state']['errors'], 'Checkpoint contained native error')
    last = checkpoints[expected_labels[-1]]
    require(all(row[key] == last[key] for key in ['wire', 'resources', 'bidderRequests']) and
            all(row['state'][key] == last['state'][key] for key in ['calls', 'auctions', 'ends', 'responses', 'bidRequests', 'gamCalls']),
            'Final native request/result ledger was not covered by the final consent checkpoint')
    for label in expected_labels:
        if label in ('initial-pending', 'late-api-still-pending', 'error-callback', 'true-scope-empty-tc',
                     'new-api-pending', 'former-api-stale-grant'):
            pending(checkpoints[label])
    initial = readiness(checkpoints['initial-pending'])
    name = row['case']
    if name == 'cmp-missing-late':
        require(initial['consent']['phase'] == 'cmp-missing' and initial['consentLifecycle']['stalled'] is True and
                initial['consentLifecycle']['registrations'] == 0 and initial['consentLifecycle']['nativeLocked'] is False,
                'Missing CMP was not genuinely stalled before native initialization')
    elif name == 'cmp-unknown-error':
        require(initial['consent']['phase'] == 'scope-unknown' and
                readiness(checkpoints['error-callback'])['consent']['phase'] == 'cmp-error' and
                readiness(checkpoints['true-scope-empty-tc'])['consent']['phase'] == 'cmp-loading', 'Unknown/error/empty-TC authority collapsed')
        require(any(e.get('gdprScope') == 'unknown' for e in checkpoints['initial-pending']['provider']['trace']) and
                any(e.get('success') is False and e.get('cmpStatus') == 'error' for e in checkpoints['error-callback']['provider']['trace']),
                'Real unknown/error provider inputs missing')
    denied = name == 'cmp-valid-denied-permissions'
    first = checkpoints['denied-completed-decision' if denied else 'healthy-first-decision']
    first_at = decision(first, 'denied' if denied else 'grant1', 'B' if name == 'cmp-api-replacement' else 'A')
    require(all(call['at'] >= first_at for call in first['state']['calls'] + first['state']['gamCalls']), 'Native request preceded actual provider decision')
    native_demands(first, artifact, denied)
    counts = native_ledger(first, artifact)
    require(set(counts) == set(artifact['logicalBindings']) and all(count == 1 for count in counts.values()), 'First real decision did not serve both original positions once')
    wire_consent(first, {TC_HASHES[2 if denied else 0]})
    if name == 'cmp-api-replacement':
        pre = readiness(checkpoints['new-api-pending'])['consentLifecycle']
        stale = readiness(checkpoints['former-api-stale-grant'])['consentLifecycle']
        require(pre['replacements'] >= 1 and pre['registrations'] >= 2 and pre['nativeLocked'] is False and stale['staleCallbacks'] > 0,
                'Pre-native replacement/stale callback was not genuinely observed')
        provider_event(checkpoints['former-api-stale-grant'], 'grant1', api='A', stale=True)
        before, after = checkpoints['before-native-api-replacement'], checkpoints['native-api-replacement-held']
        health = readiness(after)['consentLifecycle']
        require(after['at'] - before['at'] >= 37000 and health.get('nativeLocked') is True and
                health.get('reloadRequired') is True and health.get('ready') is False and
                readiness(after)['consent'].get('ready') is False and readiness(after)['consent']['epoch'] > readiness(before)['consent']['epoch'],
                'Post-native physical API replacement did not fail closed through a due refresh')
        require(any(action.get('kind') == 'physical-tcf-api-install' and action.get('api') == 'C' for action in row['actions']),
                'Post-native physical replacement input missing')
        provider_event(after, 'grant2', api='B', stale=True)
        # A reload-required lifecycle can refuse registration on C entirely.
        # Emitting C's real provider input then has no callback to observe.
        require(any(action.get('kind') == 'real-tcf-provider-event' and action.get('api') == 'C' and
                    action.get('mode') == 'grant2' and action.get('staleQueuedCallback') is False for action in row['actions']) and
                any(api.get('id') == 'C' and api.get('mode') == 'grant2' and api.get('current') is True
                    for api in after['provider']['apis']), 'Replacement provider grant input was not actually emitted/current')
        for key in ['calls', 'gamCalls', 'responses']:
            require(after['state'][key] == before['state'][key], 'Reload-required replacement released native demand/GAM')
        require([event for event in after['state']['gptEvents'] if event['type'] == 'slotRequested'] ==
                [event for event in before['state']['gptEvents'] if event['type'] == 'slotRequested'],
                'Reload-required replacement caused a native GPT request')
        require(after['wire'] == before['wire'] and after['bidderRequests'] == before['bidderRequests'] and
                after['resources'] == before['resources'], 'Reload-required replacement released network/SDK work')
    if denied:
        settled = checkpoints['denied-native-settled']
        decision(settled, 'denied', 'A');native_demands(settled, artifact, True)
        wire_consent(settled, {TC_HASHES[2]});native_ledger(settled, artifact)
        baseline = {}
        if artifact['mode']['effectivePrebid']:
            source = read(Path(artifact['filesDir']) / 'ads.js', artifact['programHashes']['ads.js']).decode()
            values = re.findall(r'\bvar PUC_VERSION = ("[^"\n]+");', source)
            require(len(values) == 1, 'Original static PUC reporting baseline missing/ambiguous')
            baseline = {'hb_ver':[json.loads(values[0])], 'hb_version':['v' + artifact['nativeBootstrap']['version']]}
        targets = [slot['targeting'] for call in settled['state']['gamCalls'] for slot in call['slots']]
        targets += [entry['targeting'] for wire in settled['wire'] for entry in wire['entries']]
        for target in targets:
            require(all(not key.startswith('hb_') or key in baseline and value == baseline[key] and
                        re.fullmatch(r'v?\d+\.\d+\.\d+', value[0]) for key, value in target.items()), 'Denied fallback retained demand-selection/deal/stale metadata')
            if artifact['mode']['effectivePrebid']:
                require(target.get('aq_bid_origin') == ['none'], 'Denied GAM fallback claimed native demand')
    if name == 'cmp-revoked-deferred-auction':
        revocation(checkpoints, artifact)
    final = {'state':row['state'], 'wire':row['wire'], 'resources':row['resources'],
             'bidderRequests':row['bidderRequests'], 'nativeTcfEnforcement':row['nativeTcfEnforcement'], 'provider':row['provider']}
    native_demands(final, artifact, denied)
    final_counts = native_ledger(final, artifact)
    wire_consent(final, {TC_HASHES[2]} if denied else set(TC_HASHES[:2]))
    return {'artifactKey':artifact['key'], 'program':row['program'], 'case':name, 'engine':engine, 'runId':row['runId'],
            'nativeHandoffs':dict(final_counts), 'completedDenial':denied, 'oldEpochRecovery':name == 'cmp-revoked-deferred-auction'}


def revocation(checkpoints, artifact):
    baseline, deferred, revoked, held, recovered = [checkpoints[key] for key in
        ['before-deferred-refresh', 'deferred-native-auction', 'consent-revoked', 'old-responses-settled', 'fresh-native-recovery']]
    epoch = readiness(baseline)['consent']['epoch']
    require(readiness(deferred)['consent']['epoch'] == epoch and len(deferred['state']['calls']) > len(baseline['state']['calls']),
            'Deferred refresh is not a genuine old-epoch native auction')
    old_calls = deferred['state']['calls'][len(baseline['state']['calls']):]
    old_auctions = {call['auctionId'] for call in old_calls}
    old_ops = operations(deferred)['operations']
    require(old_ops and all(op['consentEpoch'] == epoch and op['kind'] == 'refresh' and
                {p['logicalId'] for p in op['positions']} == set(artifact['logicalBindings']) for op in old_ops),
            'Deferred real auction has no exact two-position old reservation')
    for point in [revoked, held]:
        require(readiness(point)['consent']['ready'] is False and readiness(point)['consent']['epoch'] > epoch,
                'Revocation did not invalidate the old consent epoch')
        provider_event(point, 'pending', api='A')
        require(point['state']['gamCalls'] == baseline['state']['gamCalls'] and point['wire'] == baseline['wire'] and
                operations(point)['counters']['handed'] == operations(baseline)['counters']['handed'],
                'Old-epoch/pending refresh caused GAM/wire/committed accounting')
        require(native_ledger(point, artifact) == native_ledger(baseline, artifact), 'Pending old auction increased request cycles')
    require(held['at'] - revoked['at'] >= 2000 and len(held['state']['responses']) > len(deferred['state']['responses']),
            'Actual delayed old native responses were never released/observed')
    decision(recovered, 'grant2', 'A')
    new_epoch = readiness(recovered)['consent']['epoch']
    require(new_epoch > readiness(held)['consent']['epoch'] > epoch, 'Recovery reused an old consent epoch')
    final_ops = operations(recovered)
    old_sequences = {op['operationSeq'] for op in old_ops}
    for op in old_ops:
        for position in op['positions']:
            require(any(event['phase'] == 'cancelled' and event.get('reason') == 'consent' and
                        event.get('operationSeq') == op['operationSeq'] and event.get('consentEpoch') == epoch and
                        all(event.get(key) == position[key] for key in ['logicalId', 'nativeId', 'generation'])
                        for event in final_ops['events']), 'Exact old reservation/identity was not cancelled by new consent')
    require(not any(event['phase'] == 'handed' and event['operationSeq'] in old_sequences for event in final_ops['events']) and
            not any(op['operationSeq'] in old_sequences for op in final_ops['operations']), 'Old consent retained a live lock or handed request')
    for point in [baseline, deferred, revoked, held, recovered]:
        ops = operations(point)
        require(all(ops['counters'][key] == sum(event['phase'] == key for event in ops['events'])
                    for key in ['reserved', 'cancelled', 'handed']), 'Operation counters differ from native per-position event ledger')
    before_requests = operations(deferred)['requests']
    after_requests = {row['requestId']:row for row in final_ops['requests']}
    require(all(after_requests.get(row['requestId']) == row for row in before_requests), 'Old native request context was retagged to latest epoch/N/generation')
    old_bids = {bid['adId']:bid for bid in held['state']['seenNativeBids'] if bid['auctionId'] in old_auctions}
    require(len(old_bids) == 4 and all(bid.get('status') is None for bid in old_bids.values()), 'Material four real old bids are missing or already consumed')
    after_bids = {bid['adId']:bid for bid in recovered['state']['seenNativeBids']}
    require(all({k:v for k,v in bid.items() if k != 'status'} ==
                {k:v for k,v in after_bids.get(ad_id, {}).items() if k != 'status'} and
                bid.get('status') == after_bids.get(ad_id, {}).get('status') for ad_id, bid in old_bids.items()),
            'Old native object/status was rewritten or consumed')
    targets = [recovered['wire'], recovered['state']['gamCalls'], recovered['state']['targeting'],
               recovered['state']['slotTargeting'], recovered['state']['positions'], recovered['state']['nativeSlots']]
    require(set(old_bids).isdisjoint(selected(targets)) and
            not any(render.get('adId') in old_bids for render in recovered['state']['renders']), 'Old native creative was selected/rendered after new consent')
    counts, before = native_ledger(recovered, artifact), native_ledger(held, artifact)
    require(all(counts[logical] > before[logical] for logical in artifact['logicalBindings']), 'Healthy original peers did not both recover')
    new_calls = recovered['state']['gamCalls'][len(held['state']['gamCalls']):]
    require(new_calls and all(call['context']['readiness']['consent']['epoch'] == new_epoch for call in new_calls), 'Fresh GAM handoff did not use the recovered epoch')
    require(all(w['consent']['tcStringSha256'] == [TC_HASHES[1]] for w in recovered['wire'][len(held['wire']):]), 'Recovered wire reused old TC string')
    original_slots = deferred['state']['runtime']['publisher']['slots']
    require(original_slots == recovered['state']['runtime']['publisher']['slots'], 'Same-current-N recovery changed native host/generation')


def qualify_runtime341_consent(fixtures_path, engine_refs, expected_runtime_sha256, *,
                               driver_root, driver_commit, helper_root, helper_head):
    """Recompute the complete bounded18×3 consent cohort or raise closed.

    engine_refs is a list of {engine,path,sha256}, or an engine-keyed map of
    {path,sha256}. The caller supplies independently reviewed expected pins.
    Passed flags/proof objects are deliberately not consulted.
    """
    require(HASH.fullmatch(str(expected_runtime_sha256)) and COMMIT.fullmatch(str(driver_commit)) and
            COMMIT.fullmatch(str(helper_head)), 'Explicit expected source/driver/helper pins are required')
    checker_path = Path(__file__).resolve()
    checker_sha256 = digest(read(checker_path))
    driver_root, helper_root = Path(driver_root).resolve(), Path(helper_root).resolve()
    fixtures_path = Path(fixtures_path).resolve()
    committed_inputs(driver_root, driver_commit, helper_root, helper_head)
    sys.path.insert(0, str(helper_root / 'tests/runtime341'))
    attestation = importlib.import_module('artifact_attestation')
    assets = importlib.import_module('native_assets')
    for module in [attestation, assets]:
        require(Path(module.__file__).resolve().parent == helper_root / 'tests/runtime341', 'Neutral attestation import came from another witness')
    attested = attestation.attest_fixtures(fixtures_path)
    source = attested['source']
    identity = {'runtimeId':source['pin']['runtimeId'], 'version':source['pin']['runtimeVersion'],
                'runtimeSha256':source['runtimeSha256'], 'sourceHead':source['sourceHead']}
    require(identity['runtimeSha256'] == expected_runtime_sha256, 'Original runtime source differs from expected pin')
    artifacts = {row['key']:row for row in attested['artifacts'] if row['key'] in ('off-baseline', 'on-refresh')}
    require(set(artifacts) == {'off-baseline', 'on-refresh'} and
            artifacts['off-baseline']['mode']['effectivePrebid'] is False and artifacts['on-refresh']['mode']['effectivePrebid'] is True,
            'Original ordinary OFF and native ON fixtures are both required')
    if isinstance(engine_refs, dict):
        engine_refs = [dict(ref, engine=engine) for engine, ref in engine_refs.items()]
    require(isinstance(engine_refs, list) and len(engine_refs) == 3 and
            {ref.get('engine') for ref in engine_refs} == set(ENGINES), 'Exactly one completed receipt per browser engine is required')
    vectors = codec_vectors()
    gpt_assets, gpt_pin = assets.load_gpt(helper_root)
    expected_cases = Counter((key, program, case) for key in artifacts for program in PROGRAMS for case in CASES
                             if case != 'cmp-revoked-deferred-auction' or key == 'on-refresh')
    coverage, receipts, runs = [], [], set()
    for ref in engine_refs:
        path = Path(ref['path']).resolve()
        raw = read(path, ref['sha256'])
        receipt = parse(raw)
        require(receipt.get('schemaVersion') == 1 and receipt.get('kind') == 'runtime341-consent-native-observations' and
                receipt.get('completed') is True and type(receipt.get('processExitCode')) is int and
                receipt['processExitCode'] == 0 and receipt.get('source') == identity and
                receipt.get('fixturesSha256') == attested['fixturesSha256'] and receipt.get('engine') == ref['engine'] and
                receipt.get('runtime341Qualified') is False and receipt.get('fullAcceptance') is False,
                'Incomplete/wrong-source/failed-process consent engine receipt')
        require(receipt.get('artifacts') == [attestation.public_artifact(artifacts[key]) for key in artifacts], 'Recorded original artifact inputs differ')
        closure = provenance(receipt, path.parent, driver_root, driver_commit, helper_root, helper_head)
        isolated = isolation(receipt)
        no_private_tc(receipt)
        require([{k:v for k,v in row.items() if k != 'independentlyDecoded'} for row in receipt['tcCodecProof']] == vectors,
                'Captured synthetic TCF hashes/permissions differ from independently decoded standard vectors')
        cases = receipt.get('cases')
        require(isinstance(cases, list) and len(cases) == 18 and integer(receipt.get('total')) and receipt['total'] == len(cases) and
                isinstance(receipt.get('browserVersion'), str) and receipt['browserVersion'], 'Incomplete/ambiguous18-case browser cohort')
        actual = Counter()
        for row in cases:
            key = row.get('binding', {}).get('artifactKey')
            require(key in artifacts and row.get('browserVersion') == receipt['browserVersion'], 'Wrong artifact/browser case')
            try:
                proof = validate_case(row, artifacts[key], ref['engine'], gpt_assets, gpt_pin)
            except ConsentQualificationError as error:
                raise ConsentQualificationError('/'.join([ref['engine'], key, str(row.get('program')), str(row.get('case'))]) + ': ' + str(error)) from error
            require(proof['runId'] not in runs, 'Native case receipt was reused')
            runs.add(proof['runId']);coverage.append(proof)
            actual[(key, row['program'], row['case'])] += 1
        require(actual == expected_cases, 'Missing/duplicate OFF/ON×program×consent coverage')
        receipts.append({'engine':ref['engine'], 'path':str(path), 'sha256':digest(raw), 'cases':len(cases),
                         'browserVersion':receipt['browserVersion'], 'harness':closure, 'isolation':isolated})
    require(len(coverage) == 54, 'Consent cohort is not complete')
    # Re-read immutable inputs after all raw ledger checks.
    require(attestation.attest_fixtures(fixtures_path)['fixturesSha256'] == attested['fixturesSha256'] and
            git(driver_root, 'show', driver_commit + ':' + DRIVER) == read(driver_root / DRIVER) and
            helper_files(helper_root) == receipts[0]['harness']['helpers']['files'] and
            digest(read(checker_path)) == checker_sha256, 'Inputs/checker changed during independent qualification')
    return {'schemaVersion':1, 'kind':'runtime341-independent-consent-qualification', 'status':'PASS',
            'scope':'partial-consent-recovery-cohort', 'consentQualified':True, 'runtime341Qualified':False,
            'fullAcceptance':False, 'source':identity, 'fixturesSha256':attested['fixturesSha256'],
            'checker':{'path':str(checker_path), 'sha256':checker_sha256},
            'total':len(coverage), 'qualified':len(coverage), 'receipts':receipts, 'coverage':coverage,
            'limits':['Offline synthetic true-GDPR TCF providers and controlled external SSP/GAM responses; no real user data.',
                      'Native SDK/GPT methods, callbacks and original package bytes remain actual immutable inputs.',
                      'A pending revocation can retain old reservations until the next true decision; exact old locks must then cancel.',
                      'No hosted TEST, live publisher, revenue, UI, collector or whole-version release acceptance.']}


def rejection_controls(receipt, artifacts, gpt_assets, gpt_pin):
    """Material negative controls against real raw rows; never modify originals."""
    def get(name, on=True):
        return copy.deepcopy(next(row for row in receipt['cases'] if row['case'] == name and row['program'] == 'ads.js' and
                                  row['binding']['artifactKey'] == ('on-refresh' if on else 'off-baseline')))
    controls = []
    def reject(label, name, mutation, on=True):
        row = get(name, on);mutation(row)
        try:
            validate_case(row, artifacts[row['binding']['artifactKey']], receipt['engine'], gpt_assets, gpt_pin)
        except (ConsentQualificationError, KeyError, TypeError, ValueError, IndexError):
            controls.append(label);return
        raise ConsentQualificationError('Mutation escaped independent checker: ' + label)
    reject('pending SDK', 'cmp-missing-late', lambda r:r['checkpoints']['initial-pending']['resources'].append(next(x for x in r['resources'] if x['kind']=='sdk')))
    reject('false GDPR', 'cmp-missing-late', lambda r:r['provider']['trace'][-1].update(gdprScope='false'))
    reject('denied SSP transport', 'cmp-valid-denied-permissions', lambda r:r['bidderRequests'].append({'bidder':'pubmatic'}))
    reject('denied native TCF block missing', 'cmp-valid-denied-permissions', lambda r:r['checkpoints']['denied-completed-decision']['nativeTcfEnforcement'].clear())
    reject('denied selection/deal key', 'cmp-valid-denied-permissions', lambda r:r['wire'][0]['entries'][0]['targeting'].update(hb_deal=['old']))
    reject('denied static reporting changed', 'cmp-valid-denied-permissions', lambda r:r['wire'][0]['entries'][0]['targeting'].update(hb_version=['v99.0.0']))
    reject('wrong actual wire TC', 'cmp-valid-denied-permissions', lambda r:r['wire'][0]['consent'].update(tcStringSha256=[TC_HASHES[0]]))
    reject('foreign GAM path', 'cmp-missing-late', lambda r:r['state']['gamCalls'][0]['slots'][0].update(path='/wrong'))
    reject('missing serialized position', 'cmp-missing-late', lambda r:r['wire'][0]['entries'].pop())
    reject('post-native API replacement ready', 'cmp-api-replacement', lambda r:r['checkpoints']['native-api-replacement-held']['state']['runtime']['readiness']['consentLifecycle'].update(ready=True))
    reject('post-native no due interval', 'cmp-api-replacement', lambda r:r['checkpoints']['native-api-replacement-held'].update(at=r['checkpoints']['before-native-api-replacement']['at']+100))
    reject('retagged old request epoch', 'cmp-revoked-deferred-auction', lambda r:r['checkpoints']['fresh-native-recovery']['state']['runtime']['operations']['requests'][0].update(consentEpoch=3))
    reject('missing exact cancellation reason', 'cmp-revoked-deferred-auction', lambda r:[e.update(reason='other') for e in r['checkpoints']['fresh-native-recovery']['state']['runtime']['operations']['events'] if e['phase']=='cancelled'])
    reject('pending committed handoff', 'cmp-revoked-deferred-auction', lambda r:r['checkpoints']['old-responses-settled']['state']['runtime']['operations']['counters'].update(handed=2))
    reject('old reservation lock retained', 'cmp-revoked-deferred-auction', lambda r:r['checkpoints']['fresh-native-recovery']['state']['runtime']['operations']['operations'].extend(copy.deepcopy(r['checkpoints']['deferred-native-auction']['state']['runtime']['operations']['operations'])))
    reject('old native bid status consumed', 'cmp-revoked-deferred-auction', lambda r:next(b for b in r['checkpoints']['fresh-native-recovery']['state']['seenNativeBids'] if b['auctionId']==r['checkpoints']['deferred-native-auction']['state']['calls'][-1]['auctionId']).update(status='rendered'))
    reject('wrong immutable original program', 'cmp-missing-late', lambda r:r['binding'].update(programSha256='0'*64))
    reject('unhandled native error', 'cmp-missing-late', lambda r:r['state']['errors'].append('native failure'))
    # Claimed success is not an oracle; passing native raw evidence still passes
    # when only the driver's optional proof and per-case passed flag are changed.
    row = get('cmp-missing-late');row['passed']=False;row['proof']={'invented':True}
    validate_case(row, artifacts['on-refresh'], receipt['engine'], gpt_assets, gpt_pin)
    return {'rejectedMutations':len(controls), 'controls':controls, 'driverProofAndPassedIgnored':True}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--fixtures', type=Path, required=True)
    parser.add_argument('--engine-ref', type=Path, action='append', required=True, help='Original raw receipt path; engine is checked from its content')
    parser.add_argument('--expected-runtime-sha256', required=True)
    parser.add_argument('--driver-root', type=Path, required=True)
    parser.add_argument('--driver-commit', required=True)
    parser.add_argument('--helper-root', type=Path, required=True)
    parser.add_argument('--helper-head', required=True)
    parser.add_argument('--output', type=Path, required=True)
    parser.add_argument('--test-rejections', action='store_true')
    args = parser.parse_args()
    refs = [{'engine':parse(read(path))['engine'], 'path':str(path.resolve()), 'sha256':digest(read(path))} for path in args.engine_ref]
    result = qualify_runtime341_consent(args.fixtures, refs, args.expected_runtime_sha256, driver_root=args.driver_root,
        driver_commit=args.driver_commit, helper_root=args.helper_root, helper_head=args.helper_head)
    if args.test_rejections:
        from artifact_attestation import attest_fixtures
        from native_assets import load_gpt
        artifacts = {row['key']:row for row in attest_fixtures(args.fixtures)['artifacts']}
        gpt_assets, gpt_pin = load_gpt(args.helper_root)
        result['negativeControls'] = rejection_controls(parse(read(args.engine_ref[0])), artifacts, gpt_assets, gpt_pin)
    require(not args.output.exists(), 'Do not overwrite an existing qualification receipt')
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2) + '\n')
    print(json.dumps({'status':result['status'], 'qualified':result['qualified'], 'fullAcceptance':False,
                      'negativeControls':result.get('negativeControls')}))
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
