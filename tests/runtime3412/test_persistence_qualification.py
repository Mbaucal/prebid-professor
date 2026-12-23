"""Mandatory real-receipt gate and coherently rehashed negative controls."""
import copy
import hashlib
import json
import os
import subprocess
import tempfile
import unittest
from pathlib import Path
from persistence_qualification import qualify

ROOT = Path(__file__).resolve().parents[2]
REPO = ROOT
RECEIPT = os.environ.get('TESSERA_3412_PERSISTENCE_RECEIPT')
if not RECEIPT:
    raise RuntimeError('TESSERA_3412_PERSISTENCE_RECEIPT is required; this gate cannot skip')


class PersistenceTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.receipt = json.loads(Path(RECEIPT).read_text())
        cls.head = subprocess.check_output(['git', '-C', str(REPO), 'rev-parse', 'HEAD']).decode().strip()
        manifest = (REPO / '.generated/runtime-3412-manifest.mjs').read_text()
        cls.runtime = json.loads(manifest.split('export const descriptor=', 1)[1].split(';', 1)[0])['codeSha256']

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.base = Path(self.temp.name)
        self.value = copy.deepcopy(self.receipt)
        self.sequence = 0

    def tearDown(self):
        self.temp.cleanup()

    def write(self, value):
        self.sequence += 1
        path = self.base / (str(self.sequence) + '.json')
        raw = (json.dumps(value, indent=2) + '\n').encode()
        path.write_bytes(raw)
        return {'path': str(path), 'sha256': hashlib.sha256(raw).hexdigest()}

    def verify(self):
        return qualify(self.write(self.value)['path'], root=REPO, expected_head=self.head, expected_runtime=self.runtime)

    def change_state(self, refs, edit):
        snapshot = json.loads(Path(refs['snapshot']['path']).read_text())
        rows = json.loads(Path(refs['rows']['path']).read_text())
        config = json.loads(snapshot['config']['config_json'])
        edit(config)
        snapshot['config']['config_json'] = json.dumps(config, separators=(',', ':'))
        rows['snapshot'] = copy.deepcopy(snapshot)
        rows['config'] = copy.deepcopy(config)
        rows['configRow']['config_json'] = snapshot['config']['config_json']
        return {'snapshot': self.write(snapshot), 'config': self.write(config), 'rows': self.write(rows)}

    def test_current_receipt_and_eight_originals_pass(self):
        result = self.verify()
        self.assertEqual(result['originalPackages'], 8)
        self.assertFalse(result['nativeAcceptance'])

    def test_old_platform_receipt_same_runtime_cannot_pass(self):
        self.value['source']['sourceHead'] = '0' * 40
        with self.assertRaisesRegex(AssertionError, 'Stale platform'):
            self.verify()

    def test_forged_runtime_hash_rejected(self):
        self.value['source']['runtimeSha256'] = '0' * 64
        with self.assertRaisesRegex(AssertionError, 'Stale platform/runtime'):
            self.verify()

    def test_harness_rebinding_does_not_accept_old_source(self):
        self.value['harness']['sourceHead'] = '0' * 40
        with self.assertRaisesRegex(AssertionError, 'Stale platform'):
            self.verify()

    def test_missing_source_input_rejected(self):
        self.value['harness']['files'].pop('worker/prebid-mode.ts')
        with self.assertRaisesRegex(AssertionError, 'closure differs'):
            self.verify()

    def test_extra_memo_field_is_not_blanket_normalized_away(self):
        step = self.value['cases'][0]['operations'][1]
        step['after'] = self.change_state(step['after'], lambda c: c['builtinRuntimePrebidIntent'].update(unrequested='bad'))
        with self.assertRaisesRegex(AssertionError, 'Unrequested saved config change'):
            self.verify()

    def test_unrelated_inventory_setting_change_rejected_after_rehash(self):
        step = self.value['cases'][0]['operations'][1]
        step['after'] = self.change_state(step['after'], lambda c: c.update(savedPublisherTargeting={}))
        with self.assertRaisesRegex(AssertionError, 'Unrequested saved config change'):
            self.verify()

    def test_absent_user_id_must_stay_absent(self):
        step = self.value['cases'][0]['operations'][1]
        step['after'] = self.change_state(step['after'], lambda c: c.update(userSync=False))
        with self.assertRaisesRegex(AssertionError, 'Unrequested saved config change'):
            self.verify()

    def test_wrong_runtime_and_incomplete_receipts_rejected(self):
        for change in [{'completed': False}, {'kind': 'runtime341-platform-persistence'}]:
            self.value = {**self.receipt, **change}
            with self.assertRaises(AssertionError):
                self.verify()

    def test_active_release_change_rejected(self):
        self.value['cases'][0]['channelsAfter'] = [{'id': 'new-active'}]
        with self.assertRaisesRegex(AssertionError, 'Active channels'):
            self.verify()

    def test_original_zip_hash_cannot_be_relabelled(self):
        self.value['cases'][0]['packages'][0]['zip']['sha256'] = '0' * 64
        with self.assertRaisesRegex(AssertionError, 'Raw evidence hash'):
            self.verify()


if __name__ == '__main__':
    unittest.main()
