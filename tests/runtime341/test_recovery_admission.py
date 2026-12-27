"""Constructed recovery-boundary controls, never native execution evidence."""
import copy
import hashlib
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

from consent_scenarios import HELPER_HEAD,admit_helper_head
from identity_qualification import modern_execution_contract,modern_identity_refs,modern_identity_row
from artifact_browser import fixture_page,ORIGIN


def digest(raw):return hashlib.sha256(raw).hexdigest()


class RecoveryAdmissionControls(unittest.TestCase):
    def test_consent_historical_default_and_explicit_modern_choice_are_distinct(self):
        current='b'*40
        self.assertEqual(admit_helper_head(HELPER_HEAD,HELPER_HEAD),'historical-frozen-helper')
        self.assertEqual(admit_helper_head(current,current,current),'modern-precommitted-helper')
        for values in [(current,current,None),(current,HELPER_HEAD,current),
                       (HELPER_HEAD,HELPER_HEAD,HELPER_HEAD),(current,current,'b'*39),
                       (current,current,'B'*40),(current,current,True)]:
            with self.subTest(values=values),self.assertRaises(AssertionError):admit_helper_head(*values)

    def test_identity_admission_cannot_take_pins_or_acceptance_flags_from_a_receipt(self):
        value={'helper_head':'a'*40,'driver_root':'/constructed-reviewed-driver',
               'entry_commit':'b'*40,'epoch_module_commit':'c'*40,'binding_module_commit':'d'*40}
        self.assertEqual(modern_execution_contract(value),value)
        for key in ['helper_head','entry_commit','epoch_module_commit','binding_module_commit']:
            for bad in ['a'*39,'A'*40,True,None]:
                changed={**value,key:bad}
                with self.subTest(key=key,bad=bad),self.assertRaises(ValueError):modern_execution_contract(changed)
        for changed in [{**value,'fullAcceptance':True},{**value,'sourceHead':'a'*40},
                        {**value,'driver_root':''},{**value,'driver_root':'/nul\0root'},
                        {k:v for k,v in value.items() if k!='binding_module_commit'}]:
            with self.assertRaises(ValueError):modern_execution_contract(changed)

    def test_identity_reference_envelope_is_complete_distinct_and_hash_bound(self):
        refs=[{'engine':engine,'path':'/constructed/'+str(index),'sha256':str(index)*64}
              for index,engine in enumerate(['chromium','firefox','webkit']*2)]
        value={'schemaVersion':1,'kind':'runtime341-precommitted-identity-epoch-refs','receipts':refs}
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'references.json'
            path.write_text(json.dumps(value));self.assertEqual(modern_identity_refs(path,'epoch'),refs)
            mutations=[lambda v:v.update(kind='runtime341-same-native-id-old-epoch-summary'),
                       lambda v:v.update(status='PASS'),lambda v:v.update(schemaVersion=True),
                       lambda v:v['receipts'].pop(),lambda v:v['receipts'].append(copy.deepcopy(v['receipts'][0])),
                       lambda v:v['receipts'][1].update(path=v['receipts'][0]['path']),
                       lambda v:v['receipts'][0].update(sha256='a'*63),
                       lambda v:v['receipts'][0].update(engine='invented')]
            for change in mutations:
                changed=copy.deepcopy(value);change(changed);path.write_text(json.dumps(changed))
                with self.assertRaises(ValueError):modern_identity_refs(path,'epoch')
            path.write_text(json.dumps(value))
            with self.assertRaises(ValueError):modern_identity_refs(path,'binding')

    def test_modern_resources_join_exact_original_html_sdk_gpt_and_program(self):
        # _case is deliberately stubbed here: this unit checks only the NEW
        # source joins. The existing full row checks run on actual raw natives.
        original=b'<html><head></head><body><div id="authored-D"></div><script src="./ads.js"></script></body></html>'
        members={'implementation.html':original,'ads.js':b'original-readable','prebid.js':b'original-sdk'}
        gpt={'https://gpt.fixture.invalid/gpt.js':b'original-gpt','https://gpt.fixture.invalid/pubads.js':b'original-pubads'}
        with tempfile.TemporaryDirectory() as directory:
            root=Path(directory)
            for name,raw in members.items():(root/name).write_bytes(raw)
            artifact={'filesDir':str(root),'files':{name:{'sha256':digest(raw),'byteSize':len(raw)} for name,raw in members.items()},
                      'logicalBindings':{'L':{'code':'L','domId':'authored-D','gamPath':'/123/path'}}}
            html=fixture_page(original,'ads.js',artifact['logicalBindings']).encode()
            row={'engine':'chromium','program':'ads.js','gptPin':{'pin':'constructed'},
                 'fixturePage':{'originalHtmlSha256':digest(original),'servedHtmlSha256':digest(html),
                   'changes':['select-original-readable-or-minified-program','synthetic-container-geometry']},
                 'resources':[{'kind':kind,'url':ORIGIN+'/original/'+member,**artifact['files'][member]}
                              for kind,member in [('wrapper','ads.js'),('sdk','prebid.js')]]+
                             [{'kind':'gpt','url':url,'sha256':digest(raw),'byteSize':len(raw)} for url,raw in gpt.items()]}
            with patch('identity_qualification._case',return_value={'native':'unit-stub'}),\
                 patch('native_assets.load_gpt',return_value=(gpt,{'pin':'constructed'})):
                self.assertEqual(modern_identity_row(row,artifact,'chromium',None,root),{'native':'unit-stub'})
                mutations=[lambda v:v.update(engine='firefox'),
                           lambda v:v['fixturePage'].update(servedHtmlSha256='0'*64),
                           lambda v:v['fixturePage'].update(changes=['arbitrary']),
                           lambda v:v['resources'].append(copy.deepcopy(v['resources'][1])),
                           lambda v:v['resources'][0].update(url=ORIGIN+'/original/ads.min.js'),
                           lambda v:v['resources'][1].update(sha256='0'*64),
                           lambda v:v['resources'][2].update(byteSize=0),
                           lambda v:v['resources'].append({'kind':'package-asset','url':ORIGIN+'/original/prebid.js',**artifact['files']['prebid.js']}),
                           lambda v:v['resources'].append({'kind':'unknown','url':'https://foreign.invalid/script.js','sha256':'a'*64,'byteSize':1}),
                           lambda v:v.update(gptPin={'pin':'foreign'})]
                for change in mutations:
                    changed=copy.deepcopy(row);change(changed)
                    with self.assertRaises(ValueError):modern_identity_row(changed,artifact,'chromium',None,root)


if __name__=='__main__':unittest.main()
