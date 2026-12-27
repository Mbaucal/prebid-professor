"""Original package/source tamper controls, run after the fresh producer."""
import copy
import hashlib
import io
import json
import os
import tempfile
import unittest
import zipfile
from pathlib import Path
from native_admission import admit, admit_artifact

ROOT = Path(__file__).resolve().parents[2]
INPUTS = os.environ.get('TESSERA_3413_NATIVE_INPUTS')
if not INPUTS:
    raise RuntimeError('TESSERA_3413_NATIVE_INPUTS is mandatory; original admission cannot skip')


class OriginalAdmissionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs = json.loads(Path(INPUTS).read_text())
        cls.witness = admit(ROOT, cls.inputs)

    def test_fresh_sources_and_all_three_modes_are_admitted(self):
        self.assertEqual(self.witness['runtimeSha256'], self.inputs['runtime']['codeSha256'])
        self.assertEqual(len(self.witness['artifacts']), 11)
        self.assertEqual({a['mode'] for a in self.witness['artifacts']}, {'on', 'off', 'off-extended'})

    def test_missing_role_cannot_reduce_coverage(self):
        value = copy.deepcopy(self.inputs)
        value['artifacts'].pop()
        with self.assertRaisesRegex(AssertionError, 'fixture inventory'):
            admit(ROOT, value)

    def test_stale_component_and_foreign_runtime_are_rejected(self):
        for key in ('component', 'runtime'):
            value = copy.deepcopy(self.inputs)
            if key == 'component':
                value['sourceComponents'][0]['sha256'] = '0' * 64
            else:
                value['runtime']['codeSha256'] = '0' * 64
            with self.assertRaises(AssertionError):
                admit(ROOT, value)

    def test_on_original_cannot_cover_ordinary_off(self):
        artifact = copy.deepcopy(next(a for a in self.inputs['artifacts'] if a['key'] == 'lazy-on'))
        artifact.update(mode='off', projection='gam-only')
        with self.assertRaisesRegex(AssertionError, 'mode/projection'):
            admit_artifact(artifact, self.inputs['runtime'])

    def test_sdk_profile_cannot_be_relabelled(self):
        artifact = copy.deepcopy(next(a for a in self.inputs['artifacts'] if a['key'] == 'lazy-on'))
        artifact['sdkSource']['version'] = '11.11.0' if artifact['sdkSource']['version'] == '11.34.0' else '11.34.0'
        with self.assertRaisesRegex(AssertionError, 'SDK profile'):
            admit_artifact(artifact, self.inputs['runtime'])

    def test_configured_rule_control_cannot_claim_foreign_publisher_or_rule(self):
        for mutation in ('publisher', 'rule', 'archive', 'scope'):
            artifact = copy.deepcopy(next(a for a in self.inputs['artifacts'] if a['key'] == 'configured-alo-off'))
            source = artifact['ruleControl']
            if mutation == 'publisher': source['publisher'] = 'novosti'
            elif mutation == 'rule': source['lazyRules']['__BTF__']['renderMarginPx'] = 350
            elif mutation == 'archive': source['archiveSha256'] = '0' * 64
            else: source['scope'] = 'actual-publisher-source'
            with self.assertRaises(AssertionError):
                admit_artifact(artifact, self.inputs['runtime'])

    def test_foreign_manifest_runtime_rejected_after_coherent_zip_rehash(self):
        artifact = copy.deepcopy(next(a for a in self.inputs['artifacts'] if a['key'] == 'lazy-off'))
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
                for name, data in files.items():
                    archive.writestr(name, data)
                    (folder / name).write_bytes(data)
            raw = buffer.getvalue()
            (folder / 'original.zip').write_bytes(raw)
            artifact.update(folder=str(folder), zipSha256=hashlib.sha256(raw).hexdigest(),
                files={name: {'sha256': hashlib.sha256(data).hexdigest(), 'byteSize': len(data)} for name, data in files.items()})
            with self.assertRaisesRegex(AssertionError, 'Foreign manifest/config runtime'):
                admit_artifact(artifact, self.inputs['runtime'])


if __name__ == '__main__':
    unittest.main()
