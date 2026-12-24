"""Actual automatic refresh cancellation controls with a healthy eligible peer.

Inputs change only real DOM geometry. Native auction events trigger the race;
the driver never calls requestBids, targeting, GAM refresh or completion callbacks.
This is the first bounded native release cohort, not whole-version acceptance.
"""
import copy
from collections import Counter

from artifact_attestation import check,record
from native_browser import advance
from native_qualification import _case,_logical_slot

CASES=frozenset(['refresh-before-auction-hidden','refresh-after-auction-hidden','refresh-after-targeting-hidden'])


def checkpoint(page,row):
    return {'at':page.evaluate('Date.now()'),'state':page.evaluate('__qa341.read()'),
            'wire':copy.deepcopy(row['wire']),'bidderRequests':copy.deepcopy(row['bidderRequests']),
            'resources':copy.deepcopy(row['resources'])}


def handed(state,artifact):
    return Counter(_logical_slot(slot,artifact,call.get('context',{}))
                   for call in state['gamCalls']for slot in call['slots'])


def revenue_cycles(state,logical_id,artifact):
    rows=(state.get('runtime',{}).get('revenue')or{}).get('positions',[])
    namespace=artifact['coreInventoryNamespace']
    dom_key=(namespace=='publisher-dom' or namespace=='shared-key-set' and artifact['mode']['projection']=='gam-only')
    position_id=artifact['logicalBindings'][logical_id]['domId'] if dom_key else logical_id
    selected=[row for row in rows if row.get('id')==position_id]
    check(len(selected)==1 and type(selected[0].get('cycles')) is int,
          'Refresh accounting has no unique actual position cycle counter')
    return selected[0]['cycles']


class RefreshGeometryScenario:
    def __init__(self,name):
        check(name in CASES,'Unsupported native refresh scenario')
        self.name=name

    def run(self,page,row,artifact,assertion):
        roles=artifact['roles'];primary=roles.get('primaryLogicalId');peer=roles.get('peerLogicalId')
        assertion(primary in artifact['logicalBindings'] and peer in artifact['logicalBindings'],
                  'Saved primary and healthy peer roles exist')
        core=artifact['config']['core'];rules=core.get('adUnitRules',{})
        for logical_id in [primary,peer]:
            policy=rules.get(logical_id,rules.get('__DEFAULT__',{})).get('refresh',core.get('globalRefresh',{}))
            assertion(policy.get('enabled') is True and policy.get('minSeconds')==30 and
                      policy.get('minGapSeconds',30)<=30,
                      'Original primary/peer policy enables the configured30-second refresh')
        if self.name!='refresh-before-auction-hidden':
            assertion(artifact['mode']['effectivePrebid'],'Auction/targeting races require an actual ON artifact')
        row['checkpoints']={'initial':checkpoint(page,row)}
        initial=row['checkpoints']['initial']['state'];counts=handed(initial,artifact)
        assertion(counts[primary]==counts[peer]==1,'Both real primary and peer completed exactly one initial handoff')
        bindings=artifact['logicalBindings'];outer=bindings[primary]['domId']
        actual=next(slot for slot in initial['nativeSlots']if bindings[primary]['domId'] in slot['ancestorIds'])
        trigger={'refresh-before-auction-hidden':'geometry-before-automatic-refresh',
                 'refresh-after-auction-hidden':'auctionEnd','refresh-after-targeting-hidden':'slotSetTargeting'}[self.name]
        page.evaluate(r'''input=>{
          const q=window.__qa341,host=document.getElementById(input.outer);
          const geometry=()=>{const b=host.getBoundingClientRect();return {x:b.x,y:b.y,width:b.width,height:b.height,display:getComputedStyle(host).display};};
          q.phase=input.name;
          q.refreshScenario={name:input.name,primaryNativeId:input.nativeId,trigger:input.trigger,
            armedAt:Date.now(),actions:[],fired:false,originalDisplay:host.style.display};
          const hide=(event)=>{
            const control=q.refreshScenario;
            if(control.fired||q.phase!==input.name)return;
            const before=geometry();
            host.style.display='none';
            control.actions.push({kind:'geometry',logicalId:input.logicalId,domId:input.outer,
              nativeId:input.nativeId,at:Date.now(),before,after:geometry(),event});
            control.fired=true;control.triggerState=JSON.parse(JSON.stringify(q.read()));
          };
          if(input.trigger==='geometry-before-automatic-refresh')hide({type:'fixture-geometry-input'});
          else if(input.trigger==='slotSetTargeting')q.targetingObservers.push(event=>{
            const values=Array.isArray(event.value)?event.value:[event.value];
            const actual=event.slot.targeting.hb_adid||[];
            if(event.phase===input.name&&event.slot.nativeId===input.nativeId&&event.key==='hb_adid'&&
               values.some(value=>typeof value==='string'&&value&&actual.includes(value)))
              hide({type:'slot.'+event.method,slot:event.slot,key:event.key,value:event.value,returned:event.returned});
          });
          else pbjs.onEvent(input.trigger,event=>{
            if((event.adUnitCodes||[]).includes(input.nativeId))
              hide({type:'auctionEnd',auctionId:event.auctionId,nativeIds:event.adUnitCodes});
          });
        }''',{'name':self.name,'outer':outer,'nativeId':actual['nativeId'],'logicalId':primary,'trigger':trigger})
        # Configured refresh remains automatic. The time advance includes both
        # the30-second eligibility interval and native auction completion.
        advance(page,37000)
        control=page.evaluate('__qa341.refreshScenario')
        row['actions']=control['actions']
        row['trigger']={key:value for key,value in control.items()if key not in ['actions','originalDisplay']}
        row['checkpoints']['final']=checkpoint(page,row)
        assertion(control['fired'],'The genuine configured automatic refresh reached the selected race boundary')
        assertion(control['actions'][0]['before']['width']>0 and control['actions'][0]['after']['width']==0,
                  'Actual publisher DOM geometry became non-visible')

    def validate(self,row,artifact,engine):
        common=_case(row,artifact,engine,allowed_cases=CASES)
        primary=artifact['roles']['primaryLogicalId'];peer=artifact['roles']['peerLogicalId']
        initial=record(row.get('checkpoints',{}).get('initial'),'Initial native refresh checkpoint')['state']
        final=row['state'];before=handed(initial,artifact);after=handed(final,artifact)
        check(before[primary]==before[peer]==1,'Refresh scenario lacks initial positive controls')
        check(after[primary]==before[primary] and after[peer]>before[peer],
              'Cancelled primary sent GAM or healthy eligible peer was suppressed')
        check(revenue_cycles(final,primary,artifact)==revenue_cycles(initial,primary,artifact),
              'Cancelled primary incremented actual committed cycle accounting')
        check(revenue_cycles(final,peer,artifact)>revenue_cycles(initial,peer,artifact),
              'Healthy peer did not commit an actual native handoff cycle')
        actions=row.get('actions');check(isinstance(actions,list)and len(actions)==1,'Expected one actual geometry action')
        action=actions[0];check(action.get('logicalId')==primary and action.get('before',{}).get('width',0)>0 and
              action.get('after',{}).get('width')==0,'Refresh negative input was not the actual primary geometry')
        native_id=action['nativeId']
        calls=[value for value in final['calls']if value.get('phase')==self.name]
        primary_calls=[value for value in calls if any(unit['nativeId']==native_id for unit in value['units'])]
        if self.name=='refresh-before-auction-hidden':
            check(not primary_calls,'Ineligible primary started a Prebid auction before its refresh gate')
        else:
            check(primary_calls,'Race scenario never started the real primary native auction')
            event=action.get('event',{})
            auction_end=self.name=='refresh-after-auction-hidden'
            check(event.get('type') in (['auctionEnd'] if auction_end else ['slot.setConfig','slot.setTargeting']),
                  'The race was not triggered by the actual selected native event')
            if auction_end:
                check(any(value.get('auctionId')==event.get('auctionId') and native_id in value.get('nativeIds',[])
                          for value in final['ends']),'Captured real auction completion is missing')
            else:
                check(any(value.get('phase')==self.name and value.get('slot',{}).get('nativeId')==native_id and
                          value.get('key')=='hb_adid' and value.get('returned') is True
                          and value.get('method') in ['setConfig','setTargeting']
                          for value in final['slotTargeting']),'Actual native GAM targeting boundary did not execute')
                ad_ids=event.get('slot',{}).get('targeting',{}).get('hb_adid',[])
                if isinstance(ad_ids,str):ad_ids=[ad_ids]
                values=event.get('value')
                if not isinstance(values,list):values=[values]
                check(event.get('returned') is True and ad_ids and any(isinstance(value,str)and value and value in ad_ids for value in values),
                      'Targeting race fired on a clear or an unapplied native creative ID')
                trigger_bids={bid['adId']:bid for bid in row['trigger']['triggerState']['seenNativeBids']}
                final_bids={bid['adId']:bid for bid in final['seenNativeBids']}
                check(ad_ids and all(ad_id in trigger_bids and ad_id in final_bids and
                      trigger_bids[ad_id].get('object')==final_bids[ad_id].get('object') and
                      trigger_bids[ad_id].get('status')==final_bids[ad_id].get('status') for ad_id in ad_ids),
                      'A targeted cancelled native bid was lost or its native status was reset')
        common.update(kind='runtime341-native-refresh-core-case',scope='partial-release-cohort',fullAcceptance=False,
                      primaryLogicalId=primary,peerLogicalId=peer,
                      primaryHandoffs=after[primary],peerHandoffs=after[peer])
        return common
