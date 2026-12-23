"""Controlled reader contract examples. These are not native execution evidence."""
import copy
import unittest
from native_admission import validate_cache_row, validate_result_scope
from cache_wire_observation import capture_native_zero

SDK_SHA = 'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc'


def bid(ad_id, native_id, cpm, auction='initial'):
    return {'adId': ad_id, 'nativeId': native_id, 'cpm': cpm, 'auctionId': auction,
            'bidder': 'pubmatic', 'ttl': 360, 'status': 'bidReceived', 'width': 300, 'height': 250}


def example(scenario):
    reserves = {'Primary': bid('reserve-p', 'native-p', 1), 'Peer': bid('reserve-q', 'native-q', 1)}
    primary_bid = bid('fresh-p', 'native-p', 0 if scenario != 'valid-deal' else .25, 'refresh')
    peer_bid = {**bid('fresh-q', 'native-q', 2, 'refresh'), 'bidder': 'openx'}
    native = {'hb_adid': 'fresh-p', 'hb_pb': '0.00' if scenario != 'valid-deal' else '0.25', 'hb_deal': 'qa-native-deal'}
    if scenario == 'zero-deal':
        primary_target = {'hb_adid_pubmatic': ['fresh-p'], 'hb_pb_pubmatic': ['0.00'],
                          'hb_deal_pubmatic': ['qa-native-deal'], 'aq_bid_origin': ['none']}
    elif scenario == 'plain-zero':
        primary_target = {'hb_adid': ['reserve-p'], 'hb_adid_pubmatic': ['reserve-p'],
                          'hb_pb': ['1.00'], 'hb_bidder': ['pubmatic'], 'aq_bid_origin': ['cached']}
    else:
        primary_target = {'hb_adid': ['fresh-p'], 'hb_bidder': ['pubmatic'], 'hb_pb': ['0.25'],
                          'hb_deal': ['qa-native-deal'], 'aq_bid_origin': ['fresh']}
    peer_target = {'hb_adid': ['fresh-q'], 'hb_bidder': ['openx'], 'hb_pb': ['2.00']}
    pubmatic = {'price': 0 if scenario != 'valid-deal' else .25, 'w': 300, 'h': 250}
    if scenario != 'plain-zero':
        pubmatic['dealid'] = 'qa-native-deal'
    initial = {'auctions': [{'auctionId': 'initial'}], 'runtime': {'publisher': {'slots': [
        {'logicalId': key, 'nativeId': value['nativeId'], 'current': True} for key, value in reserves.items()]}},
        'seenNativeBids': list(reserves.values())}
    final = {'auctions': [{'auctionId': 'initial'}, {'auctionId': 'refresh'}], 'errors': [],
             'prebidVersion': '11.34.0', 'instrumentation': {'nativeRequestPointerUnchanged': True},
             'runtime': {'cache': {'status': 'active'}, 'readiness': {'sdk': {'sha256': SDK_SHA, 'requests': 1}}},
             'seenNativeBids': [*copy.deepcopy(list(reserves.values())), primary_bid, peer_bid]}
    zero = [] if scenario == 'valid-deal' else [{'adId': 'fresh-p', 'nativeId': 'native-p',
        'bidder': 'pubmatic', 'auctionId': 'refresh', 'cpm': 0, 'cpmType': 'number',
        'lookupAdId': 'fresh-p', 'lookupCpm': 0, 'lookupCpmType': 'number',
        'dealId': None if scenario == 'plain-zero' else 'qa-native-deal',
        'lookupDealId': None if scenario == 'plain-zero' else 'qa-native-deal',
        'nativeAdserverTargeting': native, 'capturedAt': 35000, 'wireAt': 35000,
        'wireStage': 'refresh', 'wireSelector': 'fresh-p', 'wireId': 'native-p',
        'wirePath': '/123/site/CustomPrimary'}]
    return {'key': '1134-' + scenario, 'scenario': scenario, 'pageErrors': [],
        'sdkVersion': '11.34.0', 'sdkSha256': SDK_SHA, 'initialReserves': reserves,
        'checkpoints': {'initial': initial, 'final': final}, 'nativeZeroEvidence': zero,
        'wire': [{'stage': 'initial', 'at': 1000, 'entries': []}, {'stage': 'refresh', 'at': 35000, 'entries': [
            {'wireId': 'native-p', 'wirePath': '/123/site/CustomPrimary', 'targeting': primary_target},
            {'wireId': 'native-q', 'wirePath': '/123/site/CustomPeer', 'targeting': peer_target}]}],
        'bidderRequests': [{'stage': 'refresh', 'bidder': 'pubmatic', 'response': {'seatbid': [{'bid': [
            pubmatic, {'price': 9, 'w': 1, 'h': 1}]}]}}]}


class CacheReaderSemantics(unittest.TestCase):
    def test_zero_deal_accepts_genuine_bidder_keys_without_generic_winner_or_fresh_origin(self):
        row = example('zero-deal')
        self.assertNotIn('hb_adid', row['wire'][1]['entries'][0]['targeting'])
        validate_cache_row(row, 'zero-deal')

    def test_plain_zero_cannot_displace_eligible_cached_reserve(self):
        validate_cache_row(example('plain-zero'), 'plain-zero')

    def test_positive_025_control_keeps_its_generic_native_shape(self):
        validate_cache_row(example('valid-deal'), 'valid-deal')

    def test_zero_role_does_not_require_or_accept_025_deal_price(self):
        row = example('zero-deal')
        row['nativeZeroEvidence'][0]['nativeAdserverTargeting']['hb_pb'] = '0.25'
        row['wire'][1]['entries'][0]['targeting']['hb_pb_pubmatic'] = ['0.25']
        with self.assertRaisesRegex(AssertionError, 'zero-deal price bucket'):
            validate_cache_row(row, 'zero-deal')

    def test_plain_zero_cannot_be_relabelled_as_zero_deal(self):
        with self.assertRaises(AssertionError):
            validate_cache_row(example('plain-zero'), 'zero-deal')

    def test_zero_deal_cannot_be_relabelled_as_plain_zero(self):
        with self.assertRaises(AssertionError):
            validate_cache_row(example('zero-deal'), 'plain-zero')

    def test_coherent_unrelated_zero_selector_fails_independent_bid_response_witness(self):
        row = example('zero-deal'); observed = row['nativeZeroEvidence'][0]
        observed.update(adId='foreign-zero', lookupAdId='foreign-zero', wireSelector='foreign-zero')
        observed['nativeAdserverTargeting']['hb_adid'] = 'foreign-zero'
        row['wire'][1]['entries'][0]['targeting']['hb_adid_pubmatic'] = ['foreign-zero']
        with self.assertRaisesRegex(AssertionError, 'event witness'):
            validate_cache_row(row, 'zero-deal')

    def test_zero_identity_requires_the_actual_primary_wire_selector(self):
        row = example('zero-deal'); row['nativeZeroEvidence'][0]['wireSelector'] = 'foreign-selector'
        with self.assertRaisesRegex(AssertionError, 'actual wire observation'):
            validate_cache_row(row, 'zero-deal')

    def test_zero_identity_requires_the_actual_primary_wire_path(self):
        row = example('zero-deal'); row['nativeZeroEvidence'][0]['wirePath'] = '/foreign/CustomPrimary'
        with self.assertRaisesRegex(AssertionError, 'actual wire observation'):
            validate_cache_row(row, 'zero-deal')

    def test_wire_capture_queries_only_the_actual_refresh_primary_pubmatic_selector(self):
        row = example('zero-deal'); calls = []
        class Page:
            def evaluate(self, code, selector):
                calls.append(selector)
                self_test.assertIn('pbjs.getBidResponseByAdId(id)', code)
                return {'adId': selector, 'capturedAt': 35000}
        self_test = self
        captured = capture_native_zero(Page(), row['wire'][1])
        self.assertEqual(calls, ['fresh-p'])
        self.assertEqual(captured[0]['wireSelector'], 'fresh-p')
        self.assertEqual(captured[0]['wirePath'], '/123/site/CustomPrimary')
        self.assertEqual(captured[0]['wireId'], 'native-p')
        self.assertEqual(capture_native_zero(Page(), row['wire'][0]), [])
        self.assertEqual(calls, ['fresh-p'])

    def test_wire_capture_does_not_invent_a_missing_native_bid(self):
        row = example('zero-deal')
        class Page:
            def evaluate(self, code, selector):
                return None
        self.assertEqual(capture_native_zero(Page(), row['wire'][1]), [])


class ReceiptScopeTests(unittest.TestCase):
    """Header controls only; these small examples never qualify native output."""
    kinds = [('request', 'runtime3412-targeted-native'),
             ('request', 'runtime3412-fresh-actual-tab-evidence'),
             ('cache-peer', 'runtime3412-independent-native-cache-review'),
             ('lazy-lifecycle', 'runtime3412-original-zip-lazy-lifecycle')]

    def result(self, kind, engine='chromium'):
        return {'kind': kind, 'engine': engine, 'rows': [{'engine': engine}, {'engine': engine}]}

    def test_exact_scope_accepts_each_browser_and_checks_every_row(self):
        for matrix, kind in self.kinds:
            for engine in ('chromium', 'firefox', 'webkit'):
                with self.subTest(matrix=matrix, kind=kind, engine=engine):
                    self.assertEqual(validate_result_scope(self.result(kind, engine), matrix),
                                     kind == 'runtime3412-fresh-actual-tab-evidence')

    def test_unknown_and_cross_family_kinds_rejected(self):
        for matrix, kind in self.kinds:
            with self.subTest(matrix=matrix, kind=kind):
                for wrong in ('unrelated-PASS', None,
                              'runtime3412-targeted-native' if matrix != 'request' else
                              'runtime3412-independent-native-cache-review'):
                    value = self.result(wrong)
                    with self.assertRaisesRegex(AssertionError, 'result scope differs'):
                        validate_result_scope(value, matrix)

    def test_missing_or_foreign_top_engine_rejected_for_each_family(self):
        for matrix, kind in self.kinds:
            for wrong in (None, '', 'unknown-browser'):
                with self.subTest(matrix=matrix, kind=kind, engine=wrong):
                    with self.assertRaisesRegex(AssertionError, 'Foreign native result engine'):
                        validate_result_scope(self.result(kind, wrong), matrix)

    def test_wrong_or_missing_engine_in_any_raw_row_rejected_for_each_family(self):
        for matrix, kind in self.kinds:
            for index in (0, 1):
                for wrong in (None, 'firefox'):
                    with self.subTest(matrix=matrix, kind=kind, index=index, engine=wrong):
                        value = self.result(kind)
                        if wrong is None:
                            value['rows'][index].pop('engine')
                        else:
                            value['rows'][index]['engine'] = wrong
                        with self.assertRaisesRegex(AssertionError, 'row engine differs'):
                            validate_result_scope(value, matrix)


if __name__ == '__main__':
    unittest.main()
