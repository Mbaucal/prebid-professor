"""Mutation checks for 3.37 parity expectations; no browser/ad library is run."""
import ast
import copy
import re
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
tree=ast.parse((ROOT/'scripts/verify-generation-parity-browser.py').read_text())
namespace={'re':re,'TAKEOVER_SLOT':'adsx-takeover-slot'}
functions=[node for node in tree.body if isinstance(node,ast.FunctionDef) and node.name in ['containers','publisher_containers','check']]
exec(compile(ast.Module(body=functions,type_ignores=[]),'<publisher parity>','exec'),namespace)


class PublisherParityMutations(unittest.TestCase):
    def setUp(self):
        units=[{'id':name,'sizes':sizes,'gamPath':'/test/'+name} for name,sizes in [
            ('Billboard',[[728,90]]),('P1',[[300,250]]),('Branding_Left',[])]]
        expected={'schemaVersion':1,'width':1440,'height':900,'domIds':[row['id'] for row in units],
                  'eager':['Billboard'],'enabled':['Billboard','P1'],'units':units}
        self.entry={'version':'3.37.0','demand':'gam','takeover':'none','publisherBrowser':expected}
        self.html='<body>'+''.join('<div id="'+row['id']+'" class="wrapperAd"></div>' for row in units)+'</body>'
        _,self.html_slots=namespace['containers'](self.html)
        self.slots=namespace['publisher_containers'](self.entry,self.html_slots)
        self.initial={'requests':['Billboard']}
        self.final={'defined':expected['domIds'][:],'requests':['Billboard'],'bids':0,
                    'publisherSlots':{'width':1440,'height':900,'slots':copy.deepcopy(units)}}

    def verify(self):
        return namespace['check'](self.entry,[],self.initial,self.final,self.slots)

    def test_btf_without_html_lazy_class_and_defined_empty_mapping_are_valid(self):
        self.assertEqual(self.html_slots,[('Billboard',False),('P1',False),('Branding_Left',False)])
        self.assertEqual(self.slots,[('Billboard',False),('P1',True),('Branding_Left',True)])
        self.assertEqual(self.verify(),[])
        self.final['requests'].append('P1')
        self.assertEqual(self.verify(),[])

    def test_missing_definition_or_eager_request_still_fails(self):
        self.final['defined'].remove('Branding_Left')
        self.assertIn('no GPT slot for Branding_Left',self.verify())
        self.final['defined'].append('Branding_Left')
        self.initial['requests']=[]
        self.assertIn('no initial ad request for Billboard',self.verify())

    def test_disabled_position_request_is_rejected(self):
        self.final['requests'].append('Branding_Left')
        self.assertIn('A publisher position disabled by its size map was requested',self.verify())

    def test_wrong_map_or_path_is_rejected(self):
        for key,value in [('sizes',[[480,1080]]),('gamPath','/wrong/Branding_Left')]:
            with self.subTest(key=key):
                before=copy.deepcopy(self.final)
                self.final['publisherSlots']['slots'][-1][key]=value
                self.assertIn('Publisher GPT path or current-viewport map differs: Branding_Left',self.verify())
                self.final=before

    def test_incomplete_duplicate_extra_or_wrong_viewport_observation_is_rejected(self):
        before=copy.deepcopy(self.final)
        for mutation in ['missing','duplicate','extra','viewport','absent']:
            with self.subTest(mutation=mutation):
                observed=self.final['publisherSlots']
                if mutation=='missing': observed['slots'].pop()
                elif mutation=='duplicate': observed['slots'].append(copy.deepcopy(observed['slots'][0]))
                elif mutation=='extra': observed['slots'].append({'id':'foreign','sizes':[],'gamPath':'/foreign'})
                elif mutation=='viewport': observed['width']=1920
                else: del self.final['publisherSlots']
                self.assertTrue(self.verify())
                self.final=copy.deepcopy(before)

    def test_old_runtime_retains_html_classification_and_eager_assertion(self):
        for version in ['3.9.1-tessera.preview.2','3.30.3','3.30.4']:
            with self.subTest(version=version):
                entry={'version':version,'demand':'gam','takeover':'none'}
                self.assertIs(namespace['publisher_containers'](entry,self.html_slots),self.html_slots)
                problems=namespace['check'](entry,[],self.initial,self.final,self.html_slots)
                self.assertIn('no initial ad request for P1,Branding_Left',problems)

    def test_publisher_metadata_cannot_hide_a_container_or_change_test_viewport(self):
        before=copy.deepcopy(self.entry)
        for mutation in ['missing','order','viewport']:
            with self.subTest(mutation=mutation):
                expected=self.entry['publisherBrowser']
                if mutation=='missing': expected['domIds'].pop()
                elif mutation=='order': expected['domIds'].reverse()
                else: expected['width']=1920
                with self.assertRaises(AssertionError): namespace['publisher_containers'](self.entry,self.html_slots)
                self.entry=copy.deepcopy(before)


class CorrectedPublisherParityMutations(PublisherParityMutations):
    def setUp(self):
        super().setUp()
        self.entry['version']='3.37.1'
        self.slots=namespace['publisher_containers'](self.entry,self.html_slots)


class EmptyWidthPublisherParityMutations(PublisherParityMutations):
    def setUp(self):
        super().setUp()
        self.entry['version']='3.37.2'
        self.slots=namespace['publisher_containers'](self.entry,self.html_slots)


class BrandingPublisherParityMutations(PublisherParityMutations):
    def setUp(self):
        super().setUp()
        self.entry['version']='3.37.3'
        self.slots=namespace['publisher_containers'](self.entry,self.html_slots)


class ScopedEmptyWidthParityMutations(unittest.TestCase):
    def setUp(self):
        PublisherParityMutations.setUp(self)
        self.entry['version']='3.37.2'
        expected=self.entry['publisherBrowser']
        for unit in expected['units']: unit['logicalCode']=unit['id']
        expected['novostiLayout']={'hiddenDomIds':['Branding_Left'],'definedDomIds':['Billboard','P1']}
        self.final['defined'].remove('Branding_Left')
        self.final['publisherSlots']['slots'].pop()
        self.slots=namespace['publisher_containers'](self.entry,self.html_slots)

    def verify(self):
        return namespace['check'](self.entry,[],self.initial,self.final,self.slots)

    def test_only_the_scoped_branding_definition_is_absent(self):
        self.assertEqual(self.slots,[('Billboard',False),('P1',True)])
        self.assertEqual(self.verify(),[])
        self.final['defined'].remove('P1')
        self.assertIn('no GPT slot for P1',self.verify())

    def test_hidden_branding_cannot_request_or_have_a_native_definition(self):
        self.final['requests'].append('Branding_Left')
        self.assertIn('A publisher position disabled by its size map was requested',self.verify())
        self.final['requests'].pop()
        self.final['publisherSlots']['slots'].append(copy.deepcopy(self.entry['publisherBrowser']['units'][-1]))
        self.assertIn('Publisher GPT map capture is incomplete or duplicated',self.verify())

    def test_layout_metadata_cannot_hide_other_slots_or_apply_to_older_profiles(self):
        before=copy.deepcopy(self.entry)
        for mutation in ['hide-p1','omit-p1','old-profile']:
            with self.subTest(mutation=mutation):
                expected=self.entry['publisherBrowser']
                if mutation=='hide-p1': expected['novostiLayout']['hiddenDomIds'].append('P1')
                elif mutation=='omit-p1': expected['novostiLayout']['definedDomIds'].remove('P1')
                else: self.entry['version']='3.37.1'
                with self.assertRaises(AssertionError): namespace['publisher_containers'](self.entry,self.html_slots)
                self.entry=copy.deepcopy(before)


class ScopedBrandingParityMutations(ScopedEmptyWidthParityMutations):
    def setUp(self):
        super().setUp()
        self.entry['version']='3.37.3'
        self.slots=namespace['publisher_containers'](self.entry,self.html_slots)


if __name__=='__main__': unittest.main()
