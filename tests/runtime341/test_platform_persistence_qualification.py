"""Evidence-negative controls; real original persistence receipt is explicit."""
import copy
import hashlib
import json
import os
import tempfile
import unittest
from pathlib import Path

from artifact_attestation import AttestationError
from platform_persistence_qualification import qualify_runtime341_persistence

RECEIPT = os.environ.get('TESSERA_341_PERSISTENCE_RECEIPT')


@unittest.skipUnless(RECEIPT, 'Set TESSERA_341_PERSISTENCE_RECEIPT to the genuine registered-service receipt')
class PersistenceQualificationTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.receipt = json.loads(Path(RECEIPT).read_text())
        cls.runtime = cls.receipt['source']['runtimeSha256']
        cls.head = cls.receipt['source']['sourceHead']

    def setUp(self):
        self.temp = tempfile.TemporaryDirectory(prefix='runtime341-persistence-negative-')
        self.root = Path(self.temp.name); self.sequence = 0
        self.value = copy.deepcopy(self.receipt)

    def tearDown(self): self.temp.cleanup()

    def write(self, value):
        self.sequence += 1; path = self.root / ('input-'+str(self.sequence)+'.json')
        raw = (json.dumps(value, indent=2)+'\n').encode(); path.write_bytes(raw)
        return {'path':str(path), 'sha256':hashlib.sha256(raw).hexdigest()}

    def qualify(self, value=None, **kwargs):
        return qualify_runtime341_persistence(self.write(self.value if value is None else value)['path'],
            kwargs.get('runtime', self.runtime), kwargs.get('head', self.head))

    def change_state_config(self, refs, edit):
        snapshot = json.loads(Path(refs['snapshot']['path']).read_text())
        rows = json.loads(Path(refs['rows']['path']).read_text())
        config = json.loads(snapshot['config']['config_json']); edit(config)
        snapshot['config']['config_json'] = json.dumps(config, separators=(',', ':'))
        rows['snapshot'] = copy.deepcopy(snapshot); rows['config'] = copy.deepcopy(config)
        rows['configRow']['config_json'] = snapshot['config']['config_json']
        return {'snapshot':self.write(snapshot), 'config':self.write(config), 'rows':self.write(rows)}

    def test_actual_original_receipt_passes_with_explicit_bounded_scope(self):
        result = self.qualify()
        self.assertEqual(result['status'], 'PASS'); self.assertEqual(result['rawReferenceCount'], 197)
        self.assertEqual(result['uniqueRawFiles'], 181)
        self.assertFalse(result['runtime341Qualified']); self.assertFalse(result['fullAcceptance'])
        self.assertEqual([case['originalPackages'] for case in result['cases']], [4, 4])
        for case in result['cases']:
            self.assertEqual(case['historicalEvidence']['kind'], 'committed-harness-post-download-assertion')
            self.assertFalse(case['historicalEvidence']['rawAfterAcquisitionPresent'])

    def test_incomplete_and_relabeled_receipts_are_rejected(self):
        for field, value in [('status', 'FAIL'), ('completed', False), ('scope', 'native-release'), ('kind', 'calibration')]:
            with self.subTest(field=field):
                changed = copy.deepcopy(self.receipt); changed[field] = value
                with self.assertRaises(AttestationError): self.qualify(changed)

    def test_expected_runtime_and_committed_head_are_caller_bound(self):
        with self.assertRaises(AttestationError): self.qualify(runtime='0'*64)
        with self.assertRaises(AttestationError): self.qualify(head='0'*40)

    def test_missing_case_operation_order_or_extra_package_is_rejected(self):
        changes = []
        value = copy.deepcopy(self.receipt); value['cases'].pop(); changes.append(value)
        value = copy.deepcopy(self.receipt); value['cases'][0]['operations'][3:5] = reversed(value['cases'][0]['operations'][3:5]); changes.append(value)
        value = copy.deepcopy(self.receipt); value['artifacts'].append(copy.deepcopy(value['artifacts'][0])); changes.append(value)
        for value in changes:
            with self.subTest():
                with self.assertRaises(AttestationError): self.qualify(value)

    def test_raw_evidence_hash_cannot_be_replaced_by_claimed_pass(self):
        self.value['cases'][0]['operations'][3]['request']['sha256'] = '0'*64
        with self.assertRaises(AttestationError): self.qualify()

    def test_absent_user_sync_cannot_be_initialized_even_with_coherent_fresh_state_hashes(self):
        step = self.value['cases'][0]['operations'][3]
        step['after'] = self.change_state_config(step['after'], lambda config:config.update(userSync=False))
        with self.assertRaisesRegex(AttestationError, 'Absent userSync'): self.qualify()

    def test_false_user_sync_cannot_be_replaced_by_an_object_with_fresh_state_hashes(self):
        step = self.value['cases'][1]['operations'][3]
        step['after'] = self.change_state_config(step['after'], lambda config:config.update(userSync={'syncEnabled':False}))
        with self.assertRaisesRegex(AttestationError, 'Explicit false userSync'): self.qualify()

    def test_d1_inventory_and_snapshot_must_be_independently_consistent(self):
        step = self.value['cases'][0]['operations'][3]
        rows = json.loads(Path(step['after']['rows']['path']).read_text())
        rows['units'][0]['code'] = 'recreated-unit'
        step['after']['rows'] = self.write(rows)
        with self.assertRaisesRegex(AttestationError, 'D1 row projection differs: units'): self.qualify()

    def test_current_channels_cannot_change(self):
        self.value['cases'][0]['channelsAfter'] = [{'id':'new-active', 'status':'production', 'published_at':'2026-12-21'}]
        with self.assertRaisesRegex(AttestationError, 'Active channels changed'): self.qualify()

    def test_owned_current_build_row_cannot_point_at_a_foreign_object(self):
        refs = self.value['cases'][0]['initial']
        snapshot = json.loads(Path(refs['snapshot']['path']).read_text())
        rows = json.loads(Path(refs['rows']['path']).read_text())
        snapshot['prebidBuilds'][0]['file_key'] = 'publishers/foreign/prebid.js'
        rows['builds'][0]['file_key'] = 'publishers/foreign/prebid.js'
        rows['snapshot'] = copy.deepcopy(snapshot)
        self.value['cases'][0]['initial'] = {**refs, 'snapshot':self.write(snapshot), 'rows':self.write(rows)}
        with self.assertRaisesRegex(AttestationError, 'Retained owned current SDK row'): self.qualify()

    def test_historical_final_reread_assertion_cannot_be_omitted(self):
        self.value['cases'][0]['historicalPackage']['unchanged'] = False
        with self.assertRaisesRegex(AttestationError, 'Historical package final reread'): self.qualify()

    def test_main_original_generation_cannot_be_relabeled_as_activation(self):
        package = self.value['cases'][0]['packages'][0]
        generation = json.loads(Path(package['generation']['path']).read_text())
        generation['response']['release']['status'] = 'production'
        changed = self.write(generation); package['generation'] = changed
        artifact = next(row for row in self.value['artifacts'] if row['key'] == package['artifactKey'])
        artifact['acquisition']['provenance'] = changed
        with self.assertRaisesRegex(AttestationError, 'activated/rebound'): self.qualify()


if __name__ == '__main__': unittest.main()
