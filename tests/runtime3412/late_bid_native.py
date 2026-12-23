"""Exact original ZIP/native SDK late-response QA, with closed synthetic transport.

The extra observer only forwards native public calls and records event order.
It does not replace a native result, callback, request pointer, bid, or timer.
"""
import argparse
import base64
import copy
import importlib.util
import io
import json
import os
import re
import sys
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path, PurePosixPath
from urllib.parse import urlsplit

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'tests/runtime341'))
from native_assets import load_gpt
from native_browser import CONSENT, OBSERVER, advance
from synthetic_responses import ortb_request, ortb_banner_response, decode_gam_request, filled_gam_response, bind_gam_wire

# Reuse the immutable neutral source/ZIP primitives, with a distinct new scope.
_spec = importlib.util.spec_from_file_location('_late_admission_primitives', ROOT / 'tests/runtime3411/native_admission.py')
_shared = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(_shared)
check, sha, git, exported, pin = _shared.check, _shared.sha, _shared.git, _shared.exported, _shared.pin

ORIGIN = 'https://late3412.fixture.invalid'
CASES = ('before-end', 'after-end-before-gam', 'after-gam')
PUBLIC_SHA = 'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc'
PRIVATE_SHA = 'c2718b3a8b89636d552ec734723335b2aea50c2e63197d46bcfc8c5d12008098'

LATE_OBSERVER = r'''(() => {
  const q=window.__qa3412Late={serial:0,journal:[],sdkReady:false,gptReady:false};
  function note(kind,extra){const row={seq:++q.serial,kind,at:Date.now(),phase:window.__qa341?.phase,...extra};q.journal.push(row);return row;}
  function plain(value){try{return JSON.parse(JSON.stringify(value));}catch(_){return {observationError:'unserializable'};}}
  window.pbjs=window.pbjs||{que:[]};
  pbjs.que.push(()=>{
    const pb=window.pbjs,get=pb.getAdserverTargetingForAdUnitCode;
    pb.onEvent('auctionInit',a=>note('auction-init',{auctionId:a.auctionId,nativeIds:a.adUnitCodes,timeout:a.timeout}));
    pb.onEvent('auctionEnd',a=>note('auction-end',{auctionId:a.auctionId}));
    pb.onEvent('bidResponse',b=>{
      const field=Object.getOwnPropertyDescriptor(b,'ttl');
      note('bid-response',{auctionId:b.auctionId,adId:b.adId,nativeId:b.adUnitCode,bidder:b.bidderCode,cpm:b.cpm,
        ttlDescriptor:field?{ownData:Object.prototype.hasOwnProperty.call(field,'value'),writable:field.writable===true,
          configurable:field.configurable===true,enumerable:field.enumerable===true,value:field.value}:null,
        exactLookupObject:typeof pb.getBidResponseByAdId==='function'&&pb.getBidResponseByAdId(b.adId)===b});
    });
    pb.getAdserverTargetingForAdUnitCode=function(){
      const entry=note('native-get-enter',{code:arguments[0],argumentCount:arguments.length});
      try{const result=get.apply(this,arguments);note('native-get-return',{entrySeq:entry.seq,code:arguments[0],value:plain(result)});return result;}
      catch(error){note('native-get-throw',{entrySeq:entry.seq,code:arguments[0],error:String(error)});throw error;}
    };
    q.sdkReady=true;
  });
  window.googletag=window.googletag||{cmd:[]};
  googletag.cmd.push(()=>{
    const p=googletag.pubads(),refresh=p.refresh;
    p.refresh=function(){
      const slots=arguments[0]||p.getSlots();
      const entry=note('native-gam-enter',{slots:slots.map(s=>({nativeId:s.getSlotElementId(),path:s.getAdUnitPath(),
        targeting:Object.fromEntries(s.getTargetingKeys().map(k=>[k,s.getTargeting(k)]))}))});
      try{const result=refresh.apply(this,arguments);note('native-gam-return',{entrySeq:entry.seq});return result;}
      catch(error){note('native-gam-throw',{entrySeq:entry.seq,error:String(error)});throw error;}
    };
    q.gptReady=true;
  });
})();'''


def harness(root):
    witness = _shared.harness(root)
    paths = [*sorted((root / 'tests/runtime3412').glob('*.py')),
             *sorted((root / 'tests/runtime3412').glob('*.js')),
             *sorted((root / 'tests/runtime3412').glob('*.mjs')),
             root / 'scripts/verify-runtime3412-late-bids.py',
             root / 'scripts/prepare-runtime341-qa.mjs', root / 'scripts/prepare-runtime3412.mjs']
    for path in paths:
        name, digest = path.relative_to(root).as_posix(), sha(path.read_bytes())
        check(sha(git(root, 'show', witness['sourceHead'] + ':' + name)) == digest, 'Uncommitted late harness: ' + name)
        witness['files'][name] = digest
    witness['files'] = dict(sorted(witness['files'].items()))
    return witness


def admit_artifact(artifact, descriptor):
    folder = Path(artifact['folder'])
    raw = (folder / 'original.zip').read_bytes()
    check(sha(raw) == artifact['zipSha256'], 'Original ZIP differs')
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        names = archive.namelist()
        check(archive.testzip() is None and len(names) == len(set(names)) and all(
            not PurePosixPath(name).is_absolute() and '..' not in PurePosixPath(name).parts for name in names), 'Invalid ZIP members')
        files = {name: archive.read(name) for name in names}
    check(set(files) == set(artifact['files']), 'Original/member index differs')
    for name, metadata in artifact['files'].items():
        check(sha(files[name]) == metadata['sha256'] and len(files[name]) == metadata['byteSize'], 'Original member differs: ' + name)
    manifest, config = json.loads(files['manifest.json']), json.loads(files['config.json'])
    check(manifest['runtime'] == config['runtime'] == pin(descriptor), 'Original runtime differs')
    check(manifest['mode']['effectivePrebid'] is True and manifest['mode']['requestedPrebid'] is True and
          config['options']['enablePrebid'] is True and manifest['mode']['projection'] == artifact['projection'] == 'native', 'Original ON role differs')
    enabled = artifact['cacheEnabled']
    if enabled:
        check(config['bidCache']['defaultEnabled'] is True and config['bidCache']['maxAgeSeconds'] == 180 and
              config['bidCache']['positions'] == {'Primary': True, 'Peer': True}, 'Original actual ON cache policy differs')
    else:
        check(config['bidCache'] is None, 'Original OFF must omit the inactive cache controller')
    check(config['bidderRules']['enabled'] is False and not config['bidderRules']['rules'], 'Late fixture unexpectedly filters a bidder')
    check(config['lazyRules'].get('__DEFAULT__', {}).get('enabled') is False and
          len(config['core']['explicitUnits']) == 2 and all(unit['type'] == 'ATF' for unit in config['core']['explicitUnits']), 'Both late positions must be ATF')
    snapshot = json.loads((folder / 'snapshot.json').read_text())
    requested_cache = json.loads(snapshot['config']['config_json'])['prebidBidCache']
    check(requested_cache == {'enabled': enabled, 'maxBidAgeSeconds': 180, 'positionOverrides': {'Primary': enabled, 'Peer': enabled}}, 'Requested cache toggle differs')
    check(sha(json.dumps(snapshot, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()) == manifest['configHash'], 'Requested snapshot differs')
    check(set(manifest['files']) == set(files) - {'manifest.json'}, 'Manifest/member index differs')
    for name, metadata in manifest['files'].items():
        check(sha(files[name]) == metadata['sha256'] and len(files[name]) == metadata['byteSize'], 'Manifest member differs')
    version, digest = ('11.11.0', PRIVATE_SHA) if artifact['privateSdk'] else ('11.34.0', PUBLIC_SHA)
    check(artifact['sdkVersion'] == version and artifact['sdkSha256'] == sha(files['prebid.js']) == digest and
          manifest['nativeBootstrap']['version'] == manifest['prebidBuild']['version'] == version and
          manifest['nativeBootstrap']['sha256'] == manifest['prebidBuild']['sha256'] == digest, 'Original exact SDK differs')
    import hashlib
    check(manifest['nativeBootstrap']['integrity'] == 'sha384-' + base64.b64encode(hashlib.sha384(files['prebid.js']).digest()).decode(), 'Original SDK SRI differs')
    return files


def admit(root, inputs):
    check(inputs.get('kind') == 'runtime3412-late-native-originals', 'Foreign late input scope')
    descriptor_text = (root / '.generated/runtime-3412-manifest.mjs').read_text()
    descriptor, components = exported(descriptor_text, 'descriptor'), exported(descriptor_text, 'sourceComponents')
    check(descriptor == inputs['runtime'] and descriptor['id'] == 'ad-runtime-3.41.2' and descriptor['version'] == '3.41.2', 'Foreign late runtime')
    check(components == inputs['sourceComponents'], 'Late runtime component proof differs')
    source = (root / 'scripts/prepare-runtime3412.mjs').read_text()
    paths = json.loads('[' + source.split('export const sourceFiles=[', 1)[1].split('];', 1)[0] + ']')
    check({row['path'] for row in components} == set(paths) | {'reference391.mjs'}, 'Late runtime closure differs')
    head, origin = git(root, 'rev-parse', 'HEAD').decode().strip(), inputs['sourceHead']
    check(re.fullmatch('[a-f0-9]{40}', origin), 'Exact original origin required')
    for row in components:
        name = row['path']
        if name == 'reference391.mjs':
            check(sha((root / '.generated/reference391.mjs').read_bytes()) == row['sha256'], 'Virtual source differs')
        else:
            check(sha((root / name).read_bytes()) == row['sha256'] == sha(git(root, 'show', origin + ':' + name)) ==
                  sha(git(root, 'show', head + ':' + name)), 'Origin/current source differs: ' + name)
    check(sha(json.dumps(components, separators=(',', ':')).encode()) == descriptor['codeSha256'], 'Runtime digest differs')
    registry = (root / 'worker/runtime/runtime-releases.json').read_bytes()
    check(registry == git(root, 'show', head + ':worker/runtime/runtime-releases.json'), 'Uncommitted release registry')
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
    visit(json.loads(registry))
    check(len(matches) == 1 and all(matches[0].get(key) == value for key, value in descriptor.items()), 'Release/source differs')
    provided = {row['key'] for row in inputs['artifacts']}
    public = {'late-cache-off', 'late-cache-on'}
    check(len(provided) == len(inputs['artifacts']) and provided in (public, public | {key + '-1111' for key in public}), 'Mandatory late original inventory differs')
    admitted = []
    for artifact in inputs['artifacts']:
        check(artifact['mode'] == 'on' and artifact['explicit'] is True and artifact['scenario'] == artifact['matrix'] == 'late-bid' and
              artifact['cacheEnabled'] is ('-on' in artifact['key']) and artifact['privateSdk'] is artifact['key'].endswith('-1111'), 'Late fixture role differs')
        members = admit_artifact(artifact, descriptor)
        admitted.append({**{key: artifact[key] for key in ('key', 'scenario', 'zipSha256', 'sdkVersion', 'sdkSha256', 'cacheEnabled')},
                         'wrapperPucVersion': wrapper_puc_version(members)})
    return {'artifactSourceHead': origin, 'runtimeSha256': descriptor['codeSha256'], 'components': components,
            'executedHarness': harness(root), 'matrix': 'late-bid',
            'artifacts': admitted}


def adids(target):
    return {str(value) for key, values in target.items() if key == 'hb_adid' or key.startswith('hb_adid_')
            for value in (values if isinstance(values, list) else [values])}


def wrapper_puc_version(members):
    # Read the literal from the admitted readable original, never a patched
    # program or a guessed SDK version. The inherited hb_ver contract is PUC.
    matches = re.findall(r'\bvar\s+PUC_VERSION\s*=\s*("(?:[^"\\]|\\.)*")\s*;', members['ads.js'].decode())
    check(len(matches) == 1, 'Original PUC version declaration is ambiguous')
    value = json.loads(matches[0])
    check(isinstance(value, str) and bool(re.fullmatch(r'\d+\.\d+\.\d+', value)), 'Original PUC version literal differs')
    return value


def validate_native_targeting(selected, wire, native, sdk_version, puc_version):
    def values(value):
        return value if isinstance(value, list) else [str(value)] if value is not None else None

    sdk = {key: values(value) for key, value in selected.items() if key.startswith('hb_')}
    actual = {key: value for key, value in wire.items() if key.startswith('hb_')}
    gpt = {key: value for key, value in native.items() if key.startswith('hb_')}
    check(set(actual) == set(gpt), 'Wire/native GPT targeting key inventory differs')
    for key, expected in sdk.items():
        check(key in actual and key in gpt and actual[key] == gpt[key] == expected,
              'SDK-created native targeting value was changed: ' + key)
    wrappers = {'hb_version': [sdk_version], 'hb_ver': [puc_version]}
    for key in set(actual) - set(sdk):
        check(key in wrappers, 'Unexplained added native targeting key: ' + key)
        check(actual[key] == gpt[key] == wrappers[key], 'Wrapper-owned native targeting value differs: ' + key)
    # This admitted native profile always invokes applyHbVerTargetingForSlots.
    # Existing GAM measurement keys must not disappear in a coherent receipt.
    for key, expected in wrappers.items():
        check(actual.get(key) == gpt.get(key) == expected, 'Wrapper-owned native targeting value differs: ' + key)


def observe(page):
    return page.evaluate('({state:__qa341.read(),journal:__qa3412Late.journal,sdkObserverReady:__qa3412Late.sdkReady,gptObserverReady:__qa3412Late.gptReady})')


def wait_real(page, predicate, message):
    # Settle actual local IO without moving the virtual auction/GAM boundary.
    for _ in range(200):
        if predicate():
            return
        page.wait_for_timeout(5)
    raise AssertionError(message)


def advance_until(page, predicate, message, limit=45000):
    for _ in range(limit // 10):
        if predicate():
            return
        advance(page, 10)
    raise AssertionError(message)


def validate_row(row, artifact):
    check(row.get('status') == 'PASS' and not row['pageErrors'] and not row['final']['state']['errors'], 'Late row has errors')
    check(row['sdkVersion'] == artifact['sdkVersion'] and row['sdkSha256'] == artifact['sdkSha256'], 'Row SDK binding differs')
    check(row['wrapperPucVersion'] == artifact['wrapperPucVersion'], 'Row PUC version differs from the original wrapper')
    initial, final = row['checkpoints']['initial']['state'], row['final']['state']
    expected_auctions = 2 if artifact['cacheEnabled'] else 1
    check(len(final['auctions']) == expected_auctions and len(final['calls']) == expected_auctions, 'Late bid repeated or lost an auction')
    check(final['prebidVersion'].removeprefix('v') == artifact['sdkVersion'] and final['runtime']['readiness']['sdk']['sha256'] == artifact['sdkSha256'] and
          final['runtime']['readiness']['sdk']['requests'] == 1 and final['instrumentation']['nativeRequestPointerUnchanged'] is True, 'Actual owned SDK/request pointer differs')
    check(row['final']['sdkObserverReady'] and row['final']['gptObserverReady'], 'Native observers were not installed')
    check(all(bid['ttl'] == 360 for bid in final['seenNativeBids']), 'Native response TTL was not restored')
    owners = {item['logicalId']: item['nativeId'] for item in final['runtime']['publisher']['slots'] if item['current']}
    check(set(owners) == {'Primary', 'Peer'}, 'Late current L/D/N inventory differs')
    auction = row['boundaryAuctionId']
    journal = row['final']['journal']
    ends = [event for event in journal if event['kind'] == 'auction-end' and event['auctionId'] == auction]
    late = [event for event in journal if event['kind'] == 'bid-response' and event.get('auctionId') == auction and event.get('bidder') == 'pubmatic' and event.get('cpm') == 9]
    check(len(ends) == 1 and len(late) == 2 and {bid['nativeId'] for bid in late} == set(owners.values()), 'Missing real native timed response/auction end')
    check(all(event['exactLookupObject'] is True and event['ttlDescriptor'] and event['ttlDescriptor']['ownData'] is True and
              event['ttlDescriptor']['writable'] is True and event['ttlDescriptor']['value'] == 360 for event in late),
          'Supported native SDK does not expose the required exact-owned writable TTL contract')
    gam = [event for event in journal if event['kind'] == 'native-gam-enter' and event['phase'] == 'late-boundary']
    check(len(gam) == 1 and {slot['nativeId'] for slot in gam[0]['slots']} == set(owners.values()), 'Late case native GAM handoff differs')
    if row['case'] == 'before-end':
        check(max(bid['seq'] for bid in late) < ends[0]['seq'] < gam[0]['seq'], 'Before-end control timing was not observed')
    elif row['case'] == 'after-end-before-gam':
        check(ends[0]['seq'] < min(bid['seq'] for bid in late) <= max(bid['seq'] for bid in late) < gam[0]['seq'], 'Required post-end/pre-GAM boundary was not observed')
        check(not row['checkpoints']['ended']['state']['gamCalls'][row['gamBeforeBoundary']:], 'GAM already ran at held auction end')
        accepted = {bid['adId'] for bid in row['checkpoints']['released']['state']['nativeBids'] if bid['auctionId'] == auction and bid['bidder'] == 'pubmatic' and bid['cpm'] == 9}
        check(accepted == {bid['adId'] for bid in late}, 'Actual native pool did not retain both late valid responses')
        for native in owners.values():
            check(any(event['kind'] == 'native-get-enter' and event.get('code') == native and
                      max(bid['seq'] for bid in late) < event['seq'] < gam[0]['seq'] for event in journal), 'No native selector after late admission and before GAM')
    else:
        check(ends[0]['seq'] < gam[0]['seq'] < min(bid['seq'] for bid in late), 'After-GAM control timing was not observed')
        check(row['checkpoints']['beforeRelease']['state']['runtime']['operations']['counters'] == final['runtime']['operations']['counters'], 'Late post-GAM response changed handoff counters')
    entries = [entry for wire in row['wire'] if wire['stage'] == 'late-boundary' for entry in wire['entries']]
    check(len(entries) == 2, 'Boundary must send exactly two healthy GAM positions')
    check({entry['nativeId'] for entry in entries} == set(owners.values()), 'Wire native token/path binding differs')
    by_logical = {logical: next((entry for entry in entries if entry['wirePath'].endswith('/Custom' + logical)), None) for logical in owners}
    check(all(by_logical.values()), 'Primary or healthy Peer missing from GAM wire')
    late_ids = {bid['adId'] for bid in late}
    if row['case'] == 'before-end':
        check(all(entry['targeting'].get('hb_bidder') == ['pubmatic'] and entry['targeting'].get('hb_pb') == ['9.00'] and
                  entry['targeting'].get('hb_adid', [None])[0] in late_ids for entry in entries), 'Timely high bid did not win natively')
    else:
        check(not any(adids(entry['targeting']) & late_ids for entry in entries), 'Uncompleted late bid leaked to GAM')
        primary, peer = by_logical['Primary'], by_logical['Peer']
        if artifact['cacheEnabled']:
            reserve = row['initialReserves']['Primary']
            check(primary['targeting'].get('hb_adid') == [reserve['adId']] and primary['targeting'].get('aq_bid_origin') == ['cached'], 'Earlier eligible same-bidder cache alternative was lost')
            check(peer['targeting'].get('hb_bidder') == ['openx'] and peer['targeting'].get('hb_pb') == ['2.00'], 'Healthy fresh peer winner was lost')
        else:
            check(all(entry['targeting'].get('hb_bidder') == ['openx'] and entry['targeting'].get('hb_pb') == ['1.50'] for entry in entries), 'Timely native winner was lost without cache')
    for entry in entries:
        slot = next(slot for slot in gam[0]['slots'] if slot['nativeId'] == entry['nativeId'])
        native = slot['nativeId']
        selectors = [event for event in journal if event['kind'] == 'native-get-return' and event.get('code') == native and event['seq'] < gam[0]['seq']]
        check(selectors, 'Missing real SDK selector observation')
        selected = selectors[-1]['value']
        validate_native_targeting(selected, entry['targeting'], slot['targeting'],
                                  final['prebidVersion'], artifact['wrapperPucVersion'])
    # A response arriving after dispatch never schedules another request.
    check(len([request for request in row['bidderRequests'] if request['stage'] == 'late-boundary']) == 2, 'Late case increased SSP request count')
    check(len(final['gamCalls']) - row['gamBeforeBoundary'] == 1, 'Late response replayed a GAM handoff')
    if artifact['cacheEnabled']:
        check(final['runtime']['cache']['status'] == 'active', 'Native cache silently degraded')
        check(final['runtime']['operations']['counters']['handed'] - initial['runtime']['operations']['counters']['handed'] == 2, 'Healthy refresh handoff count differs')


def validate_result(result, witness):
    check(result.get('kind') == 'runtime3412-late-native-evidence' and result.get('completed') is True and result.get('status') == 'PASS', 'Incomplete late result')
    check(result.get('sourceHead') == witness['artifactSourceHead'] and result.get('runtimeSha256') == witness['runtimeSha256'], 'Late result source differs')
    check(result.get('admission') == result.get('admissionAfter'), 'Late runtime/harness changed during execution')
    origin = result['admission']
    for key in ('artifactSourceHead', 'runtimeSha256', 'components', 'matrix', 'artifacts'):
        check(origin[key] == witness[key], 'Current late runtime/artifact proof differs: ' + key)
    recorded, current = origin['executedHarness'], witness['executedHarness']
    check(recorded['files'] == current['files'], 'Executed late helper/runner bytes differ')
    for name, digest in recorded['files'].items():
        check(sha(git(current['sourceRoot'], 'show', recorded['sourceHead'] + ':' + name)) == digest, 'Executed late helper origin differs: ' + name)
    expected = {(artifact['key'], program, case) for artifact in witness['artifacts'] for program in ('ads.js', 'ads.min.js') for case in CASES}
    actual = [(row['key'], row['program'], row['case']) for row in result['rows']]
    check(len(actual) == len(expected) and set(actual) == expected, 'Missing, duplicate or foreign late cases')
    check(result['engine'] in ('chromium', 'firefox', 'webkit'), 'Foreign late engine')
    by_key = {artifact['key']: artifact for artifact in witness['artifacts']}
    for row in result['rows']:
        check(row['engine'] == result['engine'] and row['zipSha256'] == by_key[row['key']]['zipSha256'], 'Raw late row binding differs')
        validate_row(row, by_key[row['key']])


def run_case(browser, artifact, program, case, gpt):
    members = admit_artifact(artifact, json.loads((ROOT / '.generated/runtime-3412-manifest.mjs').read_text().split('export const descriptor=', 1)[1].split(';', 1)[0]))
    artifact = {**artifact, 'wrapperPucVersion': wrapper_puc_version(members)}
    row = {'key': artifact['key'], 'case': case, 'program': program, 'browserVersion': browser.version,
           'zipSha256': artifact['zipSha256'], 'sdkVersion': artifact['sdkVersion'], 'sdkSha256': artifact['sdkSha256'],
           'wrapperPucVersion': artifact['wrapperPucVersion'],
           'wire': [], 'bidderRequests': [], 'blocked': [], 'pageErrors': [], 'checkpoints': {}}
    context = browser.new_context(viewport={'width': 1280, 'height': 1200}, service_workers='block')
    page = context.new_page()
    page.on('pageerror', lambda error: row['pageErrors'].append(str(error)))
    html = members['implementation.html'].decode().replace('./ads.min.js', './' + program).replace('</head>',
        '<style>body{margin:0}#publisher-primary,#publisher-peer{display:block;vertical-align:top;width:300px;height:320px;min-height:320px}</style></head>')
    stage, held = ('initial' if artifact['cacheEnabled'] else 'late-boundary'), []
    headers = {'access-control-allow-origin': ORIGIN, 'access-control-allow-credentials': 'true',
               'access-control-allow-headers': '*', 'access-control-allow-methods': 'POST'}

    def route(intercepted):
        request, url = intercepted.request, intercepted.request.url
        parsed = urlsplit(url)
        if url == ORIGIN + '/implementation.html':
            intercepted.fulfill(content_type='text/html', body=html)
        elif url in gpt:
            intercepted.fulfill(content_type='application/javascript', body=gpt[url])
        elif parsed.scheme == 'https' and parsed.netloc == urlsplit(ORIGIN).netloc and parsed.path.removeprefix('/') in members:
            name = parsed.path.removeprefix('/')
            intercepted.fulfill(content_type='application/javascript' if name.endswith('.js') else 'text/css', body=members[name])
        elif (parsed.scheme, parsed.netloc, parsed.path) in (('https', 'rtb.openx.net', '/openrtbb/prebidjs'), ('https', 'hbopenbid.pubmatic.com', '/translator')):
            if request.method == 'OPTIONS':
                intercepted.fulfill(status=204, headers=headers)
                return
            body = ortb_request(request)
            bidder = 'openx' if parsed.netloc == 'rtb.openx.net' else 'pubmatic'
            response = ortb_banner_response(body, bidder=bidder, price=1.5 if bidder == 'openx' else 1.25)
            state = page.evaluate('__qa341.read()')
            native_for_request = {bid['bidId']: bid['nativeId'] for request_row in state['bidRequests'] for bid in request_row['bids']}
            logical_for_native = {owner['nativeId']: owner['logicalId'] for owner in state['runtime']['publisher']['slots'] if owner['current']}
            for seat in response['seatbid']:
                original, seat['bid'] = list(seat['bid']), []
                for bid in original:
                    logical = logical_for_native.get(native_for_request.get(bid['impid']))
                    check(logical in ('Primary', 'Peer'), 'Cannot bind native ORTB impression to current L/D/N')
                    bid['exp'] = 360
                    if stage == 'initial':
                        seat['bid'].append(bid)
                        if bidder == 'pubmatic':
                            reserve = copy.deepcopy(bid)
                            reserve.update(id=bid['id'] + '-unused-reserve', price=1.0)
                            seat['bid'].append(reserve)
                    else:
                        bid['price'] = 9 if bidder == 'pubmatic' else (0.75 if logical == 'Primary' else 2.0) if artifact['cacheEnabled'] else 1.5
                        seat['bid'].append(bid)
            item = {'at': page.evaluate('Date.now()'), 'stage': stage, 'bidder': bidder, 'request': body, 'response': response}
            row['bidderRequests'].append(item)
            if stage == 'late-boundary' and bidder == 'pubmatic':
                held.append((intercepted, response, item))
            else:
                intercepted.fulfill(content_type='application/json', headers=headers, body=json.dumps(response))
        elif parsed.scheme == 'https' and parsed.netloc in ('securepubads.g.doubleclick.net', 'pubads.g.doubleclick.net') and parsed.path == '/gampad/ads':
            wire = decode_gam_request(request)
            wire.update(at=page.evaluate('Date.now()'), stage=stage)
            captured = page.evaluate('Object.fromEntries(googletag.pubads().getSlots().map(s=>[s.getSlotElementId(),{path:s.getAdUnitPath()}]))')
            for native_id, entry in bind_gam_wire(wire, captured):
                entry['nativeId'] = native_id
            row['wire'].append(wire)
            intercepted.fulfill(content_type='text/plain; charset=utf-8', headers=headers,
                body=filled_gam_response(wire['ids'], paths={entry['wireId']: entry['wirePath'] for entry in wire['entries']},
                ad_ids={entry['wireId']: entry['targeting'].get('hb_adid', [None])[0] for entry in wire['entries']}))
        else:
            row['blocked'].append({'host': parsed.hostname, 'path': parsed.path})
            intercepted.abort()

    def release():
        check(len(held) == 1, 'Expected one actual batched PubMatic response')
        intercepted, response, item = held.pop()
        item['fulfilledAt'] = page.evaluate('Date.now()')
        intercepted.fulfill(content_type='application/json', headers=headers, body=json.dumps(response))
        wait_real(page, lambda: len([event for event in page.evaluate('__qa3412Late.journal') if event['kind'] == 'bid-response' and
                  event.get('auctionId') == row['boundaryAuctionId'] and event.get('bidder') == 'pubmatic' and event.get('cpm') == 9]) == 2,
                  'Actual native SDK did not retain both timed PubMatic responses')
        row['checkpoints']['released'] = observe(page)

    context.route('**/*', route)
    if hasattr(context, 'route_web_socket'):
        context.route_web_socket('**/*', lambda socket: socket.close())
    context.add_init_script(CONSENT)
    # One ordered init script preserves the neutral observer, then appends only
    # forwarding journal observers. The original ZIP programs remain unchanged.
    context.add_init_script(OBSERVER + '\n' + LATE_OBSERVER)
    now = datetime(2026, 12, 23, 12, tzinfo=timezone.utc)
    page.clock.install(time=now)
    page.clock.pause_at(now + timedelta(seconds=1))
    try:
        page.goto(ORIGIN + '/implementation.html', wait_until='domcontentloaded')
        if artifact['cacheEnabled']:
            advance(page, 5000)
            initial = observe(page)
            check(len(initial['state']['auctions']) == 1 and initial['state']['runtime']['cache']['status'] == 'active', 'Cache precondition did not complete exactly one initial auction')
            submitted = {value for wire in row['wire'] for entry in wire['entries'] for value in adids(entry['targeting'])}
            owners = {owner['logicalId']: owner['nativeId'] for owner in initial['state']['runtime']['publisher']['slots'] if owner['current']}
            reserves = {logical: next((bid for bid in initial['state']['seenNativeBids'] if bid['nativeId'] == native and bid['bidder'] == 'pubmatic' and bid['cpm'] == 1), None) for logical, native in owners.items()}
            check(set(reserves) == {'Primary', 'Peer'} and all(reserves.values()) and all(
                  bid['adId'] not in submitted and bid.get('status') not in ('rendered', 'targetingSet') for bid in reserves.values()), 'Actual same-bidder cache reserves are not both unused')
            row['initialReserves'] = reserves
            row['checkpoints']['initial'] = initial
            stage = 'late-boundary'
        else:
            row['checkpoints']['initial'] = observe(page)
        page.evaluate("__qa341.phase='late-boundary'")
        row['gamBeforeBoundary'] = len(page.evaluate('__qa341.read().gamCalls'))
        advance_until(page, lambda: bool(held), 'Held actual PubMatic request did not begin')
        state = observe(page)
        auction = state['state']['auctions'][-1]
        row['boundaryAuctionId'] = auction['auctionId']
        row['checkpoints']['started'] = state
        expected = 2 if artifact['cacheEnabled'] else 1
        check(len(state['state']['auctions']) == expected and not [event for event in state['journal'] if
              event['kind'] == 'auction-end' and event['auctionId'] == auction['auctionId']], 'The boundary auction already ended before the timing control')
        deadline = auction['at'] + auction['timeout']
        if case == 'before-end':
            release()
            advance(page, max(0, deadline - page.evaluate('Date.now()')) + 100)
        else:
            # Ending exactly at native tmax leaves newly queued zero-delay GAM
            # work pending. Real local response IO settles while clock is paused.
            advance(page, max(0, deadline - page.evaluate('Date.now()')))
            wait_real(page, lambda: any(event['kind'] == 'auction-end' and event['auctionId'] == auction['auctionId'] for event in page.evaluate('__qa3412Late.journal')), 'Native auction did not end at its actual tmax')
            row['checkpoints']['ended'] = observe(page)
            if case == 'after-end-before-gam':
                check(len(row['checkpoints']['ended']['state']['gamCalls']) == row['gamBeforeBoundary'], 'No post-auction/pre-GAM window: preserve as failed boundary, never classify as a pass')
                release()
            else:
                advance_until(page, lambda: len(page.evaluate('__qa341.read().gamCalls')) > row['gamBeforeBoundary'], 'Native GAM did not run before after-GAM release', limit=5000)
                row['checkpoints']['beforeRelease'] = observe(page)
                release()
        advance(page, 1000)
        row['final'] = observe(page)
        row['status'] = 'PASS'
        validate_row(row, artifact)
    except Exception as error:
        row['status'], row['error'] = 'FAIL', str(error)
        try:
            row['final'] = observe(page)
        except Exception:
            pass
    finally:
        context.close()
    return row


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--engine', choices=['chromium', 'firefox', 'webkit'], required=True)
    parser.add_argument('--inputs', type=Path, default=ROOT / '.generated/3412-review/late-native/inputs.json')
    parser.add_argument('--only', help='Comma-separated artifact keys; output remains DIAGNOSTIC')
    parser.add_argument('--case', choices=CASES, help='One timing control; output remains DIAGNOSTIC')
    parser.add_argument('--verify-result', type=Path, help='Validate an existing complete raw result without launching a browser')
    args = parser.parse_args()
    inputs = json.loads(args.inputs.read_text())
    admission = admit(ROOT, inputs)
    if args.verify_result:
        raw = json.loads(args.verify_result.read_text())
        check(raw['engine'] == args.engine, 'Result engine differs')
        check(raw['gptPin'] == load_gpt(ROOT)[1], 'Pinned native GPT proof differs')
        validate_result(raw, admission)
        print(json.dumps({'status': 'PASS', 'verifiedResult': str(args.verify_result)}))
        return
    from playwright.sync_api import sync_playwright
    gpt, gpt_pin = load_gpt(ROOT)
    selected = [artifact for artifact in inputs['artifacts'] if not args.only or artifact['key'] in args.only.split(',')]
    check(selected and (not args.only or {row['key'] for row in selected} == set(args.only.split(','))), 'Unknown or empty selected artifacts')
    cases = (args.case,) if args.case else CASES
    diagnostic = bool(args.only or args.case)
    output = args.inputs.parent / ('late-native-' + args.engine + ('-diagnostic' if diagnostic else '') + '.json')
    check(not output.exists(), 'Preserve existing raw result; use a fresh original input directory')
    rows = []

    def persist():
        complete = len(rows) == len(selected) * 2 * len(cases)
        raw = {'kind': 'runtime3412-late-native-evidence', 'sourceHead': inputs['sourceHead'], 'runtimeSha256': inputs['runtime']['codeSha256'],
               'engine': args.engine, 'gptPin': gpt_pin, 'admission': admission, 'admissionAfter': admit(ROOT, inputs) if complete else None,
               'status': ('DIAGNOSTIC' if diagnostic else 'PASS') if rows and all(row['status'] == 'PASS' for row in rows) else 'FAIL',
               'completed': complete and not diagnostic, 'rows': rows,
               'limits': ['Original local candidate ZIP members, actual pinned SDK/GPT, synthetic transport and paused clock.',
                          'No hosted TEST acquisition, live paid traffic, revenue or physical-tab claim.']}
        output.write_text(json.dumps(raw, indent=2) + '\n')

    with sync_playwright() as pw:
        options = {}
        if args.engine == 'chromium' and os.environ.get('TESSERA_CHROMIUM_EXECUTABLE'):
            options = {'executable_path': os.environ['TESSERA_CHROMIUM_EXECUTABLE'], 'args': ['--no-sandbox', '--disable-dev-shm-usage']}
        browser = getattr(pw, args.engine).launch(headless=True, **options)
        try:
            for artifact in selected:
                for program in ('ads.js', 'ads.min.js'):
                    for case in cases:
                        row = run_case(browser, artifact, program, case, gpt)
                        row['engine'] = args.engine
                        rows.append(row)
                        persist()
                        print(json.dumps({key: row.get(key) for key in ('engine', 'key', 'program', 'case', 'status', 'error')}), flush=True)
        finally:
            browser.close()
    check(rows and all(row['status'] == 'PASS' for row in rows), 'Native late regression failed; preserve raw evidence: ' + str(output))
    if not diagnostic:
        validate_result(json.loads(output.read_text()), admission)
    print(json.dumps({'status': 'DIAGNOSTIC' if diagnostic else 'PASS', 'engine': args.engine, 'rows': len(rows), 'output': str(output)}))
