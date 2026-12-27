"""Constructed boundary controls only, never native-execution evidence."""
import copy
import hashlib
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from identity_qualification import material_execution_contract,material_refs,_fresh_peer,_material_accounting
from artifact_attestation import AttestationError


class MaterialIdentityControls(unittest.TestCase):
    def plan(self):
        base={'helper_head':'a'*40,'driver_root':'/reviewed/base','entry_commit':'b'*40,
              'epoch_module_commit':'c'*40,'binding_module_commit':'d'*40}
        return {'kind':'first-refresh-native-identity-28','baseline':base,
                'material':{'driver_root':'/reviewed/material','entry_commit':'e'*40,
                            'epoch_module_commit':'f'*40,'binding_module_commit':'1'*40,
                            'refs_path':'/reviewed/refs.json','refs_sha256':'2'*64}}

    def test_explicit_new_plan_cannot_adopt_unknown_fields_or_partial_source_pins(self):
        plan=self.plan();self.assertEqual(material_execution_contract(plan),plan)
        changes=[lambda p:p.update(kind='anything'),lambda p:p.update(fullAcceptance=True),
                 lambda p:p['material'].update(refs_sha256='a'*63),
                 lambda p:p['material'].update(epoch_module_commit='A'*40),
                 lambda p:p['material'].update(entry_commit=True),
                 lambda p:p['material'].update(driver_root=''),
                 lambda p:p['material'].update(refs_path='/nul\0'),
                 lambda p:p['material'].pop('binding_module_commit'),
                 lambda p:p['baseline'].update(helper_head='a'*39)]
        for mutate in changes:
            changed=copy.deepcopy(plan);mutate(changed)
            with self.assertRaises(ValueError):material_execution_contract(changed)

    def test_exact_four_native_processes_are_hash_bound_and_cover_both_programs(self):
        refs=[{'family':family,'engine':'webkit','program':program,
               'path':'/constructed/'+family+'/'+program,'sha256':'a'*64}
              for family in ['epoch','binding'] for program in ['ads.js','ads.min.js']]
        value={'schemaVersion':1,'kind':'runtime341-precommitted-identity-first-refresh-material-refs','receipts':refs}
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'refs.json'
            def profile(value):
                path.write_text(json.dumps(value));return {'refs_path':str(path),'refs_sha256':hashlib.sha256(path.read_bytes()).hexdigest()}
            self.assertEqual(material_refs(profile(value)),refs)
            for change in [lambda v:v.update(schemaVersion=True),lambda v:v.update(kind='old-summary'),
                           lambda v:v.update(passed=True),lambda v:v['receipts'].pop(),
                           lambda v:v['receipts'][0].update(engine='chromium'),
                           lambda v:v['receipts'][0].update(sha256='f'*63),
                           lambda v:v['receipts'][1].update(program='ads.js'),
                           lambda v:v['receipts'][1].update(path=v['receipts'][0]['path'])]:
                changed=copy.deepcopy(value);change(changed)
                with self.assertRaises(ValueError):material_refs(profile(changed))
            pinned=profile(value);path.write_text(json.dumps({**value,'passed':True}))
            with self.assertRaises(AttestationError):material_refs(pinned)

    def test_current_peer_must_render_new_adid_with_current_generation_and_epoch(self):
        owner={'nativeId':'N-peer','generation':2}
        before={'gamCalls':[{'slots':[{'nativeId':'N-peer','targeting':{'hb_adid':['initial']}}]}]}
        request={'requestId':'request-new','nativeId':'N-peer','logicalId':'Peer','generation':2,
                 'consentEpoch':3,'auctionId':'auction-current','ambiguous':False}
        after={'runtime':{'readiness':{'consent':{'epoch':3}},'operations':{'requests':[request]}},
               'gamCalls':before['gamCalls']+[{'slots':[{'nativeId':'N-peer','targeting':{'hb_adid':['fresh']}}]}],
               'seenNativeBids':[{'nativeId':'N-peer','status':'rendered','adId':'fresh','requestId':'request-new','auctionId':'auction-current'}],
               'renders':[{'adId':'fresh'}]}
        _fresh_peer(before,after,{},'Peer',owner)
        def replay_initial(value):
            value['gamCalls'][-1]['slots'][0]['targeting']['hb_adid']=['initial']
            value['seenNativeBids'][0]['adId']='initial';value['renders'][0]['adId']='initial'
        for change in [replay_initial,lambda a:a['runtime']['operations']['requests'][0].update(generation=1),
                       lambda a:a['runtime']['operations']['requests'][0].update(consentEpoch=2),
                       lambda a:a['runtime']['operations']['requests'][0].update(nativeId='foreign'),
                       lambda a:a['runtime']['operations']['requests'][0].update(logicalId='Primary'),
                       lambda a:a['runtime']['operations']['requests'][0].update(ambiguous=True),
                       lambda a:a.update(renders=[])]:
            changed=copy.deepcopy(after);change(changed)
            with self.assertRaises(ValueError):_fresh_peer(before,changed,{},'Peer',owner)
        with self.assertRaises(ValueError):_fresh_peer(before,after,{},'Peer',owner,excluded_auctions={'auction-current'})

    def test_physical_native_handoffs_equal_each_current_instance_cycle_count(self):
        def point(primary,pc,peer_count):
            slots=[{'nativeId':'old-primary'},{'nativeId':'peer'}]
            if primary!='old-primary':slots += [{'nativeId':primary} for _ in range(pc)]
            slots += [{'nativeId':'peer'} for _ in range(peer_count-1)]
            return {'state':{'owners':{'Primary':{'nativeId':primary},'Peer':{'nativeId':'peer'}},
                             'gamCalls':[{'slots':[slot]} for slot in slots],
                             'runtime':{'revenue':{'positions':[
                                 {'id':'Primary','instance':1 if primary=='old-primary' else 3,'cycles':pc},
                                 {'id':'Peer','instance':2,'cycles':peer_count}]}}}}
        row={'case':'identity-retirement','checkpoints':{
            'initialHeld':point('old-primary',1,1),'replacementBeforeOldResponse':point('new-primary',1,2),
            'afterOldResponse':point('new-primary',1,2),'followingNaturalRefresh':point('new-primary',2,3)}}
        with patch('identity_qualification._ownership',side_effect=lambda state,artifact:state['owners']):
            _material_accounting(row,{})
            duplicate=copy.deepcopy(row)
            for label in ['replacementBeforeOldResponse','afterOldResponse','followingNaturalRefresh']:
                duplicate['checkpoints'][label]['state']['gamCalls'].append({'slots':[{'nativeId':'new-primary'}]})
            with self.assertRaisesRegex(ValueError,'per-instance cycle count'):_material_accounting(duplicate,{})
            changed=copy.deepcopy(row)
            changed['checkpoints']['afterOldResponse']['state']['runtime']['revenue']['positions'][0]['instance']=4
            with self.assertRaisesRegex(ValueError,'another revenue instance'):_material_accounting(changed,{})


if __name__=='__main__':unittest.main()
