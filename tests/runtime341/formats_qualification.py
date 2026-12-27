"""Independent original native format dispatch gate; no live-player claim."""
import ast
import copy
import json
import sys
from collections import Counter
from pathlib import Path
from urllib.parse import quote
from xml.dom import minidom

from artifact_attestation import COMMIT,attest_fixtures,check,exact,git,parsed,read_file,record,same,schema_one,sha256
from bounded_qualification import _offline_isolation
from native_assets import load_gpt
from artifact_browser import fixture_page
from native_qualification import ENGINES,PROGRAMS,MAX_EVIDENCE_BYTES,_native_ledger,case_binding,harness_files,source_identity

PLANS={'on-takeover':frozenset(['takeover-primary','takeover-empty-fallback','takeover-foreign-host']),
       'off-takeover':frozenset(['takeover-primary','takeover-empty-fallback','takeover-foreign-host']),
       'off-hybrid':frozenset(['hybrid-off-banner']),'off-inactive-video':frozenset(['inactive-video-off']),
       'on-video':frozenset(['video-selected-no-refresh'])}
PUC_SHA='b5c6d2ffc72f2df3316a4a29ab6210f1cbb9a74ed20c3b7f8dde559d4502539d'
VAST_SHA='5d10b886f0c7344040619a660970850a555c5cc12bcd7ceacfdcc66beb38cd83'


def _reader_witness():
    """Bind the actual imported current authority code, not a stale cache."""
    root=Path(__file__).resolve().parents[2];head=git(root,'rev-parse','HEAD').decode().strip();files={}
    names=['formats_qualification','artifact_attestation','artifact_browser','bounded_qualification',
           'native_assets','native_qualification','startup_qualification','synthetic_responses']
    for name in names:
        relative='tests/runtime341/'+name+'.py';path=root/relative
        module=sys.modules.get(name)
        check(module is not None and Path(module.__file__).resolve()==path,'Format reader imported a foreign/stale neutral dependency: '+name)
        raw=read_file(path);check(raw==git(root,'show',head+':'+relative),'Commit exact format reader/dependency before qualification: '+relative)
        files[relative]=sha256(raw)
    check(Path(_native_ledger.__code__.co_filename).resolve()==root/'tests/runtime341/native_qualification.py',
          'Format reader retained a stale native authority function')
    relative='tests/runtime341/test_formats_qualification.py';raw=read_file(root/relative)
    check(raw==git(root,'show',head+':'+relative),'Commit exact format boundary tests before qualification')
    files[relative]=sha256(raw)
    return {'sourceRoot':str(root),'sourceHead':head,'files':files}


def _vendor_contract(partner):
    """Reviewed external synthetic sink protocol, not a vendor player SDK."""
    return ('window.bluebillywig={renderers:[{_id:'+json.dumps('pubmatic-'+str(partner))+',bootstrap:function(config,element){'
        'var ancestors=[],node=element;while(node&&ancestors.length<24){if(node.id)ancestors.push(node.id);node=node.parentElement;}'
        'window.__qa341VendorSink.push({code:config.code,hasVast:!!(config.vastXml||config.vastUrl),vastXml:config.vastXml||null,'
        'elementId:element&&element.id,connected:!!element&&element.isConnected,ancestorIds:ancestors});}}]};').encode()


def _native_anchors(state,artifact):
    """Historical definitions survive legitimate static/OOP cleanup."""
    definitions=state.get('definitions');check(isinstance(definitions,list),'Actual native definitions are missing')
    stable=lambda slot:(slot.get('nativeId'),slot.get('object'),slot.get('path'),tuple(slot.get('ancestorIds',[])))
    anchors={stable(value):value for value in definitions}
    check(len(anchors)==len(definitions)and len({value.get('object')for value in definitions})==len(definitions)and
          all(type(value.get('object'))is int and value['object']>0 and value.get('kind')in ['in-page','out-of-page']for value in definitions),
          'Historical native defineSlot objects are missing, duplicated or invalid')
    handoffs=[slot for call in state.get('gamCalls',[])for slot in call['slots']]
    check(all(stable(slot)in anchors for slot in handoffs+[entry['slot']for entry in state.get('slotTargeting',[])]),
          'Native handoff/targeting lost its actual defineSlot object/path/ancestry anchor')
    def observed(slot):
        if stable(slot)in anchors:return True
        # GPT creates a DOM host for an actual codeless OOP only after request.
        # The pre-GAM object/path/getter and empty ancestry stay strict above.
        candidates=[value for value in definitions if value.get('kind')=='out-of-page'and
            value.get('nativeId')==slot.get('nativeId')and value.get('object')==slot.get('object')and
            value.get('path')==slot.get('path')==artifact.get('fallbackGamPath')and not value.get('ancestorIds')]
        return len(candidates)==1 and slot.get('ancestorIds')==[slot['nativeId']]and any(
            stable(value)==stable(candidates[0])and value.get('targeting',{}).get('takeover_fallback')==['1']for value in handoffs)
    slots=[event['slot']for event in state.get('gptEvents',[])]+state.get('nativeSlots',[])+state.get('positions',[])
    check(all(observed(slot)for slot in slots),'Native event/current getter lost its actual native definition or owned OOP self-host anchor')
    global_requests=(state.get('runtime',{}).get('operations')or{}).get('requests',[])
    by_request={value['requestId']:value for value in global_requests}
    check(len(by_request)==len(global_requests),'Final native request context IDs are ambiguous')
    bids={value['adId']:value for value in state.get('seenNativeBids',[])}
    for call in state.get('gamCalls',[]):
        context=call.get('context',{});ready=context.get('readiness')or{};consent=ready.get('consent')or{};health=ready.get('consentLifecycle')or{}
        check(consent.get('ready')is True and type(consent.get('epoch'))is int and consent['epoch']>0 and
              consent.get('phase')=='decision-ready'and health.get('ready')is True and health.get('reloadRequired')is False,
              'Native format GAM handoff lacks a healthy current CMP decision in either delivery mode')
        if artifact['mode']['effectivePrebid']:
            sdk=ready.get('sdk')or{}
            check(sdk.get('status')=='ready'and sdk.get('sha256')==artifact['sdkSha256'],'Native format handoff lost its owned actual SDK')
        captured=context.get('nativeDefinitions',[])
        check(isinstance(captured,list)and len({stable(value)for value in captured})==len(captured)and
              all(stable(value)in anchors for value in captured)and all(stable(slot)in {stable(value)for value in captured}for slot in call['slots']),
              'GAM handoff actual object did not exist in its captured native definition inventory')
        requests=(context.get('operations')or{}).get('requests',[]);local={value['requestId']:value for value in requests}
        check(len(local)==len(requests),'Pre-GAM native request contexts are ambiguous')
        for slot in call['slots']:
            for key,values in slot.get('targeting',{}).items():
                if key!='hb_adid'and not key.startswith('hb_adid_'):continue
                for ad_id in values:
                    bid=bids.get(ad_id);request=bid and by_request.get(bid.get('requestId'))
                    check(request is not None and same(local.get(bid['requestId']),request)and request.get('consentEpoch')==consent['epoch'],
                          'Selected format bid context was reassigned between actual request capture and GAM')
    if artifact['mode']['effectivePrebid']:
        calls=state.get('calls',[]);auctions=state.get('auctions',[]);ends=state.get('ends',[])
        check(len({call.get('auctionId')for call in calls})==len(calls)and
              Counter(call.get('auctionId')for call in calls)==Counter(value.get('auctionId')for value in auctions)==Counter(value.get('auctionId')for value in ends),
              'Format native request/auctionInit/auctionEnd identities differ')
        for call in calls:
            expected=Counter(unit['nativeId']for unit in call['units'])
            check(all(Counter(event['nativeIds'])==expected for event in auctions+ends if event['auctionId']==call['auctionId']),
                  'Format native auction unit identities differ from actual request input')


def _inline_vast(bid,sink,original):
    binding=record(bid.get('vastBinding'),'Actual native inline VAST binding')
    tracking=binding.get('nativeTrackingId')
    check(isinstance(tracking,str)and tracking.startswith('pb_')and 3<len(tracking)<=128,
          'Native video first-Ad tracking identity is missing or unbounded')
    check(sha256(original.encode())==VAST_SHA and binding.get('responseVastSha256')==VAST_SHA and
          binding.get('onlyDifference')=='first-Ad-id-and-XML-serialization'and binding.get('extraTrackerNodesAllowed')is False,
          'Native video input/transform contract differs')
    document=minidom.parseString(original);ads=document.getElementsByTagName('Ad');check(len(ads)==1,'Controlled original VAST Ad count differs')
    ads[0].setAttribute('id',tracking)
    expected=sha256(document.documentElement.toxml().encode())
    check(bid.get('vastXmlSha256')==binding.get('nativeVastSha256')==sink.get('vastXmlSha256')==expected,
          'Actual selected native and vendor VAST bytes differ from the independently reconstructed tracking-only transform')
    return expected


def _formats_case(row,artifact,engine,assets,gpt_pin,puc_size,original_vast):
    name,program=row.get('case'),row.get('program')
    check(schema_one(row.get('schemaVersion'))and row.get('kind')=='runtime341-native-formats-case'and
          row.get('engine')==engine and program in PROGRAMS and name in PLANS[artifact['key']]and row.get('passed')is True and
          row.get('runtime341Qualified')is False and row.get('fullAcceptance')is False,
          'Format observation is not a completed bounded native case')
    check(isinstance(row.get('runId'),str)and row['runId']and same(row.get('binding'),case_binding(artifact,program)),
          'Format source/mode/original snapshot/program/SDK binding differs')
    state=record(row.get('state'),'Final actual format state');check(not row.get('errors')and not state.get('errors'),
                                                                  'Native format has an uncaught exception')
    resources=row.get('resources');check(isinstance(resources,list)and same(row.get('gptPin'),gpt_pin),'Format native resource/pin ledger differs')
    wrappers=[value for value in resources if value.get('kind')=='wrapper'];sdks=[value for value in resources if value.get('kind')=='sdk']
    check(len(wrappers)==1 and wrappers[0].get('sha256')==artifact['programHashes'][program]and
          wrappers[0].get('byteSize')==artifact['files'][program]['byteSize'],'Actual format wrapper is not the original member')
    html=fixture_page(read_file(Path(artifact['filesDir'])/'implementation.html'),program,artifact['logicalBindings'])
    if name=='takeover-foreign-host':html=html.replace('<body>','<body><div id="adsx-takeover-slot" data-qa341-foreign="retained">Foreign publisher content</div>')
    check(row['fixturePage'].get('servedHtmlSha256')==sha256(html.encode()),'Actual served HTML differs from original authored markup plus the approved geometry/foreign-host test input')
    gpt=Counter((value.get('url'),value.get('sha256'),value.get('byteSize'))for value in resources if value.get('kind')=='gpt')
    expected_gpt=Counter()if name=='inactive-video-off'else Counter((url,sha256(raw),len(raw))for url,raw in assets.items())
    check(gpt==expected_gpt,'Native format omitted, duplicated or substituted an actual pinned GPT resource')
    for value in resources:
        if value.get('kind')=='gpt':check(value.get('url')in assets and value.get('sha256')==sha256(assets[value['url']])and
            value.get('byteSize')==len(assets[value['url']]),'Actual native format GPT bytes differ')
    on=artifact['mode']['effectivePrebid']
    if on:
        descriptor=artifact['nativeBootstrap'];lease=(state['runtime'].get('readiness')or{}).get('sdk')
        check(len(sdks)==1 and sdks[0].get('sha256')==artifact['sdkSha256']and sdks[0].get('byteSize')==descriptor['byteSize']and
              lease and lease.get('status')=='ready'and lease.get('requests')==1 and lease.get('sha256')==artifact['sdkSha256']and
              state.get('prebidVersion')in [descriptor['version'],'v'+descriptor['version']]and
              state.get('instrumentation',{}).get('requestHook')=='actual-native-before'and
              state['instrumentation'].get('nativeRequestPointerUnchanged')is True and state.get('calls')and state.get('auctions')and row.get('bidderRequests'),
              'Original format SDK/lease/native auction did not execute intact exactly once')
    else:
        check(not sdks and not state.get('calls')and not state.get('auctions')and not state.get('responses')and
              not row.get('bidderRequests')and state.get('prebidVersion')is None and
              not any(value.get('path')=='/original/prebid.js'for value in row.get('blocked',[])),
              'OFF format initialized/requested a Prebid SDK or demand')
    _native_anchors(state,artifact)
    ledger=_native_ledger(state,row.get('wire'),artifact)
    check(same(ledger,row.get('nativeLedger')),'Format declared request ledger differs from independent recomputation')
    if name=='inactive-video-off':
        check(artifact['inactiveOnly']is True and not on and not state.get('nativeSlots')and not state.get('definitions')and
              not state.get('gamCalls')and not state.get('gptEvents')and not row['wire']and
              not any(value.get('kind')in ['sdk','gpt']for value in resources),
              'Inactive-only OFF created a dummy unit/native slot/SDK/GPT/request')
    elif name=='hybrid-off-banner':
        saved=json.loads(artifact['snapshot']['config']['config_json'])
        units=saved.get('runtimeControls',{}).get('outstream',{}).get('units',{})
        check(not on and not artifact['inactiveOnly']and artifact['mode']['projection']=='gam-only'and
              any(value.get('format')=='banner-outstream'and code in ledger['logicalPositions']for code,value in units.items())and ledger['handedSlots']>0 and
              any(value.get('type')=='slotRenderEnded'and value.get('empty')is False for value in state['gptEvents']),
              'Hybrid OFF did not preserve actual active banner GAM delivery')
    elif name.startswith('takeover-'):
        logical=artifact['roles']['takeoverLogicalId'];debug=record(row.get('takeover'),'Actual TakeOver state')
        if name=='takeover-primary':
            geometry=record(row.get('takeoverDom'),'Actual owned TakeOver overlay')
            check(logical in ledger['logicalPositions']and ledger['primaryTakeoverSlots']>0 and debug.get('filled')is True and
                  debug.get('visible')is True and geometry.get('connected')is True and geometry.get('visibility')=='visible'and
                  geometry.get('opacity',0)>0 and geometry.get('width',0)>0 and geometry.get('height',0)>0,
                  'Original primary TakeOver did not render its real owned visible overlay')
        elif name=='takeover-empty-fallback':
            check(row.get('emptyPrimaryInputs')and debug.get('fallbackRequested')is True,'Actual primary204 never released a TakeOver fallback')
            definitions=[value for value in state['definitions']if value.get('kind')=='out-of-page'and value.get('path')==artifact['fallbackGamPath']]
            check(len(definitions)==1,'Original empty TakeOver did not define exactly one native OOP fallback')
            fallback=definitions[0]
            check(any(slot.get('nativeId')==fallback['nativeId']and slot.get('object')==fallback['object']and
                      slot.get('path')==artifact['fallbackGamPath']and slot.get('targeting',{}).get('takeover_fallback')==['1']
                      for call in state['gamCalls']for slot in call['slots']),
                  'TakeOver fallback does not bind the actual owned OOP object/path/guard handoff')
            check(any(value.get('type')=='slotRenderEnded'and value.get('empty')is True and
                      value['slot']['nativeId']=='adsx-takeover-slot'for value in state['gptEvents']),
                  'TakeOver primary empty outcome was not an actual native GPT event')
        else:
            check(debug.get('status')=='skipped-host-collision'and logical not in ledger['logicalPositions']and
                  row.get('foreignHost')=={'count':1,'text':'Foreign publisher content','overlays':0}and
                  not any(value.get('nativeId')=='adsx-takeover-slot'for value in state['definitions']),
                  'Foreign static host was changed or acquired a native slot/overlay/request')
            allowed={slot['nativeId']for slot in state['nativeSlots']}
            check(all(bid['nativeId']in allowed for request in state['bidRequests']for bid in request['bids']),
                  'Actual native bidder requests acquired the unowned static host')
    else:
        check(name=='video-selected-no-refresh'and on,'Unknown native format case')
        targeted={entry['targeting'].get('hb_adid',[None])[0]for wire in row['wire']for entry in wire['entries']}
        selected=[bid for bid in row.get('nativeVideoBids',[])if bid.get('adId')in targeted and bid.get('mediaType')=='video'and bid.get('status')=='rendered']
        check(len(selected)==1,'GAM did not select one actual rendered native video bid')
        bid=selected[0];logical=artifact['roles']['primaryLogicalId'];binding=artifact['logicalBindings'][logical]
        owners=[value for value in state['runtime']['publisher']['slots']if value.get('current')is True and value.get('nativeId')==bid['code']and value.get('logicalId')==logical]
        slots=[value for value in state['nativeSlots']if value.get('nativeId')==bid['code']]
        partner=artifact['config']['outstream']['units'][logical]['partner'];vendor_url='https://pubmatic.bbvms.com/r/'+quote(partner['outstreamAU'],safe='')+'.js'
        check(len(owners)==len(slots)==1 and slots[0]['path']==binding['gamPath']and binding['domId']in slots[0]['ancestorIds']and
              bid.get('rendererFunction')=='function'and bid.get('rendererUrl')==vendor_url and [bid['width'],bid['height']]==[640,360]and
              any(value.get('adId')==bid['adId']and value.get('nativeId')==bid['code']and value.get('status')=='rendered'for value in state['seenNativeBids']),
              'Selected native video does not bind actual owned N/D/path/renderer/rendered identity')
        check(any(request['bidder']=='pubmatic'and request['impressions']and all(value.get('video')and not value.get('banner')for value in request['impressions'])
                  for request in row['bidderRequests']),'Actual PubMatic adapter did not serialize pure-video OpenRTB')
        puc=[value for value in resources if value.get('kind')=='official-puc-video']
        vendor=[value for value in resources if value.get('kind')=='synthetic-vendor-bootstrap-contract']
        vendor_bytes=_vendor_contract(partner['outstreamAU'])
        # WebKit legitimately records two fetches of the same PUC bytes. This
        # resource ledger proves byte identity, not a single script execution.
        check(puc and len(vendor)==1 and all(value.get('sha256')==PUC_SHA and value.get('byteSize')==puc_size for value in puc)and
              vendor[0].get('url')==vendor_url and vendor[0].get('sha256')==sha256(vendor_bytes)and vendor[0].get('byteSize')==len(vendor_bytes),
              'Selected actual GAM creative did not execute pinned PUC and the explicit synthetic vendor contract')
        sinks=row.get('vendorSink');check(isinstance(sinks,list)and len(sinks)==1,'Native vendor renderer bootstrap did not occur exactly once')
        sink=sinks[0];check(sink.get('code')==sink.get('elementId')==bid['code']and sink.get('hasVast')is True and sink.get('connected')is True and
              bid['code']in sink.get('ancestorIds',[])and binding['domId']in sink['ancestorIds'],
              'Actual native renderer did not pass its owned connected N/D element and VAST to the vendor contract')
        _inline_vast(bid,sink,original_vast)
        check(row.get('cacheExercised')is False and row.get('vastPath')=='actual-native-inline-VAST'and not row.get('cacheRequests')and
              not bid.get('videoCacheKey')and not bid.get('vastUrl'),
              'This inline-VAST case claimed an unobserved cache POST/UUID/GET path')
        ownership=row.get('rendererOwnership');expected={'logicalId':logical,'nativeId':bid['code'],'domId':binding['domId'],'gamPath':binding['gamPath'],
            'generation':owners[0]['generation'],'nativeSlotObject':slots[0]['object'],'requestId':bid['requestId'],'auctionId':bid['auctionId']}
        check(same(ownership,expected)and any(value['requestId']==bid['requestId']and value['auctionId']==bid['auctionId']and value['nativeId']==bid['code']and
              value['logicalId']==logical and value['generation']==owners[0]['generation']and not value['ambiguous']for value in state['runtime']['operations']['requests']),
              'Video request/auction/generation context differs from actual native renderer ownership')
        before=record(row.get('beforeNoRefresh'),'Native video no-refresh checkpoint')
        check(len(row['wire'])==before.get('wire')and len(row['bidderRequests'])==before.get('bidderRequests')and
              same(before['state']['calls'],state['calls'])and same(before['state']['gamCalls'],state['gamCalls'])and
              row.get('preCreative')and all(value.get('vendorBootstrapCalls')==0 for value in row['preCreative']),
              'Native video rendered before selection or started an automatic GAM/Prebid refresh')
    return {'artifactKey':artifact['key'],'engine':engine,'program':program,'case':name,'runId':row['runId'],'binding':row['binding'],'ledger':ledger}


def qualify_runtime341_formats(fixtures_path,engine_refs,expected_runtime_sha256,*,harness_root,harness_head):
    reader=_reader_witness()
    inputs=attest_fixtures(fixtures_path);check(inputs['source']['runtimeSha256']==expected_runtime_sha256,'Native formats source differs')
    artifacts={row['key']:row for row in inputs['artifacts']};check(set(PLANS)<=set(artifacts),'Native format original variants are incomplete')
    root=Path(harness_root).resolve();check(COMMIT.fullmatch(harness_head)and git(root,'rev-parse','HEAD').decode().strip()==harness_head,
                                         'Native format harness HEAD differs')
    files=harness_files(root)
    for name,digest in files.items():check(sha256(git(root,'show',harness_head+':'+name))==digest,'Current native formats code differs from committed witness')
    module=ast.parse(read_file(root/'tests/runtime341/formats_native.py').decode())
    vasts=[node.value.value for node in module.body if isinstance(node,ast.Assign)and isinstance(node.value,ast.Constant)and
           any(isinstance(target,ast.Name)and target.id=='VAST'for target in node.targets)]
    check(len(vasts)==1 and sha256(vasts[0].encode())==VAST_SHA,'Reviewed synthetic video input differs')
    puc=read_file(root/'tests/fixtures/prebid-universal-creative-1.17.2/video.js',expected=PUC_SHA);assets,gpt_pin=load_gpt(root)
    check(isinstance(engine_refs,list)and len(engine_refs)==3 and {value.get('engine')for value in engine_refs}==ENGINES,
          'All three native format browser processes are mandatory')
    expected={(engine,key,program,name)for engine in ENGINES for key,names in PLANS.items()for program in PROGRAMS for name in names}
    seen=set();runs=set();coverage=[];refs=[]
    for reference in engine_refs:
        exact(reference,['engine','path','sha256'],'Native formats receipt');engine=reference['engine'];path=Path(reference['path']).resolve()
        raw=read_file(path,expected=reference['sha256'],maximum=MAX_EVIDENCE_BYTES);receipt=record(parsed(raw,'Native formats receipt'),'Formats receipt')
        check(schema_one(receipt.get('schemaVersion'))and receipt.get('kind')=='runtime341-native-formats-observations'and
              receipt.get('status')=='PASS'and receipt.get('engine')==engine and receipt.get('runtime341Qualified')is False and receipt.get('fullAcceptance')is False and
              type(receipt.get('processExitCode'))is int and receipt['processExitCode']==0 and receipt.get('harnessUnchanged')is True and
              same(receipt.get('source'),source_identity(inputs))and receipt.get('fixturesSha256')==inputs['fixturesSha256'],
              'Native formats process/source/original inputs differ')
        check(receipt.get('harnessSha256')==files==receipt.get('harnessAfterSha256')and
              same(receipt.get('committedHarness'),{'sourceRoot':str(root),'sourceHead':harness_head,'files':files}),
              'Native formats committed execution source differs')
        for name,digest in files.items():check(sha256(read_file(path.parent/'harness-snapshot'/name))==digest,'Native formats execution source snapshot differs')
        _offline_isolation(receipt,loopback_up=False)
        rows=receipt.get('cases');check(isinstance(rows,list)and receipt.get('passed')==receipt.get('total')==len(rows)==18,
                                      'Native format process did not complete all fixed obligations')
        for row in rows:
            obligation=(engine,row.get('binding',{}).get('artifactKey'),row.get('program'),row.get('case'))
            check(obligation in expected and obligation not in seen,'Native formats case is unknown or duplicated')
            proof=_formats_case(row,artifacts[obligation[1]],engine,assets,gpt_pin,len(puc),vasts[0])
            check(proof['runId']not in runs,'Native formats run was reused');seen.add(obligation);runs.add(proof['runId']);coverage.append(proof)
        refs.append(reference)
    check(seen==expected,'Validator-owned native formats coverage is incomplete')
    check(same(reader,_reader_witness()),'Format reader dependency source changed during qualification')
    return {'schemaVersion':1,'kind':'runtime341-native-formats-qualification','status':'PASS','scope':'partial-native-format-dispatch',
            'runtime341Qualified':False,'fullAcceptance':False,'source':source_identity(inputs),'fixturesSha256':inputs['fixturesSha256'],
            'readerWitness':reader,'harness':{'sourceRoot':str(root),'sourceHead':harness_head,'files':files},'engines':refs,'coverage':{'total':len(coverage),'rows':coverage},
            'limits':['Actual original TakeOver/OFF/hybrid/inactive/video dispatch only. Native video uses inline VAST and an explicit synthetic vendor bootstrap contract; no cache POST/UUID path, actual player playback/layout/lifecycle, hosted delivery or revenue claim.',
                      'TakeOver fallback proves owned actual OOP handoff and primary native empty outcome, not a filled OOP render.',
                      'The pinned driver advances the native browser clock120seconds; before/final ledgers show unchanged video auction/GAM demand. PUC fetch multiplicity is retained and is not a script-execution count.']}


def test_runtime341_formats_rejections(fixtures_path,engine_refs,expected_runtime_sha256,*,harness_root,harness_head):
    """Controlled raw-record mutations only; no additional native execution."""
    positive=qualify_runtime341_formats(fixtures_path,engine_refs,expected_runtime_sha256,harness_root=harness_root,harness_head=harness_head)
    inputs=attest_fixtures(fixtures_path);artifacts={value['key']:value for value in inputs['artifacts']}
    root=Path(harness_root);assets,pin=load_gpt(root);puc=read_file(root/'tests/fixtures/prebid-universal-creative-1.17.2/video.js',expected=PUC_SHA)
    tree=ast.parse(read_file(root/'tests/runtime341/formats_native.py').decode())
    original=next(node.value.value for node in tree.body if isinstance(node,ast.Assign)and isinstance(node.value,ast.Constant)and
                  any(isinstance(target,ast.Name)and target.id=='VAST'for target in node.targets))
    records=[]
    for reference in engine_refs:
        records+=parsed(read_file(reference['path'],expected=reference['sha256']),'Format calibration raw receipt')['cases']
    def pick(key,name):return next(value for value in records if value['binding']['artifactKey']==key and value['case']==name and value['program']=='ads.js')
    primary=pick('on-takeover','takeover-primary');fallback=pick('on-takeover','takeover-empty-fallback')
    foreign=pick('on-takeover','takeover-foreign-host');off=pick('off-takeover','takeover-primary')
    hybrid=pick('off-hybrid','hybrid-off-banner');inactive=pick('off-inactive-video','inactive-video-off');video=pick('on-video','video-selected-no-refresh')
    controls=[]
    def reject(label,source,mutate):
        row=copy.deepcopy(source);mutate(row)
        try:_formats_case(row,artifacts[row['binding']['artifactKey']],row['engine'],assets,pin,len(puc),original)
        except (AssertionError,ValueError,KeyError,TypeError) as error:
            controls.append({'control':label,'rejected':True,'reason':str(error)});return
        check(False,'Format reader accepted controlled negative: '+label)
    def set_value(path,value):
        def mutate(row):
            target=row
            for key in path[:-1]:target=target[key]
            target[path[-1]]=value
        return mutate
    reject('wrong-original-program',primary,set_value(['binding','programSha256'],'0'*64))
    reject('wrong-original-wrapper-bytes',primary,lambda row:next(value for value in row['resources']if value['kind']=='wrapper').update(sha256='0'*64))
    reject('missing-pinned-gpt-resource',primary,lambda row:row['resources'].remove(next(value for value in row['resources']if value['kind']=='gpt')))
    reject('duplicate-pinned-gpt-resource',primary,lambda row:row['resources'].append(copy.deepcopy(next(value for value in row['resources']if value['kind']=='gpt'))))
    reject('unapproved-served-markup',primary,set_value(['fixturePage','servedHtmlSha256'],'0'*64))
    reject('sdk-request-pointer-replaced',primary,set_value(['state','instrumentation','nativeRequestPointerUnchanged'],False))
    reject('wrong-owned-sdk-lease',primary,set_value(['state','runtime','readiness','sdk','sha256'],'0'*64))
    reject('native-auction-end-missing',primary,set_value(['state','ends'],[]))
    reject('native-auction-end-foreign-unit',primary,set_value(['state','ends',0,'nativeIds'],['foreign']))
    reject('primary-overlay-not-visible',primary,set_value(['takeoverDom','opacity'],0))
    reject('primary-fill-not-real',primary,set_value(['takeover','filled'],False))
    reject('fallback-not-requested',fallback,set_value(['takeover','fallbackRequested'],False))
    def no_empty(row):
        for event in row['state']['gptEvents']:
            if event['type']=='slotRenderEnded'and event['slot']['nativeId']=='adsx-takeover-slot':event['empty']=False
    reject('primary-204-without-native-empty-event',fallback,no_empty)
    def foreign_oop_parent(row):
        slot=next(value for value in row['state']['nativeSlots']if value['path'].endswith('/Interstitial'))
        slot['ancestorIds']=[slot['nativeId'],'foreign-publisher-host']
    reject('oop-self-materialization-acquires-foreign-ancestor',fallback,foreign_oop_parent)
    reject('foreign-static-host-overwritten',foreign,set_value(['foreignHost','text'],'Changed publisher content'))
    reject('foreign-static-host-duplicated',foreign,set_value(['foreignHost','count'],2))
    reject('off-format-loads-sdk',off,lambda row:row['resources'].append({'kind':'sdk','sha256':'0'*64,'byteSize':1}))
    reject('off-gam-before-consent',off,set_value(['state','gamCalls',0,'context','readiness','consent','ready'],False))
    reject('inactive-off-creates-dummy-slot',inactive,lambda row:row['state']['definitions'].append({'kind':'in-page','object':1,'nativeId':'dummy','path':'/dummy','ancestorIds':[]}))
    def no_hybrid_fill(row):
        for event in row['state']['gptEvents']:
            if event['type']=='slotRenderEnded':event['empty']=True
    reject('hybrid-off-without-real-banner-fill',hybrid,no_hybrid_fill)
    reject('video-not-native-rendered',video,set_value(['nativeVideoBids',0,'status'],None))
    reject('video-foreign-renderer-url',video,set_value(['nativeVideoBids',0,'rendererUrl'],'https://foreign.invalid/player.js'))
    reject('video-vendor-contract-code-changed',video,lambda row:next(value for value in row['resources']if value['kind']=='synthetic-vendor-bootstrap-contract').update(sha256='0'*64))
    reject('video-puc-omitted',video,lambda row:row.update(resources=[value for value in row['resources']if value['kind']!='official-puc-video']))
    reject('video-foreign-puc-bytes',video,lambda row:next(value for value in row['resources']if value['kind']=='official-puc-video').update(sha256='0'*64))
    reject('video-disconnected-renderer-element',video,set_value(['vendorSink',0,'connected'],False))
    reject('video-foreign-vendor-native-id',video,set_value(['vendorSink',0,'elementId'],'foreign-native'))
    reject('video-request-generation-reassigned',video,set_value(['rendererOwnership','generation'],999))
    reject('video-unobserved-cache-path-claimed',video,set_value(['cacheExercised'],True))
    reject('video-vendor-vast-bytes-differ',video,set_value(['vendorSink',0,'vastXmlSha256'],'0'*64))
    reject('video-unbounded-tracking-id',video,set_value(['nativeVideoBids',0,'vastBinding','nativeTrackingId'],'pb_'+('x'*129)))
    reject('video-refresh-count-changed',video,set_value(['beforeNoRefresh','wire'],0))
    def reassigned_epoch(row):
        for call in row['state']['gamCalls']:
            call['context']['readiness']['consent']['epoch']+=100
            for request in call['context']['operations']['requests']:request['consentEpoch']+=100
    reject('coherent-pre-gam-local-epoch-reassignment',primary,reassigned_epoch)
    def reassigned_generation(row):
        for call in row['state']['gamCalls']:
            for owner in call['context']['publisher']['slots']:owner['generation']+=100
            for request in call['context']['operations']['requests']:request['generation']+=100
    reject('coherent-pre-gam-local-generation-reassignment',primary,reassigned_generation)
    def replaced_object(row):
        native=row['state']['gamCalls'][0]['slots'][0]['nativeId'];old=row['state']['gamCalls'][0]['slots'][0]['object']
        def walk(value):
            if isinstance(value,dict):
                if value.get('kind')in ['in-page','out-of-page']:return
                if value.get('nativeId')==native and value.get('object')==old:value['object']=99999
                for child in value.values():walk(child)
            elif isinstance(value,list):
                for child in value:walk(child)
        walk(row)
    reject('coherent-getter-event-object-substitution-after-defineSlot',primary,replaced_object)
    check(len(controls)==35,'Format calibration inventory differs')
    return {'kind':'controlled-format-evidence-calibration','nativeBrowserRerun':False,'positiveQualified':positive['coverage']['total'],'qualification':positive,
            'rejectedMutations':len(controls),'controls':controls}
