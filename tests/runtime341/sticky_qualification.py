"""Independent native Sticky evidence checks; no whole-release approval."""
from collections import Counter
from pathlib import Path

from artifact_attestation import (COMMIT,attest_fixtures,check,exact,git,parsed,read_file,
                                  record,same,schema_one,sha256)
from native_qualification import ENGINES,PROGRAMS,MAX_EVIDENCE_BYTES,_case,_isolation,_native_ledger,source_identity

CASES=frozenset(['sticky-only-refresh','sticky-close-during-auction','sticky-cmp-delayed','sticky-empty-retry-close'])


def _counts(state,artifact):
    from native_qualification import _logical_slot
    calls=state['gamCalls'];check(all(value.get('returned')is True and not value.get('error')for value in calls),
                                  'Sticky cumulative native handoff contains an error')
    return Counter(_logical_slot(slot,artifact,call.get('context',{}))for call in calls for slot in call['slots'])


def _cycles(state,logical,artifact):
    namespace=artifact['coreInventoryNamespace']
    dom=namespace=='publisher-dom'or namespace=='shared-key-set'and artifact['mode']['projection']=='gam-only'
    key=artifact['logicalBindings'][logical]['domId']if dom else logical
    rows=[value for value in state['runtime']['revenue']['positions']if value.get('id')==key]
    check(len(rows)==1 and type(rows[0].get('cycles'))is int,'Sticky cycle accounting has no unique actual position')
    return rows[0]['cycles']


def _checkpoint(row,name,artifact):
    point=record(row.get('checkpoints',{}).get(name),'Sticky checkpoint '+name)
    state=record(point.get('state'),'Sticky checkpoint state '+name)
    _native_ledger(state,point.get('wire'),artifact)
    return state


def _close(row,initial,final,artifact):
    sticky=artifact['roles']['stickyLogicalId'];native_id=row['stickyNativeId'];generation=row['stickyGeneration']
    control=record(row.get('closeControl'),'Actual Sticky close control')
    actions=control.get('actions');check(control.get('fired')is True and isinstance(actions,list)and len(actions)==1,
                                       'Sticky did not activate exactly one actual close UI control')
    action=actions[0]
    check(action.get('type')=='owned-close-button-activation'and action.get('buttonId')=='close_sticky_ad'and
          action.get('role')=='button'and action.get('label')=='Close ad'and
          action.get('nativeId')==native_id and action.get('logicalId')==sticky and
          action.get('domId')==artifact['logicalBindings'][sticky]['domId']and
          (row['case']=='sticky-empty-retry-close'or action.get('before',{}).get('loaded')is True)and
          action.get('after',{}).get('loaded')is False,
          'Sticky close control did not change its actual authored host')
    identity=record(row.get('finalStickyIdentity'),'Final actual Sticky identity')
    old_owner=[value for value in initial['runtime']['publisher']['slots']if value['logicalId']==sticky]
    check(len(old_owner)==1 and old_owner[0]['nativeId']==native_id and old_owner[0]['generation']==generation,
          'Sticky close is not bound to the original native generation')
    publisher=final['runtime']['publisher']
    check(identity.get('oldNativeConnected')is False and not identity.get('currentLogical')and
          all(value['nativeId']!=native_id for value in identity['nativeSlots'])and
          not any(value['logicalId']==sticky or value['nativeId']==native_id for value in publisher['slots'])and
          publisher['retired']>initial['runtime']['publisher']['retired'],
          'Closed Sticky native host/slot remains current or was replaced')
    rows=[value for value in final['runtime']['revenue']['positions']if value.get('id')==sticky]
    check(len(rows)==1 and rows[0].get('instance')is None and not any(value['current']for value in rows[0]['containers']),
          'Sticky cycle decrease requires exact physical retirement with no current container')
    return action


def _sticky_case(row,artifact,engine):
    proof=_case(row,artifact,engine,allowed_cases=CASES)
    sticky=artifact['roles']['stickyLogicalId'];bindings=artifact['logicalBindings'];core=artifact['config']['core']
    check(core['globalRefresh'].get('enabled')is False,'Sticky-only fixture does not disable global refresh')
    for logical in bindings:
        rule=core['adUnitRules'].get(logical,core['adUnitRules'].get('__DEFAULT__',{}))
        refresh=rule.get('refresh',core['globalRefresh'])
        check(refresh.get('enabled')is(logical==sticky),'An ordinary Sticky peer has refresh enabled')
        if logical==sticky:check(refresh.get('minSeconds')==30,'Sticky interval is not the authored30seconds')
    initial=_checkpoint(row,'initial',artifact);final=record(row.get('state'),'Final actual Sticky state')
    before,after=_counts(initial,artifact),_counts(final,artifact)
    check(all(before[logical]==1 for logical in bindings),'Sticky fixture lacks positive initial native delivery for every position')
    for logical in bindings:
        if logical!=sticky:
            check(after[logical]==1 and _cycles(initial,logical,artifact)==_cycles(final,logical,artifact),
                  'Sticky scenario changed an ineligible peer request or committed counter')
    native_id=row.get('stickyNativeId');generation=row.get('stickyGeneration')
    check(isinstance(native_id,str)and native_id and type(generation)is int and generation>0,
          'Sticky native identity/generation is missing')
    geometry=record(row.get('initialStickyGeometry'),'Initial actual Sticky geometry')
    check(geometry['dom']['id']==bindings[sticky]['domId']and geometry['native']['id']==native_id and
          all(geometry[key]['rect']['width']>0 and geometry[key]['rect']['height']>0 for key in ['dom','native'])and
          geometry['ancestors']and all(value['style']['display']!='none'and value['style']['visibility']not in ['hidden','collapse']and
                                      float(value['style']['opacity'])>0 for value in geometry['ancestors']),
          'Actual authored/native Sticky host or an ancestor is hidden or empty')
    new_calls=final['calls'][len(initial['calls']):]
    check(new_calls and all(call.get('units')and all(unit['nativeId']==native_id for unit in call['units'])for call in new_calls),
          'Sticky automatic auction never ran or included an ineligible peer')
    name=row['case']
    if name=='sticky-close-during-auction':
        action=_close(row,initial,final,artifact);event=action.get('event',{})
        check(event.get('type')=='actual-auctionInit'and any(value['auctionId']==event.get('auctionId')and
              native_id in value['nativeIds']for value in final['auctions']),'Sticky close lacks a genuine matching native auction event')
        check(before==after and same(initial['gamCalls'],final['gamCalls'])and
              same(row['checkpoints']['initial']['wire'],row['wire'])and
              _cycles(final,sticky,artifact)<=_cycles(initial,sticky,artifact),
              'Closed refresh increased a native handoff/wire/cycle counter')
        requested=lambda state:Counter((value['slot']['nativeId'],value['slot']['path'])for value in state['gptEvents']if value['type']=='slotRequested')
        check(requested(initial)==requested(final),'Closed Sticky changed actual cumulative slotRequested history')
        old,new=initial['runtime']['operations']['counters'],final['runtime']['operations']['counters']
        check(new['reserved']>old['reserved']and new['cancelled']>old['cancelled']and new['handed']==old['handed']and
              any(value['phase']=='cancelled'and value.get('nativeId')==native_id and value.get('generation')==generation
                  for value in final['runtime']['operations']['events']),
              'Closed native generation lacks cancelled reservation or increased handed operations')
        for key in ['freshWins','cachedWins','cacheApplied']:
            old_value=((initial['runtime'].get('cache')or{}).get('counters')or{}).get(key)
            if old_value is not None:check(((final['runtime'].get('cache')or{}).get('counters')or{}).get(key)==old_value,
                                          'Cancelled Sticky consumed cached/fresh accounting')
    elif name=='sticky-empty-retry-close':
        closed=_checkpoint(row,'afterEmptyClose',artifact);action=_close(row,initial,final,artifact);event=action.get('event',{})
        check(_counts(closed,artifact)[sticky]==after[sticky]==before[sticky]+1 and
              _cycles(closed,sticky,artifact)==_cycles(final,sticky,artifact)and
              same(closed['calls'],final['calls'])and same(closed['gamCalls'],final['gamCalls']),
              'Closed empty Sticky issued an additional retry or committed cycle')
        empty=row.get('emptyTransport');check(isinstance(empty,list)and len(empty)==1 and empty[0].get('status')==204 and
              empty[0].get('nativeId')==native_id and same(empty[0]['wire'],row['wire'][-1]),
              'Sticky empty outcome did not originate from one actual isolated GAM204 transport')
        check(event.get('type')=='actual-empty-slotRenderEnded'and event.get('nativeId')==native_id and event.get('isEmpty')is True and
              any(value['type']=='slotRenderEnded'and value['slot']['nativeId']==native_id and value.get('empty')is True
                  for value in final['gptEvents']),'Sticky empty close lacks the actual native empty event')
        check(row['checkpoints']['final']['at']-row['checkpoints']['afterEmptyClose']['at']>=37000,
              'Sticky empty retry close was not observed beyond another refresh interval')
    else:
        check(after[sticky]>before[sticky]and _cycles(final,sticky,artifact)>_cycles(initial,sticky,artifact),
              'Eligible Sticky did not refresh with every ordinary refresh disabled')
        if name=='sticky-cmp-delayed':
            paused=_checkpoint(row,'beforePause',artifact);pending=_checkpoint(row,'pending',artifact)
            early=_checkpoint(row,'earlyResumed',artifact)
            check(_counts(paused,artifact)==_counts(pending,artifact)and same(paused['calls'],pending['calls'])and
                  pending['runtime']['readiness']['consent']['ready']is False and
                  final['runtime']['readiness']['consent']['ready']is True,
                  'Pending actual CMP decision released Sticky demand or lacks observed recovery')
            budget=row.get('earlyResumeBudgetMs')
            check(type(budget)is int and 0<budget<30000 and _counts(early,artifact)[sticky]>_counts(pending,artifact)[sticky]and
                  row['checkpoints']['earlyResumed']['at']-row['checkpoints']['pending']['at']<=budget,
                  'CMP answer did not release retained due refresh within the bounded early window')
    proof.update(stickyNativeId=native_id,generation=generation,initialHandoffs=dict(before),finalHandoffs=dict(after))
    return proof


def qualify_runtime341_sticky(fixtures_path,summary_path,expected_runtime_sha256,*,driver_commit,private_reference_zip=None):
    inputs=attest_fixtures(fixtures_path,private_reference_zip=private_reference_zip)
    check(inputs['source']['runtimeSha256']==expected_runtime_sha256,'Sticky source differs from expected release code')
    metadata=parsed(read_file(fixtures_path),'Sticky original fixtures')
    summary_raw=read_file(summary_path);summary=record(parsed(summary_raw,'Sticky summary'),'Sticky summary')
    check(summary.get('kind')=='runtime341-sticky-native-observations-summary'and summary.get('status')=='PASS'and
          summary.get('fullAcceptance')is False and summary.get('runtime341Qualified')is False and
          summary.get('fixturesSha256')==inputs['fixturesSha256']and same(summary.get('source'),metadata['source']),
          'Sticky summary source/inputs/scope differs')
    artifact=next((value for value in inputs['artifacts']if value['key']==summary.get('artifactKey')),None)
    check(artifact is not None and same(summary.get('programHashes'),artifact['programHashes']),'Sticky exact original programs differ')
    module=record(summary.get('module'),'Committed Sticky driver')
    path=Path(module['path']).resolve();repo=Path(git(path.parent,'rev-parse','--show-toplevel').decode().strip())
    check(isinstance(driver_commit,str)and COMMIT.fullmatch(driver_commit),'Reviewed full Sticky driver commit is required')
    check(sha256(read_file(path,expected=module['sha256']))==sha256(git(repo,'show',driver_commit+':'+path.relative_to(repo).as_posix())),
          'Sticky executed driver does not match its independently selected committed witness')
    helper=record(summary.get('helperWitness'),'Sticky helper witness');helper_root=Path(helper['root']).resolve();helper_head=helper['head']
    check(COMMIT.fullmatch(helper_head)and git(helper_root,'rev-parse','HEAD').decode().strip()==helper_head,
          'Sticky helper witness HEAD differs')
    helper_paths=[helper_root/'scripts/verify-runtime341-native.py']+sorted((helper_root/'tests/runtime341').glob('*.py'))+[helper_root/'tests/runtime341/native_observer.js']
    expected={str(path):module['sha256']}
    for value in helper_paths:
        digest=sha256(read_file(value));check(sha256(git(helper_root,'show',helper_head+':'+value.relative_to(helper_root).as_posix()))==digest,
                                           'Sticky helper bytes are not committed: '+str(value))
        expected[str(value)]=digest
    refs=summary.get('engines');check(isinstance(refs,list)and len(refs)==3 and {value.get('engine')for value in refs}==ENGINES,
                                    'Sticky requires all three actual native engines')
    coverage=[];runs=set()
    for ref in refs:
        engine=ref['engine'];receipt_path=Path(ref['path']).resolve()
        receipt=record(parsed(read_file(receipt_path,expected=ref['sha256'],maximum=MAX_EVIDENCE_BYTES),'Sticky engine receipt'),'Sticky receipt')
        check(schema_one(receipt.get('schemaVersion'))and receipt.get('kind')=='runtime341-sticky-native-observations'and
              receipt.get('status')=='PASS'and receipt.get('completed')is True and type(receipt.get('processExitCode'))is int and receipt['processExitCode']==0 and
              receipt.get('engine')==engine and receipt.get('runtime341Qualified')is False and receipt.get('fullAcceptance')is False,
              'Sticky native process did not complete its bounded cohort')
        check(same(receipt.get('source'),metadata['source'])and receipt.get('fixturesSha256')==inputs['fixturesSha256']and
              receipt.get('artifactKey')==artifact['key']and same(receipt.get('programHashes'),artifact['programHashes'])and
              same(receipt.get('helperWitness'),helper)and receipt.get('harnessSha256')==expected,
              'Sticky source/artifact/committed driver/helper evidence differs')
        _isolation(receipt.get('networkIsolation'))
        for index,(name,digest)in enumerate(expected.items()):
            check(sha256(read_file(receipt_path.parent/'harness-snapshot'/(str(index)+'-'+Path(name).name)))==digest,
                  'Sticky execution-time harness snapshot differs')
        rows=receipt.get('cases');check(isinstance(rows,list)and receipt.get('passed')==receipt.get('total')==len(rows)==8,
                                      'Sticky engine coverage is incomplete')
        counts=Counter()
        for row in rows:
            proof=_sticky_case(row,artifact,engine);check(proof['runId']not in runs,'Sticky native run was reused')
            runs.add(proof['runId']);coverage.append(proof);counts[(proof['program'],proof['case'])]+=1
        check(counts==Counter((program,name)for program in PROGRAMS for name in CASES),'Sticky validator-owned coverage differs')
    return {'schemaVersion':1,'kind':'runtime341-native-sticky-qualification','status':'PASS','scope':'partial-sticky-cohort',
            'runtime341Qualified':False,'fullAcceptance':False,'source':source_identity(inputs),'fixturesSha256':inputs['fixturesSha256'],
            'summary':{'path':str(Path(summary_path).resolve()),'sha256':sha256(summary_raw)},
            'driver':{**module,'reviewedCommit':driver_commit},'coverage':{'total':len(coverage),'rows':coverage},
            'limits':['Sticky-only refresh, native auction close/retirement, CMP pending recovery and actual empty retry-close only; native tab and all other release cohorts remain separate.']}
