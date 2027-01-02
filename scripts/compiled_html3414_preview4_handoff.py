"""Attest 3.41.4 Preview4 compiled originals without claiming native execution."""
import hashlib
import base64
import subprocess
import json
from pathlib import Path

VERSION = '3.41.4-preview.4'
SOURCE_SHA256 = '2e797e772b4d5f0077119a91a0fa408a534dc956353baa81079ef11340a786ba'
EXPECTED_KEYS = frozenset(f'html3414-preview4-{mode}-{takeover}/{route}/{VERSION}'
    for mode in ('gam', 'prebid') for takeover in ('none', 'interval-0', 'interval-5')
    for route in ('saved-package', 'candidate-bundle'))


def digest(raw):
    return hashlib.sha256(raw).hexdigest()


def contained(path, directory):
    path, directory = Path(path).resolve(), Path(directory).resolve()
    assert path.is_relative_to(directory), 'Compiled fixture path escapes its output'
    return path


def bind_pending_3414_preview4(handoffs, registry, output, root, head):
    output, root = Path(output).resolve(), Path(root).resolve()
    rows = [row for row in handoffs if row['runtimeVersion'] == VERSION]
    if not rows:
        report_path = output / 'manifest.json'
        originals = json.loads(report_path.read_text()).get('entries', []) if report_path.exists() else []
        assert not any(row.get('version') == VERSION for row in originals) and not (output / 'runtime3414-preview4-native-fixtures.json').exists(), 'Missing all compiled 3.41.4 handoffs'
        return []
    releases = [row for row in registry if row['id'] == 'ad-runtime-' + VERSION and row['version'] == VERSION]
    assert len(releases) == 1, 'Missing or duplicated registered 3.41.4 source'
    release = releases[0]
    assert release['codeSha256'] == SOURCE_SHA256, 'Unknown compiled 3.41.4 source'
    fixture = json.loads((output / 'runtime3414-preview4-native-fixtures.json').read_text())
    source = fixture['source']
    assert fixture['schemaVersion'] == 1 and fixture['kind'] == 'runtime3414-preview4-native-fixtures', 'Foreign compiled fixture scope'
    assert source['runtimeId'] == release['id'] and source['version'] == VERSION and source['runtimeSha256'] == release['codeSha256'], 'Compiled fixture source differs'
    assert Path(source['sourceRoot']).resolve() == root and source['sourceHead'] == head, 'Compiled fixture root/HEAD differs'
    refs = {}
    for name in ('descriptor', 'release', 'components'):
        ref = source[name]
        path = contained(ref['path'], output)
        assert path == output / ('runtime3414-preview4-source/' + name + '.json'), 'Foreign compiled source reference'
        raw = path.read_bytes()
        assert digest(raw) == ref['sha256'], 'Compiled source reference bytes differ'
        refs[name] = json.loads(raw)
    descriptor, components = refs['descriptor'], refs['components']
    assert refs['release'] == release and all(descriptor[key] == release[key] for key in ('id', 'version', 'codeSha256', 'configSchemaVersion', 'channel', 'capabilities')), 'Compiled source descriptor/release differs'
    assert digest(json.dumps(components, separators=(',', ':'), ensure_ascii=False).encode()) == release['codeSha256'], 'Compiled source component digest differs'
    assert len(components) == 564 and len({row['path'] for row in components}) == 564, 'Compiled 3.41.4 Preview4 requires its exact 563 physical plus one virtual source closure'
    assert sum(row['path'] == 'reference391.mjs' for row in components) == 1, 'Compiled 3.41.4 virtual source differs'
    for component in components:
        name = component['path']
        assert isinstance(name, str) and not Path(name).is_absolute() and '..' not in Path(name).parts, 'Invalid compiled source component path'
        path = root / ('.generated/reference391.mjs' if name == 'reference391.mjs' else name)
        assert digest(contained(path, root).read_bytes()) == component['sha256'], 'Compiled runtime component bytes differ'

    report = json.loads((output / 'manifest.json').read_text())
    assert report['passed'] is True and report['outbound'] == 0 and not report['failures'], 'Compiled/direct generation failed'
    originals = [row for row in report['entries'] if row['version'] == VERSION]
    artifacts = fixture['artifacts']
    assert len(rows) == len(originals) == len(artifacts) == 12, 'Compiled 3.41.4 must retain all twelve fixed rows'
    assert {row['dir'] for row in rows} == {row['dir'] for row in originals} == {row['key'] for row in artifacts} == EXPECTED_KEYS, 'Missing, duplicate or foreign compiled 3.41.4 row'
    compiled, fixtures = {row['dir']: row for row in originals}, {row['key']: row for row in artifacts}
    pin = {'schemaVersion': 1, 'runtimeId': descriptor['id'], 'runtimeVersion': VERSION,
           'runtimeSha256': descriptor['codeSha256'], 'configSchemaVersion': descriptor['configSchemaVersion'],
           'capabilities': sorted(descriptor['capabilities'])}
    for row in rows:
        key = row['dir']
        original, artifact = compiled[key], fixtures[key]
        execution = row['dualHtmlExecution']
        demand = 'prebid' if key.startswith('html3414-preview4-prebid-') else 'gam'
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
        projection = 'native' if enabled else 'gam-only' if '-gam-none/' in key else 'extended-gam'
        assert mode['projection'] == projection and mode['inactiveFormats'] == [], 'Compiled 3.41.4 projection differs'
        assert ('prebid.js' in files) is enabled, 'Compiled original SDK file/mode differs'
        contracts = execution['programContract']
        assert set(contracts) == {'ads.js', 'ads.min.js'} and contracts['ads.js'] == contracts['ads.min.js'], 'Compiled 3.41.4 program contracts differ'
        contract = contracts['ads.js']
        assert contract['schemaVersion'] == 1 and contract['runtimeId'] == 'ad-runtime-3.41.4-preview.4' and contract['projection'] == projection and contract['inactive'] is False, 'Compiled 3.41.4 program scope differs'
        consent = contract['consentLifecycleFactory']
        assert set(consent) == {'name', 'astSha256'} and consent['name'] == 'createConsentLifecycle3414' and len(consent['astSha256']) == 64, 'Compiled 3.41.4 CMP lifecycle factory differs'
        automatic = contract['automaticGamFactory']
        assert (automatic is not None) is (projection == 'gam-only'), 'Compiled 3.41.4 Automatic GAM factory scope differs'
        if automatic is not None:
            assert set(automatic) == {'name', 'astSha256'} and automatic['name'] == 'createGamAutomaticLazy3413' and len(automatic['astSha256']) == 64, 'Compiled 3.41.4 Automatic GAM factory differs'
        assert contract['nativeChildPrefix'] == (None if projection == 'gam-only' else 'ad-slot-3412-'), 'Compiled 3.41.4 inherited native child identity differs'
        lease = contract['sdkLease']
        assert (lease is not None) is enabled, 'Compiled 3.41.4 SDK lease scope differs'
        if lease is not None:
            assert set(lease) == {'factory', 'factorySha256', 'registry', 'abContext'} and lease['factory'] == 'createSdkLease3412' and len(lease['factorySha256']) == 64 and lease['registry'] == '__AD_SDK_LEASE_3412' and lease['abContext'] == '__AD_AB_SDK_3414_PREVIEW4', 'Compiled 3.41.4 inherited SDK or current context differs'
        assert len(contract['gptConfigSha256']) == 64, 'Missing GPT Config API attestation'
        sticky = contract['stickyRefresh']
        assert set(sticky) == {'observe', 'sample', 'measure', 'retry', 'resume'} and all(len(value) == 64 for value in sticky.values()), 'Compiled 3.41.4 Preview4 Sticky refresh contract differs'
        assert manifest['nativeBootstrap'] == execution['nativeBootstrap'] == config.get('nativeBootstrap'), 'Compiled native bootstrap metadata differs'
        if enabled:
            bootstrap = manifest['nativeBootstrap']
            assert set(bootstrap) == {'schemaVersion', 'protocol', 'namespace', 'asset', 'version', 'sha256', 'byteSize', 'integrity', 'requiredModules'} and bootstrap['schemaVersion'] == 1 and bootstrap['protocol'] == 'ad-sdk-bootstrap-1' and bootstrap['namespace'] == 'pbjs', 'Compiled SDK bootstrap shape differs'
            assert bootstrap['integrity'] == 'sha384-' + base64.b64encode(hashlib.sha384(contents['prebid.js']).digest()).decode(), 'Compiled SDK SRI differs'
            assert bootstrap['version'] == '11.34.0' and {'consentManagementTcf', 'tcfControl'} <= set(bootstrap['requiredModules']), 'Compiled SDK version/requirements differ'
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
        inspected = subprocess.run(['node', str(root / 'scripts/html3414-preview4-parity-contract.mjs'), str(folder)], cwd=root, capture_output=True, text=True)
        assert inspected.returncode == 0, 'Compiled 3.41.4 program or package inspection failed: ' + inspected.stderr[:500]
        inspected = json.loads(inspected.stdout)
        assert inspected == contracts, 'Compiled 3.41.4 actual program contract differs'
    return [{'runtimeVersion': VERSION, 'runtimeSha256': release['codeSha256'], 'variants': 12,
             'compiledDirectParity': True, 'execution': 'not-executed-in-legacy-mock',
             'qualified': False, 'fullAcceptance': False,
             'reason': '3.41.4 Preview4 native SDK/GPT, lifecycle and current-platform persistence have separate source-bound receipts.'}]
