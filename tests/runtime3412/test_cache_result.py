"""Independent raw-cache result corruption controls, using actual native rows."""
import copy
import json
import os
import unittest
from pathlib import Path
from native_admission import admit, validate_result

ROOT = Path(__file__).resolve().parents[2]
INPUTS = os.environ.get('TESSERA_3412_CACHE_INPUTS')
RESULT = os.environ.get('TESSERA_3412_CACHE_RESULT')
if not INPUTS or not RESULT:
    raise RuntimeError('Actual TESSERA_3412_CACHE_INPUTS and CACHE_RESULT are required')


class CacheResultTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.inputs = json.loads(Path(INPUTS).read_text())
        cls.original = json.loads(Path(RESULT).read_text())
        cls.witness = admit(ROOT, cls.inputs)

    def setUp(self):
        self.value = copy.deepcopy(self.original)

    def verify(self):
        validate_result(self.value, expected_rows=len(self.inputs['artifacts']) * 2, current_witness=self.witness)

    def row(self, scenario):
        return next(row for row in self.value['rows'] if row['key'] == '1134-' + scenario and row['program'] == 'ads.js')

    def primary(self, scenario):
        return next(entry for wire in self.row(scenario)['wire'] if wire['stage'] == 'refresh' for entry in wire['entries'] if entry['wirePath'].endswith('/CustomPrimary'))

    def test_genuine_complete_cache_result_passes(self):
        self.verify()

    def test_missing_raw_case_rejected(self):
        self.value['rows'].pop()
        with self.assertRaisesRegex(AssertionError, 'Missing or foreign'):
            self.verify()

    def test_invalid_bidder_selector_cannot_hide_beside_valid_cached_winner(self):
        self.primary('reuse')['targeting']['hb_adid_pubmatic'] = ['unbound-invalid-fresh-selector']
        with self.assertRaisesRegex(AssertionError, 'Cached primary leaked invalid'):
            self.verify()

    def test_invalid_fresh_deal_key_cannot_leak_beside_cached_winner(self):
        self.primary('invalid-deal')['targeting']['hb_deal_pubmatic'] = ['qa-native-deal']
        with self.assertRaisesRegex(AssertionError, 'Invalid fresh deal targeting leaked'):
            self.verify()

    def test_valid_fresh_deal_key_must_be_preserved(self):
        self.primary('valid-deal')['targeting'].pop('hb_deal')
        with self.assertRaisesRegex(AssertionError, 'Valid lower-price fresh deal'):
            self.verify()

    def test_zero_deal_native_targeting_cannot_be_replaced_by_cached_reserve(self):
        row = self.row('zero-deal')
        self.primary('zero-deal')['targeting']['hb_adid'] = [row['initialReserves']['Primary']['adId']]
        with self.assertRaisesRegex(AssertionError, 'Zero-deal native selectors'):
            self.verify()

    def test_plain_zero_cannot_replace_eligible_cached_reserve(self):
        self.primary('plain-zero')['targeting']['hb_adid'] = ['invalid-plain-zero-selector']
        with self.assertRaisesRegex(AssertionError, 'Eligible unused reserve'):
            self.verify()

    def test_zero_deal_requires_actual_native_deal_id(self):
        for bid in self.row('zero-deal')['nativeZeroEvidence']:
            bid['lookupDealId'] = None
        with self.assertRaisesRegex(AssertionError, 'native zero-deal identity'):
            self.verify()

    def test_mutated_native_ttl_rejected(self):
        self.row('reuse')['checkpoints']['final']['seenNativeBids'][0]['ttl'] = 0
        with self.assertRaisesRegex(AssertionError, 'Native TTL was not restored'):
            self.verify()

    def test_sdk_profile_relabel_rejected(self):
        self.row('reuse')['sdkSha256'] = '0' * 64
        with self.assertRaisesRegex(AssertionError, 'cache SDK identity'):
            self.verify()

    def test_claimed_pass_cannot_override_failed_raw_row(self):
        self.row('reuse')['status'] = 'FAIL'
        with self.assertRaisesRegex(AssertionError, 'Failed or contradictory'):
            self.verify()


if __name__ == '__main__':
    unittest.main()
