"""Independent 3.41.3 source, original package and executed-harness admission."""
import base64
import hashlib
import io
import json
import re
import subprocess
import zipfile
from pathlib import Path, PurePosixPath

MODES = ('on', 'off', 'off-extended')
PROGRAMS = ('ads.js', 'ads.min.js')
ENGINES = ('chromium', 'firefox', 'webkit')
KINDS = {'lazy': 'runtime3413-original-zip-lazy-lifecycle',
         'configured': 'runtime3413-original-zip-configured-500',
         'tabs': 'runtime3413-fresh-actual-tab-evidence',
         'resilience': 'runtime3413-missing-io-wrapper-resilience'}
SDK_PINS = {'11.34.0': 'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc',
            '11.11.0': 'c2718b3a8b89636d552ec734723335b2aea50c2e63197d46bcfc8c5d12008098'}
CONFIGURED_CONTROLS = {
    'alo': {'archiveSha256': '2aaf47bbe34b9cbb11f321101377a91ee702523bbba9636d815a7231a4cecc60',
            'configSha256': '1bea91181b9fa6ea122508ae52aca74ac777819a0552424363457806ce380df1',
            'lazyRules': {'__BTF__': {'enabled': True, 'fetchMarginPx': 500, 'renderMarginPx': 500}}},
    'novosti': {'archiveSha256': '1fa9b2d709d4fe37e675dafee751e722c7b80b74acdf03128d8f984e12f050bc',
                'configSha256': 'bafe51026fb0e2c774ea4a81fec91f12077d3e66b1c48055c2f8155245a07cf3',
                'lazyRules': {'__ATF__': {'enabled': False, 'fetchMarginPx': 0, 'renderMarginPx': 0},
                              '__BTF__': {'enabled': True, 'fetchMarginPx': 500, 'renderMarginPx': 500}}}}


def check(condition, message):
    if not condition:
        raise AssertionError(message)


def sha(body):
    return hashlib.sha256(body).hexdigest()


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args])


def exported(text, name):
    match = re.search(r'export const ' + name + r'\s*=\s*(.*?);', text, re.S)
    check(match is not None, 'Registered manifest export missing: ' + name)
    return json.loads(match.group(1))


def pin(descriptor):
    return {'schemaVersion': 1, 'runtimeId': descriptor['id'], 'runtimeVersion': descriptor['version'],
            'runtimeSha256': descriptor['codeSha256'], 'configSchemaVersion': descriptor['configSchemaVersion'],
            'capabilities': sorted(descriptor['capabilities'])}


def harness(root):
    root = Path(root)
    paths = [*sorted((root / 'tests/runtime341').glob('*.py')),
             *sorted((root / 'tests/runtime341').glob('*.js')),
             *sorted((root / 'tests/runtime341').glob('*.mjs')),
             *sorted((root / 'tests/runtime3413').glob('*.py')),
             *sorted((root / 'scripts').glob('*runtime3413*.mjs')),
             *sorted((root / 'scripts').glob('*runtime3413*.py'))]
    head = git(root, 'rev-parse', 'HEAD').decode().strip()
    records = {}
    for path in paths:
        name = path.relative_to(root).as_posix()
        digest = sha(path.read_bytes())
        check(sha(git(root, 'show', head + ':' + name)) == digest, 'Uncommitted executed harness: ' + name)
        records[name] = digest
    return {'sourceHead': head, 'sourceRoot': str(root.resolve()), 'files': records}


def required_artifacts():
    result = {prefix + '-' + mode: (mode, scenario != 'lazy-lifecycle', scenario)
            for mode in MODES for prefix, scenario in
            (('lazy', 'lazy-lifecycle'), ('sticky', 'sticky-global-off'), ('tab', 'tabs'))}
    result.update({'configured-' + publisher + '-off': ('off', True, 'configured-500') for publisher in CONFIGURED_CONTROLS})
    return result


def admit(root, inputs):
    root = Path(root)
    text = (root / '.generated/runtime-3413-manifest.mjs').read_text()
    descriptor, components = exported(text, 'descriptor'), exported(text, 'sourceComponents')
    check(descriptor == inputs['runtime'] and descriptor['id'] == 'ad-runtime-3.41.3'
          and descriptor['version'] == '3.41.3', 'Input/registered runtime differs')
    check(inputs.get('sourceComponents') == components and components, 'Missing or stale component proof')
    source = (root / 'scripts/prepare-runtime3413.mjs').read_text()
    match = re.search(r'export const sourceFiles\s*=\s*(\[.*?\]);', source, re.S)
    check(match is not None, 'Declared source closure missing')
    declared = json.loads(match.group(1))
    check(len({row['path'] for row in components}) == len(components)
          and {row['path'] for row in components} == set(declared) | {'reference391.mjs'}, 'Runtime component closure differs')
    current = git(root, 'rev-parse', 'HEAD').decode().strip()
    origin = inputs.get('sourceHead', '')
    check(re.fullmatch('[a-f0-9]{40}', origin), 'Exact artifact origin HEAD required')
    for row in components:
        name = row['path']
        check(not PurePosixPath(name).is_absolute() and '..' not in PurePosixPath(name).parts, 'Unsafe source path')
        if name == 'reference391.mjs':
            check(sha((root / '.generated/reference391.mjs').read_bytes()) == row['sha256'], 'Virtual reference differs')
        else:
            check(sha((root / name).read_bytes()) == row['sha256'] == sha(git(root, 'show', origin + ':' + name))
                  == sha(git(root, 'show', current + ':' + name)), 'Current/origin runtime component differs: ' + name)
    check(sha(json.dumps(components, separators=(',', ':')).encode()) == descriptor['codeSha256'], 'Component digest differs')
    registry = (root / 'worker/runtime/runtime-releases.json').read_bytes()
    check(registry == git(root, 'show', current + ':worker/runtime/runtime-releases.json'), 'Uncommitted runtime registry')
    releases = [row for row in json.loads(registry) if row['id'] == descriptor['id']]
    check(len(releases) == 1 and all(releases[0].get(k) == v for k, v in descriptor.items()), 'Checked-in release differs')
    check(inputs.get('kind') == 'runtime3413-fresh-local-originals', 'Unknown input scope')
    required = required_artifacts()
    check(len(inputs['artifacts']) == len(required) and {a['key'] for a in inputs['artifacts']} == set(required),
          'Mandatory original fixture inventory differs')
    for artifact in inputs['artifacts']:
        check((artifact['mode'], artifact['explicit'], artifact['scenario']) == required[artifact['key']], 'Original fixture role differs')
        admit_artifact(artifact, descriptor)
    return {'artifactSourceHead': origin, 'runtimeSha256': descriptor['codeSha256'], 'components': components,
            'executedHarness': harness(root),
            'artifacts': [{key: row[key] for key in ('key', 'mode', 'scenario', 'zipSha256')} for row in inputs['artifacts']]}


def admit_artifact(artifact, descriptor):
    folder = Path(artifact['folder'])
    raw = (folder / 'original.zip').read_bytes()
    check(sha(raw) == artifact['zipSha256'], 'Original ZIP hash differs')
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        names = archive.namelist()
        check(archive.testzip() is None and len(names) == len(set(names)) and
              all(not PurePosixPath(name).is_absolute() and '..' not in PurePosixPath(name).parts for name in names), 'Invalid ZIP members')
        files = {name: archive.read(name) for name in names}
    check(set(files) == set(artifact['files']), 'ZIP/member index differs')
    source = artifact.get('sdkSource')
    private = source and source.get('kind') == 'authorized-original-zip'
    for name, metadata in artifact['files'].items():
        check(sha(files[name]) == metadata['sha256'] and len(files[name]) == metadata['byteSize'], 'Original ZIP/member bytes differ: ' + name)
        if private and name == 'prebid.js':
            check(not (folder / name).exists(), 'Private SDK must remain inside original archive')
        else:
            check((folder / name).read_bytes() == files[name], 'Extracted original differs: ' + name)
    manifest, config = json.loads(files['manifest.json']), json.loads(files['config.json'])
    check(manifest['runtime'] == config['runtime'] == pin(descriptor), 'Foreign manifest/config runtime')
    enabled = artifact['mode'] == 'on'
    projection = 'native' if enabled else 'extended-gam' if artifact['mode'] == 'off-extended' else 'gam-only'
    check(manifest['mode']['effectivePrebid'] is enabled and manifest['mode']['requestedPrebid'] is enabled
          and config['options']['enablePrebid'] is enabled and manifest['mode']['projection'] == artifact['projection'] == projection,
          'Original mode/projection differs')
    if artifact['scenario'] == 'lazy-lifecycle':
        check(config['lazyRules'] == {}, 'Explicit lazy original cannot cover Automatic lifecycle')
        peer = 'publisher-peer' if projection == 'gam-only' else 'Peer'
        check(any(u['id'] == peer and u['type'] == 'BTF' for u in config['core']['explicitUnits']), 'Automatic peer is not BTF')
    if artifact['scenario'] == 'configured-500':
        rule_source = artifact.get('ruleControl', {})
        publisher = rule_source.get('publisher')
        check(publisher in CONFIGURED_CONTROLS and artifact['key'] == 'configured-' + publisher + '-off', 'Unknown configured rule control')
        expected = {'publisher': publisher, 'scope': 'synthetic-inventory-archived-effective-rule-control', **CONFIGURED_CONTROLS[publisher]}
        check(rule_source == expected and config['lazyRules'] == expected['lazyRules'], 'Configured archived rule/provenance differs')
        check(artifact['mode'] == 'off' and artifact['explicit'] is True and projection == 'gam-only'
              and any(u['id'] == 'publisher-peer' and u['type'] == 'BTF' for u in config['core']['explicitUnits']), 'Configured control must retain ordinary OFF BTF')
    snapshot = json.loads((folder / 'snapshot.json').read_text())
    check(sha(json.dumps(snapshot, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()) == manifest['configHash'],
          'Original requested snapshot differs')
    check(set(manifest['files']) == set(files) - {'manifest.json'}, 'Manifest file inventory differs')
    for name, metadata in manifest['files'].items():
        check(sha(files[name]) == metadata['sha256'] and len(files[name]) == metadata['byteSize'], 'Manifest member differs')
    if enabled:
        check(source and source.get('version') in SDK_PINS and source['sha256'] == SDK_PINS[source['version']], 'Fixture SDK profile differs')
        sdk = files['prebid.js']
        check(sha(sdk) == source['sha256'] == manifest['nativeBootstrap']['sha256'] == manifest['prebidBuild']['sha256']
              and source['version'] == manifest['nativeBootstrap']['version'] == manifest['prebidBuild']['version'], 'Checked SDK differs')
        check('sha384-' + base64.b64encode(hashlib.sha384(sdk).digest()).decode() == manifest['nativeBootstrap']['integrity'], 'SDK SRI differs')
        check(bool(private) == (source['version'] == '11.11.0') and (not private or re.fullmatch('[a-f0-9]{64}', source.get('zipSha256', ''))),
              'SDK source provenance differs')
    else:
        check(source is None and 'prebid.js' not in files and manifest['nativeBootstrap'] is None, 'OFF contains native SDK')
    return files


def validate_result_scope(result, matrix):
    check(result.get('kind') == KINDS.get(matrix), 'Native result scope differs')
    engine = result.get('engine')
    check(engine in ENGINES, 'Foreign native result engine')
    check(isinstance(result.get('rows'), list) and all(isinstance(row, dict) and row.get('engine') == engine for row in result['rows']),
          'Raw native row engine differs')


def validate_binding(result, admission):
    check(result.get('sourceHead') == admission['artifactSourceHead'], 'Raw result source header differs')
    check(result.get('runtimeSha256') == admission['runtimeSha256'], 'Raw result runtime header differs')
    check(result.get('admission') == result.get('admissionAfter') == admission, 'Runtime/harness changed during execution')
