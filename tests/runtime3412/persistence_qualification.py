"""Independent, current-platform-bound 3.41.2 service/ZIP persistence gate."""
import copy
import hashlib
import io
import json
import subprocess
import zipfile
from pathlib import Path

ROW_PROJECTIONS = {
    'units': ('code', 'type', 'media_type', 'size_map_key', 'enabled', 'sort_order'),
    'bidders': ('bidder', 'params_json', 'account_json', 'enabled'),
    'overrides': ('bidder', 'scope_type', 'scope_key', 'params_json', 'enabled'),
    'maps': ('name', 'map_json'), 'rules': ('rule_key', 'rule_json'),
    'prebidBuilds': ('id', 'publisher_id', 'version', 'file_key', 'modules_json', 'status', 'uploaded_at')}
OPERATIONS = ('setup-on', 'explicit-sdk-selection', 'reopen-on', 'off', 'reopen-off',
              'on-again', 'reopen-on-again', 'unrelated-integration-save', 'reopen-after-unrelated-save')


def check(condition, message):
    if not condition:
        raise AssertionError(message)


def sha(raw):
    return hashlib.sha256(raw).hexdigest()


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False)


def git(root, *args):
    return subprocess.check_output(['git', '-C', str(root), *args])


def qualify(path, *, root, expected_head, expected_runtime):
    """A caller must supply the current release HEAD and exact runtime hash.

    A receipt's own historical commit cannot authorize current platform code.
    No application factory is imported and no producer PASS is trusted alone.
    """
    root = Path(root).resolve()
    check(git(root, 'rev-parse', 'HEAD').decode().strip() == expected_head, 'Current HEAD differs')
    receipt = json.loads(Path(path).read_text())
    check(receipt.get('kind') == 'runtime3412-platform-persistence' and receipt.get('status') == 'PASS'
          and receipt.get('completed') is True, 'Incomplete 3.41.2 receipt')
    source = receipt['source']
    check(source['sourceHead'] == expected_head and source['runtimeSha256'] == expected_runtime
          and source['runtimeId'] == 'ad-runtime-3.41.2' and source['version'] == '3.41.2', 'Stale platform/runtime source')
    harness = receipt['harness']
    check(harness['sourceHead'] == expected_head and Path(harness['sourceRoot']).resolve() == root,
          'Stale platform harness')
    paths = git(root, 'ls-files', 'worker', 'shared', 'scripts', 'tests/support', 'tests/runtime3412').decode().splitlines()
    check(set(harness['files']) == set(paths), 'Platform source closure differs')
    for name, digest in harness['files'].items():
        check(sha((root / name).read_bytes()) == digest == sha(git(root, 'show', expected_head + ':' + name)),
              'Uncommitted or stale platform file: ' + name)
    refs = {}

    def raw(ref):
        data = Path(ref['path']).read_bytes()
        check(sha(data) == ref['sha256'], 'Raw evidence hash differs: ' + ref['path'])
        refs[ref['path']] = ref['sha256']
        return data

    def document(ref):
        return json.loads(raw(ref))

    def visit(value):
        if isinstance(value, dict):
            if set(value) == {'path', 'sha256'}:
                raw(value)
            else:
                for child in value.values():
                    visit(child)
        elif isinstance(value, list):
            for child in value:
                visit(child)
    visit(receipt)
    descriptor = document(source['descriptor'])
    check(descriptor['codeSha256'] == expected_runtime and descriptor['version'] == '3.41.2', 'Descriptor differs')

    def state(ref):
        snapshot, config, rows = document(ref['snapshot']), document(ref['config']), document(ref['rows'])
        check(snapshot == rows['snapshot'] and config == rows['config'] == json.loads(snapshot['config']['config_json']),
              'Snapshot/config/D1 evidence disagrees')
        check(rows['configRow']['config_json'] == snapshot['config']['config_json'], 'Raw D1 config disagrees')
        check(snapshot['site'] == {key: rows['publisher'][key] for key in ('id', 'name', 'domain', 'gam_path')}, 'Publisher D1 projection differs')
        for name, fields in ROW_PROJECTIONS.items():
            records = rows['builds' if name == 'prebidBuilds' else name]
            check(snapshot[name] == [{key: row[key] for key in fields} for row in records], 'D1 projection differs: ' + name)
            check(all(row['publisher_id'] == snapshot['site']['id'] for row in records), 'Foreign D1 row')
        return snapshot, config, rows

    check([c['name'] for c in receipt['cases']] == ['absent-user-sync', 'false-user-sync'], 'Required persistence cases missing')
    check(len(receipt['artifacts']) == 8, 'Eight original packages required')
    by_key = {a['key']: a for a in receipt['artifacts']}
    packages = 0
    for case in receipt['cases']:
        check(case['channelsBefore'] == case['channelsAfter'], 'Active channels changed')
        initial, _, _ = state(case['initial'])
        check([s['operation'] for s in case['operations']] == list(OPERATIONS), 'Operation order differs')
        previous = initial
        sdk = case['sdk']
        check(sha(Path(sdk['path']).read_bytes()) == sdk['sha256'], 'SDK bytes differ')
        sdk_pin = {key: sdk[key] for key in ('id', 'version', 'sha256', 'modules')}
        sdk_pin['byteSize'] = len(Path(sdk['path']).read_bytes())
        reopened = {}
        for step in case['operations']:
            before, config, before_rows = state(step['before'])
            after, after_config, after_rows = state(step['after'])
            check(before == previous, 'Operation chain discontinuity')
            check(case['channelsBefore'] == before_rows['channels'] == after_rows['channels'], 'D1 active channels changed')
            expected = copy.deepcopy(config)
            operation = step['operation']
            selection = expected.get('builtinRuntimeSelection')
            request = document(step['request'])
            endpoint = '/api/publishers/audit-site/'
            revision = sha(canonical(before).encode())
            if operation == 'setup-on':
                check(step['method'] == 'POST' and step['path'] == endpoint + 'builtin-site-settings' and request == {'action': 'setup', 'revision': revision, 'runtime': step_runtime(descriptor), 'allowPreview': True, 'enablePrebid': True}, 'Setup request differs')
                expected['enablePrebid'] = True
                expected['builtinRuntimeSelection'] = {'schemaVersion': 2, 'runtime': step_runtime(descriptor),
                    'prebid': None, 'requestedPrebidBuildId': None}
            elif operation == 'explicit-sdk-selection':
                check(step['method'] == 'POST' and step['path'] == endpoint + 'prebid-builds/' + sdk['id'] + '/activate' and request == {}, 'SDK selection request differs')
                selection['prebid'] = sdk_pin
                selection['requestedPrebidBuildId'] = sdk['id']
                # This is the sole newly admitted metadata write. Do not delete
                # arbitrary memo fields from invariants to make the gate pass.
                expected['builtinRuntimePrebidIntent'] = {'schemaVersion': 1, 'requestedPrebidBuildId': sdk['id']}
            elif operation in ('off', 'on-again'):
                check(step['method'] == 'PUT' and step['path'] == endpoint + 'prebid-mode' and request == {'enabled': operation == 'on-again'}, 'Mode request differs')
                expected['enablePrebid'] = operation == 'on-again'
                selection['prebid'] = sdk_pin if operation == 'on-again' else None
            elif operation == 'unrelated-integration-save':
                expected['runtimeControls']['publisherCompatibility']['fallbackToTags'] = False
                check(step['method'] == 'PUT' and step['path'] == endpoint + 'publisher-compatibility' and request.get('settings') == expected['runtimeControls']['publisherCompatibility'], 'Unrelated integration request differs')
            else:
                check(step['method'] == 'GET' and step['path'] == endpoint + 'builtin-site-settings' and request == {}, 'Reopen request differs')
                check(before_rows == after_rows, 'Read-only reopen changed D1 rows')
            check(after_config == expected, 'Unrequested saved config change: ' + operation)
            stripped_before, stripped_after = copy.deepcopy(before), copy.deepcopy(after)
            stripped_before.pop('config'); stripped_after.pop('config')
            check(stripped_before == stripped_after, 'Saved inventory/SDK row changed: ' + operation)
            check(('userSync' in after_config) == (case['name'] == 'false-user-sync')
                  and after_config.get('userSync', False) is False, 'User ID preference changed')
            response = document(step['response'])
            check(step['status'] == 200, 'Service operation failed')
            previous = after
            reopened[operation] = after
        check(len(case['packages']) == 4, 'Four packages per case required')
        for state_name, package in zip(('reopen-on', 'reopen-off', 'reopen-on-again', 'reopen-after-unrelated-save'), case['packages']):
            with zipfile.ZipFile(io.BytesIO(raw(package['zip']))) as archive:
                check(archive.testzip() is None and len(set(archive.namelist())) == len(archive.namelist()), 'Invalid original ZIP')
                files = {name: archive.read(name) for name in archive.namelist()}
            manifest = json.loads(files['manifest.json'])
            check(manifest['runtime']['runtimeSha256'] == expected_runtime and manifest['runtime']['runtimeVersion'] == '3.41.2', 'Original ZIP source differs')
            check(set(files) == set(package['members']), 'Original ZIP inventory differs')
            for name, metadata in manifest['files'].items():
                check(name in files and sha(files[name]) == metadata['sha256'] and len(files[name]) == metadata['byteSize'], 'ZIP member differs: ' + name)
            check(manifest['mode']['effectivePrebid'] is package['enabled'], 'ZIP mode differs')
            if package['enabled']:
                check(sha(files['prebid.js']) == sdk['sha256'], 'Original ZIP uses another SDK')
            else:
                check('prebid.js' not in files and 'deals-plan.json' not in files, 'OFF loads native demand')
            generation = document(package['generation'])
            release = generation['response']['release']
            check(generation['downloadStatus'] == 200 and release['status'] == 'draft' and release['publishedAt'] is None, 'Generation activated a release')
            artifact = by_key[package['artifactKey']]
            original_snapshot = document(artifact['originalSnapshot'])
            projected = copy.deepcopy(reopened[state_name]); projected.pop('prebidBuilds')
            check(original_snapshot == projected, 'Original package snapshot differs from reopened saved state')
            check(manifest['snapshotHash'] == sha(canonical(original_snapshot).encode()), 'Original snapshot manifest hash differs')
            for name, body in files.items():
                check((Path(artifact['filesDir']) / name).read_bytes() == body, 'Extracted ZIP member changed')
            packages += 1
        check(case['historicalPackage']['unchanged'] is True, 'Historical ZIP changed')
        check(raw(case['historicalPackage']['originalZip']) == raw(case['historicalPackage']['rereadZip']), 'Historical ZIP reread differs')
    return {'status': 'PASS', 'kind': 'runtime3412-current-platform-persistence', 'sourceHead': expected_head,
            'runtimeSha256': expected_runtime, 'cases': 2, 'originalPackages': packages,
            'rawFiles': len(refs), 'nativeAcceptance': False}


def step_runtime(descriptor):
    return {'schemaVersion': 1, 'runtimeId': descriptor['id'], 'runtimeVersion': descriptor['version'],
            'runtimeSha256': descriptor['codeSha256'], 'configSchemaVersion': descriptor['configSchemaVersion'],
            'capabilities': sorted(descriptor['capabilities'])}
