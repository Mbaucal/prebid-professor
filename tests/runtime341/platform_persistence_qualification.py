"""Independent registered-service/config persistence evidence checks.

No application module is imported or executed. Raw state, D1 row projections,
requests, responses, original ZIPs and committed source witnesses are checked.
This is a bounded local persistence gate, never native/hosted/UI acceptance.
"""
import copy
import io
import json
import zipfile
from pathlib import Path, PurePosixPath

from artifact_attestation import (BASE_FILES, COMMIT, attest_artifact, attest_source,
    check, exact, git, parsed, proof_json, read_file, record, resolve_path, same,
    schema_one, sha256, snapshot_serialization, valid_hash)

OPERATIONS = ('setup-on', 'explicit-sdk-selection', 'reopen-on', 'off',
    'reopen-off', 'on-again', 'reopen-on-again', 'unrelated-integration-save',
    'reopen-after-unrelated-save')
CASE_NAMES = ('absent-user-sync', 'false-user-sync')
PACKAGE_STATES = ('reopen-on', 'reopen-off', 'reopen-on-again', 'reopen-after-unrelated-save')
HARNESS_PATHS = frozenset(('scripts/verify-html341-platform-persistence.mjs',
    'tests/support/admin-audit-store.mjs', 'worker/site-runtime/service.mjs',
    'worker/site-runtime/releases.mjs', 'worker/prebid-builds.ts',
    'worker/prebid-mode.ts', 'worker/publisher-compatibility.ts',
    'worker/test-workspace/runtime-catalog.mjs'))
ROW_PROJECTIONS = {
    'units': ('code', 'type', 'media_type', 'size_map_key', 'enabled', 'sort_order'),
    'bidders': ('bidder', 'params_json', 'account_json', 'enabled'),
    'overrides': ('bidder', 'scope_type', 'scope_key', 'params_json', 'enabled'),
    'maps': ('name', 'map_json'), 'rules': ('rule_key', 'rule_json'),
    'prebidBuilds': ('id', 'publisher_id', 'version', 'file_key', 'modules_json', 'status', 'uploaded_at')}
HISTORICAL_HASH = '8f09bd178f71217f9ed09b7a73350a6db03acea6355a719b17c7eff0f875a9d8'


def _serialize(value):
    return snapshot_serialization(json.dumps(value, ensure_ascii=True, allow_nan=False).encode())


def _digest(value):
    return sha256(_serialize(value))


def _config(snapshot):
    return record(parsed(snapshot['config']['config_json'].encode(), 'Stored config JSON'), 'Stored config')


def _invariant(snapshot):
    # This is an independent value projection; the application helper is never
    # imported. Exactly the intended mode, checked-pin and unrelated field vary.
    value = copy.deepcopy(snapshot)
    config = _config(value)
    config.pop('enablePrebid', None)
    config['builtinRuntimeSelection']['prebid'] = None
    config['runtimeControls']['publisherCompatibility'].pop('fallbackToTags', None)
    value['config']['config_json'] = _serialize(config).decode()
    return value


def _state(refs, base, user_sync, channels):
    exact(refs, ('snapshot', 'config', 'rows'), 'Persistence state references')
    snapshot, _ = proof_json(refs['snapshot'], base, 'Raw saved snapshot')
    config, _ = proof_json(refs['config'], base, 'Raw saved config')
    rows, _ = proof_json(refs['rows'], base, 'Raw D1 rows')
    exact(snapshot, ('site', 'config', 'units', 'bidders', 'overrides', 'maps', 'rules', 'prebidBuilds'), 'Saved snapshot')
    exact(rows, ('snapshot', 'config', 'publisher', 'configRow', 'bidders', 'overrides', 'units', 'maps', 'rules', 'builds', 'channels'), 'Saved D1 rows')
    check(same(snapshot, rows['snapshot']) and same(config, rows['config']) and same(config, _config(snapshot)), 'Raw config/snapshot/D1 evidence disagrees')
    check(rows['configRow']['config_json'] == snapshot['config']['config_json'], 'Config row differs from saved snapshot bytes')
    check(same(snapshot['site'], {key:rows['publisher'][key] for key in ('id', 'name', 'domain', 'gam_path')}), 'Publisher row differs from snapshot')
    site = snapshot['site']['id']
    check(site == 'audit-site' and rows['configRow']['publisher_id'] == site, 'Persistence fixture ownership differs')
    for name, fields in ROW_PROJECTIONS.items():
        source_rows = rows['builds' if name == 'prebidBuilds' else name]
        check(all(row['publisher_id'] == site for row in source_rows), 'Foreign D1 row in ' + name)
        projection = [{key:row[key] for key in fields} for row in source_rows]
        check(same(snapshot[name], projection), 'D1 row projection differs: ' + name)
    check(same(rows['channels'], channels), 'Active release channels changed')
    if user_sync == 'absent':
        check('userSync' not in config, 'Absent userSync was initialized')
    else:
        check('userSync' in config and config['userSync'] is False, 'Explicit false userSync was changed')
    return {'snapshot':snapshot, 'config':config, 'rows':rows, 'invariant':_digest(_invariant(snapshot))}


def _stable_rows(before, after):
    for key in ('publisher', 'bidders', 'overrides', 'units', 'maps', 'rules', 'builds', 'channels'):
        check(same(before['rows'][key], after['rows'][key]), 'Stored publisher/inventory/SSP rows changed: ' + key)
    a, b = copy.deepcopy(before['rows']['configRow']), copy.deepcopy(after['rows']['configRow'])
    for value in (a, b):
        value.pop('config_json'); value.pop('updated_at')
    check(same(a, b), 'Unrelated config-row metadata changed')


def _zip_members(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        check(archive.testzip() is None, 'Original ZIP CRC differs')
        names = archive.namelist()
        check(len(names) == len(set(names)) and names, 'Original ZIP has duplicate/empty inventory')
        check(all(not PurePosixPath(name).is_absolute() and '..' not in PurePosixPath(name).parts and
                  not name.endswith('/') and '\\' not in name for name in names), 'Unsafe original ZIP path')
        return {name:archive.read(name) for name in names}


def _all_refs(value, base, result):
    if isinstance(value, dict):
        if set(value) == {'path', 'sha256'}:
            path = resolve_path(value['path'], base)
            raw = read_file(path, expected=value['sha256'])
            key = str(path)
            check(key not in result or result[key] == sha256(raw), 'Conflicting raw evidence references')
            result[key] = sha256(raw)
            return 1
        else:
            return sum(_all_refs(child, base, result) for child in value.values())
    elif isinstance(value, list):
        return sum(_all_refs(child, base, result) for child in value)
    return 0


def qualify_runtime341_persistence(receipt_path, expected_runtime_sha256, expected_source_head=None):
    """Return a bounded independent PASS or raise AttestationError.

    A retained historical ZIP has one raw acquisition. Its final reread equality
    is a committed-harness assertion, explicitly reported as that evidence kind.
    """
    path = Path(receipt_path).resolve(); raw = read_file(path)
    receipt = record(parsed(raw, 'Persistence receipt'), 'Persistence receipt'); base = path.parent
    check(schema_one(receipt.get('schemaVersion')) and receipt.get('kind') == 'runtime341-platform-persistence' and
          receipt.get('status') == 'PASS' and receipt.get('completed') is True and
          receipt.get('scope') == 'registered-service-config-persistence', 'Incomplete or wrong-scope persistence receipt')
    check(valid_hash(expected_runtime_sha256), 'Choose an exact runtime SHA256')
    source = attest_source(receipt.get('source'), base)
    check(source['runtimeSha256'] == expected_runtime_sha256, 'Persistence source differs from expected runtime')
    check(expected_source_head is None or source['sourceHead'] == expected_source_head, 'Persistence source HEAD differs')
    harness = record(receipt.get('harness'), 'Persistence harness')
    exact(harness, ('sourceRoot', 'sourceHead', 'files'), 'Persistence harness')
    root = resolve_path(harness['sourceRoot'], base); head = harness['sourceHead']
    check(str(root) == source['sourceRoot'] and head == source['sourceHead'] and COMMIT.fullmatch(head), 'Persistence source/harness witness differs')
    check(set(harness['files']) == HARNESS_PATHS, 'Persistence harness closure differs')
    for name, digest in harness['files'].items():
        check(valid_hash(digest) and sha256(read_file(root/name)) == digest and sha256(git(root, 'show', head+':'+name)) == digest,
              'Persistence harness is not the committed/current witness: ' + name)
    harness_text = read_file(root/'scripts/verify-html341-platform-persistence.mjs').decode()
    post_assertion = 'assert.equal(sha(new Uint8Array(await(await packageDownload(f.env,site,oldId)).arrayBuffer())),oldRef.sha256);'
    check(post_assertion in harness_text and 'assert.deepEqual(active(f),channels);' in harness_text,
          'Committed harness lacks historical final-download/channel assertions')
    references = {}; reference_occurrences = _all_refs(receipt, base, references)
    cases = receipt.get('cases'); artifacts = receipt.get('artifacts')
    check(isinstance(cases, list) and [case.get('name') for case in cases] == list(CASE_NAMES), 'Required userSync cases differ')
    check(isinstance(artifacts, list) and len(artifacts) == 8 and len({a.get('key') for a in artifacts}) == 8, 'Eight unique original packages are required')
    by_key = {artifact['key']:artifact for artifact in artifacts}; consumed = []; outputs = []
    for case in cases:
        name = case['name']; requested = 'absent' if name == 'absent-user-sync' else False
        check(same(case.get('requestedUserSync'), requested) and case.get('status') == 'PASS', 'UserSync case request/status differs')
        channels = case.get('channelsBefore')
        check(isinstance(channels, list) and same(channels, case.get('channelsAfter')), 'Active channels changed in receipt')
        initial = _state(case['initial'], base, requested, channels)
        initial_config = initial['config']; old_selection = initial_config['builtinRuntimeSelection']
        check(initial_config['enablePrebid'] is False and old_selection['schemaVersion'] == 1 and old_selection['prebid'] is None and
              old_selection['runtime']['runtimeVersion'] == '3.40.1' and old_selection['runtime']['runtimeSha256'] == HISTORICAL_HASH, 'Historical starting selection differs')
        check({row['code'] for row in initial['snapshot']['units']} == {'P1', 'P2', 'Sticky'} and
              initial['snapshot']['bidders'] and initial['snapshot']['overrides'] and initial['snapshot']['rules'] and initial['snapshot']['maps'], 'Fixture omits nontrivial saved inventory/SSP policies')
        check(initial_config['savedPublisherTargeting']['articleTags'] and initial_config['savedPublisherTargeting']['tags'] and
              initial_config['savedPublisherTargeting']['adsKeywords'] and initial_config['runtimeControls']['layoutPolicies'] and
              initial_config['runtimeControls']['sticky']['bottomAdUnitId'] == 'Sticky', 'Fixture omits saved targeting/layout/Sticky policies')
        sdk = case['sdk']; sdk_evidence, _ = proof_json(sdk['evidence'], base, 'Owned SDK reference')
        check(same(sdk_evidence, {key:value for key,value in sdk.items() if key != 'evidence'}), 'SDK side evidence differs')
        sdk_bytes = read_file(resolve_path(sdk['path'], base))
        check(sha256(sdk_bytes) == sdk['sha256'], 'Owned original SDK bytes differ')
        expected_sdk_pin = {key:sdk[key] for key in ('id', 'version', 'sha256', 'modules')}
        expected_sdk_pin['byteSize'] = len(sdk_bytes)
        builds = initial['snapshot']['prebidBuilds']
        check(len(builds) == 1 and builds[0]['id'] == sdk['id'] and builds[0]['version'] == sdk['version'] and
              builds[0]['status'] == 'current' and builds[0]['file_key'] == 'publishers/audit-site/prebid-builds/'+sdk['id']+'/prebid.js' and
              same(parsed(builds[0]['modules_json'].encode(), 'Saved build modules'), sdk['modules']), 'Retained owned current SDK row differs')
        steps = case.get('operations')
        check(isinstance(steps, list) and [step.get('operation') for step in steps] == list(OPERATIONS), 'Required nine API operations differ')
        previous = initial; states = {}; baseline = None
        for index, step in enumerate(steps):
            operation = step['operation']; check(type(step.get('status')) is int and step['status'] == 200, 'API status differs')
            before = _state(step['before'], base, requested, channels); after = _state(step['after'], base, requested, channels)
            check(same(previous['snapshot'], before['snapshot']) and same(previous['rows'], before['rows']), 'Saved operation sequence is discontinuous')
            check(step['invariantBefore'] == before['invariant'] and step['invariantAfter'] == after['invariant'], 'Reported invariant differs from independent digest')
            _stable_rows(before, after)
            request, _ = proof_json(step['request'], base, 'API request'); response, _ = proof_json(step['response'], base, 'API response')
            expected = copy.deepcopy(before['config']); selection = expected['builtinRuntimeSelection']
            endpoint = '/api/publishers/audit-site/'
            if operation == 'setup-on':
                check(step['method'] == 'POST' and step['path'] == endpoint+'builtin-site-settings', 'Generator setup route differs')
                check(same(request, {'action':'setup', 'revision':_digest(before['snapshot']), 'runtime':source['pin'], 'allowPreview':True, 'enablePrebid':True}), 'Generator setup request differs')
                expected['enablePrebid'] = True; expected['builtinRuntimeSelection'] = {'schemaVersion':2, 'runtime':source['pin'], 'prebid':None, 'requestedPrebidBuildId':None}
                check(response.get('changed') is True and response.get('persisted') is True and response.get('publishable') is False, 'Setup response differs')
            elif operation == 'explicit-sdk-selection':
                check(step['method'] == 'POST' and step['path'] == endpoint+'prebid-builds/'+sdk['id']+'/activate' and request == {}, 'Explicit SDK selection request differs')
                selected = after['config']['builtinRuntimeSelection']['prebid']
                check(same(selected, expected_sdk_pin), 'Explicit SDK selection is not byte-bound')
                selection['requestedPrebidBuildId'] = sdk['id']; selection['prebid'] = selected
                check(response.get('ok') is True and response.get('readinessIssue') is None and response['build']['id'] == sdk['id'] and response['build']['contentHash'] == sdk['sha256'], 'Selected SDK response differs')
            elif operation in ('off', 'on-again'):
                enabled = operation == 'on-again'
                check(step['method'] == 'PUT' and step['path'] == endpoint+'prebid-mode' and same(request, {'enabled':enabled}), 'Mode API request differs')
                expected['enablePrebid'] = enabled
                selection['prebid'] = states['reopen-on']['config']['builtinRuntimeSelection']['prebid'] if enabled else None
                check(response.get('ok') is True and response['prebidMode']['enabled'] is enabled and same(response['prebidMode']['bidCache'], expected['prebidBidCache']), 'Mode response loses retained cache intent')
            elif operation == 'unrelated-integration-save':
                check(step['method'] == 'PUT' and step['path'] == endpoint+'publisher-compatibility' and valid_hash(request.get('expectedRevision')), 'Unrelated settings request differs')
                integration = copy.deepcopy(expected['runtimeControls']['publisherCompatibility']); integration['fallbackToTags'] = False
                check(same(request.get('settings'), integration), 'Unrelated request changes another saved integration field')
                expected['runtimeControls']['publisherCompatibility'] = integration
                check(response.get('ok') is True and same(response.get('settings'), integration), 'Unrelated settings response differs')
            else:
                check(step['method'] == 'GET' and step['path'] == endpoint+'builtin-site-settings' and request == {}, 'Reopen route/request differs')
                check(same(before['rows'], after['rows']), 'GET changed saved D1 rows')
                check(same(response.get('selected'), source['pin']) and response.get('enablePrebid') is expected['enablePrebid'] and
                      response.get('validationIssue') is None and response.get('publishable') is False and response.get('revision') == _digest(after['snapshot']), 'Reopened runtime/mode/revision differs')
                check(response['prebid']['status'] == ('current' if expected['enablePrebid'] else 'off'), 'Reopened SDK status differs')
                if expected['enablePrebid']: check(response['prebid']['id'] == sdk['id'] and response['prebid']['version'] == sdk['version'], 'Reopened requested SDK differs')
            check(same(expected, after['config']), 'An operation changed a saved field beyond its explicit request: '+operation)
            if index >= 2:
                baseline = after['invariant'] if baseline is None else baseline
                check(after['invariant'] == baseline, 'Saved common preferences changed across OFF/ON/unrelated-save')
            previous = after; states[operation] = after
        check(case['baselineInvariant'] == baseline == case['finalInvariant'], 'Final common-preference invariant differs')
        packages = case.get('packages')
        check(isinstance(packages, list) and len(packages) == 4, 'Four original MAIN packages are required per case')
        for package, state_name, enabled in zip(packages, PACKAGE_STATES, (True, False, True, True)):
            key = package['artifactKey']; check(key in by_key and key not in consumed, 'Package original lineage is missing/reused'); consumed.append(key)
            artifact = by_key[key]; attested = attest_artifact(artifact, base, source)
            check(same(artifact['acquisition'].get('zip'), package['zip']) and same(artifact['acquisition'].get('provenance'), package['generation']), 'Package/fixture acquisition references differ')
            check(artifact['sourceKind'] == 'builtin-runtime-release' and package['enabled'] is enabled and attested['mode']['effectivePrebid'] is enabled, 'MAIN package mode/source differs')
            projected = copy.deepcopy(states[state_name]['snapshot']); projected.pop('prebidBuilds')
            check(same(attested['snapshot'], projected), 'Original package snapshot differs from reopened saved configuration')
            generation, _ = proof_json(package['generation'], base, 'Actual package generation/download')
            check(generation['downloadStatus'] == 200 and generation['request']['revision'] == _digest(states[state_name]['snapshot']) and
                  generation['response']['release']['id'] == package['releaseId'] and generation['response']['release']['status'] == 'draft' and
                  generation['response']['release']['publishedAt'] is None and generation['response']['testOnly'] is False and
                  same(generation['zip'], package['zip']), 'Original package generation activated/rebound a version')
            zip_raw = read_file(resolve_path(package['zip']['path'], base), expected=package['zip']['sha256']); members = _zip_members(zip_raw)
            check(set(members) == set(package['members']) == set(attested['files']), 'Original MAIN ZIP inventory differs')
            for member, data in members.items(): check(sha256(data) == attested['files'][member]['sha256'], 'Original MAIN ZIP member differs: '+member)
            manifest, _ = proof_json(package['manifest'], base, 'Saved package manifest')
            check(same(manifest, parsed(members['manifest.json'], 'ZIP manifest')) and manifest['releaseId'] == package['releaseId'], 'Saved/raw ZIP manifest lineage differs')
            if enabled:
                check(manifest['prebidBuild']['id'] == sdk['id'] and manifest['nativeBootstrap']['sha256'] == sdk['sha256'], 'Original MAIN package uses another requested SDK')
        historical = case['historicalPackage']; check(historical.get('unchanged') is True, 'Historical package final reread assertion failed')
        old_raw = read_file(resolve_path(historical['originalZip']['path'], base), expected=historical['originalZip']['sha256']); old = _zip_members(old_raw)
        check(set(old) == BASE_FILES, 'Historical 3.40.1 original inventory differs')
        old_manifest = parsed(old['manifest.json'], 'Historical ZIP manifest')
        old_snapshot = copy.deepcopy(initial['snapshot']); old_snapshot.pop('prebidBuilds')
        check(old_manifest['releaseId'] == historical['releaseId'] and old_manifest['kind'] == 'builtin-runtime-release' and
              same(old_manifest['runtime'], old_selection['runtime']) and old_manifest['snapshotHash'] == _digest(old_snapshot) and
              old_manifest['configHash'] == sha256(old['config.json']), 'Historical ZIP runtime/identity/config differs')
        for member, evidence in old_manifest['files'].items():
            check(member in old and evidence['sha256'] == sha256(old[member]) and evidence['byteSize'] == len(old[member]), 'Historical original member differs')
        check(set(old_manifest['files']) == set(old)-{'manifest.json'}, 'Historical manifest inventory differs')
        outputs.append({'name':name, 'operations':len(steps), 'originalPackages':len(packages), 'commonPreferencesSha256':baseline,
            'userSyncPreserved':True, 'channelsUnchanged':True, 'historicalEvidence':{
                'kind':'committed-harness-post-download-assertion', 'rawAfterAcquisitionPresent':False,
                'retainedOriginalZipSha256':sha256(old_raw), 'retainedOriginalCrcVerified':True}})
    check(set(consumed) == set(by_key), 'Unused/extra original packages in persistence receipt')
    return {'schemaVersion':1, 'kind':'runtime341-platform-persistence-qualification', 'status':'PASS',
        'scope':'registered-service-config-persistence', 'runtime341Qualified':False, 'fullAcceptance':False,
        'source':{'runtimeId':source['pin']['runtimeId'], 'version':source['pin']['runtimeVersion'],
            'runtimeSha256':source['runtimeSha256'], 'sourceHead':source['sourceHead'], 'componentCount':source['componentCount']},
        'receipt':{'path':str(path), 'sha256':sha256(raw)}, 'rawReferenceCount':reference_occurrences, 'uniqueRawFiles':len(references),
        'harness':{'sourceHead':head, 'files':harness['files']}, 'cases':outputs,
        'limits':['Local registered-service execution uses isolated SQLite and memory R2, not hosted D1/R2/router authentication.',
            'No UI, native SDK/auction, publisher traffic, active-script change, revenue or whole-version release acceptance.',
            'Historical final-download equality is the exact committed harness assertion; there is one retained raw ZIP acquisition.']}
