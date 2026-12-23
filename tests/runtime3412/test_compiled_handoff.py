"""Corrupt compiled-only metadata; these fixtures never execute a mock or SDK."""
import copy
import json
import tempfile
import unittest
from pathlib import Path

from compiled_handoff import EXPECTED_KEYS, bind_pending_3412, digest


class CompiledHandoffTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.output = self.root / '.generated/parity'
        self.output.mkdir(parents=True)
        self.head = 'a' * 40
        source = self.root / 'worker/current.mjs'
        source.parent.mkdir()
        source.write_bytes(b'bounded test source; not a generated runtime')
        components = [{'path': 'worker/current.mjs', 'sha256': digest(source.read_bytes())}]
        code_sha = digest(json.dumps(components, separators=(',', ':')).encode())
        self.release = {'id': 'ad-runtime-3.41.2', 'version': '3.41.2', 'codeSha256': code_sha,
                        'configSchemaVersion': 1, 'channel': 'preview', 'capabilities': ['dual-mode-html'], 'sourceCommit': 'b' * 40}
        descriptor = {key: value for key, value in self.release.items() if key != 'sourceCommit'}
        refs = {}
        for name, data in [('descriptor', descriptor), ('release', self.release), ('components', components)]:
            path = self.output / ('runtime3412-source/' + name + '.json')
            path.parent.mkdir(exist_ok=True)
            path.write_text(json.dumps(data))
            refs[name] = {'path': str(path), 'sha256': digest(path.read_bytes())}
        self.fixture = {'schemaVersion': 1, 'kind': 'runtime3412-native-fixtures', 'source': {
            'runtimeId': self.release['id'], 'version': '3.41.2', 'runtimeSha256': code_sha,
            'sourceRoot': str(self.root), 'sourceHead': self.head, **refs}, 'artifacts': []}
        sdk = b'public SDK byte fixture; no execution'
        vendor = self.root / 'vendor/prebid/ad-viewability-11.34.0-1/prebid.js'
        vendor.parent.mkdir(parents=True)
        vendor.write_bytes(sdk)
        self.report = {'passed': True, 'outbound': 0, 'failures': [], 'entries': []}
        self.handoffs = []
        pin = {'schemaVersion': 1, 'runtimeId': self.release['id'], 'runtimeVersion': '3.41.2',
               'runtimeSha256': code_sha, 'configSchemaVersion': 1, 'capabilities': ['dual-mode-html']}
        for key in sorted(EXPECTED_KEYS):
            route = key.split('/')[1]
            enabled = key.startswith('html3412-prebid-')
            demand = 'prebid' if enabled else 'gam'
            kind = 'builtin-runtime-release' if route == 'saved-package' else 'builtin-runtime-candidate'
            folder = self.output / key
            folder.mkdir(parents=True)
            snapshot = json.dumps({'case': key}, sort_keys=True, separators=(',', ':')).encode()
            snapshot_path = folder / 'snapshot-source.json'
            snapshot_path.write_bytes(snapshot)
            snapshot_sha = digest(snapshot)
            mode = {'schemaVersion': 1, 'requestedPrebid': enabled, 'effectivePrebid': enabled,
                    'projection': 'native' if enabled else 'legacy-3.40.1', 'inactiveFormats': []}
            bootstrap = {'asset': 'prebid.js', 'sha256': digest(sdk), 'byteSize': len(sdk)} if enabled else None
            config = json.dumps({'runtime': pin, 'options': {'enablePrebid': enabled}, 'nativeBootstrap': bootstrap}).encode()
            contents = {'ads.js': b'original-readable', 'ads.min.js': b'original-minified', 'implementation.html': b'<div></div>', 'config.json': config}
            if enabled:
                contents['prebid.js'] = sdk
            manifest = {'kind': kind, 'runtime': pin, 'mode': mode, 'nativeBootstrap': bootstrap,
                        'configHash': digest(config) if route == 'saved-package' else snapshot_sha,
                        'files': {name: {'sha256': digest(data), 'byteSize': len(data)} for name, data in contents.items()}}
            if route == 'saved-package':
                manifest['snapshotHash'] = snapshot_sha
            contents['manifest.json'] = json.dumps(manifest).encode()
            for name, data in contents.items():
                (folder / name).write_bytes(data)
            execution = {'runtimeSha256': code_sha, 'mode': mode, 'sourceKind': kind,
                         'effectiveConfigSha256': digest(config), 'originalSnapshotSha256': snapshot_sha,
                         'nativeBootstrap': bootstrap}
            self.report['entries'].append({'dir': key, 'version': '3.41.2', 'demand': demand, 'path': route,
                                           'identical': True, 'dualHtmlCase': True, 'dualHtmlExecution': copy.deepcopy(execution),
                                           'files': {name: digest(data) for name, data in contents.items()}})
            self.handoffs.append({'dir': key, 'runtimeVersion': '3.41.2', 'runtimeSha256': code_sha,
                                  'identicalToDirect': True, 'execution': 'not-executed-in-legacy-mock', 'passed': None,
                                  'programs': ['ads.js', 'ads.min.js'], 'dualHtmlExecution': copy.deepcopy(execution)})
            self.fixture['artifacts'].append({'key': key, 'filesDir': str(folder), 'sourceKind': kind,
                'sdkReference': {'profile': 'feature1134', 'sha256': digest(sdk)} if enabled else None,
                'originalSnapshot': {'path': str(snapshot_path), 'sha256': snapshot_sha, 'digestInputPath': str(snapshot_path),
                                     'digestInputSha256': snapshot_sha, 'expectedConfigHash': snapshot_sha}})

    def verify(self):
        (self.output / 'manifest.json').write_text(json.dumps(self.report))
        (self.output / 'runtime3412-native-fixtures.json').write_text(json.dumps(self.fixture))
        return bind_pending_3412(self.handoffs, [self.release], self.output, self.root, self.head)

    def test_complete_fixed_compiled_matrix_stays_unqualified(self):
        result = self.verify()[0]
        self.assertEqual(result['variants'], 12)
        self.assertFalse(result['qualified'])
        self.assertFalse(result['fullAcceptance'])
        self.assertEqual(result['execution'], 'not-executed-in-legacy-mock')

    def test_missing_duplicated_and_foreign_fixed_rows_are_rejected(self):
        for mutate in [lambda: self.handoffs.pop(), lambda: self.handoffs.__setitem__(0, self.handoffs[1]),
                       lambda: self.handoffs[0].update(dir='foreign/row')]:
            previous = copy.deepcopy(self.handoffs)
            mutate()
            with self.assertRaises(AssertionError):
                self.verify()
            self.handoffs = previous

    def test_foreign_fixture_scope_and_stale_head_are_rejected(self):
        for field, value in [('sourceHead', 'c' * 40), ('runtimeSha256', '0' * 64), ('sourceRoot', '/elsewhere')]:
            previous = self.fixture['source'][field]
            self.fixture['source'][field] = value
            with self.assertRaises(AssertionError):
                self.verify()
            self.fixture['source'][field] = previous
        self.fixture['kind'] = 'runtime3411-native-fixtures'
        with self.assertRaises(AssertionError):
            self.verify()

    def test_reference_hash_and_actual_runtime_component_are_required(self):
        ref = self.fixture['source']['descriptor']
        original = ref['sha256']
        ref['sha256'] = '0' * 64
        with self.assertRaisesRegex(AssertionError, 'reference bytes'):
            self.verify()
        ref['sha256'] = original
        (self.root / 'worker/current.mjs').write_bytes(b'changed source')
        with self.assertRaisesRegex(AssertionError, 'component bytes'):
            self.verify()

    def test_foreign_source_reference_path_is_rejected_even_with_matching_hash(self):
        ref = self.fixture['source']['descriptor']
        copied = self.output / 'copied-descriptor.json'
        copied.write_bytes(Path(ref['path']).read_bytes())
        ref['path'] = str(copied)
        with self.assertRaisesRegex(AssertionError, 'Foreign compiled source reference'):
            self.verify()

    def test_compiled_mode_and_handoff_metadata_cannot_diverge(self):
        self.handoffs[0]['dualHtmlExecution']['mode']['effectivePrebid'] = True
        with self.assertRaisesRegex(AssertionError, 'metadata differs'):
            self.verify()

    def test_false_execution_or_qualification_claim_is_rejected(self):
        for key, value in [('execution', 'native-pass'), ('passed', True), ('qualified', True), ('fullAcceptance', True)]:
            with self.subTest(key=key):
                previous = copy.deepcopy(self.handoffs)
                self.handoffs[0][key] = value
                with self.assertRaisesRegex(AssertionError, 'relabeled'):
                    self.verify()
                self.handoffs = previous

    def test_changed_original_file_or_folder_is_rejected(self):
        original = self.report['entries'][0]
        (self.output / original['dir'] / 'ads.js').write_bytes(b'changed compiled file')
        with self.assertRaisesRegex(AssertionError, 'package bytes'):
            self.verify()

    def test_package_cannot_escape_or_replace_its_native_original(self):
        self.fixture['artifacts'][0]['filesDir'] = str(self.root)
        with self.assertRaisesRegex(AssertionError, 'folder differs'):
            self.verify()

    def test_snapshot_digest_binding_is_required(self):
        self.fixture['artifacts'][0]['originalSnapshot']['expectedConfigHash'] = '0' * 64
        with self.assertRaisesRegex(AssertionError, 'snapshot input binding'):
            self.verify()

    def test_demand_and_acquisition_route_are_checked(self):
        self.report['entries'][0]['demand'] = 'prebid'
        with self.assertRaisesRegex(AssertionError, 'mode/acquisition'):
            self.verify()

    def test_failed_generation_and_outbound_requests_cannot_be_attested(self):
        self.report['outbound'] = 1
        with self.assertRaisesRegex(AssertionError, 'generation failed'):
            self.verify()


if __name__ == '__main__':
    unittest.main()
