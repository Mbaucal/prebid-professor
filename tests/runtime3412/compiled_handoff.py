"""Attest 3.41.2 compiled originals without claiming native execution."""
import hashlib
import json
from pathlib import Path

VERSION = '3.41.2'
EXPECTED_KEYS = frozenset(f'html3412-{mode}-{takeover}/{route}/{VERSION}'
    for mode in ('gam', 'prebid') for takeover in ('none', 'interval-0', 'interval-5')
    for route in ('saved-package', 'candidate-bundle'))


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def contained(path, directory):
    path, directory = Path(path).resolve(), Path(directory).resolve()
    assert path.is_relative_to(directory), 'Compiled fixture path escapes its output'
    return path


def bind_pending_3412(handoffs, registry, output, root, head):
    output, root = Path(output).resolve(), Path(root).resolve()
    rows = [row for row in handoffs if row['runtimeVersion'] == VERSION]
    if not rows:
        return []
    releases = [row for row in registry if row['id'] == 'ad-runtime-' + VERSION and row['version'] == VERSION]
    assert len(releases) == 1, 'Missing or duplicated registered 3.41.2 source'
    release = releases[0]
    fixture = json.loads((output / 'runtime3412-native-fixtures.json').read_text())
    source = fixture['source']
    assert fixture['schemaVersion'] == 1 and fixture['kind'] == 'runtime3412-native-fixtures', 'Foreign compiled fixture scope'
    assert source['runtimeId'] == release['id'] and source['version'] == VERSION and source['runtimeSha256'] == release['codeSha256'], 'Compiled fixture source differs'
    assert Path(source['sourceRoot']).resolve() == root and source['sourceHead'] == head, 'Compiled fixture root/HEAD differs'
    refs = {}
    for name in ('descriptor', 'release', 'components'):
        ref = source[name]
        path = contained(ref['path'], output)
        assert path == output / ('runtime3412-source/' + name + '.json'), 'Foreign compiled source reference'
        raw = path.read_bytes()
        assert digest(raw) == ref['sha256'], 'Compiled source reference bytes differ'
        refs[name] = json.loads(raw)
    descriptor, components = refs['descriptor'], refs['components']
    assert refs['release'] == release and all(descriptor[key] == release[key] for key in ('id', 'version', 'codeSha256', 'configSchemaVersion', 'channel', 'capabilities')), 'Compiled source descriptor/release differs'
    assert digest(json.dumps(components, separators=(',', ':'), ensure_ascii=False).encode()) == release['codeSha256'], 'Compiled source component digest differs'
    assert components and len({row['path'] for row in components}) == len(components), 'Empty or duplicate compiled source components'
    for component in components:
        name = component['path']
        assert isinstance(name, str) and not Path(name).is_absolute() and '..' not in Path(name).parts, 'Invalid compiled source component path'
        path = root / ('.generated/reference391.mjs' if name == 'reference391.mjs' else name)
        assert digest(contained(path, root).read_bytes()) == component['sha256'], 'Compiled runtime component bytes differ'

    report = json.loads((output / 'manifest.json').read_text())
    assert report['passed'] is True and report['outbound'] == 0 and not report['failures'], 'Compiled/direct generation failed'
    originals = [row for row in report['entries'] if row['version'] == VERSION]
    artifacts = fixture['artifacts']
    assert len(rows) == len(originals) == len(artifacts) == 12, 'Compiled 3.41.2 must retain all twelve fixed rows'
    assert {row['dir'] for row in rows} == {row['dir'] for row in originals} == {row['key'] for row in artifacts} == EXPECTED_KEYS, 'Missing, duplicate or foreign compiled 3.41.2 row'
    compiled, fixtures = {row['dir']: row for row in originals}, {row['key']: row for row in artifacts}
    pin = {'schemaVersion': 1, 'runtimeId': descriptor['id'], 'runtimeVersion': VERSION,
           'runtimeSha256': descriptor['codeSha256'], 'configSchemaVersion': descriptor['configSchemaVersion'],
           'capabilities': sorted(descriptor['capabilities'])}
    for row in rows:
        key = row['dir']
        original, artifact = compiled[key], fixtures[key]
        execution = row['dualHtmlExecution']
        demand = 'prebid' if key.startswith('html3412-prebid-') else 'gam'
        route = key.split('/')[1]
        kind = 'builtin-runtime-release' if route == 'saved-package' else 'builtin-runtime-candidate'
        assert row['runtimeSha256'] == release['codeSha256'] and row['identicalToDirect'] is True, 'Compiled handoff source/parity differs'
        assert row['execution'] == 'not-executed-in-legacy-mock' and row['passed'] is None and row['programs'] == ['ads.js', 'ads.min.js'] and not row.get('qualified') and not row.get('fullAcceptance'), 'Compiled handoff was relabeled as execution'
        assert original['identical'] is True and original['dualHtmlCase'] is True and original['dualHtmlExecution'] == execution, 'Compiled handoff execution metadata differs'
        assert original['demand'] == demand and original['path'] == route and artifact['sourceKind'] == execution['sourceKind'] == kind, 'Compiled mode/acquisition differs'
        assert execution['runtimeSha256'] == release['codeSha256'], 'Compiled execution source differs'
        folder = contained(output / key, output)
        assert Path(artifact['filesDir']).resolve() == folder, 'Compiled original folder differs'
        files = original['files']
        assert {'ads.js', 'ads.min.js', 'implementation.html', 'manifest.json', 'config.json'} <= set(files), 'Compiled original lacks required files'
        contents = {}
        for name, expected in files.items():
            assert isinstance(name, str) and Path(name).name == name and name not in ('.', '..'), 'Invalid compiled package filename'
            contents[name] = contained(folder / name, folder).read_bytes()
            assert digest(contents[name]) == expected, 'Compiled original package bytes differ'
        manifest, config = json.loads(contents['manifest.json']), json.loads(contents['config.json'])
        assert set(files) == set(manifest['files']) | {'manifest.json'}, 'Compiled package member inventory differs'
        for name, metadata in manifest['files'].items():
            assert metadata['sha256'] == files[name] and metadata['byteSize'] == len(contents[name]), 'Compiled package manifest bytes differ'
        assert manifest['runtime'] == config['runtime'] == pin and manifest['kind'] == kind, 'Compiled original runtime/kind differs'
        mode = manifest['mode']
        enabled = demand == 'prebid'
        assert mode == execution['mode'] and mode['schemaVersion'] == 1 and mode['requestedPrebid'] is enabled and mode['effectivePrebid'] is enabled and config['options']['enablePrebid'] is enabled, 'Compiled original demand/mode differs'
        assert ('prebid.js' in files) is enabled, 'Compiled original SDK file/mode differs'
        assert manifest['nativeBootstrap'] == execution['nativeBootstrap'] == config.get('nativeBootstrap'), 'Compiled native bootstrap metadata differs'
        if enabled:
            bootstrap = manifest['nativeBootstrap']
            assert bootstrap['asset'] == 'prebid.js' and bootstrap['sha256'] == files['prebid.js'] == artifact['sdkReference']['sha256'], 'Compiled SDK/bootstrap bytes differ'
            assert bootstrap['byteSize'] == len(contents['prebid.js']) and artifact['sdkReference']['profile'] == 'feature1134', 'Compiled SDK reference differs'
            assert contents['prebid.js'] == (root / 'vendor/prebid/ad-viewability-11.34.0-1/prebid.js').read_bytes(), 'Compiled SDK differs from its actual checked build'
        else:
            assert manifest['nativeBootstrap'] is None and artifact['sdkReference'] is None, 'Inactive compiled mode claims a native bootstrap'
        assert digest(contents['config.json']) == execution['effectiveConfigSha256'], 'Compiled effective config hash differs'
        snapshot = artifact['originalSnapshot']
        raw_snapshot = contained(snapshot['path'], output).read_bytes()
        digest_input = contained(snapshot['digestInputPath'], output).read_bytes()
        assert digest(raw_snapshot) == snapshot['sha256'] and digest(digest_input) == snapshot['digestInputSha256'] == snapshot['expectedConfigHash'] == execution['originalSnapshotSha256'], 'Compiled snapshot input binding differs'
        assert json.loads(raw_snapshot) == json.loads(digest_input), 'Compiled snapshot/digest input data differs'
        assert (manifest.get('snapshotHash') if route == 'saved-package' else manifest['configHash']) == execution['originalSnapshotSha256'], 'Compiled package snapshot differs'
    return [{'runtimeVersion': VERSION, 'runtimeSha256': release['codeSha256'], 'variants': 12,
             'compiledDirectParity': True, 'execution': 'not-executed-in-legacy-mock',
             'qualified': False, 'fullAcceptance': False,
             'reason': '3.41.2 native SDK/GPT, lifecycle and current-platform persistence have separate source-bound receipts.'}]
