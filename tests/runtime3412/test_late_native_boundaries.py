"""Corruption controls for registration timing and real held-body evidence."""
import copy
import json
import unittest

from late_bid_native import PUBMATIC_URL, sha, validate_body_transport, validate_native_ownership


def witness(ttl=360):
    return {'adId': 'real-late-id', 'nativeId': 'native-primary',
            'ttlDescriptor': {'ownData': True, 'writable': True, 'value': ttl},
            'eventObjectSame': True, 'exactLookupObject': True}


class OwnershipTests(unittest.TestCase):
    def setUp(self):
        self.late = [{'seq': 4, 'kind': 'bid-response', **witness()}]
        # Native public lookup cannot see the unfinished auction at event time.
        self.late[0]['exactLookupObject'] = False
        self.journal = [self.late[0], {'seq': 5, 'kind': 'native-pool-return', 'code': 'native-primary', 'bids': [witness()]},
                        {'seq': 6, 'kind': 'native-get-enter', 'code': 'native-primary', 'eventBids': [witness(0)]}]

    def verify(self):
        validate_native_ownership(self.journal, self.late, 8, 'after-end-before-gam')

    def test_early_event_lookup_is_not_mistaken_for_later_native_ownership(self):
        self.verify()

    def test_wrong_pool_identity_or_readonly_descriptor_is_rejected(self):
        for field in ['eventObjectSame', 'exactLookupObject']:
            with self.subTest(field=field):
                self.journal[1]['bids'][0][field] = False
                with self.assertRaisesRegex(AssertionError, 'exact-owned'):
                    self.verify()
                self.journal[1]['bids'][0][field] = True
        self.journal[1]['bids'][0]['ttlDescriptor']['writable'] = False
        with self.assertRaisesRegex(AssertionError, 'exact-owned'):
            self.verify()

    def test_changed_native_ttl_is_rejected(self):
        self.journal[1]['bids'][0]['ttlDescriptor']['value'] = 359
        with self.assertRaisesRegex(AssertionError, 'exact-owned'):
            self.verify()

    def test_paused_read_cannot_replace_actual_candidate_consumption(self):
        self.journal[1]['kind'] = 'paused-pool'
        with self.assertRaisesRegex(AssertionError, 'candidate pool'):
            self.verify()

    def test_missing_temporary_mask_is_rejected(self):
        self.journal[2]['eventBids'][0]['ttlDescriptor']['value'] = 360
        with self.assertRaisesRegex(AssertionError, 'selector'):
            self.verify()

    def test_proof_after_gam_cannot_qualify_pre_gam_candidate(self):
        self.journal[1]['seq'] = 9
        with self.assertRaisesRegex(AssertionError, 'candidate pool'):
            self.verify()

    def test_no_event_or_pool_descriptor_waiver(self):
        self.late[0]['ttlDescriptor']['ownData'] = False
        with self.assertRaisesRegex(AssertionError, 'event TTL'):
            self.verify()


class BodyTransportTests(unittest.TestCase):
    def setUp(self):
        response = {'id': 'native-request', 'seatbid': []}
        body = json.dumps(response).encode()
        self.row = {'case': 'after-end-before-gam', 'engine': 'firefox', 'transport': {
            'origin': 'https://127.0.0.1:45678', 'kind': 'native-fetch-timely-headers-delayed-body',
            'certificatePolicy': 'context-ignore-errors-with-only-exact-private-transport-continued',
            'certificateSha256': 'a' * 64,
            'localNetworkPermission': {'name': 'local-network-access', 'origin': 'https://late3412.fixture.invalid',
                                       'applied': False, 'nativeState': 'not-applicable'},
            'journal': [{'kind': 'request', 'method': 'POST', 'path': '/pubmatic-body',
                         'origin': 'https://late3412.fixture.invalid', 'requestSha256': 'b' * 64, 'byteSize': 42},
                        {'kind': 'headers-written'}, {'kind': 'body-release'},
                        {'kind': 'body-written', 'bodySha256': sha(body), 'byteSize': len(body)}]},
            'bidderRequests': [{'stage': 'late-boundary', 'bidder': 'pubmatic',
                                'continuedUrl': 'https://127.0.0.1:45678/pubmatic-body',
                                'originalUrl': PUBMATIC_URL,
                                'requestBodySha256': 'b' * 64, 'requestByteSize': 42, 'response': response}],
            'final': {'journal': [
                {'seq': 1, 'kind': 'fetch-start', 'transportId': 1, 'phase': 'late-boundary',
                 'url': PUBMATIC_URL, 'method': 'POST', 'signalPresent': True, 'aborted': False},
                {'seq': 2, 'kind': 'fetch-headers', 'transportId': 1, 'status': 200},
                {'seq': 3, 'kind': 'fetch-body-start', 'transportId': 1},
                {'seq': 6, 'kind': 'fetch-body-complete', 'transportId': 1, 'byteSize': len(body) + 1}]},
            'checkpoints': {'started': {'journal': [{'seq': 4, 'kind': 'paused-pool'}]}}}
        self.end, self.late, self.gam = [{'seq': 5}], [{'seq': 7}], [{'seq': 10}]
        self.row['transport']['journal'][0]['contentType'] = 'text/plain'
        self.row['bidderRequests'][0]['requestContentType'] = 'text/plain'

    def verify(self):
        validate_body_transport(self.row, self.end, self.late, self.gam)

    def test_real_headers_body_order_and_serialized_bytes_are_required(self):
        self.verify()

    def test_nonliteral_or_external_transport_is_rejected(self):
        for origin in ['https://localhost:45678', 'https://example.com:45678', 'http://127.0.0.1:45678']:
            with self.subTest(origin=origin):
                self.row['transport']['origin'] = origin
                with self.assertRaisesRegex(AssertionError, 'literal private TLS'):
                    self.verify()

    def test_arbitrary_or_missing_adapter_query_is_rejected(self):
        for url in ['https://hbopenbid.pubmatic.com/translator', PUBMATIC_URL + '&extra=1',
                    PUBMATIC_URL.replace('gzip=1', 'gzip=0'), PUBMATIC_URL.replace('source=prebid-client', 'source=other')]:
            with self.subTest(url=url):
                self.row['bidderRequests'][0]['originalUrl'] = url
                self.row['final']['journal'][0]['url'] = url
                with self.assertRaisesRegex(AssertionError, 'Wrong SSP'):
                    self.verify()

    def test_chromium_permission_must_be_origin_scoped_and_native_granted(self):
        self.row['engine'] = 'chromium'
        permission = self.row['transport']['localNetworkPermission']
        permission.update(applied=True, nativeState='granted')
        self.verify()
        for key, value in [('origin', '*'), ('applied', False), ('nativeState', 'denied')]:
            with self.subTest(key=key):
                original = dict(permission)
                permission[key] = value
                with self.assertRaisesRegex(AssertionError, 'origin-scoped native permission'):
                    self.verify()
                permission.clear()
                permission.update(original)

    def test_changed_native_post_or_synthetic_body_is_rejected(self):
        for field in ['requestSha256', 'byteSize']:
            with self.subTest(field=field):
                previous = copy.deepcopy(self.row)
                self.row['transport']['journal'][0][field] = 'corrupt'
                with self.assertRaisesRegex(AssertionError, 'serialized SSP'):
                    self.verify()
                self.row = previous
        self.row['transport']['journal'][3]['bodySha256'] = 'corrupt'
        with self.assertRaisesRegex(AssertionError, 'response bytes'):
            self.verify()

    def test_abort_or_missing_native_body_is_rejected(self):
        self.row['final']['journal'][3]['kind'] = 'fetch-abort'
        with self.assertRaisesRegex(AssertionError, 'cancelled'):
            self.verify()

    def test_body_completed_before_end_cannot_qualify_late_boundary(self):
        self.row['final']['journal'][3]['seq'] = 4
        with self.assertRaisesRegex(AssertionError, 'post-end/pre-GAM'):
            self.verify()

    def test_headers_observed_only_after_end_are_rejected(self):
        self.row['final']['journal'][1]['seq'] = 6
        with self.assertRaises(AssertionError):
            self.verify()

    def test_after_gam_body_cannot_qualify_critical_boundary(self):
        self.row['final']['journal'][3]['seq'] = 11
        self.late[0]['seq'] = 12
        with self.assertRaisesRegex(AssertionError, 'post-end/pre-GAM'):
            self.verify()


if __name__ == '__main__':
    unittest.main()
