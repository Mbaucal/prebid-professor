"""Mutate actual compiled originals; never execute a browser, GPT or the SDK."""
import copy
import base64
import hashlib
import json
import os
import shutil
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
from compiled_html3414_preview4_handoff import EXPECTED_KEYS, SOURCE_SHA256, bind_pending_3414_preview4, digest


class CurrentCompiledHandoff(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.original = Path(os.environ.get('TESSERA_3414_PREVIEW4_PARITY_OUTPUT', ROOT / '.generated/generation-parity-preview4')).resolve()
        cls.head = subprocess.check_output(['git', 'rev-parse', 'HEAD'], cwd=ROOT, text=True).strip()
        cls.registry = json.loads((ROOT / 'worker/runtime/runtime-releases.json').read_text())
        fixture = json.loads((cls.original / 'runtime3414-preview4-native-fixtures.json').read_text())
        assert fixture['source']['sourceHead'] == cls.head, 'Regenerate compiled originals for the current checkout before these mutation controls.'

    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.output = Path(self.temporary.name) / 'parity'
        self.output.mkdir()
        self.report = json.loads((self.original / 'manifest.json').read_text())
        self.report['entries'] = [row for row in self.report['entries'] if row['version'] == '3.41.4-preview.4']
        assert len(self.report['entries']) == 12, 'Use all twelve exact current compiled originals.'
        self.fixture = json.loads((self.original / 'runtime3414-preview4-native-fixtures.json').read_text())
        # The full CI output also contains every historical program. Mutations
        # need only the twelve current originals and their exact input/proof files.
        shutil.copytree(self.original / 'runtime3414-preview4-source', self.output / 'runtime3414-preview4-source')
        for entry in self.report['entries']:
            if entry['version'] == '3.41.4-preview.4':
                shutil.copytree(self.original / entry['dir'], self.output / entry['dir'])
        for artifact in self.fixture['artifacts']:
            for field in ['path', 'digestInputPath']:
                source = Path(artifact['originalSnapshot'][field])
                target = self.output / source.relative_to(self.original)
                target.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(source, target)

        def relocate(value):
            if isinstance(value, dict):
                return {key: relocate(item) for key, item in value.items()}
            if isinstance(value, list):
                return [relocate(item) for item in value]
            if isinstance(value, str) and value.startswith(str(self.original) + os.sep):
                return str(self.output) + value[len(str(self.original)):]
            return value
        self.fixture = relocate(self.fixture)
        self.handoffs = [{'dir': row['dir'], 'runtimeVersion': row['version'],
                         'runtimeSha256': row['dualHtmlExecution']['runtimeSha256'],
                         'identicalToDirect': row['identical'], 'programs': ['ads.js', 'ads.min.js'],
                         'dualHtmlExecution': copy.deepcopy(row['dualHtmlExecution']),
                         'execution': 'not-executed-in-legacy-mock', 'passed': None}
                        for row in self.report['entries'] if row['version'] == '3.41.4-preview.4']

    def verify(self):
        (self.output / 'manifest.json').write_text(json.dumps(self.report))
        (self.output / 'runtime3414-preview4-native-fixtures.json').write_text(json.dumps(self.fixture))
        return bind_pending_3414_preview4(self.handoffs, self.registry, self.output, ROOT, self.head)

    def replace_program(self, entry, name, replace):
        folder = self.output / entry['dir']
        path = folder / name
        raw = replace(path.read_bytes())
        path.write_bytes(raw)
        manifest = json.loads((folder / 'manifest.json').read_text())
        manifest['files'][name].update(sha256=digest(raw), byteSize=len(raw))
        manifest_raw = json.dumps(manifest).encode()
        (folder / 'manifest.json').write_bytes(manifest_raw)
        entry['files'].update({name: digest(raw), 'manifest.json': digest(manifest_raw)})

    def rewrite_metadata(self, entry, mutate):
        folder = self.output / entry['dir']
        manifest = json.loads((folder / 'manifest.json').read_text())
        config = json.loads((folder / 'config.json').read_text())
        mutate(manifest, config)
        raw = json.dumps(config).encode()
        (folder / 'config.json').write_bytes(raw)
        manifest['files']['config.json'].update(sha256=digest(raw), byteSize=len(raw))
        if entry['path'] == 'saved-package':
            manifest['configHash'] = digest(raw)
        manifest_raw = json.dumps(manifest).encode()
        (folder / 'manifest.json').write_bytes(manifest_raw)
        entry['files'].update({'config.json': digest(raw), 'manifest.json': digest(manifest_raw)})
        entry['dualHtmlExecution'].update(nativeBootstrap=copy.deepcopy(manifest['nativeBootstrap']), effectiveConfigSha256=digest(raw))
        next(row for row in self.handoffs if row['dir'] == entry['dir'])['dualHtmlExecution'] = copy.deepcopy(entry['dualHtmlExecution'])

    def test_exact_twelve_current_originals_remain_compiled_only(self):
        self.assertEqual({row['dir'] for row in self.handoffs}, EXPECTED_KEYS)
        result = self.verify()[0]
        self.assertEqual(result['runtimeSha256'], SOURCE_SHA256)
        self.assertEqual(result['variants'], 12)
        self.assertIs(result['qualified'], False)
        self.assertIs(result['fullAcceptance'], False)
        self.assertEqual(result['execution'], 'not-executed-in-legacy-mock')

    def test_missing_duplicate_foreign_and_all_missing_handoffs_fail(self):
        for mutate in [lambda rows: rows.pop(), lambda rows: rows.__setitem__(0, rows[1]),
                       lambda rows: rows[0].update(dir='foreign/row'), lambda rows: rows.clear()]:
            previous = copy.deepcopy(self.handoffs)
            mutate(self.handoffs)
            with self.assertRaises(AssertionError):
                self.verify()
            self.handoffs = previous

    def test_native_and_whole_release_claims_cannot_be_added(self):
        for key, value in [('execution', 'native-pass'), ('passed', True), ('qualified', True), ('fullAcceptance', True)]:
            previous = copy.deepcopy(self.handoffs)
            self.handoffs[0][key] = value
            with self.assertRaisesRegex(AssertionError, 'relabeled'):
                self.verify()
            self.handoffs = previous

    def test_old_source_scope_and_stale_head_are_rejected(self):
        for field, value in [('sourceHead', '0' * 40), ('runtimeSha256', '0' * 64), ('runtimeId', 'ad-runtime-3.41.2')]:
            previous = self.fixture['source'][field]
            self.fixture['source'][field] = value
            with self.assertRaises(AssertionError):
                self.verify()
            self.fixture['source'][field] = previous
        self.fixture['kind'] = 'runtime3412-native-fixtures'
        with self.assertRaisesRegex(AssertionError, 'Foreign compiled fixture scope'):
            self.verify()

    def test_source_reference_and_component_inventory_are_bound(self):
        reference = self.fixture['source']['components']
        path = Path(reference['path'])
        components = json.loads(path.read_text())
        self.assertEqual(len(components), 564)
        self.assertEqual(sum(row['path'] != 'reference391.mjs' for row in components), 552)
        path.write_text(json.dumps(components[:-1]))
        reference['sha256'] = digest(path.read_bytes())
        with self.assertRaisesRegex(AssertionError, 'component digest'):
            self.verify()

    def test_foreign_reference_or_original_folder_cannot_be_substituted(self):
        previous = self.fixture['source']['descriptor']['path']
        self.fixture['source']['descriptor']['path'] = str(ROOT / '.generated/reference391.mjs')
        with self.assertRaises(AssertionError):
            self.verify()
        self.fixture['source']['descriptor']['path'] = previous
        self.fixture['artifacts'][0]['filesDir'] = str(ROOT)
        with self.assertRaisesRegex(AssertionError, 'folder differs'):
            self.verify()

    def test_mode_or_program_contract_retag_cannot_match_another_projection(self):
        self.handoffs[0]['dualHtmlExecution']['mode']['projection'] = 'native'
        with self.assertRaisesRegex(AssertionError, 'metadata differs'):
            self.verify()

    def test_actual_gpt_helper_must_survive_rehash(self):
        entry = self.report['entries'][0]
        self.replace_program(entry, 'ads.min.js', lambda raw: raw.replace(b'adGpt534', b'adOld534'))
        with self.assertRaisesRegex(AssertionError, 'inspection failed'):
            self.verify()

    def test_actual_current_ab_context_is_checked_after_consistent_file_rehash(self):
        entry = next(row for row in self.report['entries'] if row.get('demand') == 'prebid')
        self.replace_program(entry, 'ads.min.js', lambda raw: raw.replace(b'__AD_AB_SDK_3414_PREVIEW4', b'__AD_AB_SDK_3414_PREVIEW3'))
        with self.assertRaisesRegex(AssertionError, 'inspection failed'):
            self.verify()

    def test_automatic_factory_is_checked_in_both_programs_after_rehash(self):
        entry = next(row for row in self.report['entries'] if row.get('demand') == 'gam' and row['takeover'] == 'none')
        self.replace_program(entry, 'ads.js', lambda raw: raw.replace(b'createGamAutomaticLazy3413', b'createGamAutomaticLazy3412'))
        with self.assertRaisesRegex(AssertionError, 'inspection failed'):
            self.verify()

    def test_current_cmp_factory_is_checked_after_consistent_file_rehash(self):
        entry = self.report['entries'][0]
        self.replace_program(entry, 'ads.min.js', lambda raw: raw.replace(b'createConsentLifecycle3414', b'createConsentLifecycle3413'))
        with self.assertRaisesRegex(AssertionError, 'inspection failed'):
            self.verify()

    def test_deferred_discovery_cannot_be_removed_after_consistent_file_rehash(self):
        entry = self.report['entries'][0]
        def consume_wake(raw):
            # The deferred discovery wake: a layout pass that finds a changed
            # host must wake recovery, not only an explicit forced wake.
            self.assertEqual(raw.count(b'if (changed || forceWake) {'), 1)
            changed = raw.replace(b'if (changed || forceWake) {', b'if (forceWake) {')
            self.assertNotEqual(changed, raw)
            return changed
        self.replace_program(entry, 'ads.js', consume_wake)
        with self.assertRaisesRegex(AssertionError, 'inspection failed'):
            self.verify()

    def test_sticky_refresh_recheck_cannot_be_removed_after_consistent_file_rehash(self):
        entry = self.report['entries'][0]
        def drop_recheck(raw):
            # The reviewed bounded re-check after a pausing geometry sample.
            self.assertEqual(raw.count(b'if (!was || r.inView) return;'), 1)
            changed = raw.replace(b'if (!was || r.inView) return;', b'return;')
            self.assertNotEqual(changed, raw)
            return changed
        self.replace_program(entry, 'ads.js', drop_recheck)
        with self.assertRaisesRegex(AssertionError, 'inspection failed'):
            self.verify()

    def test_sticky_refresh_recheck_cannot_cancel_an_inherited_retry_after_consistent_file_rehash(self):
        entry = self.report['entries'][0]
        def share_retry(raw):
            # The re-check keeps its own timer; the inherited retry (gap,
            # visibility, startup) must stay exactly as scheduled.
            self.assertEqual(raw.count(b'clearTimeout(r.recheck);'), 1)
            changed = raw.replace(b'clearTimeout(r.recheck);', b'clearTimeout(r.retry);')
            self.assertNotEqual(changed, raw)
            return changed
        self.replace_program(entry, 'ads.js', share_retry)
        with self.assertRaisesRegex(AssertionError, 'inspection failed'):
            self.verify()

    def test_actual_sdk_bytes_and_sri_remain_required(self):
        entry = next(row for row in self.report['entries'] if row.get('demand') == 'prebid')
        folder = self.output / entry['dir']
        sdk = b'synthetic SDK must not enter a current compiled original'
        (folder / 'prebid.js').write_bytes(sdk)
        entry['files']['prebid.js'] = digest(sdk)
        artifact = next(row for row in self.fixture['artifacts'] if row['key'] == entry['dir'])
        artifact['sdkReference']['sha256'] = digest(sdk)
        def mutate(manifest, config):
            manifest['files']['prebid.js'].update(sha256=digest(sdk), byteSize=len(sdk))
            for value in [manifest, config]:
                value['prebidBuild'].update(sha256=digest(sdk), byteSize=len(sdk))
                value['nativeBootstrap'].update(sha256=digest(sdk), byteSize=len(sdk), integrity='sha384-' + base64.b64encode(hashlib.sha384(sdk).digest()).decode())
        self.rewrite_metadata(entry, mutate)
        with self.assertRaisesRegex(AssertionError, 'actual checked build'):
            self.verify()

    def test_consistently_rehashed_missing_member_still_fails(self):
        entry = self.report['entries'][0]
        del entry['files']['README.txt']
        def remove_member(manifest, _config):
            del manifest['files']['README.txt']
        self.rewrite_metadata(entry, remove_member)
        with self.assertRaisesRegex(AssertionError, 'inspection failed'):
            self.verify()

    def test_consistently_rehashed_wrong_sri_still_fails(self):
        entry = next(row for row in self.report['entries'] if row.get('demand') == 'prebid')
        def wrong_sri(manifest, config):
            manifest['nativeBootstrap']['integrity'] = config['nativeBootstrap']['integrity'] = 'sha384-' + 'A' * 64
        self.rewrite_metadata(entry, wrong_sri)
        with self.assertRaisesRegex(AssertionError, 'SRI differs'):
            self.verify()

    def test_snapshot_binding_or_failed_compilation_cannot_be_admitted(self):
        self.fixture['artifacts'][0]['originalSnapshot']['expectedConfigHash'] = '0' * 64
        with self.assertRaisesRegex(AssertionError, 'snapshot input binding'):
            self.verify()
        self.report['outbound'] = 1
        with self.assertRaisesRegex(AssertionError, 'generation failed'):
            self.verify()


if __name__ == '__main__':
    unittest.main()
