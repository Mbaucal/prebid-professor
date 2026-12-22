"""Independent actual-native cache controls; never trusts runner counter summaries."""
import json
import re
from collections import Counter
from pathlib import Path

from artifact_attestation import check,read_file,record,same
from native_qualification import _case,_native_ledger
from sticky_qualification import _counts,_cycles

CASES=frozenset(['cache-expiry','cache-context','cache-targeted-consumed','cache-cancelled-accounting'])


def _adids(targeting):
    return {value for key,values in targeting.items()if key=='hb_adid'or key.startswith('hb_adid_')
            for value in (values if isinstance(values,list)else[values])if isinstance(value,str)and value}


def _selected(state,wire):
    return {value for call in state['gamCalls']for slot in call['slots']for value in _adids(slot['targeting'])}|{
        value for request in wire for entry in request['entries']for value in _adids(entry['targeting'])}


def _owner(state,logical):
    rows=[value for value in state['runtime']['publisher']['slots']if value.get('logicalId')==logical and value.get('current')is True]
    check(len(rows)==1,'Cache position lacks one actual current native generation')
    return rows[0]


def _point(row,name,artifact):
    point=record(row.get('checkpoints',{}).get(name),'Cache actual checkpoint '+name)
    state=record(point.get('state'),'Cache native state '+name);_native_ledger(state,point.get('wire'),artifact)
    check(type(point.get('at'))is int,'Cache checkpoint has no actual browser-clock timestamp')
    return point,state


def _unchanged(before,after,*,json_status=False):
    lookup={value['adId']:value for value in after['seenNativeBids']}
    for old in before['seenNativeBids']:
        new=lookup.get(old['adId']);check(new is not None,'Previously observed native bid object disappeared')
        if json_status:
            check({key:value for key,value in old.items()if key!='status'}=={key:value for key,value in new.items()if key!='status'}and
                  old.get('status')==new.get('status'),'Actual native bid identity/value/status changed across JSON observation')
        else:check(same(new,old),'Actual native bid identity/value/status was rewritten')


def _fallback(calls,wire,metadata):
    def safe(targeting):
        fields={key:value for key,value in targeting.items()if key.startswith('hb_')}
        return (targeting.get('aq_bid_origin')==['none']and
                all(key in metadata and value==metadata[key]for key,value in fields.items()))
    check(calls and wire and all(value.get('returned')is True and not value.get('error')for value in calls)and
          all(safe(slot['targeting'])for call in calls for slot in call['slots'])and
          all(safe(entry['targeting'])for request in wire for entry in request['entries']),
          'Cache rejection fallback retained a bid/deal/price/adId selector or wrong static version')


def _cache_case(row,artifact,engine):
    check(row.get('kind')=='runtime341-native-cache-case'and row.get('runtime341Qualified')is False and
          row.get('fullAcceptance')is False,'Cache evidence is not a bounded native case')
    # Normalize only the schema marker for the shared independent byte/native
    # ledger reader. Every execution field remains the retained original value.
    proof=_case({**row,'kind':'runtime341-native-case'},artifact,engine,allowed_cases=CASES)
    name=row['case'];variant=row.get('contextVariant');check((name=='cache-context'and variant in ['consent','device','floor'])or
        name!='cache-context'and variant is None,'Cache context variant differs')
    primary=artifact['roles']['primaryLogicalId'];peer=artifact['roles']['peerLogicalId'];roles=[primary,peer]
    config=artifact['config'];saved=record(config.get('bidCache'),'Saved cache policy')
    check(saved.get('defaultEnabled')is True and all(saved.get('positions',{}).get(logical)is True for logical in roles),
          'Native cache policy is not enabled for both actual peers')
    if name in ['cache-targeted-consumed','cache-cancelled-accounting']:
        check(type(saved.get('maxAgeSeconds'))is int and saved['maxAgeSeconds']>=180,
              'Consumption/cancellation cache test can be masked by saved age expiry')
    initial_point,initial=_point(row,'initial',artifact);first_point,current=_point(row,'firstEmptyRefresh',artifact)
    owners={logical:_owner(initial,logical)for logical in roles}
    check(all(_counts(initial,artifact)[logical]==_cycles(initial,logical,artifact)==1 for logical in roles),
          'Cache control lacks one positive initial actual handoff/cycle for both peers')
    for state in [initial,current,row['state']]:
        cache=record(state['runtime'].get('cache'),'Actual native cache state')
        check(cache.get('status')=='active'and cache.get('defaultEnabled')is True and cache.get('maxAgeSeconds')==saved['maxAgeSeconds']and
              all(logical in {value['code']for value in cache['positions']if value.get('enabled')is True}for logical in roles)and
              all(_owner(state,logical)==owners[logical]for logical in roles),'Actual cache deactivated or a native generation changed')
    check(len(current['auctions'])>len(initial['auctions'])and len(first_point['bidderRequests'])>len(initial_point['bidderRequests']),
          'Cache selection was not preceded by a real native auction and fresh SSP exchange')
    initial_selected=_selected(initial,initial_point['wire']);check(row.get('initialSubmittedAdIds')==sorted(initial_selected),
                                                                 'Initial submitted native adId inventory differs')
    expected_ttl=5 if name=='cache-expiry'else 360;reserves={}
    for logical in roles:
        bids=[value for value in initial['seenNativeBids']if value.get('nativeId')==owners[logical]['nativeId']and
              value.get('bidder')=='pubmatic'and value.get('cpm')==1]
        check(len(bids)==1,'Actual native adapter did not produce exactly one lower PubMatic reserve')
        reserve=bids[0];check(reserve.get('ttl')==expected_ttl and reserve.get('currency')=='EUR'and
              reserve.get('status')not in ['rendered','targetingSet']and reserve['adId']not in initial_selected and
              same(reserve,row.get('initialNativeReserves',{}).get(logical)),
              'Actual native reserve was already submitted/rendered or differs from untouched native TTL/identity')
        reserves[logical]=reserve
    requests=row.get('bidderRequests');initial_requests=[value for value in requests if value.get('stage')=='initial']
    check({value.get('bidder')for value in initial_requests}=={'pubmatic','openx'}and
          all(value.get('responseExpirySeconds')==expected_ttl and value.get('responseBidCount')==
              len(value['impressions'])*(2 if value['bidder']=='pubmatic'else 1)for value in initial_requests),
          'Native reserve input lacks the genuine two-bid same-imp/TTL transport control')
    later_requests=first_point['bidderRequests'][len(initial_point['bidderRequests']):]
    check(later_requests and all(value.get('stage')!='initial'and value.get('responseBidCount')==0 for value in later_requests),
          'Fresh refresh SSP responses were not actually empty')
    readable=read_file(Path(artifact['filesDir'])/'ads.js',expected=artifact['programHashes']['ads.js']).decode()
    puc=re.findall(r'\bvar PUC_VERSION\s*=\s*("[^"\r\n]+")\s*;',readable)
    check(len(puc)==1,'Original creative-version literal is ambiguous')
    metadata={'hb_ver':[json.loads(puc[0])],'hb_version':['v'+artifact['nativeBootstrap']['version']]}
    check(all(re.fullmatch(r'v?\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?',value[0])for value in metadata.values()),
          'Cache static version metadata is not the actual source/SDK baseline')
    later_calls=current['gamCalls'][len(initial['gamCalls']):];later_wire=first_point['wire'][len(initial_point['wire']):]
    check(not initial_selected&_selected({'gamCalls':later_calls},later_wire),'Previously submitted/rendered native adId was reused')
    delta=lambda before,after,key:after['runtime']['cache']['counters'][key]-before['runtime']['cache']['counters'][key]
    if name=='cache-targeted-consumed':
        check(all(any(slot['nativeId']==owners[logical]['nativeId']and slot['targeting'].get('hb_adid')==[reserves[logical]['adId']]and
                      slot['targeting'].get('aq_bid_origin')==['cached']for call in later_calls for slot in call['slots'])for logical in roles),
              'An actually unsubmitted native reserve did not win at the real cached handoff')
        check(delta(initial,current,'cachedWins')==2 and delta(initial,current,'freshWins')==0 and
              all(_counts(current,artifact)[logical]==_cycles(current,logical,artifact)==2 for logical in roles),
              'First native cache selections did not commit exactly two actual eligible handoffs/cycles')
        rendered={value['adId']for value in current['seenNativeBids']if value.get('status')=='rendered'}
        check(all(reserve['adId']in rendered for reserve in reserves.values()),'Selected cached native reserves never actually rendered')
        final_point,final=_point(row,'followingEmptyRefresh',artifact)
        _fallback(final['gamCalls'][len(current['gamCalls']):],final_point['wire'][len(first_point['wire']):],metadata)
        check(delta(current,final,'cachedWins')==0 and all(_counts(final,artifact)[logical]==_cycles(final,logical,artifact)==3 for logical in roles),
              'Consumed native reserve won again or suppressed another eligible actual GAM request')
        elapsed=final_point['at']-initial_point['at']
        check(0<elapsed<saved['maxAgeSeconds']*1000 and all(elapsed<(reserve['ttl']-1)*1000 for reserve in reserves.values()),
              'Consumption result is masked by native TTL or saved cache age expiry')
        _unchanged(current,final)
    elif name=='cache-cancelled-accounting':
        check(_counts(current,artifact)[primary]==_counts(initial,artifact)[primary]and _cycles(current,primary,artifact)==_cycles(initial,primary,artifact)and
              _counts(current,artifact)[peer]==_counts(initial,artifact)[peer]+1 and _cycles(current,peer,artifact)==_cycles(initial,peer,artifact)+1,
              'Cached targeting cancellation changed primary accounting or blocked the healthy peer')
        actions=row.get('actions');check(isinstance(actions,list)and len(actions)==1,'Cache targeting race has no unique real input')
        action=actions[0];event=action.get('event',{})
        check(action.get('nativeId')==owners[primary]['nativeId']and action.get('before',{}).get('width',0)>0 and
              action.get('after',{}).get('width')==0 and event.get('type')in ['slot.setConfig','slot.setTargeting']and event.get('returned')is True and
              reserves[primary]['adId']in _adids(event['slot']['targeting']),
              'Cache cancellation did not occur at a genuine positive cached-adId native targeting mutation')
        check(delta(initial,current,'cachedWins')==1 and delta(initial,current,'freshWins')==0 and delta(initial,current,'noBid')==0 and
              reserves[primary]['adId']not in _selected({'gamCalls':later_calls},later_wire),
              'Cancelled primary committed cached selection accounting or reached actual GAM/wire')
        trigger=row.get('trigger',{}).get('triggerState');check(isinstance(trigger,dict),'Cached targeting trigger lacks its actual native state')
        cancelled=[value for value in trigger['seenNativeBids']if value.get('adId')==reserves[primary]['adId']]
        check(len(cancelled)==1,'Cached cancellation has no unique actual primary native object')
        _unchanged({'seenNativeBids':cancelled},current,json_status=True)
    else:
        _fallback(later_calls,later_wire,metadata)
        check(delta(initial,current,'cachedWins')==0 and all(_counts(current,artifact)[logical]==_cycles(current,logical,artifact)==2 for logical in roles),
              'Rejected native reserves affected cache accounting or reduced healthy actual GAM delivery')
        if name=='cache-expiry':
            check(all(first_point['at']>=reserve['responseTimestamp']+(reserve['ttl']-1)*1000 for reserve in reserves.values()),
                  'Native transport-defined reserve TTL had not expired')
        elif variant=='consent':
            actions=row.get('actions');check(isinstance(actions,list)and len(actions)==2 and actions[0].get('ready')is False and actions[1].get('ready')is True and
                  actions[0]['after']['ready']is False and actions[1]['after']['ready']is True and
                  current['runtime']['readiness']['consent']['epoch']>initial['runtime']['readiness']['consent']['epoch'],
                  'Actual consent callbacks did not materially change cache authority epoch')
        else:check(False,'Device/floor cache evidence requires its separate material saved-context validator')
        _unchanged(initial,current)
    proof.update(scope='partial-native-cache-controls',contextVariant=variant,initialReserves=reserves)
    return proof


def qualify_runtime341_cache_baseline(fixtures_path,engine_refs,expected_runtime_sha256,*,helper_root,helper_head,driver_root,entry_commit,module_commit):
    from artifact_attestation import attest_fixtures
    from bounded_qualification import read_bounded_receipt
    from native_qualification import ENGINES,PROGRAMS,source_identity
    inputs=attest_fixtures(fixtures_path);check(inputs['source']['runtimeSha256']==expected_runtime_sha256,
                                             'Cache source differs from expected release code')
    check(isinstance(engine_refs,list)and len(engine_refs)==6,'Cache baseline requires six complete engine/artifact receipts')
    cases={'on-cache':{'cache-expiry','cache-context'},'on-cache-long':{'cache-targeted-consumed','cache-cancelled-accounting'}}
    expected={(engine,key,program,name)for engine in ENGINES for key,names in cases.items()for program in PROGRAMS for name in names}
    coverage=[];seen=set();runs=set();receipts=[];processes=set()
    for reference in engine_refs:
        receipt,artifact,proof=read_bounded_receipt(reference,inputs,'cache',helper_root=helper_root,helper_head=helper_head,
            driver_root=driver_root,entry_commit=entry_commit,module_path='tests/runtime341/cache_scenarios.py',module_commit=module_commit)
        engine=reference['engine'];key=artifact['key'];process=(engine,key)
        check(key in cases and process not in processes and len(receipt['cases'])==4,'Duplicate/unknown/incomplete native cache process')
        processes.add(process);receipts.append(proof)
        for row in receipt['cases']:
            obligation=(engine,key,row.get('program'),row.get('case'))
            check(obligation in expected and obligation not in seen,'Unknown/duplicate cache baseline case')
            check(row.get('case')!='cache-context'or row.get('contextVariant')=='consent',
                  'Baseline cache context requires the actually changed consent epoch')
            checked=_cache_case(row,artifact,engine);check(checked['runId']not in runs,'Native cache run was reused')
            seen.add(obligation);runs.add(checked['runId']);coverage.append(checked)
    check(seen==expected,'Native cache baseline is incomplete')
    return {'schemaVersion':1,'kind':'runtime341-native-cache-baseline-qualification','status':'PASS','scope':'partial-native-cache-baseline',
            'runtime341Qualified':False,'fullAcceptance':False,'source':source_identity(inputs),'fixturesSha256':inputs['fixturesSha256'],
            'engines':receipts,'coverage':{'total':len(coverage),'rows':coverage},
            'limits':['Actual native expiry, consent epoch, single consumption and cancelled-accounting controls only. Material responsive-size and scheduled-floor contexts need separate native qualification; no whole release or revenue claim.']}
