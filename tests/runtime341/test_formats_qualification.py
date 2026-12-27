"""Constructed VAST/object/authority controls, never player/native evidence."""
import ast
import copy
import unittest
from pathlib import Path
from xml.dom import minidom

from artifact_attestation import AttestationError,sha256
from formats_qualification import VAST_SHA,_inline_vast,_native_anchors


def controlled():
    # Extract inert transport data, without importing the format driver.
    tree=ast.parse((Path(__file__).parent/'formats_native.py').read_text())
    original=next(node.value.value for node in tree.body if isinstance(node,ast.Assign)and
        any(isinstance(target,ast.Name)and target.id=='VAST'for target in node.targets))
    document=minidom.parseString(original);document.getElementsByTagName('Ad')[0].setAttribute('id','pb_controlled_fixture')
    digest=sha256(document.documentElement.toxml().encode())
    bid={'vastXmlSha256':digest,'vastBinding':{'responseVastSha256':VAST_SHA,'nativeVastSha256':digest,
        'nativeTrackingId':'pb_controlled_fixture','onlyDifference':'first-Ad-id-and-XML-serialization','extraTrackerNodesAllowed':False}}
    return original,document,bid,{'vastXmlSha256':digest}


class FormatVastBoundaries(unittest.TestCase):
    def test_only_native_first_ad_identity_and_xml_serialization_can_change(self):
        original,document,bid,sink=controlled()
        self.assertEqual(_inline_vast(bid,sink,original),sink['vastXmlSha256'])

    def test_even_consistent_native_vendor_hashes_cannot_hide_changed_vast_content(self):
        for mutation in ['title','media','tracker','ad-attribute']:
            original,document,bid,sink=controlled()
            if mutation=='title':document.getElementsByTagName('AdTitle')[0].firstChild.data='Changed title'
            elif mutation=='media':document.getElementsByTagName('MediaFile')[0].setAttribute('width','1')
            elif mutation=='tracker':document.getElementsByTagName('InLine')[0].appendChild(document.createElement('Tracking'))
            else:document.getElementsByTagName('Ad')[0].setAttribute('unrequested','extra')
            digest=sha256(document.documentElement.toxml().encode())
            bid['vastXmlSha256']=bid['vastBinding']['nativeVastSha256']=sink['vastXmlSha256']=digest
            with self.subTest(mutation=mutation),self.assertRaisesRegex(AttestationError,'reconstructed'):_inline_vast(bid,sink,original)

    def test_vendor_hash_and_transform_scope_must_match_actual_selected_bid(self):
        for field,value in [('nativeTrackingId','foreign'),('extraTrackerNodesAllowed',True),('responseVastSha256','0'*64)]:
            original,document,bid,sink=controlled();bid['vastBinding'][field]=value
            with self.subTest(field=field),self.assertRaises(AttestationError):_inline_vast(bid,sink,original)
        original,document,bid,sink=controlled();sink['vastXmlSha256']='0'*64
        with self.assertRaisesRegex(AttestationError,'reconstructed'):_inline_vast(bid,sink,original)


class FormatNativeObjectBoundaries(unittest.TestCase):
    def setUp(self):
        self.artifact={'mode':{'effectivePrebid':False},'fallbackGamPath':'/network/fallback'}
        self.normal={'kind':'in-page','object':1,'nativeId':'native-1','path':'/network/primary','ancestorIds':['native-1','authored-D']}
        self.oop={'kind':'out-of-page','object':2,'nativeId':'native-oop','path':'/network/fallback','ancestorIds':[]}
        handoff={**self.oop,'targeting':{'takeover_fallback':['1']}}
        materialized={**self.oop,'ancestorIds':['native-oop']}
        context={'readiness':{'consent':{'ready':True,'phase':'decision-ready','epoch':1},
            'consentLifecycle':{'ready':True,'reloadRequired':False}},'nativeDefinitions':[self.normal,self.oop],'operations':{'requests':[]}}
        self.state={'definitions':[self.normal,self.oop],'gamCalls':[{'slots':[handoff],'context':context}],
            'gptEvents':[{'slot':copy.deepcopy(handoff)},{'slot':copy.deepcopy(materialized)}],
            'nativeSlots':[materialized],'positions':[],'slotTargeting':[],'runtime':{'operations':{'requests':[]}}}

    def test_owned_oop_self_host_may_materialize_only_after_guarded_handoff(self):
        _native_anchors(self.state,self.artifact)
        changed=copy.deepcopy(self.state);changed['gamCalls'][0]['slots'][0]['targeting']={}
        with self.assertRaises(AttestationError):_native_anchors(changed,self.artifact)

    def test_oop_exception_never_accepts_a_foreign_parent_object_or_path(self):
        for patch in ({'ancestorIds':['native-oop','foreign-D']},{'object':3},{'path':'/foreign/fallback'}):
            state=copy.deepcopy(self.state);state['nativeSlots'][0].update(patch)
            with self.subTest(patch=patch),self.assertRaises(AttestationError):_native_anchors(state,self.artifact)

    def test_normal_publisher_ancestry_cannot_use_the_oop_exception(self):
        state=copy.deepcopy(self.state);state['nativeSlots'].append({**self.normal,'ancestorIds':['native-1']})
        with self.assertRaises(AttestationError):_native_anchors(state,self.artifact)

    def test_pre_gam_oop_identity_stays_exactly_the_real_definition(self):
        state=copy.deepcopy(self.state);state['gamCalls'][0]['slots'][0]['ancestorIds']=['native-oop']
        with self.assertRaises(AttestationError):_native_anchors(state,self.artifact)

    def test_off_handoff_still_requires_current_actual_cmp_authority(self):
        for section,key,value in [('consent','ready',False),('consent','epoch',True),('consent','epoch',0),
                                   ('consent','phase','user-decision'),('consentLifecycle','reloadRequired',True)]:
            state=copy.deepcopy(self.state);state['gamCalls'][0]['context']['readiness'][section][key]=value
            with self.subTest(key=key,value=value),self.assertRaises(AttestationError):_native_anchors(state,self.artifact)


if __name__=='__main__':unittest.main()
