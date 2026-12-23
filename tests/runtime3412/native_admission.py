"""Independent source, original ZIP and executed-harness admission for 3.41.2."""
import hashlib
import io
import json
import re
import subprocess
import zipfile
from pathlib import Path, PurePosixPath


def check(condition, message):
    if not condition:
        raise AssertionError(message)


def sha(body):
    return hashlib.sha256(body).hexdigest()


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args])


def exported(text, name):
    return json.loads(text.split('export const ' + name + '=', 1)[1].split(';', 1)[0])


def pin(descriptor):
    return {'schemaVersion': 1, 'runtimeId': descriptor['id'], 'runtimeVersion': descriptor['version'],
            'runtimeSha256': descriptor['codeSha256'], 'configSchemaVersion': descriptor['configSchemaVersion'],
            'capabilities': sorted(descriptor['capabilities'])}


def harness(root):
    root = Path(root)
    paths = [*sorted((root / 'tests/runtime341').glob('*.py')),
             *sorted((root / 'tests/runtime341').glob('*.js')),
             *sorted((root / 'tests/runtime341').glob('*.mjs')),
             *sorted((root / 'tests/runtime3412').glob('*.py')),
             *sorted((root / 'tests/runtime3412').glob('*.mjs'))]
    paths += [*sorted((root / 'scripts').glob('*runtime3412*.mjs')), *sorted((root / 'scripts').glob('*runtime3412*.py'))]
    head = git(root, 'rev-parse', 'HEAD').decode().strip()
    records = {}
    for path in paths:
        name = path.relative_to(root).as_posix()
        digest = sha(path.read_bytes())
        check(sha(git(root, 'show', head + ':' + name)) == digest, 'Uncommitted executed harness: ' + name)
        records[name] = digest
    return {'sourceHead': head, 'sourceRoot': str(root.resolve()), 'files': records}


def admit(root, inputs):
    root = Path(root)
    manifest = (root / '.generated/runtime-3412-manifest.mjs').read_text()
    descriptor, components = exported(manifest, 'descriptor'), exported(manifest, 'sourceComponents')
    check(descriptor == inputs['runtime'] and descriptor['id'] == 'ad-runtime-3.41.2' and descriptor['version'] == '3.41.2', 'Input/registered runtime differs')
    check(inputs.get('sourceComponents') == components, 'Missing or stale component proof')
    source = (root / 'scripts/prepare-runtime3412.mjs').read_text()
    paths = json.loads('[' + source.split('export const sourceFiles=[', 1)[1].split('];', 1)[0] + ']')
    check({row['path'] for row in components} == set(paths) | {'reference391.mjs'}, 'Runtime component closure differs')
    current_head = git(root, 'rev-parse', 'HEAD').decode().strip()
    origin = inputs['sourceHead']
    check(re.fullmatch('[a-f0-9]{40}', origin), 'Exact artifact origin HEAD required')
    for row in components:
        name = row['path']
        if name == 'reference391.mjs':
            check(sha((root / '.generated/reference391.mjs').read_bytes()) == row['sha256'], 'Virtual reference component differs')
        else:
            check(sha((root / name).read_bytes()) == row['sha256'] == sha(git(root, 'show', origin + ':' + name)) == sha(git(root, 'show', current_head + ':' + name)), 'Current/origin runtime component differs: ' + name)
    check(sha(json.dumps(components, separators=(',', ':')).encode()) == descriptor['codeSha256'], 'Registered component digest differs')
    # The generated descriptor must also agree with the checked-in release.
    registry = (root / 'worker/runtime/runtime-releases.json').read_bytes()
    check(registry == git(root, 'show', current_head + ':worker/runtime/runtime-releases.json'), 'Uncommitted runtime registry')
    data = json.loads(registry)
    matches = []
    def visit(value):
        if isinstance(value, dict):
            if value.get('id') == descriptor['id'] and value.get('version') == descriptor['version']:
                matches.append(value)
            for child in value.values():
                visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)
    visit(data)
    check(len(matches) == 1 and all(matches[0].get(key) == value for key, value in descriptor.items()), 'Checked-in runtime release differs')
    check(len({row['key'] for row in inputs['artifacts']}) == len(inputs['artifacts']), 'Duplicate original artifacts')
    cache = inputs.get('kind') == 'runtime3412-independent-cache-originals'
    check(cache or inputs.get('kind') == 'runtime3412-fresh-local-originals', 'Unknown native input scope')
    required = {}
    for mode in ('on', 'off', 'off-extended'):
        for explicit in (False, True):
            required[mode + ('-explicit' if explicit else '-automatic')] = (mode, explicit, 'lazy')
    for scenario in ('mixed-size', 'valid-size', 'sdk-late', 'consent-late', 'refresh-hidden-before', 'refresh-hidden-after', 'refresh-consent-after', 'sticky-refresh', 'sticky-close'):
        required[scenario] = ('on', True, scenario)
    for mode in ('on', 'off-extended', 'off'):
        required['lazy-' + mode] = (mode, False, 'lazy-lifecycle')
    for mode in ('on', 'off'):
        required['tab-' + mode] = (mode, True, 'tabs')
    provided = {row['key'] for row in inputs['artifacts']}
    if cache:
        roles = ('reuse', 'expiry', 'rule', 'consent', 'return', 'invalid-deal', 'valid-deal', 'zero-deal', 'plain-zero')
        public = {'1134-' + role for role in roles}; private = {'1111-' + role for role in roles}
        check(provided == public or provided == public | private, 'Mandatory cache fixture inventory differs')
        for artifact in inputs['artifacts']:
            sdk, scenario = artifact['key'].split('-', 1)
            check(scenario == artifact['scenario'] and artifact['mode'] == 'on' and artifact['explicit'] is True and artifact.get('matrix') == 'cache-peer' and bool(artifact.get('privateSdk')) == (sdk == '1111'), 'Cache native fixture role differs')
            admit_artifact(artifact, descriptor)
        by_key = {row['key']: row for row in inputs['artifacts']}; first = {}
        for artifact in inputs['artifacts']:
            snapshot = (Path(artifact['folder']) / 'snapshot.json').read_bytes()
            signature = (sha(snapshot), artifact['sdkSha256'])
            first.setdefault(signature, artifact['key'])
            check(artifact.get('generatedOriginalKey') == first[signature], 'Cache generated-original lineage differs')
            original = by_key[artifact['generatedOriginalKey']]
            check(artifact['files'] == original['files'] and artifact['zipSha256'] == original['zipSha256'], 'Cache original alias bytes differ')
    else:
        private_pair = {'mixed-size-1111', 'valid-size-1111'}
        check(provided == set(required) or provided == set(required) | private_pair, 'Mandatory native fixture inventory differs')
        for artifact in inputs['artifacts']:
            expected = required.get(artifact['key'], ('on', True, artifact['key'].removesuffix('-1111')))
            check((artifact['mode'], artifact['explicit'], artifact['scenario']) == expected and bool(artifact.get('privateSdk')) == artifact['key'].endswith('-1111'), 'Native fixture role differs')
            admit_artifact(artifact, descriptor)
    return {'artifactSourceHead': origin, 'runtimeSha256': descriptor['codeSha256'], 'components': components,
            'executedHarness': harness(root), 'matrix': 'cache-peer' if cache else 'request', 'artifacts': [{key: row[key] for key in ('key', 'scenario', 'zipSha256')} for row in inputs['artifacts']]}


def admit_artifact(artifact, descriptor):
    folder = Path(artifact['folder'])
    raw = (folder / 'original.zip').read_bytes()
    check(sha(raw) == artifact['zipSha256'], 'Original ZIP hash differs')
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        names = archive.namelist()
        check(archive.testzip() is None and len(names) == len(set(names)) and all(not PurePosixPath(name).is_absolute() and '..' not in PurePosixPath(name).parts for name in names), 'Invalid ZIP members')
        files = {name: archive.read(name) for name in names}
    check(set(files) == set(artifact['files']), 'ZIP/member index differs')
    for name, metadata in artifact['files'].items():
        check(sha(files[name]) == metadata['sha256'] and len(files[name]) == metadata['byteSize'] and (artifact.get('matrix') == 'cache-peer' or artifact.get('privateSdk') and name == 'prebid.js' or (folder / name).read_bytes() == files[name]), 'Original ZIP/member bytes differ: ' + name)
    manifest, config = json.loads(files['manifest.json']), json.loads(files['config.json'])
    check(manifest['runtime'] == config['runtime'] == pin(descriptor), 'Foreign manifest/config runtime')
    enabled = artifact['mode'] == 'on'
    projection = 'native' if enabled else 'extended-gam' if artifact['mode'] == 'off-extended' else 'gam-only'
    check(manifest['mode']['effectivePrebid'] is enabled and manifest['mode']['requestedPrebid'] is enabled and config['options']['enablePrebid'] is enabled and manifest['mode']['projection'] == projection == artifact['projection'], 'Original mode/projection differs from fixture role')
    if artifact.get('matrix') == 'cache-peer':
        check(config['bidCache']['defaultEnabled'] is True and config['bidCache']['maxAgeSeconds'] == 180 and config['bidCache']['positions'] == {'Primary': True, 'Peer': True}, 'Cache original policy differs')
        rules = config['bidderRules']
        check(rules['enabled'] is True and len(rules['rules']) == 1 and rules['rules'][0]['bidder'] == 'pubmatic' and rules['rules'][0]['positions'] == ['Primary'] and rules['rules'][0]['devices'] == ['desktop'], 'Cache bidder-rule control differs')
        check(config['lazyRules'].get('__DEFAULT__', {}).get('enabled') is False and all(unit['type'] == 'ATF' for unit in config['core']['explicitUnits']), 'Cache control inventory/lazy role differs')
    if artifact['scenario'] in ('lazy', 'lazy-lifecycle'):
        check(bool(config['lazyRules']) is artifact['explicit'], 'Automatic/explicit lazy original role differs')
        peer = 'publisher-peer' if projection == 'gam-only' else 'Peer'
        check(any(unit['id'] == peer and unit['type'] == 'BTF' for unit in config['core']['explicitUnits']), 'Automatic lazy peer is not BTF')
    snapshot = json.loads((folder / 'snapshot.json').read_text())
    check(sha(json.dumps(snapshot, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()) == manifest['configHash'], 'Original requested snapshot differs')

    check(set(manifest['files']) == set(files) - {'manifest.json'}, 'Manifest file index differs')
    for name, metadata in manifest['files'].items():
        check(name in files and sha(files[name]) == metadata['sha256'] and len(files[name]) == metadata['byteSize'], 'Manifest member differs')
    if manifest['mode']['effectivePrebid']:
        sdk = files['prebid.js']
        private = artifact['key'].startswith('1111-') if artifact.get('matrix') == 'cache-peer' else artifact['key'].endswith('-1111')
        expected_version, expected_sha = ('11.11.0', 'c2718b3a8b89636d552ec734723335b2aea50c2e63197d46bcfc8c5d12008098') if private else ('11.34.0', 'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc')
        check(sha(sdk) == expected_sha and manifest['nativeBootstrap']['version'] == manifest['prebidBuild']['version'] == expected_version, 'Fixture SDK profile differs')
        if private:
            check(not (folder / 'prebid.js').exists(), 'Private SDK must remain inside original archive')
        check(sha(sdk) == manifest['nativeBootstrap']['sha256'] == manifest['prebidBuild']['sha256'], 'Checked SDK hash differs')
        check('sha384-' + __import__('base64').b64encode(hashlib.sha384(sdk).digest()).decode() == manifest['nativeBootstrap']['integrity'], 'Checked SDK SRI differs')
    else:
        check('prebid.js' not in files and manifest['nativeBootstrap'] is None, 'OFF contains native SDK')
    return files


def validate_result_scope(result, matrix):
    """Receipt scope only; source, cardinality and native rows are checked below."""
    kinds = {'cache-peer': ('runtime3412-independent-native-cache-review',),
             'lazy-lifecycle': ('runtime3412-original-zip-lazy-lifecycle',),
             'request': ('runtime3412-targeted-native', 'runtime3412-fresh-actual-tab-evidence')}
    check(matrix in kinds and result.get('kind') in kinds[matrix], 'Native result scope differs')
    engine = result.get('engine')
    check(engine in ('chromium', 'firefox', 'webkit'), 'Foreign native result engine')
    rows = result.get('rows')
    check(isinstance(rows, list) and all(isinstance(row, dict) and row.get('engine') == engine for row in rows),
          'Raw native row engine differs')
    return result['kind'] == 'runtime3412-fresh-actual-tab-evidence'


def validate_result(result, *, expected_rows, current_witness):
    check(result.get('completed') is True and result.get('status') == 'PASS', 'Incomplete native result')
    check(result.get('sourceHead') == current_witness['artifactSourceHead'] and result.get('runtimeSha256') == current_witness['runtimeSha256'], 'Raw result source header differs')
    tabs = validate_result_scope(result, current_witness['matrix'])
    rows = result.get('rows', [])
    expected_cases = {(row['key'], program, case) for row in current_witness['artifacts'] if row['scenario'] != 'lazy-lifecycle' and (row['scenario'] == 'tabs') == tabs for program in ('ads.js', 'ads.min.js') for case in (('early-load-hidden', 'refresh-hidden') if tabs else ('request',))}
    actual_cases = {(row.get('key', row.get('binding', {}).get('artifactKey')), row['program'], row.get('case', 'request')) for row in rows}
    check(actual_cases == expected_cases, 'Missing or foreign raw native cases')
    check(len(rows) == expected_rows and len({(row.get('key', row.get('binding', {}).get('artifactKey')), row['program'], row.get('case', 'request')) for row in rows}) == expected_rows, 'Missing or duplicate raw native rows')
    check(all(('status' in row or 'passed' in row) and row.get('status', 'PASS') == 'PASS' and row.get('passed', True) is True for row in rows), 'Failed or contradictory raw native row')
    check(result.get('admission') == result.get('admissionAfter'), 'Runtime/harness changed during execution')
    origin = result['admission']
    check(origin['artifactSourceHead'] == current_witness['artifactSourceHead'] and origin['runtimeSha256'] == current_witness['runtimeSha256'] and origin['components'] == current_witness['components'] and origin['artifacts'] == current_witness['artifacts'], 'Current runtime closure differs from execution')
    recorded = origin['executedHarness']; current = current_witness['executedHarness']
    check(recorded['files'] == current['files'], 'Executed runner/helper bytes differ')
    for name, digest in recorded['files'].items():
        check(sha(git(current['sourceRoot'], 'show', recorded['sourceHead'] + ':' + name)) == digest, 'Executed harness origin commit differs')
    by_key = {row['key']: row for row in current_witness['artifacts']}
    for row in rows:
        key = row.get('key', row.get('binding', {}).get('artifactKey'))
        scenario = by_key[key]['scenario']
        if current_witness['matrix'] == 'cache-peer':
            validate_cache_row(row, scenario)
            continue
        if tabs:
            check(row.get('checks') and all(item.get('passed') is True for item in row['checks']), 'Failed/missing tab assertions')
            controls = row.get('visibilityControls', [])
            check([item['action'] for item in controls] == ['hide', 'show'], 'Missing actual visibility controls')
            for control in controls:
                after, before = control['after'], control['before']
                expected = 'hidden' if control['action'] == 'hide' else 'visible'
                check(after['state'] == expected and not after['ownState'] and not after['ownHidden'] and after['getter'] == before['getter'] and any(event['state'] == expected and event['trusted'] for event in after['events'][len(before['events']):]), 'Untrusted or fabricated visibility transition')
            check(row['hidden']['visibility']['state'] == 'hidden', 'Hidden checkpoint missing')
            check(len(row['hidden']['state']['gamCalls']) == len(row['initial']['state']['gamCalls']) and len(row['hidden']['wire']) == len(row['initial']['wire']), 'Hidden refresh GAM handoff occurred')
            check(not row.get('errors') and not row['state'].get('errors'), 'Native tab page error')
            continue
        check(not row.get('pageErrors') and not row['final'].get('errors'), 'Native page/observer errors')
        if key.startswith('off'):
            check(not row['final']['auctions'] and not row['final']['calls'] and not row['bidderRequests'] and row['final']['prebidVersion'] is None, 'OFF introduced native demand')
        entries = [entry for wire in row['wire'] for entry in wire['entries']]
        check(entries, 'No raw GAM wire')
        if scenario == 'lazy':
            check(any(entry['wirePath'].endswith('/CustomPeer') for entry in entries), 'BTF wire missing')
        if scenario in ('mixed-size', 'valid-size'):
            primary = [entry for entry in entries if entry['wirePath'].endswith('/CustomPrimary')]
            check(primary and len(row['final']['auctions']) == 1, 'Initial auction repeated or primary missing')
            if scenario == 'mixed-size':
                check(primary[0]['targeting'].get('hb_bidder') == ['openx'] and not any(name.endswith('_pubmatic') for name in primary[0]['targeting']), 'Valid winner lost or invalid targeting remains')
        if scenario == 'sdk-late':
            timeout = row['checkpoints']['timeout']
            check(row['checkpoints']['timeoutAt'] - row['sdkRequestedAt'] >= 3000 and row['sdkFulfilledAt'] - row['sdkRequestedAt'] >= 4500, 'SDK late-load deadline precondition was not observed')
            check(not timeout['auctions'] and timeout['gamCalls'] and row['final']['auctions'], 'Late SDK fallback/recovery lacks native events')
            check(row['final']['runtime']['readiness']['sdk']['requests'] == 1, 'SDK load retried')
        if scenario == 'consent-late':
            waiting = row['checkpoints']['cmp-wait']
            check(not waiting['auctions'] and not waiting['gamCalls'], 'CMP waiting made native ad requests')
        if scenario.startswith('refresh-') or scenario.startswith('sticky-'):
            first = row['checkpoints']['initial']
            later = [entry for wire in row['wire'][row['wireBeforeRefresh']:] for entry in wire['entries']]
            delta = row['final']['runtime']['operations']['counters']['handed'] - first['runtime']['operations']['counters']['handed']
            if scenario.startswith('refresh-hidden'):
                check(delta == 1 and not any(entry['wirePath'].endswith('/CustomPrimary') for entry in later) and any(entry['wirePath'].endswith('/CustomPeer') for entry in later), 'Hidden refresh or healthy-peer accounting differs')
            elif scenario == 'refresh-consent-after':
                check(delta == 0 and not later, 'Changed-consent refresh handed off')
            elif scenario == 'sticky-close':
                check(delta == 0 and not any(entry['wirePath'].endswith('/CustomSticky') for entry in later), 'Closed Sticky refreshed')
            elif scenario == 'sticky-refresh':
                check(delta == 1 and later and all(entry['wirePath'].endswith('/CustomSticky') for entry in later), 'Sticky-only refresh independence differs')


def validate_cache_row(row, scenario):
    """Independently join cached native identities, actual wire and TTL state."""
    check(not row.get('pageErrors'), 'Cache native page error')
    initial, final = row['checkpoints']['initial'], row['checkpoints']['final']
    version, sdk_hash = ('11.11.0', 'c2718b3a8b89636d552ec734723335b2aea50c2e63197d46bcfc8c5d12008098') if row['key'].startswith('1111-') else ('11.34.0', 'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc')
    check(row['sdkVersion'] == version and row['sdkSha256'] == sdk_hash and final['prebidVersion'].removeprefix('v') == version and final['runtime']['readiness']['sdk']['sha256'] == sdk_hash and final['runtime']['readiness']['sdk']['requests'] == 1, 'Actual cache SDK identity differs')
    check(not final.get('errors') and final['runtime']['cache']['status'] == 'active', 'Cache degraded or native observer failed')
    check(len(initial['auctions']) == 1 and len(final['auctions']) == (3 if scenario == 'return' else 2), 'Cache control repeated or lost an auction')
    check(final['instrumentation']['nativeRequestPointerUnchanged'] is True, 'Native SDK request method replaced')
    ttl = 20 if scenario == 'expiry' else 360
    check(final['seenNativeBids'] and all(bid['ttl'] == ttl for bid in final['seenNativeBids']), 'Native TTL was not restored')
    reserves = row['initialReserves']
    check(set(reserves) == {'Primary', 'Peer'}, 'Cache reserve role missing')
    owners = {item['logicalId']: item['nativeId'] for item in initial['runtime']['publisher']['slots'] if item['current']}
    adids = lambda target: {str(value) for key, values in target.items() if key == 'hb_adid' or key.startswith('hb_adid_') for value in values}
    submitted = {value for wire in row['wire'] if wire['stage'] == 'initial' for entry in wire['entries'] for value in adids(entry['targeting'])}
    for logical, reserve in reserves.items():
        check(reserve['nativeId'] == owners[logical] and reserve['cpm'] == 1 and reserve['bidder'] == 'pubmatic' and reserve['adId'] not in submitted and reserve.get('status') not in ('rendered', 'targetingSet'), 'Cached reserve was already consumed or wrongly bound')
        check(any(bid['adId'] == reserve['adId'] and bid['nativeId'] == reserve['nativeId'] for bid in initial['seenNativeBids']), 'Reserve absent from initial real native bids')
    later = [entry for wire in row['wire'] if wire['stage'] == 'refresh' for entry in wire['entries']]
    primary = next((entry for entry in later if entry['wirePath'].endswith('/CustomPrimary')), None)
    peer = next((entry for entry in later if entry['wirePath'].endswith('/CustomPeer')), None)
    check(primary and peer and peer['targeting'].get('hb_bidder') == ['openx'] and peer['targeting'].get('hb_pb') == ['2.00'], 'Healthy fresh peer was lost')
    if scenario in ('reuse', 'invalid-deal', 'plain-zero'):
        check(primary['targeting'].get('hb_adid') == [reserves['Primary']['adId']] and primary['targeting'].get('aq_bid_origin') == ['cached'], 'Eligible unused reserve lost to invalid fresh response')
    elif scenario == 'valid-deal':
        check(primary['targeting'].get('hb_bidder') == ['pubmatic'] and primary['targeting'].get('hb_pb') == ['0.25'] and primary['targeting'].get('hb_deal') == ['qa-native-deal'] and primary['targeting'].get('aq_bid_origin') == ['fresh'] and primary['targeting'].get('hb_adid') != [reserves['Primary']['adId']], 'Valid lower-price fresh deal was lost to cache')
    elif scenario == 'zero-deal':
        check(primary['targeting'].get('hb_deal_pubmatic') == ['qa-native-deal'] and primary['targeting'].get('hb_adid_pubmatic') and primary['targeting'].get('hb_pb_pubmatic') and reserves['Primary']['adId'] not in adids(primary['targeting']), 'Zero-deal native selectors missing or replaced by cache')
    else:
        check(primary['targeting'].get('hb_bidder') == ['openx'] and not any(key.endswith('_pubmatic') for key in primary['targeting']), 'Current valid primary winner lost or invalid bidder keys remain')
        invalid = [reserves['Primary']] if scenario in ('rule', 'return') else list(reserves.values())
        check(not any(bid['adId'] in adids(entry['targeting']) for bid in invalid for entry in later), 'Invalid cached native ID leaked')
    invalid_fresh = [bid for request in row['bidderRequests'] if request['stage'] != 'initial' and request['bidder'] == 'pubmatic' for seat in request['response']['seatbid'] for bid in seat['bid']]
    check(invalid_fresh and any(bid['w'] == bid['h'] == 1 and bid['price'] == 9 for bid in invalid_fresh), 'Missing real invalid-size transport control')
    if scenario == 'invalid-deal':
        check(all(bid.get('dealid') == 'qa-native-deal' for bid in invalid_fresh), 'Invalid-deal transport control missing')
    elif scenario in ('valid-deal', 'zero-deal'):
        check(any(bid.get('dealid') == 'qa-native-deal' and bid['w'] == 300 and bid['h'] == 250 and bid['price'] == (0 if scenario == 'zero-deal' else 0.25) for bid in invalid_fresh), 'Valid fresh-deal transport control missing')
    fresh_peer_ids = {bid['adId'] for bid in final['seenNativeBids'] if bid['auctionId'] == final['auctions'][1]['auctionId'] and bid['width'] == 300 and bid['height'] == 250 and bid['nativeId'] == owners['Peer']}
    check(adids(peer['targeting']) <= fresh_peer_ids | {reserves['Peer']['adId']}, 'Peer leaked invalid or consumed native selectors')
    if scenario in ('reuse', 'invalid-deal', 'plain-zero'):
        check(adids(primary['targeting']) <= {reserves['Primary']['adId']}, 'Cached primary leaked invalid fresh selectors')
    if scenario in ('invalid-deal', 'valid-deal', 'zero-deal', 'plain-zero'):
        check(not any('qa-native-deal' in values for name, values in peer['targeting'].items() if name.startswith('hb_deal')), 'Peer leaked invalid deal targeting')
        if scenario in ('invalid-deal', 'plain-zero'):
            check(not any('qa-native-deal' in values for name, values in primary['targeting'].items() if name.startswith('hb_deal')), 'Invalid fresh deal targeting leaked to cache request')
    if scenario in ('zero-deal', 'plain-zero'):
        observed = row['nativeZeroEvidence']
        check(isinstance(observed, list), 'Native zero response evidence missing')
        check(all(bid['nativeId'] == owners['Primary'] and bid['bidder'] == 'pubmatic' and bid['cpmType'] == bid['lookupCpmType'] == 'number' and bid['cpm'] == bid['lookupCpm'] == 0 and bid['lookupAdId'] == bid['adId'] for bid in observed), 'Native zero public API values disagree')
        if scenario == 'zero-deal':
            actual = next((bid for bid in observed if primary['targeting'].get('hb_adid_pubmatic') == [bid['adId']] and bid['dealId'] == bid['lookupDealId'] == 'qa-native-deal'), None)
            check(actual, 'Actual native zero-deal identity was not delivered')
            primary_wire = next(wire for wire in row['wire'] if wire['stage'] == 'refresh' and primary in wire['entries'])
            check(actual['wireStage'] == 'refresh' and actual['wireSelector'] == actual['adId'] and actual['wireId'] == primary['wireId'] and actual['wirePath'] == primary['wirePath'] and actual['wireAt'] == primary_wire['at'] and actual['capturedAt'] >= primary_wire['at'], 'Native zero-deal actual wire observation differs')
            check(actual['auctionId'] == final['auctions'][1]['auctionId'] and any(bid['adId'] == actual['adId'] and bid['nativeId'] == owners['Primary'] and bid['bidder'] == 'pubmatic' and bid['cpm'] == 0 and bid['auctionId'] == actual['auctionId'] for bid in final['seenNativeBids']), 'Native zero-deal event witness differs')
            check(actual['nativeAdserverTargeting'].get('hb_pb') in ('0.00', ['0.00']), 'Native zero-deal price bucket differs')
            for key in ('hb_adid', 'hb_pb', 'hb_deal'):
                expected = actual['nativeAdserverTargeting'].get(key)
                check(expected is not None, 'Native zero-deal targeting field missing')
                expected = expected if isinstance(expected, list) else [str(expected)]
                check(primary['targeting'].get(key + '_pubmatic') == expected, 'Native zero-deal value changed: ' + key)
                if key in primary['targeting']:
                    check(primary['targeting'][key] == expected, 'Optional generic zero-deal value changed')
            check(adids(primary['targeting']) == {actual['adId']}, 'Zero-deal carried unrelated native selectors')
        else:
            check(all(not bid['dealId'] and not bid['lookupDealId'] and bid['adId'] not in adids(primary['targeting']) for bid in observed), 'Native plain zero leaked or became a deal')
            check(any(bid.get('dealid') is None and bid['price'] == 0 and bid['w'] == 300 and bid['h'] == 250 for bid in invalid_fresh), 'Plain-zero transport control missing')
    if scenario == 'consent':
        revoked = row['checkpoints']['revoked']
        check(revoked['runtime']['readiness']['consent']['ready'] is False and len(revoked['auctions']) == len(initial['auctions']) and len(revoked['gamCalls']) == len(initial['gamCalls']), 'Revoked consent made a native ad request')
    if scenario == 'return':
        returned = [entry for wire in row['wire'] if wire['stage'] == 'return' for entry in wire['entries']]
        primary = next((entry for entry in returned if entry['wirePath'].endswith('/CustomPrimary')), None)
        peer = next((entry for entry in returned if entry['wirePath'].endswith('/CustomPeer')), None)
        check(primary and primary['targeting'].get('hb_adid') == [reserves['Primary']['adId']] and primary['targeting'].get('aq_bid_origin') == ['cached'], 'Valid reserve lost after returning to eligible desktop policy')
        check(peer and peer['targeting'].get('hb_bidder') == ['openx'] and peer['targeting'].get('hb_pb') == ['2.00'], 'Healthy peer lost after return')
