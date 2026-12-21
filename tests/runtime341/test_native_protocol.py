"""Transport/provenance controls, not generated-runtime acceptance."""
import json
import tempfile
import unittest
from pathlib import Path
from types import SimpleNamespace

from native_assets import NativeSdk, load_sdk
from synthetic_responses import bind_gam_wire, decode_gam_request, filled_gam_response, gam_wire_id, ortb_banner_response

ROOT = Path(__file__).resolve().parents[2]


class NativeProtocolControls(unittest.TestCase):
    def test_filled_response_uses_actual_gam_path_not_native_id(self):
        wire = filled_gam_response(['native-generation-17'],
                                  paths={'native-generation-17':'/12345/site/logical-A'},
                                  ad_ids={'native-generation-17':'actual-returned-ad-id'})
        metadata, creative = wire.splitlines()
        self.assertEqual(list(json.loads(metadata)), ['/12345/site/logical-A'])
        self.assertIn('parent.pbjs.renderAd(document,"actual-returned-ad-id")', creative)
        self.assertNotIn('/native-generation-17', metadata)

    def test_filled_response_requires_captured_path(self):
        with self.assertRaises(KeyError):
            filled_gam_response(['N'], paths={})
        with self.assertRaises(AssertionError):
            filled_gam_response(['N'], paths={'N':'logical-name-is-not-a-path'})

    def test_native_gam_decoder_preserves_every_current_id(self):
        request = SimpleNamespace(method='GET',post_data=None,
            url='https://securepubads.g.doubleclick.net/gampad/ads?dids=N1~N2&iu_parts=12345,site,A,B&enc_prev_ius=/0/1/2,/0/1/3&cust_params=section%3Dhome&prev_scp=hb_adid%3Dbid1%7Chb_adid%3Dbid2')
        row = decode_gam_request(request)
        self.assertEqual(row['ids'], ['N1','N2'])
        self.assertEqual(row['slots'], {'N1':{'hb_adid':['bid1']},'N2':{'hb_adid':['bid2']}})
        self.assertEqual(row['page'], {'section':['home']})
        self.assertEqual([entry['wirePath']for entry in row['entries']],['/12345/site/A','/12345/site/B'])

    def test_long_wire_tokens_are_not_misnamed_native_ids_and_paths_disambiguate(self):
        first='native-prefix-12345678901234567890-A';second='native-prefix-12345678901234567890-B'
        token=gam_wire_id(first)
        self.assertEqual(token,gam_wire_id(second))
        request=SimpleNamespace(method='GET',post_data=None,url='https://securepubads.g.doubleclick.net/gampad/ads?dids='+token+'~'+token+'&iu_parts=12345:45678,site,A,B&enc_prev_ius=/0/1/2,/0/1/3')
        wire=decode_gam_request(request)
        captured={first:{'path':'/12345,45678/site/A'},second:{'path':'/12345,45678/site/B'}}
        self.assertEqual([native for native,_entry in bind_gam_wire(wire,captured)],[first,second])
        captured[second]['path']=captured[first]['path']
        with self.assertRaisesRegex(AssertionError,'ambiguous or unbound'):
            bind_gam_wire(wire,captured)

    def test_serialized_path_evidence_is_required_and_table_indices_are_bounded(self):
        for query in ['dids=N','dids=N&iu_parts=12345,A&enc_prev_ius=/0/5']:
            request=SimpleNamespace(method='GET',post_data=None,url='https://securepubads.g.doubleclick.net/gampad/ads?'+query)
            with self.assertRaises(AssertionError):decode_gam_request(request)

    def test_native_gam_decoder_never_invents_a_logical_slot(self):
        request = SimpleNamespace(method='GET',post_data=None,
            url='https://securepubads.g.doubleclick.net/gampad/ads?iu=/12345/logical-A')
        with self.assertRaisesRegex(AssertionError, 'omitted explicit slot IDs'):
            decode_gam_request(request)

    def test_response_matches_native_request_ids_sizes_without_mutation(self):
        body = {'id':'native-request-id','imp':[{'id':'native-bid-id','banner':{'format':[{'w':728,'h':90}]}}]}
        before = json.dumps(body)
        row = ortb_banner_response(body,bidder='openx')
        self.assertEqual(row['id'],'native-request-id')
        bid = row['seatbid'][0]['bid'][0]
        self.assertEqual((bid['impid'],bid['w'],bid['h']),('native-bid-id',728,90))
        self.assertEqual(json.dumps(body),before)
        self.assertEqual(ortb_banner_response(body,bidder='openx',empty=True)['seatbid'],[])

    def test_private_sdk_repr_cannot_dump_raw_bytes(self):
        sdk = NativeSdk('private','11.11.0','x',(),b'PRIVATE SOURCE MUST NOT BE LOGGED',True)
        self.assertNotIn('PRIVATE SOURCE MUST NOT BE LOGGED',repr(sdk))

    def test_actual_approved_feature_header_matches_exact_manifest_modules(self):
        sdk = load_sdk(ROOT,'feature1134')
        self.assertEqual(sdk.sha256,'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc')
        self.assertIn('videoModule',sdk.modules)
        self.assertTrue(all('*/' not in module for module in sdk.modules))

    def test_changed_vendor_body_is_rejected_even_with_unchanged_header(self):
        original = ROOT/'vendor/prebid/ad-viewability-11.34.0-1'
        with tempfile.TemporaryDirectory() as folder:
            target = Path(folder)/'vendor/prebid/ad-viewability-11.34.0-1'
            target.mkdir(parents=True)
            (target/'manifest.json').write_bytes((original/'manifest.json').read_bytes())
            (target/'prebid.js').write_bytes((original/'prebid.js').read_bytes()+b'\n/* changed body */')
            with self.assertRaisesRegex(AssertionError,'reference bytes differ'):
                load_sdk(folder,'feature1134')

    def test_private_reference_is_an_explicit_external_input(self):
        with self.assertRaisesRegex(AssertionError,'Explicit private reference ZIP'):
            load_sdk(ROOT,'reference1111')


if __name__=='__main__':
    unittest.main()
