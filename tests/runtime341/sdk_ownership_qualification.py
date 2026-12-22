"""Independent real-SDK foreign/replacement startup evidence, never release approval."""
import re
import json
from pathlib import Path
from urllib.parse import urlsplit

from artifact_attestation import attest_fixtures,check,read_file,record,same,sha256
from bounded_qualification import read_bounded_receipt
from native_qualification import ENGINES,PROGRAMS,_native_ledger,case_binding,source_identity
from startup_qualification import _local_origin

CASES=frozenset(['foreign-loaded-sdk','replaced-owned-sdk'])


def _ownership_case(row,artifact,engine):
    name=row.get('case');program=row.get('program');control=record(row.get('sdkOwnership'),'Actual SDK ownership control')
    check(name in CASES and program in PROGRAMS and row.get('kind')=='runtime341-original-http-startup-case'and
          row.get('engine')==engine and row.get('passed')is True and row.get('runtime341Qualified')is False and row.get('fullAcceptance')is False and
          control.get('case')==name and control.get('runtime341Qualified')is False and control.get('fullAcceptance')is False,
          'SDK ownership control did not complete its bounded native case')
    check(isinstance(row.get('runId'),str)and row['runId']and same(row.get('binding'),case_binding(artifact,program))and
          same(row.get('nativeBootstrap'),artifact['nativeBootstrap']),'Ownership source/program/SDK binding differs')
    check(row.get('originalPackage',{}).get('allBytesUnchanged')is True and same(row['originalPackage'].get('files'),artifact['files']),
          'SDK ownership modified an original package member')
    state=record(row.get('state'),'Final actual SDK ownership state')
    check(not row.get('errors')and not state.get('errors'),'SDK ownership case has an uncaught native exception')
    page_origin=_local_origin(row.get('pageOrigin'));wrapper_origin=_local_origin(row.get('wrapperOrigin'))
    check(page_origin!=wrapper_origin and row.get('wrapperUrl')==wrapper_origin+'/original/'+program and
          row.get('sdkUrl')==wrapper_origin+'/original/prebid.js','SDK ownership did not use an actual distinct wrapper origin')
    alias=control.get('aliasUrl');url=urlsplit(alias)
    check(url.scheme+'://'+url.netloc==wrapper_origin and url.path=='/ownership/'+name+'/prebid.js'and
          control.get('aliasSdkSha256')==artifact['sdkSha256']and control.get('aliasIntegrity')==artifact['nativeBootstrap']['integrity'],
          'Foreign/replacement SDK is not the unchanged original cross-origin HTTP alias')
    servers=record(row.get('httpRequests'),'SDK ownership real TCP servers')
    check(set(servers)=={'pageOrigin','secondOrigin'},'SDK ownership server ledger differs')
    actual=[value for entries in servers.values()for value in entries]
    aliases=[value for value in actual if value.get('path')==url.path]
    wrapper=[value for value in actual if value.get('path')=='/original/'+program]
    check(len(aliases)==len(wrapper)==1 and wrapper[0].get('sha256')==artifact['programHashes'][program]and wrapper[0].get('status')==200,
          'Actual ownership TCP wrapper/alias count or bytes differs')
    entry=aliases[0]
    check(entry.get('sha256')==artifact['sdkSha256']and entry.get('byteSize')==artifact['nativeBootstrap']['byteSize']and
          entry.get('status')==200 and entry.get('origin')==page_origin and entry.get('accessControlAllowOrigin')==page_origin and
          entry.get('secFetchMode')=='cors','Actual alias TCP SDK bytes/CORS/anonymous request differs')
    check(any(value.get('src')==alias and value.get('integrity')==artifact['nativeBootstrap']['integrity']and
              value.get('crossOrigin')=='anonymous'for value in row.get('httpEvents',{}).get('loads',[])),
          'Actual alias native script load with original SRI/CORS was not observed')
    resources=row.get('resources');check(isinstance(resources,list),'SDK ownership resource ledger is missing')
    alias_resources=[value for value in resources if value.get('url')==alias]
    check(len(alias_resources)==1 and alias_resources[0].get('sha256')==artifact['sdkSha256'],
          'Foreign/replacement SDK resource bytes differ')
    continued=row.get('continuedRequests');check(isinstance(continued,list)and continued and
          all(urlsplit(value['url']).scheme+'://'+urlsplit(value['url']).netloc in [page_origin,wrapper_origin]for value in continued)and
          sum(value.get('url')==alias for value in continued)==1,'Ownership TCP continued external traffic or did not fetch the real alias once')
    pending=record(row.get('pending'),'Pending CMP ownership checkpoint');before=pending['state']
    lease_before=(before.get('runtime',{}).get('readiness')or{}).get('sdk')
    check(not before.get('calls')and not before.get('auctions')and not before.get('gamCalls')and not pending.get('wire')and
          lease_before and lease_before.get('status')=='idle'and lease_before.get('requests')==0 and
          not any(value.get('kind')=='sdk'for value in pending.get('resources',[])),
          'Pending CMP released an owned SDK fetch, auction or GAM request')
    lease=(state['runtime'].get('readiness')or{}).get('sdk');descriptor=artifact['nativeBootstrap']
    check(lease and same(lease,row.get('lease'))and same(lease,control.get('actualLease'))and
          lease.get('status')=='unavailable'and lease.get('reason')==('foreign-sdk'if name=='foreign-loaded-sdk'else'ownership-lost')and
          lease.get('url')==row['sdkUrl']and lease.get('sha256')==artifact['sdkSha256']and lease.get('integrity')==descriptor['integrity']and
          lease.get('requests')==(0 if name=='foreign-loaded-sdk'else 1),
          'Original wrapper adopted a foreign/replacement SDK or lost its exact descriptor')
    initial=record(control.get('checkpoints',{}).get('initial'),'Ownership initial native checkpoint')
    _native_ledger(initial['state'],initial['wire'],artifact)
    ledger=_native_ledger(state,row['wire'],artifact)
    check(ledger['handedSlots']>0 and any(value['type']=='slotRenderEnded'and value.get('empty')is False for value in state['gptEvents']),
          'Ownership refusal did not preserve actual CMP-authorized native GAM delivery')
    owned=[value for value in resources if value.get('kind')=='sdk']
    owned_http=[value for value in actual if value.get('path')=='/original/prebid.js']
    if name=='foreign-loaded-sdk':
        foreign=record(control.get('finalForeign'),'Actual foreign SDK instance');native=foreign.get('beforeWrapper',{})
        check(native.get('libLoaded')is True and native.get('version')in [descriptor['version'],'v'+descriptor['version']]and
              all(native.get(key)=='function'for key in ['requestBids','setConfig','onEvent'])and
              foreign.get('namespaceStillForeign')is True and foreign.get('nativeMethodsUnchanged')is True and
              not owned and not owned_http and not state.get('calls')and not state.get('auctions')and not state.get('responses')and not row.get('bidderRequests'),
              'Foreign genuine SDK became owned demand or was replaced/reloaded')
        calls=state['gamCalls'];wire=row['wire'];metadata={}
    else:
        replacement=record(control.get('replacementFinal'),'Actual replacement SDK instance')
        check(all(replacement.get(key)is True for key in ['oldMethodsUnchanged','replacementMethodsUnchanged','namespaceIsReplacement',
              'distinctNativeNamespace','oldNativeStillLoaded','replacementNativeLoaded'])and
              not replacement.get('replacementCalls')and not replacement.get('replacementAuctions')and
              len(state['calls'])==len(initial['state']['calls'])and len(row['bidderRequests'])==len(initial['bidderRequests'])and
              len(owned)==len(owned_http)==1 and owned[0].get('sha256')==artifact['sdkSha256']and owned_http[0].get('sha256')==artifact['sdkSha256'],
              'Owned/replacement native pointers changed or an unauthorized SDK auction/reload occurred')
        pause=control.get('checkpoints',{}).get('replacementPending');check(isinstance(pause,dict)and
              same(pause['state']['gamCalls'],initial['state']['gamCalls'])and same(pause['wire'],initial['wire'])and
              same(pause['state']['calls'],initial['state']['calls']),'Pending replacement CMP state released a new auction or GAM request')
        check(initial['state'].get('calls')and initial['state'].get('auctions')and initial['bidderRequests']and
              any(value.get('status')=='rendered'for value in initial['state']['seenNativeBids']),
              'Ownership replacement lacks genuine initial owned native bidding/render')
        calls=state['gamCalls'][len(initial['state']['gamCalls']):];wire=row['wire'][len(initial['wire']):]
        readable=read_file(Path(artifact['filesDir'])/'ads.js',expected=artifact['programHashes']['ads.js']).decode()
        puc=re.findall(r'\bvar PUC_VERSION\s*=\s*("[^"\r\n]+")\s*;',readable);check(len(puc)==1,'Original PUC metadata literal is ambiguous')
        metadata={'hb_ver':[json.loads(puc[0])],'hb_version':['v'+descriptor['version']]}
        check(all(all(slot['targeting'].get(key)==value for key,value in metadata.items())for call in initial['state']['gamCalls']for slot in call['slots']),
              'Ownership fallback static metadata is not the actual initial source/SDK baseline')
        old={value['object']:(value['adId'],value.get('status'))for value in initial['state']['seenNativeBids']if value.get('status')=='rendered'}
        latest={value['object']:(value['adId'],value.get('status'))for value in state['seenNativeBids']}
        check(old and all(latest.get(key)==value for key,value in old.items()),'Actual old rendered native object/status changed after SDK replacement')
    def safe(targeting):return all(key in metadata and value==metadata[key]for key,value in targeting.items()if key.startswith('hb_'))
    check(calls and wire and all(safe(slot['targeting'])for call in calls for slot in call['slots'])and
          all(safe(entry['targeting'])for request in wire for entry in request['entries']),
          'Wrong-owner fallback retained a stale native bid/deal/price/adId selector')
    return {'engine':engine,'program':program,'case':name,'runId':row['runId'],'binding':row['binding'],'ledger':ledger,'leaseReason':lease['reason']}


def qualify_runtime341_sdk_ownership(fixtures_path,engine_refs,expected_runtime_sha256,*,helper_root,helper_head,driver_root,entry_commit,module_commit):
    inputs=attest_fixtures(fixtures_path);check(inputs['source']['runtimeSha256']==expected_runtime_sha256,'SDK ownership source differs')
    check(isinstance(engine_refs,list)and len(engine_refs)==3 and {value.get('engine')for value in engine_refs}==ENGINES,
          'SDK ownership requires all three actual native browser processes')
    expected={(engine,program,name)for engine in ENGINES for program in PROGRAMS for name in CASES}
    seen=set();runs=set();coverage=[];receipts=[]
    for reference in engine_refs:
        receipt,artifact,proof=read_bounded_receipt(reference,inputs,'sdk-ownership',helper_root=helper_root,helper_head=helper_head,
            driver_root=driver_root,entry_commit=entry_commit,module_path='tests/runtime341/sdk_ownership_http.py',module_commit=module_commit)
        check(artifact['mode']['effectivePrebid']is True and len(receipt['cases'])==4,'SDK ownership original/case coverage differs')
        receipts.append(proof)
        for row in receipt['cases']:
            obligation=(reference['engine'],row.get('program'),row.get('case'));check(obligation in expected and obligation not in seen,
                                                                                  'SDK ownership case is duplicated/unknown')
            checked=_ownership_case(row,artifact,reference['engine']);check(checked['runId']not in runs,'SDK ownership run was reused')
            seen.add(obligation);runs.add(checked['runId']);coverage.append(checked)
    check(seen==expected,'SDK ownership native coverage is incomplete')
    return {'schemaVersion':1,'kind':'runtime341-native-sdk-ownership-qualification','status':'PASS','scope':'partial-native-sdk-ownership',
            'runtime341Qualified':False,'fullAcceptance':False,'source':source_identity(inputs),'fixturesSha256':inputs['fixturesSha256'],
            'engines':receipts,'coverage':{'total':len(coverage),'rows':coverage},
            'limits':['Foreign and replaced genuine SDK ownership with real private-loopback HTTP only; other startup cases and all remaining release cohorts are separate.']}
