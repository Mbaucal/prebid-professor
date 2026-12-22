"""Mandatory fresh-cache original admission, separate from native execution."""
import copy
import json
import os
import unittest
from pathlib import Path
from native_admission import admit, admit_artifact

ROOT = Path(__file__).resolve().parents[2]
INPUTS = os.environ.get('TESSERA_3411_CACHE_INPUTS')
if not INPUTS:
    raise RuntimeError('TESSERA_3411_CACHE_INPUTS is mandatory; cache admission cannot skip')


class CacheAdmissionTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs = json.loads(Path(INPUTS).read_text())

    def test_complete_current_source_cache_originals_pass(self):
        witness = admit(ROOT, self.inputs)
        self.assertEqual(witness['matrix'], 'cache-peer')
        self.assertIn(len(witness['artifacts']), (9, 18))

    def test_missing_cache_role_rejected(self):
        value = copy.deepcopy(self.inputs)
        value['artifacts'].pop()
        with self.assertRaisesRegex(AssertionError, 'cache fixture inventory'):
            admit(ROOT, value)

    def test_cache_role_label_cannot_replace_another_role(self):
        value = copy.deepcopy(self.inputs)
        value['artifacts'][0]['scenario'] = 'valid-deal'
        with self.assertRaisesRegex(AssertionError, 'Cache native fixture role'):
            admit(ROOT, value)

    def test_cache_on_original_cannot_be_relabelled_as_off(self):
        artifact = copy.deepcopy(self.inputs['artifacts'][0])
        artifact['mode'] = 'off'
        with self.assertRaisesRegex(AssertionError, 'mode/projection'):
            admit_artifact(artifact, self.inputs['runtime'])

    def test_public_sdk_cannot_count_as_private_sdk(self):
        artifact = copy.deepcopy(next(row for row in self.inputs['artifacts'] if row['key'] == '1134-reuse'))
        artifact.update(key='1111-reuse', privateSdk=True)
        with self.assertRaisesRegex(AssertionError, 'SDK profile'):
            admit_artifact(artifact, self.inputs['runtime'])


if __name__ == '__main__':
    unittest.main()
