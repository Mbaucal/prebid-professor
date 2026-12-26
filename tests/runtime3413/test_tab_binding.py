"""Tab receipt identity/resource tamper controls; no native browser execution."""
import copy
import hashlib
import importlib.util
import json
import tempfile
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


class CompleteTabReaderTests(unittest.TestCase):
    """Exercise the complete reader with the producer's canonical field name."""
    def setUp(self):
        directory=tempfile.TemporaryDirectory();self.addCleanup(directory.cleanup)
        self.admission={'artifactSourceHead':'a'*40,'runtimeSha256':'b'*64}
        self.artifacts=[];rows=[]
        for mode in ('on','off','off-extended'):
            folder=Path(directory.name)/mode;folder.mkdir()
            enabled=mode=='on';projection='native' if enabled else 'extended-gam' if mode=='off-extended' else 'gam-only'
            namespace='publisher-peer' if projection=='gam-only' else 'Peer'
            config={'core':{'globalRefresh':{'enabled':True,'minSeconds':30},
                            'adUnitRules':{namespace:{'refresh':{'enabled':False}}}}}
            snapshot={'site':{'gam_path':'/synthetic/'},'units':[{'code':code,'enabled':1,'type':'ATF'}for code in ('Primary','Peer')],
                'config':{'config_json':json.dumps({'runtimeControls':{'publisherCompatibility':{'units':{
                    code:{'domId':'publisher-'+code.lower(),'gamCode':'Custom'+code}for code in ('Primary','Peer')}}}})}}
            manifest={'mode':{'requestedPrebid':enabled,'effectivePrebid':enabled,'projection':projection,'inactiveFormats':[]}}
            for name,value in [('config.json',config),('snapshot.json',snapshot),('manifest.json',manifest)]:
                (folder/name).write_text(json.dumps(value))
            original={'key':'tab-'+mode,'scenario':'tabs','folder':str(folder),'zipSha256':'e'*64,
                'files':{'config.json':{'sha256':hashlib.sha256((folder/'config.json').read_bytes()).hexdigest()},
                         'ads.js':{'sha256':'d'*64},'ads.min.js':{'sha256':'f'*64}}}
            if enabled:original['files']['prebid.js']={'sha256':'1'*64}
            self.artifacts.append(original)
            artifact=verifier.tab_artifact(original,self.admission['runtimeSha256'])
            policies,eligible=verifier.saved_refresh_policy(artifact)
            def slot(code,count=0):
                index=1 if code=='Primary'else 2;dom='publisher-'+code.lower()
                native=dom if projection=='gam-only'else 'ad-slot-3412-'+str(index)
                return {'object':index,'nativeId':native,'path':'/synthetic/Custom'+code,
                        'ancestorIds':[dom]if native==dom else[native,dom],'targeting':{'refresh_count':[str(count)]}}
            initial_slots=[slot(code)for code in ('Primary','Peer')]
            call=lambda slots,at:{'at':at,'returned':True,'error':None,'slots':copy.deepcopy(slots),
                'context':{'readiness':{'consent':{'ready':True,'epoch':1}}}}
            initial={'errors':[],'calls':[{}]if enabled else[],'auctions':[{}]if enabled else[],
                'prebidVersion':'11.34.0'if enabled else None,'instrumentation':{'nativeRequestPointerUnchanged':True},
                'runtime':{'readiness':{'sdk':{'sha256':'1'*64,'requests':1,'status':'ready'}}}if enabled else{},
                'nativeSlots':copy.deepcopy(initial_slots),'gamCalls':[call(initial_slots,1)],
                'gptEvents':[{'type':'slotRequested','slot':copy.deepcopy(value)}for value in initial_slots]}
            final=copy.deepcopy(initial);final['nativeSlots']=[slot('Primary',1),slot('Peer')]
            final['gamCalls'].append(call([slot('Primary',1)],2))
            final['gptEvents'].append({'type':'slotRequested','slot':slot('Primary',1)})
            def wire(slots):
                return {'idEncoding':'gpt-dom-id-utf16-prefix-30','pathEncoding':'literal',
                    'entries':[{'wireId':value['nativeId'],'wirePath':value['path'],'targeting':value['targeting']}for value in slots]}
            initial_wire=[wire(initial_slots)];final_wire=initial_wire+[wire([slot('Primary',1)])]
            owners,refresh_native=verifier.native_refresh_targets(initial,artifact,eligible)
            for program in ('ads.js','ads.min.js'):
                for case in ('early-load-hidden','refresh-hidden'):
                    row={'engine':'firefox','program':program,'case':case,'zipSha256':original['zipSha256'],
                        'binding':verifier.case_binding(artifact,program),'passed':True,'checks':[{'passed':True}],
                        'resources':[{'kind':'wrapper','url':verifier.ORIGIN+'/original/'+program,'sha256':artifact['programHashes'][program]}],
                        'bidderRequests':[{}]if enabled else[],'errors':[],
                        'visibilityControls':[{'action':'hide','before':{'state':'visible'},'after':{'state':'hidden'}},
                                              {'action':'show','before':{'state':'hidden'},'after':{'state':'visible'}}],
                        'initial':{'state':copy.deepcopy(initial),'wire':copy.deepcopy(initial_wire)},
                        'hidden':{'state':copy.deepcopy(initial),'wire':copy.deepcopy(initial_wire),'visibility':{'state':'hidden'}},
                        'state':copy.deepcopy(final),'wire':copy.deepcopy(final_wire),
                        'savedRefreshPolicies':policies,'nativeRefreshOwners':owners,
                        'refreshEligibleNativeIds':sorted(refresh_native),
                        'initialLedger':verifier._native_ledger(initial,initial_wire,artifact),
                        'finalLedger':verifier._native_ledger(final,final_wire,artifact)}
                    if enabled:row['resources'].append({'kind':'sdk','sha256':'1'*64})
                    rows.append(row)
        self.result={'kind':'runtime3413-fresh-actual-tab-evidence','engine':'firefox','status':'PASS','completed':True,
            'sourceHead':self.admission['artifactSourceHead'],'runtimeSha256':self.admission['runtimeSha256'],
            'admission':copy.deepcopy(self.admission),'admissionAfter':copy.deepcopy(self.admission),'rows':rows}

    def validate(self,result=None):
        verifier.validate(result or self.result,self.artifacts,self.admission)

    def test_complete_twelve_rows_use_the_emitted_refresh_eligibility_field(self):
        self.assertEqual(len(self.result['rows']),12)
        self.assertTrue(all('refreshEligibleNativeIds'in row and'nativeRefreshEligibleNativeIds'not in row for row in self.result['rows']))
        self.validate()

    def test_missing_or_foreign_eligibility_cannot_pass_through_a_typo_alias(self):
        for mutation in ('missing','typo-alias','wrong-native','disabled-peer'):
            result=copy.deepcopy(self.result);row=result['rows'][0]
            if mutation=='missing':del row['refreshEligibleNativeIds']
            elif mutation=='typo-alias':row['nativeRefreshEligibleNativeIds']=row.pop('refreshEligibleNativeIds')
            elif mutation=='wrong-native':row['refreshEligibleNativeIds']=['foreign-slot']
            else:row['refreshEligibleNativeIds'].append('ad-slot-3412-2')
            with self.assertRaisesRegex(AssertionError,'refresh ownership'):
                self.validate(result)

    def test_full_reader_retains_native_event_wire_and_refresh_guards(self):
        for mutation in ('event','wire','counter','owner'):
            result=copy.deepcopy(self.result);row=result['rows'][0]
            if mutation=='event':row['state']['gptEvents'].pop()
            elif mutation=='wire':row['wire'][-1]['entries'][0]['wireId']='foreign-slot'
            elif mutation=='counter':row['state']['nativeSlots'][1]['targeting']['refresh_count']=['1']
            else:row['nativeRefreshOwners']['ad-slot-3412-1']='Peer'
            with self.assertRaises(AssertionError):self.validate(result)


if __name__=='__main__':unittest.main()
