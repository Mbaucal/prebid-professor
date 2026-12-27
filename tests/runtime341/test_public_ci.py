"""Pure public-CI transport/admission negatives, never native acceptance."""
import copy,importlib.util,json,tempfile,unittest,subprocess
from pathlib import Path
from unittest.mock import patch

ROOT=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('public341_ci',ROOT/'scripts/verify-runtime341-public-ci.py')
ci=importlib.util.module_from_spec(spec);spec.loader.exec_module(ci)
from ci_parity import EXPECTED_KEYS
import native_qualification as native
from native_qualification import _isolation


class PublicCiGuards(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory();self.addCleanup(self.temp.cleanup)
        self.root=Path(self.temp.name);self.head='a'*40;self.runtime='b'*64;self.index_sha='c'*64
        self.index={'schemaVersion':1,'kind':'runtime341-public-compiled-originals','sourceHead':self.head,'sourceRoot':str(self.root),
                    'runtimeSha256':self.runtime,'requiredKeys':sorted(EXPECTED_KEYS),'fixturesSha256':'d'*64,'sealSha256':'e'*64,
                    'producerFiles':{'unit':'f'*64},'commands':ci.prepare_commands('/unit/python'),
                    'files':{name:{'sha256':'f'*64,'bytes':1}for name in [ci.SEAL,*ci.PREPARED]},
                    'runtime341Qualified':False,'fullAcceptance':False}

    def validate(self,index):
        with patch.object(ci,'imports',return_value=(None,None,EXPECTED_KEYS,None)),patch.object(ci,'producer_pins',return_value={'unit':'f'*64}):
            ci.validate_index(index,self.head,self.runtime,self.root)

    def test_index_requires_exact_source_scope_seal_and_safe_files(self):
        self.validate(self.index)
        for mutation in ['source','root','runtime','scope','inventory','seal','unsafe','commands','producer']:
            index=copy.deepcopy(self.index)
            if mutation=='source':index['sourceHead']='0'*40
            elif mutation=='root':index['sourceRoot']='/foreign'
            elif mutation=='runtime':index['runtimeSha256']='0'*64
            elif mutation=='scope':index['fullAcceptance']=True
            elif mutation=='inventory':index['requiredKeys'].pop()
            elif mutation=='seal':del index['files'][ci.SEAL]
            elif mutation=='unsafe':index['files']['.generated/../escape']={'sha256':'0'*64,'bytes':1}
            elif mutation=='commands':index['commands'][3].append('--skip')
            else:index['producerFiles']['unit']='0'*64
            with self.subTest(mutation=mutation),self.assertRaises(AssertionError):self.validate(index)

    def write_engines(self):
        values=[]
        for engine in ci.ENGINES:
            directory=self.root/engine;directory.mkdir()
            command=['/unit/python','-B',str(self.root/'scripts/verify-runtime341-native.py'),'--fixtures',
                     str(self.root/ci.COMPILED/'runtime341-native-fixtures.json'),'--harness-seal',str(self.root/ci.SEAL),
                     '--engine',engine,'--output',str(self.root/'.generated/runtime341-ci-native'/engine)]
            p={'kind':'runtime341-public-ci-process','sourceHead':self.head,'sourceRoot':str(self.root),'runtimeSha256':self.runtime,
               'producerIndexSha256':self.index_sha,'sealSha256':self.index['sealSha256'],'engine':engine,'command':command,
               'processExitCode':0,'runtime341Qualified':False,'fullAcceptance':False}
            (directory/'public-ci-process.json').write_text(json.dumps(p))
            (directory/'native-engine.json').write_text(json.dumps({'engine':engine,'completed':True,'processExitCode':0,
                'status':'PASS','total':72,'passed':72,'cases':[{'unitOnly':True}for _ in range(72)]}))
            values.append(engine+'='+str(directory))
        return values

    def test_engine_envelopes_missing_duplicate_foreign_or_failed_rejected(self):
        values=self.write_engines();self.assertEqual(len(ci.engine_refs(values,self.head,self.runtime,self.index_sha,self.index)),3)
        for changed in [values[:2],[values[0],values[0],values[2]]]:
            with self.assertRaises(AssertionError):ci.engine_refs(changed,self.head,self.runtime,self.index_sha,self.index)
        path=self.root/'chromium/public-ci-process.json';initial=json.loads(path.read_text())
        for field,value in [('sourceHead','0'*40),('sourceRoot','/foreign'),('sealSha256','0'*64),('producerIndexSha256','0'*64),('processExitCode',1),('processExitCode',False),('fullAcceptance',True)]:
            altered=copy.deepcopy(initial);altered[field]=value;path.write_text(json.dumps(altered))
            with self.subTest(field=field,value=value),self.assertRaises(AssertionError):ci.engine_refs(values,self.head,self.runtime,self.index_sha,self.index)
        path.write_text(json.dumps(initial))
        path=self.root/'chromium/native-engine.json';original=json.loads(path.read_text())
        for field,value in [('completed',False),('processExitCode',1),('total',71),('cases',[]),('engine','firefox')]:
            changed=copy.deepcopy(original);changed[field]=value;path.write_text(json.dumps(changed))
            with self.subTest(field=field),self.assertRaises(AssertionError):ci.engine_refs(values,self.head,self.runtime,self.index_sha,self.index)

    def test_payload_tamper_rejected_before_qualification_or_copy(self):
        payload=self.root/'payload';(payload/'files').mkdir(parents=True)
        index=copy.deepcopy(self.index);raw=ci.serialized(index);(payload/'index.json').write_bytes(raw)
        for name in index['files']:
            target=ci.transported(payload,name);target.parent.mkdir(parents=True,exist_ok=True);target.write_bytes(b'X')
        with patch.object(ci,'inner_source',return_value=self.root),patch.object(ci,'assert_source_root'),patch.object(ci,'validate_index'):
            with self.assertRaisesRegex(AssertionError,'checksum'):ci.restore(self.head,self.runtime,payload,'0'*64)
            with self.assertRaisesRegex(AssertionError,'bytes differ'):ci.restore(self.head,self.runtime,payload,ci.sha(raw))
        self.assertFalse((self.root/ci.SEAL).exists())

    def test_actual_native_isolation_predicate_stays_mandatory(self):
        sample={'networkNamespace':'net:[2]','userNamespace':'user:[2]','interfaces':['lo'],
                'routes':'Iface Destination Gateway\n','loopbackFlags':8,'loopbackUp':False}
        value={'parent':{'networkNamespace':'net:[1]','userNamespace':'user:[1]'},'before':sample,'after':copy.deepcopy(sample)}
        _isolation(value)
        for field,changed in [('networkNamespace','net:[1]'),('interfaces',['lo','eth0']),('routes','Iface Destination\neth0 00000000\n'),('loopbackUp',True)]:
            wrong=copy.deepcopy(value);wrong['after'][field]=changed
            with self.subTest(field=field),self.assertRaises(AssertionError):_isolation(wrong)

    def test_cached_success_headers_cannot_create_a_qualified_summary(self):
        values=self.write_engines()
        inputs={'fixturesSha256':'f'*64,'source':{'pin':{'runtimeId':'ad-runtime-3.41.0','runtimeVersion':'3.41.0'},
                'runtimeSha256':self.runtime,'sourceHead':self.head}}
        with patch.object(ci,'restore',return_value=(self.root,self.index,inputs)),\
             patch.object(ci,'imports',return_value=(None,native,EXPECTED_KEYS,None)),self.assertRaisesRegex(AssertionError,'ordinary file'):
            ci.aggregate(self.head,self.runtime,self.root/'payload',self.index_sha,values)
        self.assertFalse((self.root/'.generated/runtime341-ci-native/qualification.json').exists())
        self.assertFalse((self.root/'.generated/runtime341-ci-native/qualification-proof.json').exists())

    def test_genuine_source_head_cleanliness_and_alias_boundary(self):
        repo=self.root/'repo';repo.mkdir()
        subprocess.run(['git','init','--quiet'],cwd=repo,check=True)
        (repo/'unit.txt').write_text('unit-only Git source; no runtime acceptance')
        subprocess.run(['git','add','unit.txt'],cwd=repo,check=True)
        subprocess.run(['git','-c','user.name=CI unit','-c','user.email=unit@example.invalid','commit','--quiet','-m','unit source'],cwd=repo,check=True)
        head=ci.git(repo,'rev-parse','HEAD').decode().strip();ci.assert_source_root(repo,head)
        with self.assertRaises(AssertionError):ci.assert_source_root(repo,'0'*40)
        alias=self.root/'alias';alias.symlink_to(repo,target_is_directory=True)
        with self.assertRaises(AssertionError):ci.assert_source_root(alias,head)
        (repo/'unit.txt').write_text('changed')
        with self.assertRaises(AssertionError):ci.assert_source_root(repo,head)

    def test_engine_hydration_preserves_bytes_and_refuses_overwrite(self):
        values=self.write_engines();restored=ci.hydrate_engines(values,self.root)
        for value in restored:
            engine,_,directory=value.partition('=')
            self.assertEqual((Path(directory)/'native-engine.json').read_bytes(),(self.root/engine/'native-engine.json').read_bytes())
        (self.root/'chromium/native-engine.json').write_text('changed transport')
        with self.assertRaisesRegex(AssertionError,'Existing raw engine'):ci.hydrate_engines(values,self.root)


if __name__=='__main__':unittest.main()
