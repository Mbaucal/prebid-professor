"""Constructed cache rejection controls, never native execution receipts."""
import copy
import unittest

from artifact_attestation import AttestationError
from cache_qualification import _adids,_fallback,_unchanged


class NativeCacheBoundaries(unittest.TestCase):
    def test_every_send_all_bids_selector_counts_as_submitted(self):
        self.assertEqual(_adids({'hb_adid':['winner'],'hb_adid_pubmatic':['loser'],'hb_pb':['1.00']}),{'winner','loser'})

    def test_fallback_allows_only_present_exact_static_metadata(self):
        metadata={'hb_ver':['1.17.2'],'hb_version':['v11.34.0']}
        for version in [{},{'hb_version':['v11.34.0']},metadata]:
            targeting={'aq_bid_origin':['none'],**version}
            _fallback([{'returned':True,'slots':[{'targeting':targeting}]}],[{'entries':[{'targeting':targeting}]}],metadata)
        for extra in [{'hb_adid':['old']},{'hb_adid_pubmatic':['loser']},{'hb_pb':['1.00']},
                      {'hb_deal':['old-deal']},{'hb_version':['v-other']},{'aq_bid_origin':['cached']}]:
            targeting={'aq_bid_origin':['none'],**extra}
            with self.subTest(extra=extra),self.assertRaises(AttestationError):
                _fallback([{'returned':True,'slots':[{'targeting':targeting}]}],[{'entries':[{'targeting':targeting}]}],metadata)

    def test_failed_native_handoff_or_empty_wire_is_not_fallback(self):
        targeting={'aq_bid_origin':['none']}
        for calls,wire in [([],[]),([{'returned':False,'slots':[{'targeting':targeting}]}],[{'entries':[{'targeting':targeting}]}]),
                           ([{'returned':True,'slots':[{'targeting':targeting}]}],[])]:
            with self.assertRaises(AttestationError):_fallback(calls,wire,{})

    def test_only_missing_versus_null_status_is_a_json_bridge_equivalence(self):
        old={'object':7,'adId':'native-id','requestId':'r','auctionId':'a','nativeId':'N','cpm':1,'ttl':360}
        new={**old,'status':None}
        _unchanged({'seenNativeBids':[old]},{'seenNativeBids':[new]},json_status=True)
        for change in [{'status':'rendered'},{'status':'targetingSet'},{'object':8},{'auctionId':'new'},
                       {'requestId':'new'},{'nativeId':'other'},{'cpm':9},{'ttl':999}]:
            with self.subTest(change=change),self.assertRaises(AttestationError):
                _unchanged({'seenNativeBids':[old]},{'seenNativeBids':[{**new,**change}]},json_status=True)
        with self.assertRaises(AttestationError):_unchanged({'seenNativeBids':[old]},{'seenNativeBids':[new]})


if __name__=='__main__':unittest.main()
