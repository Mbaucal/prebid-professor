"""Pure negative gate controls; these constructed rows are not execution evidence."""
import copy
import json
import tempfile
import unittest
from pathlib import Path

from artifact_attestation import AttestationError
from artifact_browser import fixture_page
from native_qualification import _ad_selectors,_case,_isolation,_logical_slot,_native_ledger,_selected_native_authority,case_binding,qualify_runtime341_release
from synthetic_responses import gam_wire_id


def artifact():
    return {'key':'controlled-negative-gate', 'runtimeSha256':'a'*64,
            'sourceKind':'builtin-runtime-candidate', 'mode':{'schemaVersion':1,
                'requestedPrebid':False,'effectivePrebid':False,'projection':'gam-only','inactiveFormats':[]},
            'effectiveConfigSha256':'b'*64, 'originalSnapshotSha256':'c'*64, 'sdkSha256':None,
            'programHashes':{'ads.js':'d'*64,'ads.min.js':'e'*64}, 'inactiveOnly':False,
            'logicalBindings':{'saved-L':{'code':'saved-L','domId':'authored-D','gamPath':'/123,456/site/path-L'}},
            'roles':{'primaryLogicalId':'saved-L'}}


def wire(native_id,path):
    return {'ids':[gam_wire_id(native_id)],'idEncoding':'gpt-dom-id-utf16-prefix-30','pathEncoding':'literal',
            'entries':[{'wireId':gam_wire_id(native_id),'wirePath':path,'targeting':{}}]}


class NativeQualificationBoundaries(unittest.TestCase):
    def test_selected_bid_requires_its_actual_request_account_epoch_and_generation(self):
        bid={'requestId':'req-1','auctionId':'auction-1','bidder':'openx'};slot={'nativeId':'N1'}
        state={'bidRequests':[{'auctionId':'auction-1','bidder':'openx','bids':[{'bidId':'req-1','nativeId':'N1'}]}]}
        context={'readiness':{'consent':{'ready':True,'epoch':1},'sdk':{'status':'ready'}},
                 'publisher':{'slots':[{'logicalId':'L1','nativeId':'N1','generation':1,'current':True}]},
                 'operations':{'requests':[{'requestId':'req-1','auctionId':'auction-1','logicalId':'L1','nativeId':'N1',
                                            'generation':1,'consentEpoch':1,'ambiguous':False}]}}
        _selected_native_authority(state,{'context':context},slot,bid,'L1')
        for mutate in [lambda s,c:c['publisher']['slots'][0].update(generation=101),
                       lambda s,c:c['readiness']['consent'].update(ready=False),
                       lambda s,c:c['readiness']['consent'].update(epoch=2),
                       lambda s,c:s['bidRequests'][0].update(bidder='pubmatic'),
                       lambda s,c:s['bidRequests'][0]['bids'][0].update(nativeId='N2'),
                       lambda s,c:c['operations']['requests'][0].update(ambiguous=True),
                       lambda s,c:c['operations']['requests'][0].update(logicalId='other'),
                       lambda s,c:c['readiness']['sdk'].update(status='unavailable')]:
            changed_state,changed_context=copy.deepcopy(state),copy.deepcopy(context);mutate(changed_state,changed_context)
            with self.assertRaises(AttestationError):_selected_native_authority(changed_state,{'context':changed_context},slot,bid,'L1')
        with self.assertRaises(AttestationError):_ad_selectors({'hb_adid':['first','second']})

    def test_actual_native_ids_and_saved_paths_are_independent_in_the_ledger(self):
        slot={'nativeId':'fresh-N','path':'/123,456/site/path-L','ancestorIds':['fresh-N','authored-D']}
        state={'gamCalls':[{'returned':True,'error':None,'slots':[slot]}],
               'gptEvents':[{'type':'slotRequested','slot':copy.deepcopy(slot)}]}
        proof=_native_ledger(state,[wire('fresh-N','/123,456/site/path-L')],artifact())
        self.assertEqual(proof['logicalPositions'],['saved-L'])
        state['gamCalls'][0]['slots'][0]['path']='/fresh-N'
        with self.assertRaisesRegex(AttestationError,'GAM path'):
            _native_ledger(state,[wire('fresh-N','/123,456/site/path-L')],artifact())

    def test_a_wire_only_or_event_only_request_cannot_pass(self):
        slot={'nativeId':'fresh-N','path':'/123,456/site/path-L','ancestorIds':['fresh-N','authored-D']}
        for events,serialized in [([], [wire('fresh-N','/123,456/site/path-L')]), ([{'type':'slotRequested','slot':slot}], [])]:
            state={'gamCalls':[{'returned':True,'error':None,'slots':[slot]}],'gptEvents':events}
            with self.assertRaisesRegex(AttestationError,'ledger differ'):
                _native_ledger(state,serialized,artifact())

    def test_same_native_position_is_required_for_every_bidder_adid_and_wire_selector(self):
        a=artifact();a['logicalBindings']['peer-L']={'code':'peer-L','domId':'peer-D','gamPath':'/123/peer'}
        slots=[{'nativeId':'N1','path':a['logicalBindings']['saved-L']['gamPath'],'ancestorIds':['N1','authored-D'],
                'targeting':{'hb_adid':['bid-1'],'hb_adid_pubmatic':['reserve-1']}},
               {'nativeId':'N2','path':'/123/peer','ancestorIds':['N2','peer-D'],'targeting':{'hb_adid':['bid-2']}}]
        state={'gamCalls':[{'returned':True,'error':None,'slots':slots}],
               'gptEvents':[{'type':'slotRequested','slot':copy.deepcopy(slot)}for slot in slots],
               'seenNativeBids':[{'adId':'bid-1','nativeId':'N1'},{'adId':'reserve-1','nativeId':'N1'},{'adId':'bid-2','nativeId':'N2'}]}
        serialized=[]
        for slot in slots:
            value=wire(slot['nativeId'],slot['path']);value['entries'][0]['targeting']=copy.deepcopy(slot['targeting']);serialized.append(value)
        _native_ledger(state,serialized,a)
        crossed=copy.deepcopy(state);crossed['gamCalls'][0]['slots'][0]['targeting']['hb_adid_pubmatic']=['bid-2']
        crossed_wire=copy.deepcopy(serialized);crossed_wire[0]['entries'][0]['targeting']['hb_adid_pubmatic']=['bid-2']
        with self.assertRaisesRegex(AttestationError,'another or unknown native position'):_native_ledger(crossed,crossed_wire,a)
        wrong_wire=copy.deepcopy(serialized);wrong_wire[0]['entries'][0]['targeting']['hb_adid']=['bid-2']
        with self.assertRaisesRegex(AttestationError,'bid selectors differ'):_native_ledger(state,wrong_wire,a)
        wrong_event=copy.deepcopy(state);wrong_event['gptEvents'][0]['slot']['path']='/foreign/path'
        with self.assertRaisesRegex(AttestationError,'object/path/ancestry'):_native_ledger(wrong_event,serialized,a)

    def test_oop_fallback_requires_actual_same_object_definition_and_original_policy_path(self):
        a=artifact();a['roles']={'takeoverLogicalId':'saved-L'};a['fallbackGamPath']='/123/site/Interstitial'
        slot={'object':9,'nativeId':'actual-native-oop-N','path':'/123/site/Interstitial','ancestorIds':[],
              'targeting':{'takeover_fallback':['1']}}
        definition={'object':9,'nativeId':slot['nativeId'],'path':slot['path'],'kind':'out-of-page'}
        self.assertEqual(_logical_slot(slot,a,{'nativeDefinitions':[definition]}),'saved-L')
        for changes in [{'object':10},{'path':'/invented-N'},{'kind':'in-page'},{'nativeId':'other-N'}]:
            changed={**definition,**changes}
            with self.assertRaisesRegex(AttestationError,'not bound'):
                _logical_slot(slot,a,{'nativeDefinitions':[changed]})
        missing=copy.deepcopy(slot);missing['targeting']={}
        with self.assertRaisesRegex(AttestationError,'guard targeting'):
            _logical_slot(missing,a,{'nativeDefinitions':[definition]})

    def test_unknown_advanced_case_does_not_inherit_minimum_acceptance(self):
        row={'schemaVersion':1,'kind':'runtime341-native-case','engine':'chromium',
             'passed':True,'program':'ads.js','case':'refresh-after-targeting-hidden'}
        with self.assertRaisesRegex(AttestationError,'no independent evidence validator'):
            _case(row,artifact(),'chromium')

    def test_same_mode_cannot_hide_another_sdk_source_config_or_program(self):
        for field in ['sourceKind','effectiveConfigSha256','originalSnapshotSha256','sdkSha256','programSha256']:
            binding=case_binding(artifact(),'ads.js');binding[field]='different'
            row={'schemaVersion':1,'kind':'runtime341-native-case','engine':'chromium','passed':True,
                 'program':'ads.js','case':'initial-filled','binding':binding}
            with self.assertRaisesRegex(AttestationError,'exact original artifact'):
                _case(row,artifact(),'chromium')

    def test_host_or_up_loopback_namespace_is_rejected(self):
        before={'networkNamespace':'net:[2]','userNamespace':'user:[2]','interfaces':['lo'],
                'routes':'Iface\tDestination\n','loopbackFlags':8,'loopbackUp':False}
        value={'parent':{'networkNamespace':'net:[1]','userNamespace':'user:[1]'},
               'before':copy.deepcopy(before),'after':copy.deepcopy(before)}
        _isolation(value)
        for change in [{'interfaces':['lo','eth0']},{'loopbackFlags':73,'loopbackUp':True},
                       {'networkNamespace':'net:[1]'}]:
            changed=copy.deepcopy(value);changed['after'].update(change)
            with self.assertRaises(AttestationError):_isolation(changed)

    def test_claimed_whole_version_pass_always_refuses_until_real_validators_land(self):
        with tempfile.TemporaryDirectory() as folder:
            path=Path(folder)/'claimed.json'
            path.write_text(json.dumps({'schemaVersion':1,'kind':'runtime341-release-qualification',
                'status':'PASS','fullAcceptance':True,'source':{'runtimeId':'ad-runtime-3.41.0','version':'3.41.0',
                    'runtimeSha256':'a'*64,'sourceHead':'f'*40},'cohorts':['all-passed']}))
            with self.assertRaisesRegex(AttestationError,'validators are not complete'):
                qualify_runtime341_release(path,'a'*64,'f'*40)

    def test_surrounding_page_selects_only_an_original_program(self):
        raw=b'<html><head></head><body><div id="authored-D"></div><script src="./ads.min.js"></script></body></html>'
        page=fixture_page(raw,'ads.js',artifact()['logicalBindings'])
        self.assertIn('<div id="authored-D"></div>',page)
        self.assertIn('<script src="./ads.js"></script>',page)
        self.assertIn('data-native-qa341-geometry',page)
        with self.assertRaisesRegex(AssertionError,'exactly one'):
            fixture_page(raw+raw,'ads.js',artifact()['logicalBindings'])


if __name__=='__main__':unittest.main()
