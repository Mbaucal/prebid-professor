"""Independent byte/lineage checks for real HTML341 native-QA inputs.

This module attests input consistency. It never calls a compiler, manufactures a
checked SDK token, or turns an attested input into native execution evidence.
"""
import base64
import hashlib
import json
import re
import stat
import subprocess
import zipfile
from io import BytesIO
from pathlib import Path, PurePosixPath

from native_assets import load_sdk

RUNTIME_ID = 'ad-runtime-3.41.0'
RUNTIME_VERSION = '3.41.0'
BASELINE_COMMIT = '02cd8ff2b30057441a5e7ca7a6f005edcbd946a8'
# A catalog addition is not execution qualification for the later runtime. This
# immutable reviewed tree only permits replaying the frozen 3.41.0 gate beside
# the exact separately owned 3.41.1 release; it admits no arbitrary future rows.
LATER_CATALOG_COMMIT = '81f616899ed015639683b95596334d5d0bdce14e'
# Catalog coexistence only. This final binding retains all59 prior records;
# admitting it never qualifies 3.41.2 or relabels historical execution receipts.
LATER_3412_CATALOG_COMMIT = 'c4feba09ade3f656b69a290ad0ccbf182390e903'
# Exact complete successor row; never native qualification for that successor.
LATER_3413_ROW_SHA256 = 'c1c2449032c83777e98304162391f76d5d5fde7ba7c2796e884437f11f9381dc'
LATER_3414_ROW_SHA256 = 'a62664eca952f87ea4dc4040bca196d7f750eb7b2d52c208dca05d5200031120'
LATER_3414_PREVIEW2_ROW_SHA256 = '3fe346b1f4ed8854cdddc1f9bdcb3ea16a5392ac648205abbe970f474f196d7c'
LATER_3414_PREVIEW4_ROW_SHA256 = '694b746930e1e9c504cae9911ae6d0597d6ae94c185278fbf31088e56f9c645d'
LATER_3414_PREVIEW3_ROW_SHA256 = '206f69944d0d36bb96f2b144567d973efeaa191e938d2077a4a3b27af5b4f4c5'
BASE_FILES = frozenset([
    'README.txt', 'ads.js', 'ads.min.js', 'config.json', 'div-export.csv',
    'implementation.html', 'manifest.json', 'min-height.css', 'sticky.css',
    'gam-reporting.json', 'publisher-integration.csv',
])
SDK_FILES = frozenset(['prebid.js', 'deals-plan.json'])
MODE_KEYS = frozenset(['schemaVersion', 'requestedPrebid', 'effectivePrebid',
                       'projection', 'inactiveFormats'])
BOOTSTRAP_KEYS = frozenset(['schemaVersion', 'protocol', 'namespace', 'asset',
                            'version', 'sha256', 'byteSize', 'integrity', 'requiredModules'])
DESCRIPTOR_KEYS = frozenset(['id', 'version', 'codeSha256', 'configSchemaVersion',
                            'channel', 'capabilities'])
PIN_KEYS = frozenset(['schemaVersion', 'runtimeId', 'runtimeVersion', 'runtimeSha256',
                     'configSchemaVersion', 'capabilities'])
BASE_CASES = frozenset(['initial-filled', 'initial-no-fill', 'pending-cmp'])
ROLE_KEYS = frozenset(['primaryLogicalId', 'peerLogicalId', 'stickyLogicalId', 'takeoverLogicalId', 'brandingLogicalId'])
HASH = re.compile(r'^[a-f0-9]{64}$')
COMMIT = re.compile(r'^[a-f0-9]{40}$')
MODULE = re.compile(r'^[A-Za-z0-9][A-Za-z0-9_]{0,119}$')
CAPABILITY = re.compile(r'^[A-Za-z0-9][A-Za-z0-9._-]{0,95}$')
MAX_FILE_BYTES = 8 * 1024 * 1024
MAX_TOTAL_BYTES = 12 * 1024 * 1024
HISTORICAL_PRIVATE_ZIP_SHA = 'edad8c481bf3f13b35623fa347f0be3bf2c0ac2894d1cbcf4429b255937549fe'
RETAINED_PRIVATE_OUTER_SHA = '58bc41350b2ee1904da05d8e24b5dc5c61f4d08de5e63d8c55cd177e9e17b9b6'
RETAINED_PRIVATE_INNER_SHA = 'e6af76c03a39f9ab943cbd74a023e00f1a18a040e5c18c669be868a92c4fc2c9'
RETAINED_PRIVATE_SDK_SHA = 'e499f8037b0f8b1470679000bfb65181d1514221ab4953bfe8fb8faeb42439c2'
RETAINED_PRIVATE_MEMBER = 'politika-restored-draft.zip'


class AttestationError(AssertionError):
    pass


def check(value, message):
    if not value:
        raise AttestationError(message)


def sha256(value):
    return hashlib.sha256(value).hexdigest()


def _pairs(rows):
    result = {}
    for key, value in rows:
        check(key not in result, 'Duplicate JSON object member: ' + key)
        result[key] = value
    return result


def parsed(raw, label):
    try:
        return json.loads(raw.decode('utf-8'), object_pairs_hook=_pairs,
                          parse_constant=lambda _value: (_ for _ in ()).throw(ValueError('Non-finite JSON')))
    except (ValueError, UnicodeError) as error:
        raise AttestationError(label + ' is not strict UTF-8 JSON') from error


def record(value, label):
    check(isinstance(value, dict), label + ' must be an object')
    return value


def exact(value, keys, label):
    record(value, label)
    check(set(value) == set(keys), label + ' members differ')


def valid_hash(value):
    return isinstance(value, str) and HASH.fullmatch(value) is not None


def positive_integer(value, maximum=MAX_FILE_BYTES):
    return type(value) is int and 0 < value <= maximum


def schema_one(value):
    return type(value) is int and value == 1


def same(left, right):
    if type(left) is not type(right):
        return False
    if isinstance(left, dict):
        return set(left) == set(right) and all(same(left[key], right[key]) for key in left)
    if isinstance(left, list):
        return len(left) == len(right) and all(same(a, b) for a, b in zip(left, right))
    return left == right


def unique_strings(value, label, pattern=None):
    check(isinstance(value, list) and all(isinstance(item, str) for item in value), label + ' must contain strings')
    check(len(set(value)) == len(value), label + ' contains duplicates')
    if pattern:
        check(all(pattern.fullmatch(item) is not None for item in value), label + ' contains an invalid value')
    return value


def resolve_path(value, base):
    check(isinstance(value, str) and value and '\x00' not in value, 'An explicit local input path is required')
    path = Path(value)
    return (path if path.is_absolute() else Path(base) / path).resolve()


def read_file(path, *, expected=None, maximum=MAX_TOTAL_BYTES):
    path = Path(path)
    check(path.is_file() and not path.is_symlink(), 'Input is not an ordinary file: ' + str(path))
    size = path.stat().st_size
    check(0 < size <= maximum, 'Input size is out of bounds: ' + str(path))
    raw = path.read_bytes()
    check(len(raw) == size, 'Input changed while reading: ' + str(path))
    if expected is not None:
        check(valid_hash(expected) and sha256(raw) == expected, 'Input checksum differs: ' + str(path))
    return raw


def proof_json(value, base, label):
    exact(value, ['path', 'sha256'], label)
    path = resolve_path(value['path'], base)
    raw = read_file(path, expected=value['sha256'])
    return parsed(raw, label), {'path':str(path), 'sha256':sha256(raw)}


def snapshot_serialization(raw):
    """Reproduce the frozen digest's JSON semantics without importing app code.

    Node is used solely as a JSON serializer so UTF-16 key ordering, number
    formatting and well-formed lone-surrogate escaping match JSON.stringify.
    No input is evaluated as JavaScript.
    """
    parsed(raw, 'Original snapshot')
    program = r'''import {readFileSync} from 'node:fs';
const value=JSON.parse(readFileSync(0,'utf8'));
const serialized=typeof value==='string'?value:JSON.stringify(value,(_key,item)=>
  !item||typeof item!=='object'||Array.isArray(item)?item:
  Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])));
process.stdout.write(serialized);'''
    result = subprocess.run(['node', '--input-type=module', '-e', program],
                            input=raw, stdout=subprocess.PIPE, stderr=subprocess.PIPE, check=False)
    check(result.returncode == 0 and result.stdout, 'Original snapshot could not be canonically serialized')
    return result.stdout


def descriptor_pin(descriptor):
    exact(descriptor, DESCRIPTOR_KEYS, 'Registered descriptor')
    check(descriptor['id'] == RUNTIME_ID and descriptor['version'] == RUNTIME_VERSION,
          'An exact registered HTML341 descriptor is required')
    check(valid_hash(descriptor['codeSha256']) and schema_one(descriptor['configSchemaVersion']) and
          descriptor['channel'] == 'preview', 'Registered descriptor identity differs')
    capabilities = unique_strings(descriptor['capabilities'], 'Descriptor capabilities', CAPABILITY)
    check({'config-preview', 'dual-mode-html', 'publisher-compatibility', 'gam-request-reporting'} <= set(capabilities),
          'Registered descriptor does not cover the dual HTML contract')
    return {'schemaVersion':1, 'runtimeId':RUNTIME_ID, 'runtimeVersion':RUNTIME_VERSION,
            'runtimeSha256':descriptor['codeSha256'], 'configSchemaVersion':1,
            'capabilities':sorted(capabilities)}


def git(root, *arguments):
    result = subprocess.run(['git', *arguments], cwd=root, stdout=subprocess.PIPE,
                            stderr=subprocess.PIPE, check=False)
    check(result.returncode == 0, 'Registered source Git proof is unavailable')
    return result.stdout


def attest_source(source, base):
    record(source, 'Fixture source')
    for key in ['runtimeId', 'version', 'runtimeSha256', 'sourceHead', 'sourceRoot',
                'descriptor', 'release', 'components']:
        check(key in source, 'Fixture source is missing ' + key)
    check(source['runtimeId'] == RUNTIME_ID and source['version'] == RUNTIME_VERSION and
          valid_hash(source['runtimeSha256']) and isinstance(source['sourceHead'], str) and
          COMMIT.fullmatch(source['sourceHead']), 'Fixture source identity is invalid')
    root = resolve_path(source['sourceRoot'], base)
    check(root.is_dir(), 'Registered source root is unavailable')
    check(Path(git(root, 'rev-parse', '--show-toplevel').decode().strip()).resolve() == root,
          'Source root must be an explicit Git worktree root')
    check(git(root, 'rev-parse', 'HEAD').decode().strip() == source['sourceHead'],
          'Source HEAD differs from the fixture')
    check(not git(root, 'status', '--porcelain', '--untracked-files=normal').strip(),
          'Registered acceptance requires a clean source worktree')
    descriptor, descriptor_proof = proof_json(source['descriptor'], base, 'Descriptor proof')
    release, release_proof = proof_json(source['release'], base, 'Release proof')
    components, components_proof = proof_json(source['components'], base, 'Component proof')
    pin = descriptor_pin(descriptor)
    check(pin['runtimeSha256'] == source['runtimeSha256'], 'Descriptor and source checksum differ')
    check(isinstance(components, list) and components, 'Registered component proof is empty')
    normalized, paths = [], set()
    for row in components:
        exact(row, ['path', 'sha256'], 'Source component')
        name = row['path']
        check(isinstance(name, str) and name and not PurePosixPath(name).is_absolute() and
              '..' not in PurePosixPath(name).parts and valid_hash(row['sha256']) and name not in paths,
              'Unsafe, duplicate or invalid source component')
        paths.add(name)
        normalized.append({'path':name, 'sha256':row['sha256']})
        if name != 'reference391.mjs':
            target = root / name
            check(target.resolve().is_relative_to(root), 'Source component escaped the worktree')
            read_file(target, expected=row['sha256'])
    component_hash = sha256(json.dumps(normalized, separators=(',', ':'), ensure_ascii=False).encode())
    check(component_hash == source['runtimeSha256'], 'Registered component digest differs')
    parent_text = read_file(root / '.generated/runtime-3401-manifest.mjs').decode('utf-8')
    match = re.search(r'^export const sourceComponents=(\[.*\]);$', parent_text, re.M)
    check(match is not None, 'Qualified 3.40.1 parent component proof is unavailable')
    parent_components = parsed(match.group(1).encode(), 'Qualified 3.40.1 parent components')
    check(sha256(json.dumps(parent_components, separators=(',', ':'), ensure_ascii=False).encode()) ==
          '8f09bd178f71217f9ed09b7a73350a6db03acea6355a719b17c7eff0f875a9d8',
          'Qualified 3.40.1 parent closure changed')
    by_path = {row['path']:row['sha256'] for row in normalized}
    check(all(by_path.get(row['path']) == row['sha256'] for row in parent_components),
          'HTML341 did not preserve the complete qualified parent closure')
    check(release.get('id') == RUNTIME_ID and release.get('version') == RUNTIME_VERSION and
          release.get('codeSha256') == component_hash and release.get('sourceManifest') == 'scripts/prepare-runtime341.mjs',
          'Registered release does not bind this source')
    check(sorted(release.get('capabilities', [])) == pin['capabilities'] and
          schema_one(release.get('configSchemaVersion')) and release.get('channel') == 'preview',
          'Release capabilities/schema differ from the descriptor')
    witness = release.get('sourceCommit')
    check(isinstance(witness, str) and COMMIT.fullmatch(witness), 'A committed source witness is required')
    registry = parsed(read_file(root / 'worker/runtime/runtime-releases.json'), 'Actual runtime history')
    check(isinstance(registry, list) and sum(row.get('id') == RUNTIME_ID for row in registry) == 1 and
          same(next(row for row in registry if row.get('id') == RUNTIME_ID), release),
          'Release proof is not the actual unique registered release')
    previous = parsed(git(root, 'show', BASELINE_COMMIT + ':worker/runtime/runtime-releases.json'),
                      'Baseline runtime history')
    attest_registry_history(root, registry, previous)
    check('scripts/prepare-runtime341.mjs' in paths and 'reference391.mjs' in paths,
          'The registered closure omits its source preparation/reference')
    runtime_files = {path.relative_to(root).as_posix() for path in (root / 'worker/runtime-341').glob('*.mjs')}
    runtime_files |= {path.relative_to(root).as_posix() for path in (root / 'shared/runtime-341').glob('*.mjs')}
    check(runtime_files and runtime_files <= paths, 'The registered closure omits an HTML341 module')
    for row in normalized:
        if row['path'] != 'reference391.mjs':
            check(sha256(git(root, 'show', witness + ':' + row['path'])) == row['sha256'],
                  'Source witness differs for ' + row['path'])
    return {'pin':pin, 'sourceRoot':str(root), 'sourceHead':source['sourceHead'],
            'runtimeSha256':component_hash, 'sourceCommit':witness,
            'proofs':{'descriptor':descriptor_proof, 'release':release_proof, 'components':components_proof},
            'componentCount':len(normalized)}


def attest_registry_history(root, registry, previous):
    """Preserve history beside only the exact reviewed later catalog snapshots."""
    historical = [row for row in registry if row.get('id') != RUNTIME_ID]
    if same(historical, previous):
        return
    approved = parsed(git(root, 'show', LATER_CATALOG_COMMIT +
                          ':worker/runtime/runtime-releases.json'), 'Reviewed later catalog')
    check(isinstance(approved, list), 'Reviewed later catalog is not a list')
    successors = [row for row in approved if row.get('id') == 'ad-runtime-3.41.1']
    check(len(successors) == 1 and successors[0].get('version') == '3.41.1' and
          successors[0].get('codeSha256') == '985fef623422468eedefe4fced6a322b4555b2485678a5fac6d18f85311eabfa' and
          successors[0].get('sourceCommit') == '0771ee8664eea69c2b82f29c2545f3c95a090150' and
          same([row for row in approved if row.get('id') not in (RUNTIME_ID, 'ad-runtime-3.41.1')], previous),
          'Reviewed later catalog did not preserve the complete historical release records')
    if same(registry, approved):
        return
    current = parsed(git(root, 'show', LATER_3412_CATALOG_COMMIT +
                         ':worker/runtime/runtime-releases.json'), 'Reviewed 3.41.2 catalog')
    admitted = registry
    gam_recovery = [row for row in registry if row.get('id') == 'ad-runtime-3.41.3']
    late_cmp = [row for row in registry if row.get('id') == 'ad-runtime-3.41.4']
    deferred_recovery = [row for row in registry if row.get('id') == 'ad-runtime-3.41.4-preview.2']
    sticky_refresh = [row for row in registry if row.get('id') == 'ad-runtime-3.41.4-preview.3']
    gpt = [row for row in registry if row.get('id') == 'ad-runtime-3.41.4-preview.4']
    if gpt:
        check(len(gpt) == 1 and
              sha256(json.dumps(gpt[0], sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()) == LATER_3414_PREVIEW4_ROW_SHA256,
              'Unreviewed 3.41.4 Preview4 catalogue row')
        check(len(sticky_refresh) == 1, 'The complete reviewed 3.41.4 Preview3 history is mandatory')
    if sticky_refresh:
        check(len(sticky_refresh) == 1 and
              sha256(json.dumps(sticky_refresh[0], sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()) == LATER_3414_PREVIEW3_ROW_SHA256,
              'Unreviewed 3.41.4 Preview3 catalogue row')
        check(len(deferred_recovery) == 1, 'The complete reviewed 3.41.4 Preview2 history is mandatory')
    if deferred_recovery:
        check(len(deferred_recovery) == 1 and
              sha256(json.dumps(deferred_recovery[0], sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()) == LATER_3414_PREVIEW2_ROW_SHA256,
              'Unreviewed 3.41.4 Preview2 catalogue row')
        check(len(late_cmp) == 1, 'The complete reviewed 3.41.4 history is mandatory')
    if late_cmp:
        check(len(late_cmp) == 1 and
              sha256(json.dumps(late_cmp[0], sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()) == LATER_3414_ROW_SHA256,
              'Unreviewed 3.41.4 catalogue row')
        check(len(gam_recovery) == 1, 'The complete reviewed 3.41.3 history is mandatory')
    if gam_recovery:
        check(len(gam_recovery) == 1 and
              sha256(json.dumps(gam_recovery[0], sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()) == LATER_3413_ROW_SHA256,
              'Unreviewed 3.41.3 catalogue row')
        prefix = [*gpt, *sticky_refresh, *deferred_recovery, *late_cmp, gam_recovery[0]]
        check(same(registry, [*prefix, *current]),
              'Reviewed prior catalogue records or their order changed')
        admitted = registry[len(prefix):]
    check(isinstance(current, list) and same(admitted, current),
          'Historical runtime entries changed or extra unqualified releases were introduced')
    successors = [row for row in current if row.get('id') == 'ad-runtime-3.41.2']
    check(len(successors) == 1 and successors[0].get('version') == '3.41.2' and
          successors[0].get('codeSha256') == 'a37c7575f64472ab5ad9bc1cf8efd5b3610415ce42a0ade68b704024d78155ef' and
          successors[0].get('sourceCommit') == '30c0e8bce9f7663974da62c2c9ecf1d5ceb3d697' and
          same([row for row in current if row.get('id') != 'ad-runtime-3.41.2'], approved),
          'Reviewed 3.41.2 catalog did not preserve all59 prior release records')


def _bootstrap(value, sdk):
    exact(value, BOOTSTRAP_KEYS, 'Native bootstrap descriptor')
    check(schema_one(value['schemaVersion']) and value['protocol'] == 'ad-sdk-bootstrap-1' and
          value['namespace'] == 'pbjs' and value['asset'] == 'prebid.js', 'Native bootstrap protocol differs')
    check(value['version'] == sdk.version and value['sha256'] == sdk.sha256 and
          positive_integer(value['byteSize']) and value['byteSize'] == len(sdk.data),
          'Native bootstrap does not bind the exact SDK bytes')
    expected_sri = 'sha384-' + base64.b64encode(hashlib.sha384(sdk.data).digest()).decode()
    check(value['integrity'] == expected_sri, 'Native bootstrap SRI differs')
    modules = unique_strings(value['requiredModules'], 'Bootstrap required modules', MODULE)
    check({'consentManagementTcf', 'tcfControl'} <= set(modules) <= set(sdk.modules),
          'Native bootstrap module requirements are not covered by the exact SDK')


def _checked_private_member(raw, member):
    with zipfile.ZipFile(BytesIO(raw)) as archive:
        infos = archive.infolist()
        names = archive.namelist()
        check(0 < len(infos) <= 1000 and len(names) == len(set(names)) and
              sum(info.file_size for info in infos) <= MAX_TOTAL_BYTES,
              'Retained private ZIP inventory/size differs')
        for info in infos:
            path = PurePosixPath(info.filename)
            check(not path.is_absolute() and '..' not in path.parts and '\\' not in info.filename and
                  not info.flag_bits & 1 and not stat.S_ISLNK(info.external_attr >> 16),
                  'Unsafe retained private ZIP member')
        check(archive.testzip() is None, 'Retained private ZIP CRC differs')
        check(member in names and not archive.getinfo(member).is_dir(), 'Retained original ZIP member is missing')
        return archive.read(member)


def attest_private_reference_provenance(reference, private_reference_zip, base):
    """Explicit alternate provenance; never relabel it as the lost original."""
    if 'sourceProvenance' not in reference:
        if reference.get('profile') == 'reference1111' and private_reference_zip is not None:
            read_file(Path(private_reference_zip), expected=HISTORICAL_PRIVATE_ZIP_SHA)
        return None
    check(reference.get('profile') == 'reference1111' and private_reference_zip is not None,
          'Alternate source is only for the exact explicit private1111 reference')
    provenance = record(reference['sourceProvenance'], 'Retained private reference source')
    exact(provenance, ['kind', 'outerZip', 'innerMember', 'innerZipSha256', 'sdkMember', 'sdkSha256'],
          'Retained private reference source')
    outer = record(provenance['outerZip'], 'Retained Library outer ZIP')
    exact(outer, ['path', 'sha256'], 'Retained Library outer ZIP')
    check(provenance['kind'] == 'retained-library-outer-original-zip' and
          outer['sha256'] == RETAINED_PRIVATE_OUTER_SHA and
          provenance['innerMember'] == RETAINED_PRIVATE_MEMBER and
          provenance['innerZipSha256'] == RETAINED_PRIVATE_INNER_SHA and
          provenance['sdkMember'] == 'prebid.js' and provenance['sdkSha256'] == RETAINED_PRIVATE_SDK_SHA,
          'Retained alternate private reference pins differ')
    raw = read_file(resolve_path(outer['path'], base), expected=RETAINED_PRIVATE_OUTER_SHA)
    inner = _checked_private_member(raw, RETAINED_PRIVATE_MEMBER)
    check(sha256(inner) == RETAINED_PRIVATE_INNER_SHA and
          inner == read_file(Path(private_reference_zip), expected=RETAINED_PRIVATE_INNER_SHA),
          'Explicit private reference is not the exact retained original inner ZIP')
    sdk = _checked_private_member(inner, 'prebid.js')
    check(sha256(sdk) == RETAINED_PRIVATE_SDK_SHA,
          'Retained original SDK differs from the unchanged private1111 baseline')
    return provenance


def attest_artifact(artifact, base, source, *, private_reference_zip=None):
    record(artifact, 'Artifact input')
    check(isinstance(artifact.get('key'), str) and artifact['key'], 'Artifact key is missing')
    directory = resolve_path(artifact.get('filesDir'), base)
    check(directory.is_dir(), 'Original artifact folder is missing')
    names = {path.name for path in directory.iterdir()}
    manifest_raw = read_file(directory / 'manifest.json')
    manifest = record(parsed(manifest_raw, 'Original manifest'), 'Original manifest')
    check(schema_one(manifest.get('schemaVersion')), 'Original manifest schema differs')
    source_kind=artifact.get('sourceKind')
    check(source_kind==manifest.get('kind') and source_kind in ['builtin-runtime-candidate','builtin-runtime-release'],
          'Artifact source kind is ambiguous or relabeled')
    release_id=manifest.get('releaseId')
    if source_kind=='builtin-runtime-release':
        check(isinstance(release_id,str) and re.fullmatch(r'builtin-release-[a-f0-9]{64}',release_id) and
              manifest.get('version')==release_id, 'MAIN release identity differs')
    config_raw = read_file(directory / 'config.json')
    config = record(parsed(config_raw, 'Original effective config'), 'Original effective config')
    mode = manifest.get('mode')
    exact(mode, MODE_KEYS, 'HTML341 artifact mode')
    check(schema_one(mode['schemaVersion']) and type(mode['requestedPrebid']) is bool and
          type(mode['effectivePrebid']) is bool, 'Artifact mode must be explicit')
    check(mode['requestedPrebid'] == mode['effectivePrebid'], 'A servable artifact cannot claim unresolved Prebid intent')
    enabled = mode['effectivePrebid']
    check(mode['projection'] == 'native' if enabled else mode['projection'] in ['gam-only', 'extended-gam'],
          'Artifact projection differs from its selected mode')
    inactive = unique_strings(mode['inactiveFormats'], 'Inactive format logical codes')
    expected = BASE_FILES | (SDK_FILES if enabled else frozenset())
    check(names == expected, 'Original HTML341 inventory differs from exact ' + str(len(expected)) + '-member mode')
    raw_files = {name:read_file(directory / name, maximum=MAX_FILE_BYTES) for name in names}
    check(sum(map(len, raw_files.values())) <= MAX_TOTAL_BYTES, 'Original artifact exceeds total package size')
    inventory = record(manifest.get('files'), 'Manifest file inventory')
    check(set(inventory) == expected - {'manifest.json'}, 'Manifest inventory differs from original files')
    for name, row in inventory.items():
        exact(row, ['key','size','byteSize','sha256'] if source_kind=='builtin-runtime-release' else
              ['byteSize','sha256'], 'Manifest file ' + name)
        if source_kind=='builtin-runtime-release':
            check(row['key']==f"publishers/{manifest.get('siteId')}/releases/{release_id}/{name}" and
                  positive_integer(row['size']) and row['size']==row['byteSize'],
                  'MAIN member storage site/release/key or size differs: '+name)
        check(positive_integer(row['byteSize']) and row['byteSize'] == len(raw_files[name]) and
              valid_hash(row['sha256']) and row['sha256'] == sha256(raw_files[name]),
              'Original member checksum/size differs: ' + name)
    pin = source['pin']
    exact(manifest.get('runtime'), PIN_KEYS, 'Manifest runtime pin')
    check(same(manifest['runtime'], pin) and same(config.get('runtime'), pin),
          'Original artifact is not bound to the registered runtime pin')
    check(schema_one(config.get('schemaVersion')) and config.get('core', {}).get('generatorProfileId') == RUNTIME_ID,
          'Effective config identity differs')
    check(type(config.get('options', {}).get('enablePrebid')) is bool and
          config['options']['enablePrebid'] == enabled, 'Effective config and manifest mode differ')
    snapshot_info = record(artifact.get('originalSnapshot'), 'Original snapshot input')
    snapshot_path = resolve_path(snapshot_info.get('path'), base)
    snapshot_raw = read_file(snapshot_path, expected=snapshot_info.get('sha256'))
    snapshot = record(parsed(snapshot_raw, 'Original requested snapshot'), 'Original requested snapshot')
    serialized = snapshot_serialization(snapshot_raw)
    original_hash = sha256(serialized)
    check(snapshot_info.get('expectedConfigHash') == original_hash, 'Original snapshot identity differs')
    if 'digestInputPath' in snapshot_info:
        check('digestInputSha256' in snapshot_info, 'Digest-input checksum is missing')
        digest_input = read_file(resolve_path(snapshot_info['digestInputPath'], base), expected=snapshot_info['digestInputSha256'])
        check(digest_input == serialized, 'Exported digest input differs from canonical requested snapshot')
    check(snapshot.get('site', {}).get('id') == manifest.get('siteId') == config.get('siteId'),
          'Artifact and original snapshot site identities differ')
    check(isinstance(snapshot.get('config', {}).get('config_json'), str), 'Original saved config must retain its exact string bytes')
    requested = record(parsed(snapshot['config']['config_json'].encode(), 'Original saved configuration'),
                       'Original saved configuration')
    check(type(requested.get('enablePrebid', True)) is bool and requested.get('enablePrebid', True) == mode['requestedPrebid'],
          'Requested mode was not preserved from the original snapshot')
    if source_kind == 'builtin-runtime-release':
        check(manifest.get('completeRelease') is True and manifest.get('snapshotHash') == original_hash and
              manifest.get('configHash') == sha256(config_raw), 'MAIN release source/effective hashes differ')
        demand='prebid' if enabled else 'gam-adx-only'
        check(config.get('version')==release_id and config.get('site')=={'id':manifest['siteId']} and
              config.get('enablePrebid') is enabled and manifest.get('prebidEnabled') is enabled and
              config.get('demandMode')==manifest.get('demandMode')==demand,
              'MAIN public config identity/demand differs from original manifest mode')
    else:
        check(manifest.get('completeRelease') is False and manifest.get('configHash') == original_hash and
              ('snapshotHash' not in manifest or manifest['snapshotHash'] == original_hash),
              'Candidate snapshot identity was relabeled as a MAIN effective hash')
    units = config.get('core', {}).get('explicitUnits')
    check(isinstance(units, list), 'Effective inventory must be an array')
    original_units = [row for row in snapshot.get('units', [])
                      if type(row.get('enabled')) is int and row['enabled'] == 1 and row.get('type') != 'DRAFT']
    logical = unique_strings([row.get('code') for row in original_units], 'Saved logical inventory')
    check(all(logical), 'Logical inventory contains an empty code')
    check(set(inactive) <= set(logical), 'Inactive format names escaped logical inventory')
    controls = record(requested.get('runtimeControls', {}), 'Requested runtime controls')
    outstream = record(controls.get('outstream', {}), 'Requested outstream settings')
    outstream_units = record(outstream.get('units', {}), 'Requested outstream units')
    pure_video = set()
    for unit in original_units:
        configured = record(outstream_units.get(unit['code'], {}), 'Requested outstream unit')
        format_name = configured.get('format')
        if format_name == 'outstream' or (format_name not in ['banner', 'banner-outstream'] and unit.get('media_type') == 'video'):
            pure_video.add(unit['code'])
    check(set(inactive) == (set() if enabled else pure_video),
          'Inactive formats do not preserve the requested pure-video versus hybrid policy')
    inactive_only = bool(logical) and not enabled and pure_video == set(logical)
    if inactive_only:
        check(mode['projection'] == 'extended-gam' and
              all(isinstance(row.get('formats'), list) and set(row['formats']) <= {'video'} for row in units),
              'All-video OFF must be explicit inactive output, never a dummy banner')
    else:
        check(units, 'Active effective inventory is empty')
    compatibility = record(controls.get('publisherCompatibility', {}), 'Requested publisher compatibility')
    binding_input = record(compatibility.get('units', {}), 'Requested publisher bindings')
    enabled_compatibility = compatibility.get('enabled', False) is True
    gam_root = snapshot['site'].get('gam_path')
    check(isinstance(gam_root, str) and gam_root.startswith('/'), 'Original GAM path is missing')
    if not gam_root.endswith('/'):
        gam_root += '/'
    expected_bindings = {}
    for code in logical:
        mapping = record(binding_input.get(code, {}) if enabled_compatibility else {}, 'Requested unit binding')
        dom = mapping.get('domId') or code
        binding = {'code':code, 'domId':dom,
                   'gamPath':mapping.get('gamPath') or gam_root + (mapping.get('gamCode') or code),
                   'position':mapping['position'] if 'position' in mapping else
                              code if enabled_compatibility and compatibility.get('sendPosition', False) is True else None}
        check(dom not in expected_bindings, 'Saved publisher DOM bindings are ambiguous')
        expected_bindings[dom] = binding
    expected_logical_bindings = {row['code']:row for row in expected_bindings.values()}
    by_dom = same(config.get('publisherBindings'), expected_bindings)
    by_logical = same(config.get('publisherBindings'), expected_logical_bindings)
    check(by_dom or by_logical,
          'Effective publisher bindings/GAM paths differ from saved logical inventory')
    binding_namespace = ('identity' if all(row['code']==row['domId'] for row in expected_bindings.values()) else
                         'logical' if by_logical else 'publisher-dom')
    core_codes = unique_strings([row.get('id') for row in units], 'Effective core inventory')
    active_logical = set(logical) - set(inactive)
    dom_by_logical = {row['code']:dom for dom,row in expected_bindings.items()}
    allowed_sets = [set(logical), set(expected_bindings), active_logical,
                    {dom_by_logical[code] for code in active_logical}]
    check(set(core_codes) in allowed_sets, 'Effective core uses an ambiguous or invented inventory namespace')
    core_namespace = ('identity' if all(row['code']==row['domId'] for row in expected_bindings.values()) else
                      'shared-key-set' if set(logical) == set(expected_bindings) else
                      'logical' if set(core_codes) in [set(logical), active_logical] else 'publisher-dom')
    roles = record(artifact.get('roles', {}), 'Artifact roles')
    check(set(roles) <= ROLE_KEYS and all(value in logical for value in roles.values()), 'Artifact roles differ from logical inventory')
    check(len(set(roles.values())) == len(roles), 'Artifact roles must refer to distinct logical positions')
    takeover=record(config.get('options',{}).get('takeOver',{}),'Effective TakeOver configuration')
    fallback_path=None
    if takeover.get('enabled') is True:
        if takeover.get('adUnitCode') in logical:
            check(roles.get('takeoverLogicalId')==takeover['adUnitCode'],
                  'An active saved TakeOver unit needs its exact logical role')
        legacy_value=controls.get('takeOver')
        legacy_takeover=record({} if legacy_value is None else legacy_value,'Original legacy TakeOver configuration')
        fallback_value=legacy_takeover.get('codelessAdUnitPath') or 'Interstitial'
        check(isinstance(fallback_value,str),'Original Interstitial fallback path is invalid')
        fallback_value=fallback_value.strip()
        fallback_path=fallback_value if fallback_value.startswith('/') else gam_root+fallback_value
        check((takeover.get('codelessAdUnitPath') or gam_root+'Interstitial')==fallback_path,
              'Effective Interstitial fallback path differs from the original saved policy')
    required_cases = unique_strings(artifact.get('requiredCases', []), 'Required case names')
    sdk = None
    if enabled:
        reference = record(artifact.get('sdkReference'), 'Native SDK reference')
        check(reference.get('profile') in ['reference1111', 'feature1134'], 'Choose an explicit standard HTML native SDK reference')
        attest_private_reference_provenance(reference, private_reference_zip, base)
        sdk = load_sdk(Path(source['sourceRoot']), reference['profile'], private_reference_zip)
        check(reference.get('sha256') == sdk.sha256 and sorted(reference.get('modules', [])) == list(sdk.modules),
              'Fixture SDK reference differs from approved bytes/modules')
        check(raw_files['prebid.js'] == sdk.data, 'Packaged Prebid bytes differ from exact approved reference')
        _bootstrap(manifest.get('nativeBootstrap'), sdk)
        check(same(config.get('nativeBootstrap'), manifest['nativeBootstrap']), 'Config/bootstrap descriptors differ')
        build = record(manifest.get('prebidBuild'), 'Manifest native build')
        build_modules = unique_strings(build.get('modules'), 'Manifest native build modules', MODULE)
        check(build.get('version') == sdk.version and build.get('sha256') == sdk.sha256 and
              positive_integer(build.get('byteSize')) and build.get('byteSize') == len(sdk.data) and
              sorted(build_modules) == list(sdk.modules),
              'Manifest native build differs from packaged approved SDK')
        check(same(config.get('prebidBuild'), build), 'Config and manifest native build pins differ')
    else:
        check(artifact.get('sdkReference') is None and manifest.get('nativeBootstrap') is None and
              config.get('nativeBootstrap') is None and manifest.get('prebidBuild') is None and
              config.get('prebidBuild') is None, 'OFF artifact retains an active SDK/deals contract')
        for name in ['ads.js', 'ads.min.js']:
            check(b'__AD_SDK_LEASE_341' not in raw_files[name], 'OFF program includes the native SDK lease')
    acquisition = record(artifact.get('acquisition'), 'Artifact acquisition')
    check(acquisition.get('kind') in ['local-parity', 'hosted-test-original'], 'Choose an explicit artifact acquisition scope')
    zip_sha = None
    if acquisition['kind']=='hosted-test-original' or 'zip' in acquisition:
        zip_info = record(acquisition.get('zip'), 'Hosted original ZIP')
        exact(zip_info, ['path', 'sha256'], 'Hosted original ZIP')
        zip_path = resolve_path(zip_info['path'], base)
        zip_raw = read_file(zip_path, expected=zip_info['sha256'],maximum=MAX_TOTAL_BYTES+32768)
        with zipfile.ZipFile(zip_path) as archive:
            check(len(archive.namelist()) == len(expected) and
                  set(archive.namelist()) == expected, 'Hosted original ZIP CRC/inventory differs')
            check(all(not entry.is_dir() and not entry.flag_bits&1 and
                      entry.file_size==len(raw_files[entry.filename]) for entry in archive.infolist()),
                  'Original ZIP member lengths/encryption differ from the bounded executed inventory')
            check(archive.testzip() is None,'Original ZIP CRC differs')
            check(all(archive.read(name) == raw_files[name] for name in expected),
                  'Hosted original ZIP bytes differ from executed files')
        zip_sha = sha256(zip_raw)
    if acquisition['kind']=='hosted-test-original' or 'provenance' in acquisition:
        provenance, provenance_proof = proof_json(acquisition.get('provenance'), base, 'Original acquisition provenance')
        check(isinstance(provenance, (dict, list)) and provenance, 'Original acquisition provenance is empty')
    return {'key':artifact['key'], 'filesDir':str(directory), 'sourceKind':source_kind,
            'acquisition':acquisition['kind'], 'zipSha256':zip_sha, 'mode':mode,
            'effectiveConfigSha256':sha256(config_raw), 'originalSnapshotSha256':original_hash,
            'originalSnapshotFileSha256':sha256(snapshot_raw), 'runtimeSha256':pin['runtimeSha256'],
            'nativeBootstrap':manifest.get('nativeBootstrap'), 'sdkProfile':sdk.label if sdk else None,
            'sdkSha256':sdk.sha256 if sdk else None, 'roles':roles,
            'logicalBindings':{row['code']:row for row in expected_bindings.values()},
            'coreInventoryNamespace':core_namespace, 'bindingInventoryNamespace':binding_namespace,
            'fallbackGamPath':fallback_path,
            'inactiveOnly':inactive_only,
            'requiredCases':sorted(({'inactive-only-no-requests'} if inactive_only else BASE_CASES) | set(required_cases)),
            'programHashes':{name:sha256(raw_files[name]) for name in ['ads.js', 'ads.min.js']},
            'files':{name:{'sha256':sha256(raw), 'byteSize':len(raw)} for name,raw in sorted(raw_files.items())},
            'config':config, 'snapshot':snapshot, 'sdk':sdk}


def attest_fixtures(path, *, private_reference_zip=None):
    path = Path(path).resolve()
    raw = read_file(path)
    metadata = record(parsed(raw, 'Native fixture metadata'), 'Native fixture metadata')
    check(schema_one(metadata.get('schemaVersion')) and metadata.get('kind') == 'runtime341-native-fixtures',
          'Calibration/development metadata cannot qualify native runtime inputs')
    source = attest_source(metadata.get('source'), path.parent)
    inputs = metadata.get('artifacts')
    check(isinstance(inputs, list) and inputs, 'Native fixture artifact list is empty')
    artifacts = [attest_artifact(row, path.parent, source, private_reference_zip=private_reference_zip) for row in inputs]
    check(len({row['key'] for row in artifacts}) == len(artifacts), 'Native fixture keys are duplicated')
    return {'kind':'runtime341-native-input-attestation', 'schemaVersion':1,
            'runtime341Qualified':False, 'fixturesPath':str(path), 'fixturesSha256':sha256(raw),
            'source':source, 'artifacts':artifacts,
            'scope':'Registered source and original artifact inputs only; native execution is still required.'}


def public_artifact(artifact):
    """Receipts omit raw SDK and private requested/SSP configuration data."""
    return {key:value for key,value in artifact.items() if key not in ['sdk', 'config', 'snapshot']}
