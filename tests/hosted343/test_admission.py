"""Boundary/tamper checks use synthetic metadata and only the checked-in public SDK."""
import base64
import copy
import hashlib
import io
import json
import sys
import unittest
import zipfile
from datetime import datetime, timezone
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).parent))
from admission import BASE, SOURCE, canonical, normalized, read_original, requested_roles, safe_receipt, sha


def fixture(role='off'):
    runtime = {'schemaVersion': 1, 'runtimeId': 'ad-runtime-3.41.3', 'runtimeVersion': '3.41.3', 'runtimeSha256': SOURCE}
    mode = {'schemaVersion': 1, 'requestedPrebid': role != 'off', 'effectivePrebid': role != 'off', 'projection': 'native' if role != 'off' else 'gam-only'}
    config = {'runtime': runtime, 'prebidBuild': None, 'core': {'bidders': [], 'sizeMapsRaw': {}, 'buildVersion': 'synthetic'},
              'options': {'enablePrebid': role != 'off'},
              'publisherBindings': {'A': {'code': 'A', 'domId': 'cms-one', 'gamPath': '/123/test/A'}}}
    descriptor, sdk = None, None
    if role != 'off':
        sdk = (ROOT/'vendor/prebid/ad-viewability-11.34.0-1/prebid.js').read_bytes()
        config['prebidBuild'] = {'version': '11.34.0', 'sha256': sha(sdk), 'byteSize': len(sdk)}
        config['core']['bidders'] = ['openx']
        descriptor = {'version': '11.34.0', 'sha256': sha(sdk), 'byteSize': len(sdk), 'asset': 'prebid.js',
                      'integrity': 'sha384-'+base64.b64encode(hashlib.sha384(sdk).digest()).decode()}
    members = {n: b'synthetic' for n in BASE - {'manifest.json'}}
    program = ('// ad-runtime-3.41.3 '+SOURCE+' '+json.dumps(descriptor)).encode()
    members['ads.js'] = members['ads.min.js'] = program
    members['config.json'] = canonical(config)
    if sdk:
        members['prebid.js'], members['deals-plan.json'] = sdk, b'{}'
    manifest = {'schemaVersion': 1, 'kind': 'builtin-runtime-candidate', 'completeRelease': False,
                'runtime': runtime, 'mode': mode, 'prebidBuild': config['prebidBuild'], 'nativeBootstrap': descriptor,
                'files': {n: {'sha256': sha(b), 'byteSize': len(b)} for n, b in members.items()}}
    members['manifest.json'] = canonical(manifest)
    output = io.BytesIO()
    with zipfile.ZipFile(output, 'w', compression=zipfile.ZIP_DEFLATED) as z:
        for n, b in members.items():
            z.writestr(n, b)
    raw = output.getvalue()
    claim = {'zipSha256': sha(raw), 'zipByteSize': len(raw), 'manifestSha256': sha(members['manifest.json']),
             'configSha256': sha(members['config.json']), 'runtime': runtime, 'mode': mode,
             'prebidBuild': config['prebidBuild'], 'nativeBootstrap': descriptor,
             'files': [{'name': n, 'sha256': sha(b), 'byteSize': len(b)} for n, b in members.items()]}
    claim['generation'] = {'receiptId': '00000000-0000-4000-8000-000000000001', 'artifactId': 'candidate-'+sha(raw),
                           'recordedAt': datetime.now(timezone.utc).isoformat(), 'configRevision': 'd'*64,
                           'runtimeSha256': SOURCE, 'operation': 'minify-builtin-candidate-download'}
    return raw, claim


class AdmissionTests(unittest.TestCase):
    def test_exact_off_and_on(self):
        for role in ('off', 'on', 'onRoundtrip'):
            raw, claim = fixture(role)
            before = bytes(raw)
            self.assertEqual(read_original(raw, claim, role)['role'], role)
            self.assertEqual(raw, before)

    def test_reject_tampered_pins(self):
        raw, base = fixture()
        changes = [('zipSha256', '0'*64), ('zipByteSize', len(raw)+1), ('manifestSha256', '0'*64),
                   ('configSha256', '0'*64), ('runtime', {**base['runtime'], 'runtimeVersion': '3.41.999'}),
                   ('mode', {**base['mode'], 'effectivePrebid': True}), ('nativeBootstrap', {})]
        for key, value in changes:
            with self.subTest(key=key), self.assertRaises((AssertionError, KeyError)):
                claim = copy.deepcopy(base)
                claim[key] = value
                read_original(raw, claim, 'off')

    def test_reject_missing_duplicate_or_changed_member_claim(self):
        raw, base = fixture()
        for mutate in ('missing', 'duplicate', 'hash', 'size'):
            claim = copy.deepcopy(base)
            if mutate == 'missing':
                claim['files'].pop()
            elif mutate == 'duplicate':
                claim['files'].append(claim['files'][0])
            elif mutate == 'hash':
                claim['files'][0]['sha256'] = '0'*64
            else:
                claim['files'][0]['byteSize'] += 1
            with self.subTest(mutate=mutate), self.assertRaises(AssertionError):
                read_original(raw, claim, 'off')

    def test_reject_unsafe_zip_member(self):
        for name in ('../escape', '/absolute', 'folder/file', 'folder/', 'ads.js'):
            raw, claim = fixture()
            output = io.BytesIO(raw)
            with zipfile.ZipFile(output, 'a') as z:
                z.writestr(name, b'x')
            raw = output.getvalue()
            claim['zipSha256'], claim['zipByteSize'] = sha(raw), len(raw)
            claim['generation']['artifactId'] = 'candidate-'+sha(raw)
            with self.subTest(name=name), self.assertRaises(AssertionError):
                read_original(raw, claim, 'off')

    def test_on_sdk_sri_is_independent_pin(self):
        raw, claim = fixture('on')
        claim['nativeBootstrap']['integrity'] = 'sha384-tampered'
        with self.assertRaises(AssertionError):
            read_original(raw, claim, 'on')

    def test_roundtrip_normalization_only_removes_identity_and_stamp(self):
        config = {'runtime': {'version': 'x'}, 'core': {'buildVersion': 'x', 'generatorProfileId': 'x', 'bidders': ['kept']},
                  'options': {'buildTimestamp': 'x'}, 'targeting': {'category': ['kept']}}
        result = normalized(config)
        self.assertEqual(result, {'core': {'bidders': ['kept']}, 'options': {}, 'targeting': {'category': ['kept']}})
        self.assertIn('runtime', config)


class PublicReceiptTests(unittest.TestCase):
    def fixture(self):
        return {'schemaVersion': 1, 'kind': 'tessera-hosted343-native-receipt', 'engine': 'chromium',
                'requestedCohort': 'dual-mode',
                'manifestSha256': 'a'*64, 'runtimeSha256': SOURCE, 'commit': 'b'*40, 'status': 'pass',
                'commandsPlanned': 2, 'commandsAttempted': 2, 'commandsPassed': 2,
                'casesTotal': 44, 'casesPassed': 44, 'casesUnavailable': 4, 'proofSha256': 'c'*64}

    def test_safe_receipt(self):
        self.assertEqual(safe_receipt(self.fixture()), self.fixture())

    def test_no_private_fields_or_untyped_values(self):
        for key, value in [('url', 'https://private.invalid/?token=x'), ('error', '/private/config.json'),
                           ('config', {'private': True}), ('sdk', b'private')]:
            receipt = self.fixture()
            receipt[key] = value
            with self.subTest(key=key), self.assertRaises(AssertionError):
                safe_receipt(receipt)
        for key, value in [('casesPassed', True), ('engine', 'private-site'), ('status', 'PASS'), ('commit', 'bad'),
                           ('runtimeSha256', 'd'*64), ('commandsPassed', 1), ('casesPassed', 43), ('requestedCohort', 'all-sites')]:
            receipt = self.fixture()
            receipt[key] = value
            with self.subTest(key=key), self.assertRaises(AssertionError):
                safe_receipt(receipt)


class PartialCohortTests(unittest.TestCase):
    def test_explicit_off_only_and_dual_mode(self):
        for roles in ({'off'}, {'on', 'off'}, {'on', 'off', 'onRoundtrip'}):
            cohort = 'adx-only' if roles == {'off'} else 'dual-mode'
            value = {'inputs': {r: {} for r in roles}, 'requestedCohort': cohort,
                     'modeCoverage': {'adx': True, 'prebid': cohort == 'dual-mode'}}
            self.assertEqual(requested_roles(value), roles)

    def test_missing_off_or_relabeling_partial_as_prebid_rejected(self):
        for roles in ({'on'}, {'off', 'onRoundtrip'}, set(), {'unknown'}):
            with self.subTest(roles=roles), self.assertRaises(AssertionError):
                requested_roles({'inputs': {r: {} for r in roles}, 'requestedCohort': 'adx-only',
                                 'modeCoverage': {'adx': True, 'prebid': False}})
        for cohort, coverage in [('dual-mode', {'adx': True, 'prebid': True}), ('adx-only', {'adx': True, 'prebid': True})]:
            with self.subTest(cohort=cohort), self.assertRaises(AssertionError):
                requested_roles({'inputs': {'off': {}}, 'requestedCohort': cohort, 'modeCoverage': coverage})

    def test_reader_refuses_partial_or_missing_matrix(self):
        sys.path.insert(0, str(ROOT/'tests/runtime341'))
        from receipts import validate
        value = {'kind': 'tessera-hosted343-private-native', 'completed': True, 'status': 'PASS', 'engine': 'chromium',
                 'commit': 'b'*40, 'runtimeSha256': SOURCE,
                 'manifestSha256': 'a'*64, 'sourceComponents': {}, 'sourceComponentsAfter': {},
                 'requestedCohort': 'adx-only', 'modeCoverage': {'adx': True, 'prebid': False}, 'fullAcceptance': False,
                 'rows': []}
        with self.assertRaises(AssertionError):
            validate(value, {'off': {'manifest': {'runtime': {'runtimeSha256': SOURCE}}}}, 'a'*64, 'chromium', {}, 'b'*40)
        value['requestedCohort'] = 'dual-mode'
        with self.assertRaises(AssertionError):
            validate(value, {'off': {'manifest': {'runtime': {'runtimeSha256': SOURCE}}}}, 'a'*64, 'chromium', {}, 'b'*40)

    def test_reader_refuses_runtime_or_commit_relabel(self):
        sys.path.insert(0, str(ROOT/'tests/runtime341'))
        from receipts import validate
        base = {'kind': 'tessera-hosted343-private-native', 'completed': True, 'status': 'PASS', 'engine': 'chromium',
                'manifestSha256': 'a'*64, 'commit': 'b'*40, 'runtimeSha256': SOURCE}
        for key, value in [('commit', 'c'*40), ('runtimeSha256', 'd'*64)]:
            changed = {**base, key: value}
            with self.subTest(key=key), self.assertRaisesRegex(AssertionError, 'RESULT_LABEL_BINDING'):
                validate(changed, {'off': {'manifest': {'runtime': {'runtimeSha256': SOURCE}}}}, 'a'*64, 'chromium', {}, 'b'*40)


if __name__ == '__main__':
    unittest.main()
