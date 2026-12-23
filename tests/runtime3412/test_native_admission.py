"""Mandatory original-input admission and tamper controls; not native execution."""
import copy
import hashlib
import io
import json
import os
import tempfile
import unittest
from unittest.mock import patch
import native_admission
import zipfile
from pathlib import Path
from native_admission import admit, admit_artifact, validate_result

ROOT = Path(__file__).resolve().parents[2]
INPUTS = os.environ.get('TESSERA_3412_NATIVE_INPUTS')
if not INPUTS:
    raise RuntimeError('TESSERA_3412_NATIVE_INPUTS is mandatory; admission controls cannot skip')


class NativeAdmissionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs = json.loads(Path(INPUTS).read_text())
        cls.witness = admit(ROOT, cls.inputs)

    def test_fresh_originals_have_current_registered_component_proof(self):
        self.assertEqual(self.witness['runtimeSha256'], self.inputs['runtime']['codeSha256'])
        self.assertGreater(len(self.witness['components']), 450)

    def test_missing_input_fixture_cannot_reduce_required_coverage(self):
        value = copy.deepcopy(self.inputs)
        value['artifacts'].pop()
        with self.assertRaisesRegex(AssertionError, 'fixture inventory'):
            admit(ROOT, value)

    def test_origin_valid_but_current_committed_component_changed_rejected(self):
        actual = native_admission.git
        actual_head = actual(ROOT, 'rev-parse', 'HEAD').decode().strip()
        other_head = 'f' * 40
        component = next(row['path'] for row in self.inputs['sourceComponents'] if row['path'].startswith('worker/runtime-3412/'))
        def changed(root, *args):
            if args == ('rev-parse', 'HEAD'):
                return (other_head + '\n').encode()
            if len(args) == 2 and args[0] == 'show' and args[1].startswith(other_head + ':'):
                name = args[1].split(':', 1)[1]
                return b'coherent-other-current-runtime' if name == component else actual(root, 'show', actual_head + ':' + name)
            return actual(root, *args)
        with patch('native_admission.git', side_effect=changed):
            with self.assertRaisesRegex(AssertionError, 'runtime component differs'):
                admit(ROOT, self.inputs)

    def test_stale_component_rejected(self):
        value = copy.deepcopy(self.inputs)
        value['sourceComponents'][0]['sha256'] = '0' * 64
        with self.assertRaisesRegex(AssertionError, 'component proof'):
            admit(ROOT, value)

    def test_different_runtime_even_with_preview_label_rejected(self):
        value = copy.deepcopy(self.inputs)
        value['runtime']['codeSha256'] = '0' * 64
        with self.assertRaisesRegex(AssertionError, 'runtime differs'):
            admit(ROOT, value)

    def test_feature_sdk_cannot_be_relabelled_as_private_1111_coverage(self):
        artifact = copy.deepcopy(next(row for row in self.inputs['artifacts'] if row['key'] == 'mixed-size'))
        artifact.update(key='mixed-size-1111', privateSdk=True)
        with self.assertRaisesRegex(AssertionError, 'SDK profile'):
            admit_artifact(artifact, self.inputs['runtime'])

    def test_on_original_cannot_be_relabelled_as_off(self):
        artifact = copy.deepcopy(next(row for row in self.inputs['artifacts'] if row['key'] == 'on-automatic'))
        artifact.update(mode='off', projection='gam-only')
        with self.assertRaisesRegex(AssertionError, 'mode/projection'):
            admit_artifact(artifact, self.inputs['runtime'])

    def test_explicit_lazy_original_cannot_cover_automatic_fixture(self):
        artifact = copy.deepcopy(next(row for row in self.inputs['artifacts'] if row['key'] == 'on-explicit'))
        artifact.update(key='on-automatic', explicit=False)
        with self.assertRaisesRegex(AssertionError, 'lazy original role'):
            admit_artifact(artifact, self.inputs['runtime'])

    def test_foreign_manifest_runtime_rejected_after_coherent_rehash(self):
        artifact = copy.deepcopy(self.inputs['artifacts'][0])
        with tempfile.TemporaryDirectory() as directory:
            folder = Path(directory)
            (folder / 'snapshot.json').write_bytes((Path(artifact['folder']) / 'snapshot.json').read_bytes())
            with zipfile.ZipFile(Path(artifact['folder']) / 'original.zip') as archive:
                files = {name: archive.read(name) for name in archive.namelist()}
            manifest = json.loads(files['manifest.json'])
            manifest['runtime']['runtimeSha256'] = '0' * 64
            files['manifest.json'] = json.dumps(manifest).encode()
            buffer = io.BytesIO()
            with zipfile.ZipFile(buffer, 'w') as archive:
                for name, body in files.items():
                    archive.writestr(name, body)
                    (folder / name).write_bytes(body)
            body = buffer.getvalue()
            (folder / 'original.zip').write_bytes(body)
            artifact.update(folder=str(folder), zipSha256=hashlib.sha256(body).hexdigest(),
                files={name: {'sha256': hashlib.sha256(data).hexdigest(), 'byteSize': len(data)} for name, data in files.items()})
            with self.assertRaisesRegex(AssertionError, 'Foreign manifest/config runtime'):
                admit_artifact(artifact, self.inputs['runtime'])

    def result(self):
        return {'completed': True, 'status': 'PASS', 'engine': 'chromium', 'sourceHead': self.witness['artifactSourceHead'], 'runtimeSha256': self.witness['runtimeSha256'], 'admission': copy.deepcopy(self.witness),
                'admissionAfter': copy.deepcopy(self.witness),
                'kind': 'runtime3412-targeted-native', 'rows': [{'key': row['key'], 'program': program, 'status': 'PASS', 'engine': 'chromium'} for row in self.witness['artifacts'] if row['scenario'] not in ('tabs','lazy-lifecycle') for program in ('ads.js', 'ads.min.js')]}

    def test_missing_raw_row_rejected(self):
        value = self.result()
        value['rows'] = []
        with self.assertRaisesRegex(AssertionError, 'Missing or foreign'):
            validate_result(value, expected_rows=sum(row['scenario'] not in ('tabs','lazy-lifecycle') for row in self.witness['artifacts']) * 2, current_witness=self.witness)

    def test_foreign_result_kind_rejected(self):
        value = self.result()
        value['kind'] = 'runtime3412-unrelated-pass'
        with self.assertRaisesRegex(AssertionError, 'result scope differs'):
            validate_result(value, expected_rows=len(value['rows']), current_witness=self.witness)

    def test_generic_rows_cannot_be_relabelled_as_complete_tab_coverage(self):
        value = self.result()
        value['kind'] = 'runtime3412-fresh-actual-tab-evidence'
        with self.assertRaisesRegex(AssertionError, 'Missing or foreign'):
            validate_result(value, expected_rows=len(value['rows']), current_witness=self.witness)

    def test_foreign_top_level_engine_rejected(self):
        value = self.result()
        value['engine'] = 'unknown-browser'
        with self.assertRaisesRegex(AssertionError, 'Foreign native result engine'):
            validate_result(value, expected_rows=len(value['rows']), current_witness=self.witness)

    def test_wrong_raw_row_engine_rejected(self):
        value = self.result()
        value['rows'][-1]['engine'] = 'firefox'
        with self.assertRaisesRegex(AssertionError, 'row engine differs'):
            validate_result(value, expected_rows=len(value['rows']), current_witness=self.witness)

    def test_missing_raw_row_engine_rejected(self):
        value = self.result()
        value['rows'][0].pop('engine')
        with self.assertRaisesRegex(AssertionError, 'row engine differs'):
            validate_result(value, expected_rows=len(value['rows']), current_witness=self.witness)

    def test_changed_runner_rejected(self):
        value = self.result()
        for field in ('admission', 'admissionAfter'):
            value[field]['executedHarness']['files']['scripts/verify-runtime3412-native.py'] = '0' * 64
        with self.assertRaisesRegex(AssertionError, 'runner/helper bytes'):
            validate_result(value, expected_rows=sum(row['scenario'] not in ('tabs','lazy-lifecycle') for row in self.witness['artifacts']) * 2, current_witness=self.witness)

    def test_contradictory_row_flags_rejected(self):
        value = self.result()
        value['rows'][0]['passed'] = False
        with self.assertRaisesRegex(AssertionError, 'contradictory'):
            validate_result(value, expected_rows=len(value['rows']), current_witness=self.witness)

    def test_mid_execution_helper_change_rejected(self):
        value = self.result()
        value['admissionAfter']['executedHarness']['files'] = {}
        with self.assertRaisesRegex(AssertionError, 'during execution'):
            validate_result(value, expected_rows=sum(row['scenario'] not in ('tabs','lazy-lifecycle') for row in self.witness['artifacts']) * 2, current_witness=self.witness)


if __name__ == '__main__':
    unittest.main()
