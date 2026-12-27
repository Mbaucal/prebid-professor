"""Receipt tamper controls only; these are not browser evidence."""
import copy
import importlib.util
import json
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
spec = importlib.util.spec_from_file_location('runtime3413_lazy_verifier', ROOT / 'scripts/verify-runtime3413-lazy.py')
verifier = importlib.util.module_from_spec(spec)
spec.loader.exec_module(verifier)
from native_admission import validate_result_scope, validate_binding


def native_row(case, program, mode='off'):
    path = lambda role: '/synthetic/Custom' + role
    def peer(value):
        native = 'publisher-peer' if mode=='off' and (case!='redraw' or value<4) else (
            'ad-publisher-slot-'+str(value-3) if mode=='off' else 'ad-slot-3412-'+str(value))
        return {'object':value,'nativeId':native,'path':path('Peer'),
                'ancestorIds':['publisher-peer'] if native=='publisher-peer' else [native,'publisher-peer'],
                'targeting':{'refresh_count':['0']}}
    primary = {'object':1,'nativeId':'publisher-primary','path':path('Primary')}
    objects = list(range(2,7 if mode=='off' else 6)) if case=='redraw' else [2,3] if case=='consent-recovery' else [2]
    order = [primary,peer(2)]
    if case=='redraw':order += [peer(value) for value in objects[1:]]
    if case=='consent-recovery':order += [peer(3)]
    if case=='refresh':order += [primary,peer(2)]
    gam = [{'at':index+1,'returned':True,'error':None,'slots':[slot]} for index,slot in enumerate(order)]
    wire = [{'entries':[{'wireId':slot['nativeId'],'wirePath':slot['path']}]} for slot in order]
    def state(count,obj=2):
        return {'errors':[],'gamCalls':copy.deepcopy(gam[:count]),'calls':[],'auctions':[],'ends':[],
                'prebidVersion':None,'runtime':{'operations':None},
                'gptEvents':[{'type':'slotRequested','slot':copy.deepcopy(s)} for call in gam[:count] for s in call['slots']],
                'positions':[primary,peer(obj)] if obj is not None else []}
    row = {'key':'lazy-'+mode,'program':program,'case':case,'mode':mode,
           'projection':'gam-only' if mode=='off' else 'extended-gam' if mode=='off-extended' else 'native',
           'zipSha256':'c'*64,'engine':'chromium','status':'PASS','checks':[{'passed':True}],
           'pageErrors':[],'final':state(len(gam),objects[-1]),
           'resources':[{'kind':'wrapper','member':program,'sha256':'d'*64}],
           'bidderRequests':[],'wire':wire,'checkpoints':{}}
    def dom(obj,host,host_count):
        native=peer(obj)['nativeId'];child=native!='publisher-peer'
        token=host if not child else 20+obj-(4 if mode=='off' else 2)+1
        hosts=[{'hostToken':host,'visible':True,'containsNative':True}] if host_count==1 else [
            {'hostToken':value,'visible':value==host,'containsNative':value==host} for value in (12,13)]
        return {'nativeId':native,'nativeToken':token,'ownerHostToken':host,'selectedHostToken':host,
                'ownerVisible':True,'isChild':child,'nativeMatchCount':1,'hosts':hosts}
    if case=='redraw':
        generation_hosts=[11,12,12,13,12] if mode=='off' else [11,12,13,12]
        row['domRequests']=[{'at':index+1,'slotObject':obj,'path':path('Peer'),**dom(obj,host,1 if index<2 else 2)}
                            for index,(obj,host) in enumerate(zip(objects,generation_hosts))]
    def cp(name,count,obj=2,host=11,ratio=.75,width=300,top=None,ready=True,scroll=2240):
        chosen=wire[:count]
        value={'state':state(count,obj),'consent':{'ready':ready,'epoch':1},
            'wireCount':count,'peerWireCount':sum(e['wirePath']==path('Peer') for w in chosen for e in w['entries']),
            'primaryWireCount':sum(e['wirePath']==path('Primary') for w in chosen for e in w['entries']),
            'geometry':{'hostToken':host,'slotObject':obj,'nativeId':peer(obj)['nativeId'] if obj else None,
                        'width':width,'height':320,'top':1200-320*ratio if top is None else top,
                        'bottom':1200+320*(1-ratio) if top is None else top+320,
                        'ratio':ratio,'viewportHeight':1200,'scrollY':scroll}}
        if case=='redraw':
            value['dom']=dom(obj,host,1 if name in ('far-offscreen','prefetch-only','below-display-threshold','first-display','same-host-resize','redrawn-display') else 2)
            value['domRequests']=copy.deepcopy(row['domRequests'][:value['peerWireCount']])
        if mode=='on' and name!='far-offscreen':
            value['state']['auctions']=[{'nativeIds':[peer(2)['nativeId']]}]
        row['checkpoints'][name]=value
    if case in ('offscreen','redraw','refresh'):
        cp('far-offscreen',1,ratio=0,top=3200)
        cp('prefetch-only',1,ratio=0,top=1400)
        cp('below-display-threshold',1,ratio=.25)
        cp('first-display',2)
        cp('same-host-resize',2)
    if case=='redraw':
        extra=1 if mode=='off' else 0
        cp('redrawn-display',3,3,12)
        cp('hidden-duplicate',3+extra,3+extra,12)
        cp('mobile-copy-display',4+extra,4+extra,13)
        cp('mobile-same-host-resize',4+extra,4+extra,13)
        cp('desktop-return-display',5+extra,5+extra,12)
    elif case=='refresh':
        cp('before-refresh',2,ratio=1)
        cp('automatic-refresh',4,ratio=1)
    elif case in ('zero-at-entry','initial-zero'):
        before,after=('zero-at-entry','zero-entry-recovered') if case=='zero-at-entry' else ('initial-zero','initial-zero-recovered')
        cp(before,1,width=0,ratio=0)
        cp(after,2)
    elif case=='consent-recovery':
        cp('pending-cmp-visible',0,obj=None,ready=False)
        cp('consent-granted-initial',2)
        cp('revoked-cmp-replacement',2,obj=3,host=12,ready=False)
        cp('consent-recovered',3,obj=3,host=12)
    return row


class ResultBindingTests(unittest.TestCase):
    def setUp(self):
        folder=tempfile.TemporaryDirectory();self.addCleanup(folder.cleanup)
        snapshot={'site':{'gam_path':'/synthetic/'},'units':[{'code':role,'type':'BTF' if role=='Peer' else 'ATF','enabled':1} for role in ('Primary','Peer')],
            'config':{'config_json':json.dumps({'runtimeControls':{'publisherCompatibility':{'units':{role:{'gamCode':'Custom'+role} for role in ('Primary','Peer')}}}})}}
        (Path(folder.name)/'snapshot.json').write_text(json.dumps(snapshot))
        self.admission = {'artifactSourceHead': 'a' * 40, 'runtimeSha256': 'b' * 64}
        self.artifacts = [{'key': 'lazy-off', 'mode': 'off', 'scenario': 'lazy-lifecycle', 'projection': 'gam-only',
                           'zipSha256': 'c' * 64, 'folder':folder.name, 'files': {p: {'sha256': 'd' * 64} for p in ('ads.js', 'ads.min.js')}}]
        rows = [native_row(case, program) for program in ('ads.js', 'ads.min.js')
                for case in verifier.lazy.cases(self.artifacts[0])]
        self.result = {'kind': 'runtime3413-original-zip-lazy-lifecycle', 'engine': 'chromium',
            'sourceHead': self.admission['artifactSourceHead'], 'runtimeSha256': self.admission['runtimeSha256'],
            'completed': True, 'status': 'PASS', 'admission': copy.deepcopy(self.admission),
            'admissionAfter': copy.deepcopy(self.admission), 'rows': rows}

    def validate(self):
        verifier.validate(self.result, self.artifacts, self.admission)

    def test_complete_bound_reader_fixture(self):
        self.validate()

    def test_coherent_receipt_cannot_witness_its_own_foreign_source(self):
        self.result['sourceHead'] = 'e' * 40
        for key in ('admission', 'admissionAfter'):
            self.result[key]['artifactSourceHead'] = 'e' * 40
        with self.assertRaisesRegex(AssertionError, 'source header'):
            self.validate()

    def test_foreign_runtime_or_changed_harness_is_rejected(self):
        for mutation in ('runtime', 'harness'):
            result = copy.deepcopy(self.result)
            if mutation == 'runtime':
                result['runtimeSha256'] = 'e' * 64
            else:
                result['admissionAfter']['files'] = {}
            with self.assertRaises(AssertionError):
                verifier.validate(result, self.artifacts, self.admission)

    def test_ordinary_off_cannot_omit_redraw_width_or_cmp_cases(self):
        for case in ('redraw', 'zero-at-entry', 'initial-zero', 'consent-recovery'):
            result = copy.deepcopy(self.result)
            result['rows'] = [row for row in result['rows'] if row['case'] != case]
            with self.assertRaisesRegex(AssertionError, 'Missing/duplicate'):
                verifier.validate(result, self.artifacts, self.admission)

    def test_duplicate_program_case_or_engine_is_rejected(self):
        for mutation in ('duplicate', 'engine'):
            result = copy.deepcopy(self.result)
            if mutation == 'duplicate':
                result['rows'].append(copy.deepcopy(result['rows'][0]))
            else:
                result['rows'][0]['engine'] = 'webkit'
            with self.assertRaises(AssertionError):
                verifier.validate(result, self.artifacts, self.admission)

    def test_foreign_zip_or_executed_program_is_rejected(self):
        for mutation in ('zip', 'program'):
            result = copy.deepcopy(self.result)
            if mutation == 'zip':
                result['rows'][0]['zipSha256'] = 'e' * 64
            else:
                result['rows'][0]['resources'][0]['sha256'] = 'e' * 64
            with self.assertRaises(AssertionError):
                verifier.validate(result, self.artifacts, self.admission)

    def test_no_io_cannot_be_relabelled_native_acceptance(self):
        self.result['kind'] = 'runtime3413-missing-io-wrapper-resilience'
        with self.assertRaisesRegex(AssertionError, 'scope'):
            self.validate()

    def test_off_sdk_activity_and_unmatched_wire_are_rejected(self):
        for mutation in ('sdk', 'wire', 'native-event'):
            result = copy.deepcopy(self.result)
            if mutation == 'sdk':
                result['rows'][0]['bidderRequests'] = [{}]
            elif mutation == 'native-event':
                result['rows'][0]['final']['gptEvents']=[]
            else:
                result['rows'][0]['wire'].append({'entries': [{'wireId': 'retired', 'wirePath': '/synthetic/CustomPeer'}]})
            with self.assertRaises(AssertionError):
                verifier.validate(result, self.artifacts, self.admission)

    def test_missing_or_dummy_case_checkpoints_are_rejected(self):
        for case in ('offscreen', 'redraw', 'refresh', 'zero-at-entry', 'initial-zero', 'consent-recovery'):
            result = copy.deepcopy(self.result)
            target = next(row for row in result['rows'] if row['case'] == case)
            target['checkpoints'] = {'fixture': {}}
            with self.assertRaisesRegex(AssertionError, 'required checkpoint'):
                verifier.validate(result, self.artifacts, self.admission)

    def test_unchanged_redraw_generation_or_missing_identity_is_rejected(self):
        for mutation in ('same-object', 'same-host', 'missing-object', 'coherent-retired-object'):
            result = copy.deepcopy(self.result)
            row = next(row for row in result['rows'] if row['case'] == 'redraw')
            if mutation == 'coherent-retired-object':
                for state in [row['final']]+[cp['state'] for cp in row['checkpoints'].values()]:
                    for slot in state['positions']+[s for call in state['gamCalls'] for s in call['slots']]+[e['slot'] for e in state['gptEvents']]:
                        if slot['path'].endswith('/CustomPeer'):slot['object']=2
                for cp in row['checkpoints'].values():cp['geometry']['slotObject']=2
            elif mutation == 'same-object':
                row['checkpoints']['redrawn-display']['geometry']['slotObject'] = 2
                row['checkpoints']['redrawn-display']['state']['positions'][1]['object'] = 2
            elif mutation == 'same-host':
                row['checkpoints']['redrawn-display']['geometry']['hostToken'] = 11
            else:
                del row['checkpoints']['redrawn-display']['geometry']['slotObject']
            with self.assertRaises(AssertionError):
                verifier.validate(result, self.artifacts, self.admission)

    def test_fabricated_wire_counts_or_cmp_authority_are_rejected(self):
        for mutation in ('wire', 'cmp', 'width', 'recovery-host'):
            result = copy.deepcopy(self.result)
            if mutation == 'wire':
                row = next(row for row in result['rows'] if row['case'] == 'redraw')
                row['checkpoints']['redrawn-display']['peerWireCount'] = 1
            elif mutation == 'cmp':
                row = next(row for row in result['rows'] if row['case'] == 'consent-recovery')
                row['checkpoints']['revoked-cmp-replacement']['consent']['ready'] = True
            else:
                row = next(row for row in result['rows'] if row['case'] == 'zero-at-entry')
                field = 'width' if mutation == 'width' else 'hostToken'
                row['checkpoints']['zero-entry-recovered']['geometry'][field] = 0 if mutation == 'width' else 12
            with self.assertRaises(AssertionError):
                verifier.validate(result, self.artifacts, self.admission)

    def test_raw_native_path_must_match_the_admitted_requested_binding(self):
        original = Path(self.artifacts[0]['folder'])/'snapshot.json'
        value=json.loads(original.read_text());value['site']['gam_path']='/foreign-network/'
        original.write_text(json.dumps(value))
        with self.assertRaisesRegex(AssertionError,'requested original binding'):
            self.validate()

    def test_redraw_keeps_five_legacy_generations_and_four_existing_native_generations(self):
        for mode,count in (('off',5),('on',4),('off-extended',4)):
            row=native_row('redraw','ads.js',mode)
            verifier.validate_lifecycle_row(row)
            self.assertEqual(len(row['domRequests']),count)
            self.assertEqual([request['ownerHostToken'] for request in row['domRequests']],
                             [11,12,12,13,12] if mode=='off' else [11,12,13,12])

    def test_duplicate_migration_requires_the_same_visible_outer_and_a_unique_child(self):
        for mutation in ('changed-outer','nonunique-child','untyped-count','missing-dom','reused-native-node'):
            row=native_row('redraw','ads.js')
            cp=row['checkpoints']['hidden-duplicate']
            if mutation=='changed-outer':
                cp['geometry']['hostToken']=13
                cp['dom'].update(ownerHostToken=13,selectedHostToken=13)
                for host in cp['dom']['hosts']:
                    host.update(visible=host['hostToken']==13,containsNative=host['hostToken']==13)
            elif mutation=='nonunique-child':cp['dom']['nativeMatchCount']=2
            elif mutation=='untyped-count':cp['dom']['nativeMatchCount']=True
            elif mutation=='missing-dom':del cp['dom']
            else:
                value=cp['dom']['nativeToken']
                for name in ('mobile-copy-display','mobile-same-host-resize'):
                    row['checkpoints'][name]['dom']['nativeToken']=value
            with self.assertRaises(AssertionError):verifier.validate_lifecycle_row(row)

    def test_hidden_copy_cannot_receive_even_one_native_request(self):
        row=native_row('redraw','ads.js')
        request=row['domRequests'][2]
        request.update(ownerHostToken=13,ownerVisible=False)
        for host in request['hosts']:host['containsNative']=host['hostToken']==13
        for cp in row['checkpoints'].values():cp['domRequests']=copy.deepcopy(row['domRequests'][:cp['peerWireCount']])
        with self.assertRaisesRegex(AssertionError,'selected visible authored copy'):
            verifier.validate_lifecycle_row(row)

    def test_duplicate_migration_does_not_authorize_a_retired_callback_or_refresh_count(self):
        for mutation in ('retired-callback','refresh-count'):
            row=native_row('redraw','ads.js')
            if mutation=='retired-callback':
                old=copy.deepcopy(row['final']['gamCalls'][2])
                row['final']['gamCalls'].append(old)
                row['final']['gptEvents'].append({'type':'slotRequested','slot':copy.deepcopy(old['slots'][0])})
                row['wire'].append(copy.deepcopy(row['wire'][2]))
                row['domRequests'].append(copy.deepcopy(row['domRequests'][1]))
            else:row['final']['gamCalls'][3]['slots'][0]['targeting']['refresh_count']=['1']
            with self.assertRaises(AssertionError):verifier.validate_lifecycle_row(row)

    def test_legacy_migration_cannot_be_relabelled_as_native_or_extended(self):
        for mode in ('on','off-extended'):
            row=native_row('redraw','ads.js');row['mode']=mode
            if mode=='on':
                native=row['checkpoints']['far-offscreen']['geometry']['nativeId']
                for name,cp in row['checkpoints'].items():
                    if name!='far-offscreen':cp['state']['auctions']=[{'nativeIds':[native]}]
            with self.assertRaises(AssertionError):verifier.validate_lifecycle_row(row)

    def test_supported_inventory_is_exactly44_native_rows_per_engine(self):
        from native_admission import required_artifacts
        rows = [{'key': key, 'mode': role[0], 'scenario': role[2]} for key, role in required_artifacts().items()]
        self.assertEqual(sum(len(verifier.lazy.cases(row)) * 2 for row in rows if verifier.lazy.selected(row)), 44)
        self.assertEqual(sum(len(verifier.lazy.resilience_cases(row)) * 2 for row in rows), 6)


if __name__ == '__main__':
    unittest.main()
