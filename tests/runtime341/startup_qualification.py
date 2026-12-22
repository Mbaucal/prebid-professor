"""Independent original-wrapper HTTP startup evidence gate, never release approval."""
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit

from artifact_attestation import (COMMIT,attest_fixtures,check,exact,git,parsed,read_file,
                                  record,resolve_path,same,schema_one,sha256)
from native_qualification import (ENGINES,MAX_EVIDENCE_BYTES,NAMESPACE,PROGRAMS,_native_ledger,
                                   harness_files,source_identity)

CASES=frozenset(['same-origin','cross-origin-cors','cross-origin-no-cors','cross-origin-sri-tamper'])


def _local_origin(value):
    check(isinstance(value,str),'HTTP origin is missing')
    url=urlsplit(value)
    check(url.scheme=='http' and url.hostname=='127.0.0.1' and url.port and
          url.path=='' and not url.query and not url.fragment and not url.username and not url.password,
          'Only a literal private-loopback HTTP origin can qualify genuine transport')
    return value


def _network_sample(value,up):
    sample=record(value,'Private HTTP namespace sample')
    check(sample.get('interfaces')==['lo'] and sample.get('loopbackUp')is up and
          type(sample.get('loopbackFlags'))is int and sample['loopbackFlags']&8 and
          bool(sample['loopbackFlags']&1)is up,'HTTP transport escaped its permitted loopback state')
    routes=sample.get('routes');ipv6=sample.get('ipv6Routes')
    check(isinstance(routes,str)and isinstance(ipv6,str),'Actual IPv4/IPv6 routing proof is required')
    check(sample.get('routesSha256')==sha256(routes.encode()) and
          sample.get('ipv6RoutesSha256')==sha256(ipv6.encode()),'HTTP routing checksum differs')
    for line in routes.splitlines():
        parts=line.split()
        if not parts or parts[0]=='Iface':continue
        check(len(parts)>=8 and parts[0]=='lo' and int(parts[1],16)&255==127 and int(parts[2],16)==0,
              'HTTP namespace has a routable external IPv4 path')
    for line in ipv6.splitlines():
        parts=line.split()
        check(len(parts)==10 and parts[9]=='lo' and int(parts[4],16)==0,'HTTP namespace has an external IPv6 path')
        destination,prefix,flags=int(parts[0],16),int(parts[1],16),int(parts[8],16)
        check(destination==1 and prefix==128 or destination==prefix==0 and flags&0x200 and not flags&1,
              'HTTP namespace has a routable external IPv6 path')
    return sample


def qualify_http_isolation(receipt):
    parent=record(receipt.get('parentIsolation'),'Unchanged parent HTTP namespace')
    check(parent.get('unchanged')is True and same(parent.get('before'),parent.get('after')),
          'HTTP control changed the parent namespace or network state')
    isolation=record(receipt.get('networkIsolation'),'HTTP namespace lifecycle')
    before=_network_sample(isolation.get('before'),False)
    enabled=_network_sample(isolation.get('loopbackEnabled'),True)
    after=_network_sample(isolation.get('after'),True)
    for key,prefix in [('networkNamespace','net:['),('userNamespace','user:[')]:
        original=parent['before'].get(key)
        check(isinstance(original,str)and NAMESPACE.fullmatch(original)and original.startswith(prefix),
              'HTTP parent kernel namespace identity is missing')
        value=before.get(key)
        check(isinstance(value,str)and NAMESPACE.fullmatch(value)and value.startswith(prefix) and
              value==enabled.get(key)==after.get(key)and value!=original,
              'HTTP browser did not retain a distinct fresh user/network namespace')
    return {'privateNetworkNamespace':before['networkNamespace'],'privateUserNamespace':before['userNamespace'],
            'loopbackOnly':True,'parentUnchanged':True}


def _http_case(row,artifact,engine):
    from native_qualification import case_binding
    name,program=row.get('case'),row.get('program')
    check(schema_one(row.get('schemaVersion')) and row.get('kind')=='runtime341-original-http-startup-case' and
          row.get('engine')==engine and row.get('passed')is True and name in CASES and program in PROGRAMS,
          'Original HTTP startup case did not complete')
    check(same(row.get('binding'),case_binding(artifact,program)) and same(row.get('nativeBootstrap'),artifact['nativeBootstrap']),
          'HTTP case differs from exact original source/mode/config/program/SDK')
    check(row.get('runtime341Qualified')is False and row.get('fullAcceptance')is False,
          'A bounded startup case cannot self-declare whole-version acceptance')
    checks=row.get('checks');check(isinstance(checks,list)and checks and all(value.get('passed')is True for value in checks),
                                  'HTTP case assertions are incomplete')
    check(isinstance(row.get('runId'),str)and row['runId'],'HTTP run identity is missing')
    page_origin=_local_origin(row.get('pageOrigin'));wrapper_origin=_local_origin(row.get('wrapperOrigin'))
    check((page_origin==wrapper_origin)==(name=='same-origin'),'HTTP case origin relation differs')
    wrapper_url=wrapper_origin+'/original/'+program;sdk_url=wrapper_origin+'/original/prebid.js'
    check(row.get('wrapperUrl')==wrapper_url and row.get('sdkUrl')==sdk_url,'SDK is not adjacent to the actual wrapper URL')
    servers=record(row.get('httpRequests'),'Actual HTTP server ledger')
    exact(servers,['pageOrigin','secondOrigin'],'Actual HTTP server ledger')
    actual=[entry for entries in servers.values()for entry in entries]
    sdk=[entry for entry in actual if entry.get('path')=='/original/prebid.js']
    wrappers=[entry for entry in actual if entry.get('path')=='/original/'+program]
    check(len(sdk)==len(wrappers)==1 and wrappers[0].get('sha256')==artifact['programHashes'][program] and
          wrappers[0].get('status')==200,'Actual HTTP server did not serve one exact original wrapper/SDK')
    expected=artifact['sdk'].data+(b'\n'if name=='cross-origin-sri-tamper'else b'')
    check(sdk[0].get('status')==200 and sdk[0].get('sha256')==sha256(expected)==row.get('sdkResponseSha256') and
          sdk[0].get('byteSize')==len(expected)==row.get('sdkResponseByteSize') and
          (sdk[0].get('origin')==page_origin or name=='same-origin'and sdk[0].get('origin')is None)and
          sdk[0].get('secFetchMode')=='cors',
          'Actual TCP SDK body/length/origin differs')
    expected_cors=None if name in ['same-origin','cross-origin-no-cors']else page_origin
    check(sdk[0].get('accessControlAllowOrigin')==expected_cors,'Actual SDK HTTP CORS header differs')
    continued=row.get('continuedRequests');check(isinstance(continued,list)and continued,
                                               'Actual TCP continuation ledger is missing')
    for value in continued:
        url=urlsplit(value['url']);check(url.scheme=='http'and url.hostname=='127.0.0.1'and
            url.scheme+'://'+url.netloc in [page_origin,wrapper_origin],'An external request continued to TCP')
    check(sum(value.get('url')==sdk_url for value in continued)==1,'SDK HTTP request was not actually continued once')
    resources=row.get('resources');check(isinstance(resources,list),'Actual resource ledger is missing')
    wrapper_resources=[value for value in resources if value.get('kind')=='wrapper']
    sdk_resources=[value for value in resources if value.get('kind')=='sdk']
    check(len(wrapper_resources)==len(sdk_resources)==1 and wrapper_resources[0].get('url')==wrapper_url and
          wrapper_resources[0].get('sha256')==artifact['programHashes'][program] and
          sdk_resources[0].get('url')==sdk_url and sdk_resources[0].get('sha256')==sha256(expected),
          'Native resource observations differ from the actual HTTP originals')
    original=record(row.get('originalPackage'),'Original HTTP package proof')
    check(original.get('allBytesUnchanged')is True and same(original.get('files'),artifact['files']),
          'Original packaged inventory changed during startup')
    pending=record(row.get('pending'),'Pending CMP HTTP checkpoint');pending_state=record(pending.get('state'),'Pending native state')
    check(not pending_state.get('calls')and not pending_state.get('auctions')and not pending_state.get('gamCalls')and
          not pending.get('wire')and not any(value.get('kind')=='sdk'for value in pending.get('resources',[]))and
          not any(value.get('path')=='/original/prebid.js'for entries in pending['httpRequests'].values()for value in entries),
          'Pending CMP released actual SDK TCP/demand/GAM')
    state=record(row.get('state'),'Final native HTTP state');lease=record(row.get('lease'),'Actual SDK lease')
    check(not state.get('errors') and same(lease,(state.get('runtime',{}).get('readiness')or{}).get('sdk')),
          'Actual native state/lease proof differs or has errors')
    expected_error='Cross-origin script load denied by Cross-Origin Resource Sharing policy.'
    permitted=[expected_error]if name=='cross-origin-no-cors'and engine=='webkit'else[]
    check(all(error in permitted for error in row.get('errors',[])),'Unexpected browser/application exception')
    descriptor=artifact['nativeBootstrap']
    check(lease.get('url')==sdk_url and lease.get('requests')==1 and lease.get('transport')=='adjacent-url' and
          lease.get('sha256')==artifact['sdkSha256'] and lease.get('integrity')==descriptor['integrity'],
          'Actual lease URL/SRI/SDK identity differs')
    positive=name in ['same-origin','cross-origin-cors']
    events=record(row.get('httpEvents'),'Native SDK element events')
    selected=events.get('loads'if positive else'errors',[])
    check(any(event.get('src')==sdk_url and event.get('integrity')==descriptor['integrity']and
              event.get('crossOrigin')=='anonymous'for event in selected),'Native script load/error/SRI attributes are missing')
    ledger=_native_ledger(state,row.get('wire'),artifact)
    check(ledger['handedSlots']>0 and state.get('gptReady')is True and
          any(event.get('type')=='slotRenderEnded'and event.get('empty')is False for event in state.get('gptEvents',[])),
          'Actual native GPT delivery did not complete')
    sdk_state=record(row.get('sdkState'),'Actual native SDK surface')
    targeted={entry.get('targeting',{}).get('hb_adid',[None])[0]for wire in row['wire']for entry in wire['entries']}
    if positive:
        check(lease.get('status')=='ready'and sdk_state.get('libLoaded')is True and
              sdk_state.get('version')in [descriptor['version'],'v'+descriptor['version']]and
              all(sdk_state.get(key)=='function'for key in ['requestBids','setConfig','onEvent']),
              'Exact native SDK did not initialize')
        check(state.get('calls')and state.get('auctions')and state.get('ends')and row.get('bidderRequests')and
              state.get('instrumentation',{}).get('requestHook')=='actual-native-before'and
              state['instrumentation'].get('nativeRequestPointerUnchanged')is True,'Actual native auction/adapter exchange is missing')
        rendered={value.get('adId')for value in state.get('renders',[])}
        native_rendered={value.get('adId')for value in state.get('seenNativeBids',[])if value.get('status')=='rendered'}
        check((targeted-{None})&rendered&native_rendered,'Actual native rendered status/adId does not match GAM targeting')
    else:
        check(lease.get('status')=='unavailable'and lease.get('reason')=='load-error'and sdk_state.get('libLoaded')is False and
              not state.get('calls')and not state.get('auctions')and not state.get('responses')and not row.get('bidderRequests'),
              'Rejected SDK became executable native demand')
        check(not any(key.startswith('hb_')for wire in row['wire']for entry in wire['entries']for key in entry['targeting']),
              'Initial rejected-SDK GAM fallback retained selection targeting')
        messages=' '.join(value.get('text','').lower()for value in row.get('securityMessages',[]))
        check(any(value in messages for value in (['cors','cross-origin','access-control']if name=='cross-origin-no-cors'else['integrity','digest'])),
              'Actual browser security rejection diagnostic is missing')
    return {'engine':engine,'program':program,'case':name,'runId':row['runId'],'binding':row['binding'],
            'ledger':ledger,'nativeSdkExecuted':positive,'actualHttpSdkSha256':sdk[0]['sha256']}


def qualify_runtime341_startup(fixtures_path,engine_refs,artifact_key,expected_runtime_sha256,*,harness_root,harness_head,private_reference_zip=None):
    inputs=attest_fixtures(fixtures_path,private_reference_zip=private_reference_zip)
    check(inputs['source']['runtimeSha256']==expected_runtime_sha256,'Startup source differs from the expected release code')
    artifacts={row['key']:row for row in inputs['artifacts']};check(artifact_key in artifacts,'Startup artifact key is unknown')
    artifact=artifacts[artifact_key];check(artifact['mode']['effectivePrebid']is True,'HTTP SDK startup needs an original ON artifact')
    root=Path(harness_root).resolve();check(isinstance(harness_head,str)and COMMIT.fullmatch(harness_head),'Committed startup harness witness required')
    check(git(root,'rev-parse','HEAD').decode().strip()==harness_head,'Startup harness HEAD differs')
    files=harness_files(root)
    check({'scripts/verify-runtime341-artifact-http.py','tests/runtime341/artifact_http.py','tests/runtime341/native_http.py'}<=set(files),
          'Startup harness omitted actual TCP runner/server')
    for name,digest in files.items():check(sha256(git(root,'show',harness_head+':'+name))==digest,'Startup committed harness differs: '+name)
    check(isinstance(engine_refs,list)and len(engine_refs)==3 and {ref.get('engine')for ref in engine_refs}==ENGINES,
          'All three actual HTTP browser engines are required')
    identity=source_identity(inputs);coverage=[];runs=set();proof_refs=[]
    for reference in engine_refs:
        exact(reference,['engine','path','sha256'],'Original HTTP engine reference');engine=reference['engine']
        path=Path(reference['path']).resolve();raw=read_file(path,expected=reference['sha256'],maximum=MAX_EVIDENCE_BYTES)
        receipt=record(parsed(raw,'Original HTTP receipt'),'Original HTTP receipt')
        check(schema_one(receipt.get('schemaVersion')) and receipt.get('kind')=='runtime341-original-http-startup-evidence'and
              receipt.get('status')=='PASS'and receipt.get('engine')==engine and receipt.get('artifactKey')==artifact_key and
              receipt.get('runtime341Qualified')is False and receipt.get('fullAcceptance')is False and
              type(receipt.get('processExitCode'))is int and receipt['processExitCode']==0,'Original HTTP process did not complete')
        check(same(receipt.get('source'),identity)and receipt.get('fixturesSha256')==inputs['fixturesSha256']and
              same(receipt.get('harnessSha256'),files)and same(receipt.get('harnessAfterSha256'),files)and
              receipt.get('harnessUnchanged')is True,'Original HTTP source/inputs/harness differs')
        isolation=qualify_http_isolation(receipt);rows=receipt.get('cases')
        check(isinstance(rows,list)and receipt.get('total')==receipt.get('passed')==len(rows)==8,'Original HTTP engine coverage is incomplete')
        counts=Counter()
        for row in rows:
            proof=_http_case(row,artifact,engine)
            check(proof['runId']not in runs,'Original HTTP native run was reused');runs.add(proof['runId'])
            coverage.append(proof);counts[(proof['program'],proof['case'])]+=1
        check(counts==Counter((program,name)for program in PROGRAMS for name in CASES),'Original HTTP fixed case coverage differs')
        proof_refs.append({**reference,'isolation':isolation})
    return {'schemaVersion':1,'kind':'runtime341-original-http-startup-qualification','status':'PASS',
            'scope':'partial-sdk-startup-cohort','runtime341Qualified':False,'fullAcceptance':False,
            'source':identity,'fixturesSha256':inputs['fixturesSha256'],'artifactKey':artifact_key,
            'harness':{'sourceRoot':str(root),'sourceHead':harness_head,'files':files},
            'engines':proof_refs,'coverage':{'total':len(coverage),'rows':coverage},
            'limits':['Original adjacent-SDK genuine HTTP/CORS/SRI/CMP startup and native/fallback delivery only; SDK ownership, other release cohorts and promotion remain separate.']}
