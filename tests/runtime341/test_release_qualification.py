"""Constructed aggregate admission controls; never native execution evidence."""
import copy
import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from artifact_attestation import AttestationError
from release_qualification import READERS,_read_cohort,assess_runtime341_release,qualify_runtime341_release

PIN='a'*64
PRIMARY={'source':{'runtimeSha256':PIN,'sourceHead':'b'*40,'pin':{'runtimeId':'ad-runtime-3.41.0','runtimeVersion':'3.41.0'}},'fixturesSha256':'c'*64}

class ReleaseBoundaryControls(unittest.TestCase):
    def run_input(self,value,qualify=False,reader=None):
        with tempfile.TemporaryDirectory()as directory:
            path=Path(directory)/'inputs.json';path.write_text(json.dumps(value))
            with patch('release_qualification.attest_fixtures',return_value=copy.deepcopy(PRIMARY)),patch('release_qualification._read_cohort',side_effect=reader or self.checked),patch('release_qualification._qualification_witness',return_value={'sourceRoot':'/unit-only','sourceHead':'a'*40,'files':{'tests/runtime341/'+v[0]+'.py':'f'*64 for v in READERS.values()}}):
                return (qualify_runtime341_release if qualify else assess_runtime341_release)(path,PIN,'b'*40)
    def checked(self,name,description,pin):
        # Unit-only stubs verify aggregate mechanics; these are not raw readers.
        return {'status':'PASS','source':{'runtimeSha256':pin}}, {'module':READERS[name][0],'sha256':'f'*64,'nativeCases':READERS[name][-1]}
    def valid(self):return {'schemaVersion':1,'kind':'runtime341-release-inputs','primaryFixturesPath':'/unit-only','cohorts':{name:{}for name in READERS}}
    def test_complete_fixed_dispatch_can_close_after_all_readers_return(self):
        value=self.run_input(self.valid(),True)
        self.assertTrue(value['fullAcceptance']);self.assertEqual(set(value['cohorts']),set(READERS))
    def test_executed_checker_sha_and_final_closure_must_be_identical(self):
        def different(name,description,pin):
            result,witness=self.checked(name,description,pin);witness['sha256']='d'*64
            return result,witness
        with self.assertRaisesRegex(AttestationError,'Executed independent checker differs'):
            self.run_input(self.valid(),True,reader=different)
    def test_whole_gate_head_cannot_change_after_a_reader_finishes(self):
        with tempfile.TemporaryDirectory()as directory:
            path=Path(directory)/'inputs.json';path.write_text(json.dumps(self.valid()))
            with patch('release_qualification.attest_fixtures',return_value=copy.deepcopy(PRIMARY)),patch('release_qualification._read_cohort',side_effect=self.checked),patch('release_qualification._qualification_witness',side_effect=[{'sourceHead':'a'*40,'files':{}},{'sourceHead':'b'*40,'files':{}}]):
                with self.assertRaisesRegex(AttestationError,'HEAD or committed closure changed'):
                    qualify_runtime341_release(path,PIN,'b'*40)
    def test_assessment_alone_is_never_full_acceptance(self):
        result=self.run_input(self.valid())
        self.assertTrue(result['nativeEvidenceComplete']);self.assertFalse(result['fullAcceptance'])
    def test_missing_hosted_or_native_visibility_never_closes(self):
        for key in ['hosted-test','native-visibility','publisher-compatibility']:
            value=self.valid();value['cohorts'][key]=None;result=self.run_input(value)
            self.assertFalse(result['fullAcceptance']);self.assertEqual(result['unmet'][0]['cohort'],key)
            with self.assertRaises(AttestationError):self.run_input(value,True)
    def test_a_claimed_proof_or_custom_reader_cannot_replace_raw_inputs(self):
        for key,value in [('status','PASS'),('fullAcceptance',True),('requiredCohorts',[])]:
            claimed=self.valid();claimed[key]=value
            with self.assertRaises(AttestationError):self.run_input(claimed)
        claimed=self.valid();claimed['cohorts']['custom-accepted']={}
        with self.assertRaises(AttestationError):self.run_input(claimed)
    def test_one_reader_failure_remains_visible_and_closed(self):
        def fail(name,description,pin):
            if name=='policy':raise AttestationError('coherent native request/account mismatch')
            return self.checked(name,description,pin)
        result=self.run_input(self.valid(),reader=fail)
        self.assertFalse(result['fullAcceptance']);self.assertEqual(result['unmet'],[{'cohort':'policy','reason':'coherent native request/account mismatch'}])
    def test_raw_dispatch_refuses_caller_code_and_wrong_or_incomplete_results(self):
        description={key:'unit-only'for key in ['fixtures_path','engine_refs','helper_root','helper_head','driver_root','entry_root','entry_commit','module_commit']}
        invalid={**description,'module':'arbitrary-code'}
        with self.assertRaises(AttestationError):_read_cohort('cache-context',invalid,PIN)
        result={'status':'PASS','source':{'runtimeId':'ad-runtime-3.41.0','version':'3.41.0','runtimeSha256':PIN},
                'coverage':{'total':12,'rows':[{'binding':{'runtimeSha256':PIN}}for _ in range(12)]}}
        for mutate in [lambda r:r['source'].update(runtimeSha256='d'*64),lambda r:r['coverage'].update(total=11),
                       lambda r:r['coverage']['rows'].pop(),lambda r:r['coverage']['rows'][0]['binding'].update(runtimeSha256='e'*64),
                       lambda r:r.update(status='PENDING')]:
            changed=copy.deepcopy(result);mutate(changed)
            with patch('release_qualification._execute_reader',return_value=(changed,'f'*64)),self.assertRaises(AttestationError):
                _read_cohort('cache-context',description,PIN)
    def test_parity_cannot_substitute_twelve_different_rows(self):
        result={'status':'PASS','source':{'runtimeId':'ad-runtime-3.41.0','version':'3.41.0','runtimeSha256':PIN},
                'coverage':{'total':216,'rows':[{'binding':{'runtimeSha256':PIN}}for _ in range(216)]},'artifacts':[{'key':'invented'}]}
        with patch('release_qualification._execute_reader',return_value=(result,'f'*64)),self.assertRaisesRegex(AttestationError,'compiled saved/candidate'):
            _read_cohort('parity',{'fixtures_path':'unit','report_path':'unit','expected_artifact_keys':['invented']},PIN)
    def test_distinct_identity28_requires_exact_count_and_caller_selected_generation(self):
        description={'epoch_summary_path':'unit','binding_summary_path':'unit','helpers_root':'unit',
                     'fixtures_path':'unit','crossed_fixtures_path':'unit',
                     'modern_execution':{'kind':'first-refresh-native-identity-28'}}
        result={'status':'PASS','kind':'runtime341-first-refresh-material-identity-qualification',
                'source':{'runtimeId':'ad-runtime-3.41.0','version':'3.41.0','runtimeSha256':PIN},
                'coverage':{'total':28,'rows':[{}for _ in range(28)]}}
        with patch('release_qualification._execute_reader',return_value=(result,'f'*64)):
            self.assertEqual(_read_cohort('identity',description,PIN)[1]['nativeCases'],28)
        for total,kind in [(24,result['kind']),(27,result['kind']),(29,result['kind']),(28,'runtime341-precommitted-identity-qualification')]:
            changed={**result,'kind':kind,'coverage':{'total':total,'rows':[{}for _ in range(total)]}}
            with patch('release_qualification._execute_reader',return_value=(changed,'f'*64)),self.assertRaises(AttestationError):
                _read_cohort('identity',description,PIN)
        with patch('release_qualification._execute_reader',return_value=(result,'f'*64)),self.assertRaises(AttestationError):
            _read_cohort('identity',{k:v for k,v in description.items()if k!='modern_execution'},PIN)
    def test_unrelated_source_does_not_reach_any_cohort(self):
        with patch('release_qualification.attest_fixtures',return_value=copy.deepcopy(PRIMARY)):
            with tempfile.TemporaryDirectory()as directory:
                path=Path(directory)/'input.json';path.write_text(json.dumps(self.valid()))
                with self.assertRaisesRegex(AttestationError,'Primary registered source'):
                    assess_runtime341_release(path,'d'*64)

if __name__=='__main__':unittest.main()
