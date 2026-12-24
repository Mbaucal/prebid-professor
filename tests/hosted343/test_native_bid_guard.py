"""Pure receipt-reader tamper controls; never claim browser execution."""
import copy
import sys
import unittest
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT/'tests/runtime341'))
sys.path.insert(0, str(Path(__file__).parent))
from receipts import validate_owned_bids, validate_ssp_consent
from tcf import ACCEPT


class NativeBidGuardTests(unittest.TestCase):
    def fixture(self):
        return {'final': {'auctions': [{'auctionId': 'auction-one', 'nativeIds': ['native-one']}],
                         'seenNativeBids': [{'adId': 'ad-one', 'auctionId': 'auction-one', 'nativeId': 'native-one',
                                            'cpm': 1.25, 'currency': 'EUR', 'width': 300, 'height': 250,
                                            'responseTimestamp': 1000, 'ttl': 10}]},
                'wire': [{'at': 2000, 'entries': [{'wireId': 'native-one', 'targeting': {'hb_adid': ['ad-one']}}]}]}

    def test_exact_native_target_admitted(self):
        self.assertEqual(validate_owned_bids(self.fixture()), 1)

    def test_fallback_or_empty_auction_cannot_pass_as_prebid(self):
        for mutate in ('no-target', 'no-auction', 'no-bid', 'duplicate-adid'):
            row = self.fixture()
            if mutate == 'no-target':
                row['wire'][0]['entries'][0]['targeting'] = {}
            elif mutate == 'no-auction':
                row['final']['auctions'] = []
            elif mutate == 'no-bid':
                row['final']['seenNativeBids'] = []
            else:
                row['final']['seenNativeBids'].append(copy.deepcopy(row['final']['seenNativeBids'][0]))
            with self.subTest(mutate=mutate), self.assertRaises(AssertionError):
                validate_owned_bids(row)

    def test_stale_foreign_invalid_bid_rejected(self):
        changes = [('cpm', 0), ('cpm', float('nan')), ('currency', ''), ('nativeId', 'foreign-owner'),
                   ('auctionId', 'previous-auction'), ('responseTimestamp', 3000), ('responseTimestamp', float('nan')),
                   ('ttl', .1), ('ttl', float('inf')), ('width', 0), ('height', -1)]
        for key, value in changes:
            row = self.fixture()
            row['final']['seenNativeBids'][0][key] = value
            with self.subTest(key=key, value=value), self.assertRaises(AssertionError):
                validate_owned_bids(row)
        row = self.fixture()
        row['wire'][0]['at'] = float('inf')
        with self.assertRaises(AssertionError):
            validate_owned_bids(row)


class SspConsentGuardTests(unittest.TestCase):
    def fixture(self):
        return {'case': 'baseline', 'bidderRequests': [{'bidder': 'openx',
                'request': {'regs': {'ext': {'gdpr': 1}}, 'user': {'ext': {'consent': ACCEPT}}}}]}

    def test_exact_native_consent_locations(self):
        self.assertEqual(validate_ssp_consent(self.fixture()), 1)
        row = self.fixture()
        row['case'] = 'outside-scope'
        row['bidderRequests'][0]['request'] = {'regs': {'gdpr': 0}, 'user': {}}
        self.assertEqual(validate_ssp_consent(row), 1)

    def test_omitted_wrong_or_conflicting_ssp_consent_rejected(self):
        for mutation in ('missing-scope', 'wrong-scope', 'missing-tc', 'wrong-tc', 'conflicting-scope', 'conflicting-tc'):
            row = self.fixture()
            body = row['bidderRequests'][0]['request']
            if mutation == 'missing-scope':
                body['regs'] = {}
            elif mutation == 'wrong-scope':
                body['regs']['ext']['gdpr'] = 0
            elif mutation == 'missing-tc':
                body['user'] = {}
            elif mutation == 'wrong-tc':
                body['user']['ext']['consent'] = 'wrong'
            elif mutation == 'conflicting-scope':
                body['regs']['gdpr'] = 0
            else:
                body['user']['consent'] = 'wrong'
            with self.subTest(mutation=mutation), self.assertRaises(AssertionError):
                validate_ssp_consent(row)


if __name__ == '__main__':
    unittest.main()
