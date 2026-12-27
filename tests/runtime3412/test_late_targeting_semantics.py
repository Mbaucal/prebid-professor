"""Corruption controls for native selector/GPT/wire and wrapper-owned metadata."""
import copy
import unittest

from late_bid_native import validate_native_targeting, wrapper_puc_version


class NativeTargetingTests(unittest.TestCase):
    def setUp(self):
        self.selected = {'hb_adid': 'real-sdk-winner', 'hb_bidder': 'openx', 'hb_pb': '2.00',
                         'hb_adid_openx': 'real-sdk-winner', 'hb_pb_openx': '2.00', 'hb_deal_openx': 'native-deal'}
        self.wire = {key: [value] for key, value in self.selected.items()}
        self.wire.update(hb_version=['v11.34.0'], hb_ver=['1.17.2'])
        self.native = copy.deepcopy(self.wire)

    def verify(self):
        validate_native_targeting(self.selected, self.wire, self.native, 'v11.34.0', '1.17.2')

    def test_exact_native_families_and_proven_wrapper_versions_are_accepted(self):
        self.verify()

    def test_unexplained_added_key_is_rejected_even_when_gpt_and_wire_agree(self):
        self.wire['hb_unexplained'] = self.native['hb_unexplained'] = ['invented']
        with self.assertRaisesRegex(AssertionError, 'Unexplained added'):
            self.verify()

    def test_wrong_observed_sdk_version_and_lost_v_prefix_are_rejected(self):
        for value in ['v11.11.0', '11.34.0']:
            with self.subTest(value=value):
                self.wire['hb_version'] = self.native['hb_version'] = [value]
                with self.assertRaisesRegex(AssertionError, 'Wrapper-owned.*hb_version'):
                    self.verify()

    def test_wrong_puc_version_is_rejected(self):
        self.wire['hb_ver'] = self.native['hb_ver'] = ['11.34.0']
        with self.assertRaisesRegex(AssertionError, 'Wrapper-owned.*hb_ver'):
            self.verify()

    def test_required_wrapper_measurement_keys_cannot_disappear(self):
        for key in ['hb_version', 'hb_ver']:
            with self.subTest(key=key):
                original_wire, original_native = copy.deepcopy(self.wire), copy.deepcopy(self.native)
                del self.wire[key]
                del self.native[key]
                with self.assertRaisesRegex(AssertionError, 'Wrapper-owned.*' + key):
                    self.verify()
                self.wire, self.native = original_wire, original_native

    def test_changed_winner_or_price_or_deal_is_rejected(self):
        for key in ['hb_adid', 'hb_bidder', 'hb_pb', 'hb_adid_openx', 'hb_pb_openx', 'hb_deal_openx']:
            with self.subTest(key=key):
                original_wire, original_native = copy.deepcopy(self.wire), copy.deepcopy(self.native)
                self.wire[key] = self.native[key] = ['corrupt']
                with self.assertRaisesRegex(AssertionError, 'SDK-created.*' + key):
                    self.verify()
                self.wire, self.native = original_wire, original_native

    def test_removed_sdk_key_is_rejected(self):
        del self.wire['hb_pb_openx']
        del self.native['hb_pb_openx']
        with self.assertRaisesRegex(AssertionError, 'SDK-created.*hb_pb_openx'):
            self.verify()

    def test_gpt_wire_divergence_is_rejected(self):
        self.native['hb_adid'] = ['different-gpt-winner']
        with self.assertRaisesRegex(AssertionError, 'SDK-created.*hb_adid'):
            self.verify()

    def test_sdk_returned_version_is_never_waived_as_wrapper_metadata(self):
        self.selected['hb_version'] = 'different-native-value'
        with self.assertRaisesRegex(AssertionError, 'SDK-created.*hb_version'):
            self.verify()

    def test_puc_is_read_from_the_original_declared_literal(self):
        members = {'ads.js': b'var PUC_VERSION = "1.17.2";'}
        self.assertEqual(wrapper_puc_version(members), '1.17.2')
        for source in [b'', b'var PUC_VERSION = "1.17.2";var PUC_VERSION = "1.17.3";', b'var PUC_VERSION = "not-a-version";']:
            with self.subTest(source=source), self.assertRaises(AssertionError):
                wrapper_puc_version({'ads.js': source})


if __name__ == '__main__':
    unittest.main()
