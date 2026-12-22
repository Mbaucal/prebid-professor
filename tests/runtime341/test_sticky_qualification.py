"""Constructed Sticky retirement guard tests; never native execution evidence."""
import copy
import unittest

from artifact_attestation import AttestationError
from sticky_qualification import _close


def inputs(empty=False):
    artifact={'roles':{'stickyLogicalId':'Sticky'},'logicalBindings':{'Sticky':{'domId':'authored-D'}}}
    initial={'runtime':{'publisher':{'retired':0,'slots':[{'logicalId':'Sticky','nativeId':'owned-N','generation':3}]}}}
    final={'runtime':{'publisher':{'retired':1,'slots':[]},'revenue':{'positions':[
        {'id':'Sticky','instance':None,'containers':[{'current':False}],'cycles':0}]}}}
    row={'case':'sticky-empty-retry-close'if empty else'sticky-close-during-auction',
         'stickyNativeId':'owned-N','stickyGeneration':3,
         'closeControl':{'fired':True,'actions':[{'type':'owned-close-button-activation',
             'buttonId':'close_sticky_ad','role':'button','label':'Close ad','nativeId':'owned-N',
             'logicalId':'Sticky','domId':'authored-D','before':{'loaded':not empty},'after':{'loaded':False}}]},
         'finalStickyIdentity':{'oldNativeConnected':False,'currentLogical':[],'nativeSlots':[]}}
    return row,initial,final,artifact


class StickyRetirementBoundaries(unittest.TestCase):
    def test_close_and_already_empty_close_require_real_retirement(self):
        for empty in [False,True]:
            row,initial,final,artifact=inputs(empty)
            self.assertEqual(_close(row,initial,final,artifact)['nativeId'],'owned-N')

    def test_a_different_native_generation_cannot_authorize_reset(self):
        row,initial,final,artifact=inputs();row['stickyGeneration']=4
        with self.assertRaisesRegex(AttestationError,'original native generation'):_close(row,initial,final,artifact)

    def test_a_still_connected_host_or_gpt_slot_is_rejected(self):
        for field,value in [('oldNativeConnected',True),('nativeSlots',[{'nativeId':'owned-N'}]),
                            ('currentLogical',[{'nativeId':'replacement-N'}])]:
            row,initial,final,artifact=inputs();row['finalStickyIdentity'][field]=value
            with self.assertRaises(AttestationError):_close(row,initial,final,artifact)

    def test_a_replacement_or_unretired_current_owner_is_rejected(self):
        for publisher in [{'retired':0,'slots':[]},
                          {'retired':1,'slots':[{'logicalId':'Sticky','nativeId':'replacement-N'}]},
                          {'retired':1,'slots':[{'logicalId':'Other','nativeId':'owned-N'}]}]:
            row,initial,final,artifact=inputs();final['runtime']['publisher']=publisher
            with self.assertRaises(AttestationError):_close(row,initial,final,artifact)

    def test_live_counter_rows_cannot_claim_retirement(self):
        for update in [{'instance':'current-N'},{'containers':[{'current':True}]}]:
            row,initial,final,artifact=inputs();final['runtime']['revenue']['positions'][0].update(update)
            with self.assertRaisesRegex(AttestationError,'cycle decrease'):_close(row,initial,final,artifact)

    def test_an_unrelated_or_nonclosing_button_is_rejected(self):
        for update in [{'domId':'different-D'},{'nativeId':'different-N'},{'buttonId':'other'},
                       {'after':{'loaded':True}},{'before':{'loaded':False}}]:
            row,initial,final,artifact=inputs();row['closeControl']['actions'][0].update(update)
            with self.assertRaises(AttestationError):_close(row,initial,final,artifact)


if __name__=='__main__':unittest.main()
