"""Explicit MAIN private-original profiles, independent of the TEST protocol."""
import base64
import hashlib
import io
import json
import re
import stat
import subprocess
import uuid
import zipfile
from datetime import datetime, timezone
from pathlib import Path

# Each new candidate requires another reviewed literal source/SDK profile.
# Control ZIP pins are literal; candidate ZIP pins come from the immutable
# server-generated set and matching compiler receipts, never arbitrary uploads.
# A caller cannot supply a source, SDK or profile authority.
BASE_CASES = ('baseline', 'zero-recovery', 'replacement', 'duplicates', 'cmp-recovery', 'native-tab', 'sticky-close', 'novosti-template',
         'gpt-ready-late-cmp', 'gpt-ready-stub-handoff', 'gpt-ready-stub-blocked', 'foreign-sdk-late-cmp', 'novosti-branding-1899',
         'tcf-reject', 'outside-scope')
LATE_BRANDING_CASES = ('novosti-long-article-late-1899', 'novosti-long-article-late-480')
PROFILES = {'control3414': {
    'inputPolicy': 'literal-control',
    'cases': BASE_CASES,
    'expectedNativeRows': 60,
    'runtimeVersion': '3.41.4',
    'runtimeSha256': '443c5fe1c87ae1931cbf14d4af25b4e59d66d38558de6fe58e7782902be1f2a8',
    'componentCount': 528,
    'sourcePrepare': 'scripts/prepare-runtime3414.mjs',
    'sourceManifest': '.generated/runtime-3414-manifest.mjs',
    'sdkVersion': '11.11.0',
    'sdkSha256': 'c2718b3a8b89636d552ec734723335b2aea50c2e63197d46bcfc8c5d12008098',
    'inputs': {
        'on': {'sha256': '6435c67a7e2314eedcd37f28bf38d5cbf8f0d9949bf36b6fc0bd2c6245c38b2b', 'byteSize': 1525416},
        'off': {'sha256': '828f92a0766ea73bf10f2b04ab7f88fce5b8919975c7c845339b8b11318ab97e', 'byteSize': 644954},
        'onRoundtrip': {'sha256': 'e800b1097002a2443f16017a5045530a7155b26fae802d0d802bd18ed6656a7a', 'byteSize': 1525416},
    },
}, 'candidate3414Preview2': {
    'inputPolicy': 'compiled-generation-set',
    'cases': BASE_CASES + LATE_BRANDING_CASES,
    'expectedNativeRows': 68,
    'runtimeVersion': '3.41.4-preview.2',
    'runtimeSha256': '1d2825cd0900ce8c172bf983a88fb81de973bedcbe0a7b4289a007f7913d3874',
    'componentCount': 541,
    'sourcePrepare': 'scripts/prepare-runtime3414-preview2.mjs',
    'sourceManifest': '.generated/runtime-3414-preview2-manifest.mjs',
    'sdkVersion': '11.11.0',
    'sdkSha256': 'c2718b3a8b89636d552ec734723335b2aea50c2e63197d46bcfc8c5d12008098',
    # Intentionally disabled until the signed-in UI exposes a reviewed literal
    # isolated snapshot revision. No arbitrary current snapshot is admitted.
    'snapshotRevision': None,
}}
RUNTIME_PINS = {p['runtimeVersion']: p['runtimeSha256'] for p in PROFILES.values()}
COMPONENT_COUNTS = {p['runtimeVersion']: p['componentCount'] for p in PROFILES.values()}
ORIGIN = 'https://prebid-professor-test.mbaucal.workers.dev'
REF = 'refs/heads/codex/mba518-3414-integration'
REPOSITORY = 'Mbaucal/prebid-professor'
WORKFLOW = '.github/workflows/test-workspace.yml'
EVENT = 'workflow_dispatch'
MANIFEST_KEYS = frozenset(('schemaVersion', 'kind', 'requestId', 'origin', 'repository', 'ref', 'workflowPath', 'event',
                          'commit', 'createdAt', 'expiresAt', 'runtimeSha256', 'requestedCohort', 'modeCoverage', 'profile', 'inputs',
                          'snapshotRevision', 'generationSetId'))
ENGINES = ('chromium', 'firefox', 'webkit')
PROGRAMS = ('ads.js', 'ads.min.js')
CASES = BASE_CASES

BASE = frozenset(('ads.js', 'ads.min.js', 'sticky.css', 'min-height.css', 'config.json', 'publisher-integration.csv', 'div-export.csv', 'implementation.html', 'gam-reporting.json', 'README.txt', 'manifest.json'))
SDK = {p['sdkVersion']: p['sdkSha256'] for p in PROFILES.values()}
HEX = re.compile(r'^[a-f0-9]{64}$')


def sha(body):
    return hashlib.sha256(body).hexdigest()


def require(value, code):
    if not value:
        raise AssertionError(code)


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()


def normalized(config):
    value = json.loads(json.dumps(config))
    value.pop('runtime', None)
    value.get('core', {}).pop('generatorProfileId', None)
    value.get('core', {}).pop('buildVersion', None)
    value.get('options', {}).pop('buildTimestamp', None)
    return value


def timestamp(value):
    require(isinstance(value, str) and len(value) <= 40, 'TIMESTAMP_SHAPE')
    parsed = datetime.fromisoformat(value.replace('Z', '+00:00'))
    return parsed.replace(tzinfo=timezone.utc) if parsed.tzinfo is None else parsed


def generation(claim, profile=None):
    value = claim.get('generation', {})
    if profile is None:
        runtime = claim.get('runtime', {})
        candidates = [p for p in PROFILES.values() if p['runtimeVersion'] == runtime.get('runtimeVersion')
                      and p['runtimeSha256'] == runtime.get('runtimeSha256')
                      and (p['inputPolicy'] == 'compiled-generation-set') == ('compilerSnapshotSha256' in value)]
        require(len(candidates) == 1, 'GENERATION_PROFILE')
        profile = candidates[0]
    candidate = profile['inputPolicy'] == 'compiled-generation-set'
    keys = {'receiptId', 'artifactId', 'recordedAt', 'configRevision', 'runtimeSha256', 'operation'}
    require(set(value) == keys | ({'compilerSnapshotSha256'} if candidate else set()), 'GENERATION_KEYS')
    if candidate:
        require(isinstance(value.get('compilerSnapshotSha256'), str) and HEX.fullmatch(value['compilerSnapshotSha256'])
                and value.get('configRevision') == profile.get('snapshotRevision'), 'GENERATION_COMPILER_SNAPSHOT')
    receipt = uuid.UUID(value['receiptId'])
    require(str(receipt) == value['receiptId'] and receipt.version == 4
            and value['artifactId'] == 'candidate-' + claim['zipSha256']
            and HEX.fullmatch(value['configRevision']) and value['runtimeSha256'] == claim['runtime']['runtimeSha256']
            and value['operation'] == 'minify-builtin-candidate-download', 'GENERATION_BINDING')
    recorded = timestamp(value['recordedAt'])
    now = datetime.now(timezone.utc)
    require(-30 <= (now-recorded).total_seconds() <= 7*24*60*60, 'GENERATION_RECENCY')


def requested_roles(value):
    roles = set(value['inputs'])
    require(roles == {'on', 'off', 'onRoundtrip'}, 'INPUT_ROLES')
    require(value.get('requestedCohort') == 'dual-mode'
            and value.get('modeCoverage') == {'adx': True, 'prebid': True}, 'INPUT_COHORT')
    return roles


def profile_admission(value):
    """Admit only the reviewed profile, before consuming any private program."""
    require(isinstance(value, dict) and set(value) == MANIFEST_KEYS, 'INPUT_KEYS')
    require(value.get('schemaVersion') == 1 and value.get('kind') == 'tessera-main3414-native-inputs'
            and value.get('origin') == ORIGIN and value.get('repository') == REPOSITORY
            and value.get('ref') == REF and value.get('workflowPath') == WORKFLOW
            and value.get('event') == EVENT, 'INPUT_SCOPE')
    request = uuid.UUID(value['requestId'])
    require(str(request) == value['requestId'] and request.version == 4, 'INPUT_REQUEST_ID')
    require(isinstance(value.get('commit'), str) and re.fullmatch(r'[a-f0-9]{40}', value['commit']), 'INPUT_COMMIT_SHAPE')
    require(isinstance(value.get('profile'), str) and value['profile'] in PROFILES, 'INPUT_PROFILE')
    profile = PROFILES[value['profile']]
    require(value.get('runtimeSha256') == profile['runtimeSha256'], 'INPUT_PROFILE_SOURCE')
    requested_roles(value)
    require(profile['inputPolicy'] in ('literal-control', 'compiled-generation-set'), 'INPUT_PROFILE_POLICY')
    if profile['inputPolicy'] == 'literal-control':
        require(value['snapshotRevision'] is None and value['generationSetId'] is None, 'INPUT_CONTROL_PROVENANCE')
    else:
        require(isinstance(profile.get('snapshotRevision'), str) and HEX.fullmatch(profile['snapshotRevision'])
                and value['snapshotRevision'] == profile['snapshotRevision'], 'INPUT_SNAPSHOT_REVISION')
        generation_set = uuid.UUID(value['generationSetId'])
        require(str(generation_set) == value['generationSetId'] and generation_set.version == 4, 'INPUT_GENERATION_SET')
    for role, claim in value['inputs'].items():
        if profile['inputPolicy'] == 'literal-control':
            pin = profile['inputs'][role]
            require(claim.get('zipSha256') == pin['sha256'] and claim.get('zipByteSize') == pin['byteSize'], 'INPUT_PROFILE_ZIP')
        else:
            require(isinstance(claim.get('zipSha256'), str) and HEX.fullmatch(claim['zipSha256'])
                    and type(claim.get('zipByteSize')) is int and 0 < claim['zipByteSize'] <= 13*1024*1024, 'INPUT_GENERATED_ZIP_PIN')
            generation(claim, profile)
            require(claim['generation']['configRevision'] == value['snapshotRevision']
                    and claim['generation']['runtimeSha256'] == profile['runtimeSha256'], 'INPUT_GENERATED_RECEIPT')
        runtime = claim.get('runtime', {})
        require(runtime.get('runtimeVersion') == profile['runtimeVersion']
                and runtime.get('runtimeSha256') == profile['runtimeSha256'], 'INPUT_PROFILE_RUNTIME')
        if role != 'off':
            build = claim.get('prebidBuild', {})
            require(isinstance(build, dict) and build.get('version') == profile['sdkVersion']
                    and build.get('sha256') == profile['sdkSha256'], 'INPUT_PROFILE_SDK')
    return profile


def read_original(raw, claim, role):
    generation(claim)
    require(isinstance(raw, bytes) and 0 < len(raw) <= 13 * 1024 * 1024, 'ZIP_LIMIT')
    require(sha(raw) == claim['zipSha256'] and len(raw) == claim['zipByteSize'], 'ZIP_PIN')
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        names = archive.namelist()
        require(len(names) == len(set(names)), 'ZIP_DUPLICATES')
        require(all(re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9_.-]*', n) for n in names), 'ZIP_PATH')
        require(all(not stat.S_ISLNK(i.external_attr >> 16) and not i.is_dir() and not i.flag_bits & 1
                    and 0 < i.file_size <= 8 * 1024 * 1024 for i in archive.infolist()), 'ZIP_MEMBER')
        require(sum(i.file_size for i in archive.infolist()) <= 12 * 1024 * 1024, 'ZIP_EXPANDED')
        require(archive.testzip() is None, 'ZIP_CRC')
        members = {n: archive.read(n) for n in names}
    expected = BASE | ({'prebid.js', 'deals-plan.json'} if role != 'off' else set())
    require(set(members) == expected, 'ZIP_INVENTORY')
    manifest, config = json.loads(members['manifest.json']), json.loads(members['config.json'])
    if 'compilerSnapshotSha256' in claim['generation']:
        require(claim['generation']['compilerSnapshotSha256'] == manifest.get('configHash'), 'COMPILER_SNAPSHOT_MANIFEST')
    require(sha(members['manifest.json']) == claim['manifestSha256'] and sha(members['config.json']) == claim['configSha256'], 'DATA_PIN')
    require(manifest.get('schemaVersion') == 1 and manifest.get('kind') == 'builtin-runtime-candidate'
            and manifest.get('completeRelease') is False, 'CANDIDATE_SCOPE')
    runtime = manifest.get('runtime', {})
    version = runtime.get('runtimeVersion')
    require(version in RUNTIME_PINS and runtime == config.get('runtime') == claim['runtime']
            and runtime.get('runtimeId') == 'ad-runtime-' + version
            and runtime.get('runtimeSha256') == RUNTIME_PINS[version], 'RUNTIME_PIN')
    mode = manifest.get('mode', {})
    require(mode == claim['mode'] and mode.get('effectivePrebid') is (role != 'off')
            and mode.get('requestedPrebid') is (role != 'off') and config.get('options', {}).get('enablePrebid') is (role != 'off'), 'MODE_PIN')
    require(set(manifest['files']) == expected - {'manifest.json'}, 'MANIFEST_INVENTORY')
    claims = {r['name']: {k: r[k] for k in ('byteSize', 'sha256')} for r in claim['files']}
    require(len(claims) == len(claim['files']) and set(claims) == expected, 'CLAIM_INVENTORY')
    for name, body in members.items():
        pin = {'byteSize': len(body), 'sha256': sha(body)}
        require(claims[name] == pin, 'CLAIM_MEMBER_PIN')
        if name != 'manifest.json':
            require(manifest['files'][name] == pin, 'MANIFEST_MEMBER_PIN')
    # Programs carry the public ID/version, not the aggregate source-closure
    # digest. The compiler-generation receipt, manifest member hashes and fresh
    # source graph bind that separate digest; never invent a literal marker.
    require(all(runtime['runtimeVersion'] in members[p].decode() and runtime['runtimeId'] in members[p].decode()
                for p in PROGRAMS), 'PROGRAM_RUNTIME_IDENTITY')
    bootstrap = manifest.get('nativeBootstrap')
    require(bootstrap == claim.get('nativeBootstrap'), 'BOOTSTRAP_PIN')
    if role == 'off':
        require(bootstrap is None and manifest.get('prebidBuild') is None and config.get('prebidBuild') is None
                and mode.get('projection') == 'gam-only' and not config['core'].get('bidders'), 'OFF_DEMAND')
    else:
        build = manifest.get('prebidBuild')
        require(build == claim['prebidBuild'] == config.get('prebidBuild') and isinstance(build, dict), 'SDK_BUILD')
        require(build['version'] in SDK and build['sha256'] == sha(members['prebid.js']) == SDK[build['version']]
                and build['byteSize'] == len(members['prebid.js']), 'SDK_PIN')
        require(bootstrap and bootstrap.get('sha256') == build['sha256'] and bootstrap.get('version') == build['version']
                and bootstrap.get('byteSize') == build['byteSize'] and bootstrap.get('asset') == 'prebid.js'
                and bootstrap.get('integrity') == 'sha384-' + base64.b64encode(hashlib.sha384(members['prebid.js']).digest()).decode(), 'SDK_SRI')
        for program in PROGRAMS:
            # Both exact packaged programs must carry every native descriptor pin.
            source = members[program].decode()
            require(all(str(bootstrap[key]) in source for key in ('sha256', 'integrity', 'version')), 'PROGRAM_BOOTSTRAP')
    bindings = config.get('publisherBindings')
    require(isinstance(bindings, dict) and bindings and len(bindings) <= 250, 'PUBLISHER_BINDINGS')
    require(all(isinstance(row, dict) and isinstance(row.get('domId'), str) and row['domId']
                and isinstance(row.get('gamPath'), str) and row['gamPath'].startswith('/') for row in bindings.values()), 'BINDING_SHAPE')
    return {'role': role, 'claim': claim, 'members': members, 'manifest': manifest, 'config': config}


def read_inputs(root, folder, expected_sha, *, expected_commit=None):
    root, folder = Path(root).resolve(), Path(folder).resolve()
    require(folder.is_relative_to(root) and not folder.is_symlink(), 'PRIVATE_INPUT_LOCATION')
    raw = (folder / 'manifest.json').read_bytes()
    require(HEX.fullmatch(expected_sha) and sha(raw) == expected_sha, 'INPUT_MANIFEST_PIN')
    value = json.loads(raw)
    profile_admission(value)
    created, expires = timestamp(value.get('createdAt')), timestamp(value.get('expiresAt'))
    now = datetime.now(timezone.utc)
    require(0 < (expires-created).total_seconds() <= 72*60*60 and created.timestamp()-30 <= now.timestamp() < expires.timestamp(), 'INPUT_EXPIRY')
    commit = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=root, text=True).strip()
    require(value.get('commit') == commit and (expected_commit is None or expected_commit == commit), 'INPUT_COMMIT')
    roles = requested_roles(value)
    artifacts = {role: read_original((folder / (role + '.zip')).read_bytes(), claim, role) for role, claim in value['inputs'].items()}
    require(all(a['manifest']['runtime']['runtimeSha256'] == value['runtimeSha256'] for a in artifacts.values()), 'INPUT_RUNTIME_MIX')
    if 'onRoundtrip' in artifacts:
        require(normalized(artifacts['on']['config']) == normalized(artifacts['onRoundtrip']['config']), 'ROUNDTRIP_CONFIG')
        require(artifacts['on']['members']['prebid.js'] == artifacts['onRoundtrip']['members']['prebid.js'], 'ROUNDTRIP_SDK')
    # Bind the actual original bindings/maps separately from mode projections.
    if 'on' in artifacts:
        on, off = artifacts['on']['config'], artifacts['off']['config']
        for key in ('publisherBindings', 'lazyRules', 'layoutPolicies', 'containerRecovery'):
            require(on.get(key) == off.get(key), 'MODE_SHARED_CONFIG')
        require(on['core']['sizeMapsRaw'] == off['core']['sizeMapsRaw'], 'MODE_SIZE_MAPS')
    return value, artifacts


def source_admission(root, version):
    root = Path(root)
    require(version in RUNTIME_PINS, 'SOURCE_VERSION')
    profiles = [p for p in PROFILES.values() if p['runtimeVersion'] == version]
    require(len(profiles) == 1, 'SOURCE_PROFILE')
    profile = profiles[0]
    text = (root / profile['sourceManifest']).read_text()
    def exported(name):
        match = re.search(r'export const ' + name + r'\s*=\s*(.*?);', text, re.S)
        require(match is not None, 'SOURCE_EXPORT')
        return json.loads(match.group(1))
    descriptor, components = exported('descriptor'), exported('sourceComponents')
    require(descriptor['codeSha256'] == RUNTIME_PINS[version] and descriptor['version'] == version, 'SOURCE_DESCRIPTOR')
    require(len(components) == COMPONENT_COUNTS[version] and len({r['path'] for r in components}) == len(components), 'SOURCE_CLOSURE')
    source = (root / profile['sourcePrepare']).read_text()
    match = re.search(r'export const sourceFiles\s*=\s*(\[.*?\]);', source, re.S)
    require(match is not None and {r['path'] for r in components} == set(json.loads(match.group(1))) | {'reference391.mjs'}, 'DECLARED_SOURCE_CLOSURE')
    require(sha(json.dumps(components, separators=(',', ':')).encode()) == RUNTIME_PINS[version], 'SOURCE_DIGEST')
    for row in components:
        name = row['path']
        path = root / ('.generated/reference391.mjs' if name == 'reference391.mjs' else name)
        require(path.resolve().is_relative_to(root.resolve()) and not path.is_symlink() and sha(path.read_bytes()) == row['sha256'], 'SOURCE_COMPONENT')
    return {r['path']: r['sha256'] for r in components}


def result_identity(raw, data, run_id, run_attempt):
    require(isinstance(run_id, str) and re.fullmatch(r'[1-9][0-9]{0,19}', run_id)
            and isinstance(run_attempt, str) and re.fullmatch(r'[1-9][0-9]{0,5}', run_attempt)
            and raw.get('executionProfile') == data['profile'] and raw.get('manifestKind') == data['kind']
            and raw.get('runId') == run_id and raw.get('runAttempt') == run_attempt, 'MAIN_RESULT_RUN_BINDING')


def safe_receipt(value):
    """Strict public-output allowlist; never stringify private input or errors."""
    keys = {'schemaVersion', 'kind', 'engine', 'manifestSha256', 'runtimeSha256', 'commit', 'status', 'requestedCohort', 'profile', 'runId', 'runAttempt',
            'commandsPlanned', 'commandsAttempted', 'commandsPassed', 'casesTotal', 'casesPassed', 'casesUnavailable', 'proofSha256'}
    require(set(value) == keys, 'PUBLIC_RECEIPT_KEYS')
    require(value['schemaVersion'] == 1 and value['kind'] == 'tessera-main3414-native-receipt'
            and value['engine'] in ENGINES and value['status'] in ('pass', 'fail') and value['runtimeSha256'] in RUNTIME_PINS.values(), 'PUBLIC_RECEIPT_SCOPE')
    require(value['requestedCohort'] == 'dual-mode' and value['profile'] in PROFILES
            and value['runtimeSha256'] == PROFILES[value['profile']]['runtimeSha256'], 'PUBLIC_RECEIPT_COHORT')
    require(isinstance(value['runId'], str) and re.fullmatch(r'[1-9][0-9]{0,19}', value['runId'])
            and isinstance(value['runAttempt'], str) and re.fullmatch(r'[1-9][0-9]{0,5}', value['runAttempt']), 'PUBLIC_RECEIPT_RUN')
    require(all(HEX.fullmatch(value[k]) for k in ('manifestSha256', 'runtimeSha256', 'proofSha256'))
            and re.fullmatch('[a-f0-9]{40}', value['commit']), 'PUBLIC_RECEIPT_HASH')
    require(all(type(value[k]) is int and 0 <= value[k] < 10000 for k in
                ('commandsPlanned', 'commandsAttempted', 'commandsPassed', 'casesTotal', 'casesPassed', 'casesUnavailable')), 'PUBLIC_RECEIPT_COUNTS')
    require(value['commandsPassed'] <= value['commandsAttempted'] <= value['commandsPlanned']
            and value['casesPassed'] <= value['casesTotal'], 'PUBLIC_RECEIPT_ORDER')
    if value['status'] == 'pass':
        require(value['commandsPassed'] == value['commandsAttempted'] == value['commandsPlanned'] > 0
                and value['casesPassed'] == value['casesTotal'] == PROFILES[value['profile']]['expectedNativeRows']
                and value['casesUnavailable'] == 0, 'PUBLIC_RECEIPT_PASS')
    return value


def cases_for_profile(name):
    require(isinstance(name,str) and name in PROFILES,'NATIVE_CASE_PROFILE')
    return PROFILES[name]['cases']


def case_matrix(value,profile_name):
    expected={(r,p,c) for r in ('on','off') for p in PROGRAMS for c in cases_for_profile(profile_name)}
    rows=value.get('rows',[])
    require(len(rows)==len(expected) and {(r.get('role'),r.get('program'),r.get('case')) for r in rows}==expected,'RESULT_MATRIX')
    require(len(expected)==PROFILES[profile_name]['expectedNativeRows'],'EXPECTED_NATIVE_ROWS')
    return expected
