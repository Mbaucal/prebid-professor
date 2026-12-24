"""Tab receipt identity/resource tamper controls; no native browser execution."""
import copy
import importlib.util
import unittest
from pathlib import Path

ROOT=Path(__file__).resolve().parents[2]
spec=importlib.util.spec_from_file_location('runtime3413_tab_verifier',ROOT/'scripts/verify-runtime3413-tabs.py')
verifier=importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)


class TabBindingTests(unittest.TestCase):
    def setUp(self):
        self.artifact={'key':'tab-off','runtimeSha256':'a'*64,'sourceKind':'fresh-local-original',
            'mode':{'effectivePrebid':False,'projection':'gam-only'},'effectiveConfigSha256':'b'*64,
            'originalSnapshotSha256':'c'*64,'sdkSha256':None,'programHashes':{'ads.js':'d'*64},'zipSha256':'e'*64}
        self.row={'program':'ads.js','zipSha256':'e'*64,'binding':verifier.case_binding(self.artifact,'ads.js'),
            'resources':[{'kind':'wrapper','url':verifier.ORIGIN+'/original/ads.js','sha256':'d'*64}],
            'bidderRequests':[],'state':{'calls':[],'auctions':[],'prebidVersion':None}}

    def validate(self):
        verifier.validate_tab_row_binding(self.row,self.artifact)

    def test_matching_bound_metadata(self):
        self.validate()

    def test_foreign_zip_program_runtime_config_snapshot_sdk_are_rejected(self):
        for key in ('zipSha256','programSha256','runtimeSha256','effectiveConfigSha256','originalSnapshotSha256','sdkSha256'):
            row=copy.deepcopy(self.row)
            if key=='zipSha256':row[key]='f'*64
            else:row['binding'][key]='f'*64
            with self.assertRaises(AssertionError):verifier.validate_tab_row_binding(row,self.artifact)

    def test_wrong_executed_program_or_off_sdk_activity_is_rejected(self):
        for mutation in ('wrapper','resource','calls','auctions','bidder'):
            row=copy.deepcopy(self.row)
            if mutation=='wrapper':row['resources'][0]['sha256']='f'*64
            elif mutation=='resource':row['resources'].append({'kind':'sdk','sha256':'f'*64})
            elif mutation=='bidder':row['bidderRequests']=[{}]
            else:row['state'][mutation]=[{}]
            with self.assertRaises(AssertionError):verifier.validate_tab_row_binding(row,self.artifact)

    def test_native_sdk_resource_and_lease_bind_the_selected_original(self):
        self.artifact.update(mode={'effectivePrebid':True,'projection':'native'},sdkSha256='1'*64)
        self.row['binding']=verifier.case_binding(self.artifact,'ads.js')
        self.row['resources'].append({'kind':'sdk','sha256':'1'*64})
        self.row['bidderRequests']=[{}]
        self.row['state'].update(calls=[{}],auctions=[{}],instrumentation={'nativeRequestPointerUnchanged':True},
            runtime={'readiness':{'sdk':{'sha256':'1'*64,'requests':1,'status':'ready'}}})
        self.validate()
        for mutation in ('resource','lease'):
            row=copy.deepcopy(self.row)
            if mutation=='resource':row['resources'][-1]['sha256']='2'*64
            else:row['state']['runtime']['readiness']['sdk']['sha256']='2'*64
            with self.assertRaises(AssertionError):verifier.validate_tab_row_binding(row,self.artifact)


if __name__=='__main__':unittest.main()
