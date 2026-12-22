"""Hosted TEST ZIP admission and bounded native evidence, without a D1 snapshot.

Index schema1/kind runtime341-hosted-test-acquisition contains source (the neutral
registered-source proof), deployment {commit,proof:{path,sha256}}, artifacts
[{key,expectedPrebid,roles,download,save,reopen}], and oldPackages [{before,after}].
Acquisition is authenticated-ui-download: raw DOM captures, observed saved/reopened
controls and completed browser-download evidence. No HTTP status/headers or raw
requested snapshot are inferred from those UI observations.
"""
import csv
import hashlib
import importlib
import io
import json
import math
from pathlib import Path
import re
import stat
import subprocess
from urllib.parse import urlsplit
import zipfile
from datetime import datetime,timezone

HASH=re.compile(r'[a-f0-9]{64}\Z');COMMIT=re.compile(r'[a-f0-9]{40}\Z')
UUID=r'[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}'
ORIGIN='https://prebid-professor-test.mbaucal.workers.dev'
ENTRY='scripts/verify-runtime341-hosted.py';MODULE='tests/runtime341/hosted_qualification.py'
BASE={'README.txt','ads.js','ads.min.js','config.json','div-export.csv','implementation.html',
      'manifest.json','min-height.css','sticky.css','gam-reporting.json','publisher-integration.csv'}
ENGINES={'chromium','firefox','webkit'};PROGRAMS={'ads.js','ads.min.js'}
MINIMUM={'initial-filled','initial-no-fill','pending-cmp'}
LIBRARY1111_SHA='c2718b3a8b89636d552ec734723335b2aea50c2e63197d46bcfc8c5d12008098'
LIBRARY1111_MODULES=tuple(sorted('connectadBidAdapter consentManagementGpp consentManagementTcf currency eskimiBidAdapter gppControl_usnat gppControl_usstates gptPreAuction id5AnalyticsAdapter id5IdSystem ixBidAdapter lotamePanoramaIdSystem magniteBidAdapter oguryBidAdapter openxBidAdapter priceFloors pubmaticBidAdapter richaudienceBidAdapter rtbhouseBidAdapter schain sharedIdSystem smartadserverBidAdapter storageControl tcfControl teadsBidAdapter teadsIdSystem userId'.split()))

class HostedQualificationError(AssertionError):pass

def need(ok,message):
    if not ok:raise HostedQualificationError(message)

def sha(raw):return hashlib.sha256(raw).hexdigest()
def compact(value):return json.dumps(value,ensure_ascii=False,separators=(',',':'),allow_nan=False).encode()
def parsed(raw):
    def pairs(items):
        out={}
        for key,value in items:need(key not in out,'Duplicate JSON member');out[key]=value
        return out
    return json.loads(raw.decode('utf-8'),object_pairs_hook=pairs,parse_constant=lambda _:need(False,'Nonfinite JSON'))

def raw_file(path,expected=None):
    path=Path(path);need(path.is_file() and not path.is_symlink(),'Ordinary acquired file required: '+str(path))
    raw=path.read_bytes();need(0<len(raw)<=20*1024*1024,'Acquired file size differs')
    need(expected is None or HASH.fullmatch(str(expected)) and sha(raw)==expected,'Acquired byte checksum differs: '+str(path))
    return raw

def native_report_file(path,expected):
    # Actual c271 ON initial-case observations are4.58MB each; the full engine
    # matrix contains16 cases plus natural refresh. Only native report JSON gets
    # this bounded allowance. ZIP/UI/source/reference reads remain capped20MiB.
    path=Path(path);need(path.is_file() and not path.is_symlink(),'Ordinary native report required')
    with path.open('rb') as stream:raw=stream.read(128*1024*1024+1)
    need(0<len(raw)<=128*1024*1024,'Native report exceeds128MiB bound')
    need(HASH.fullmatch(str(expected)) and sha(raw)==expected,'Native report checksum differs')
    return raw

def reference(value,base):
    need(isinstance(value,dict) and set(value)=={'path','sha256'},'Exact acquired byte reference required')
    path=Path(value['path']);path=path if path.is_absolute() else base/path
    return raw_file(path,value['sha256'])

def instant(text):
    need(isinstance(text,str) and re.fullmatch(r'\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z',text),'Actual UTC capture time required')
    return datetime.fromisoformat(text.replace('Z','+00:00'))

def git(root,*parts):return subprocess.check_output(['git','-C',str(root),*parts],stderr=subprocess.DEVNULL)

def load_helpers(root,head=None):
    root=Path(root).resolve();actual=git(root,'rev-parse','HEAD').decode().strip()
    need(head is None or actual==head,'Frozen helper HEAD differs')
    paths=list((root/'tests/runtime341').glob('*.py'))+list((root/'tests/runtime341').glob('*.js'))+list((root/'tests/runtime341').glob('*.mjs'))
    paths+=list((root/'scripts').glob('verify-runtime341-*.py'))+[root/'scripts/check-runtime341-native-qualification.py',root/'scripts/seal-runtime341-native.py']
    files={p.relative_to(root).as_posix():sha(raw_file(p)) for p in sorted(paths)}
    for path,digest in files.items():need(sha(git(root,'show',actual+':'+path))==digest,'Uncommitted hosted helper: '+path)
    import sys
    sys.path.insert(0,str(root/'tests/runtime341'))
    modules={}
    need(files.get('tests/runtime341/network_topology.py')=='08da81cfceefc9cc898e4957e0d3f063703e06374cc9381f19debca628494cbb','Exact separately reviewed parent-topology helper dependency required')
    for name in ('artifact_attestation','native_assets','native_qualification','network_topology'):
        module=importlib.import_module(name)
        need(Path(module.__file__).resolve()==root/'tests/runtime341'/(name+'.py'),'Foreign cached hosted helper: '+name)
        modules[name]=module
    return modules,{'root':str(root),'head':actual,'files':files}

def test_url(value):
    url=urlsplit(value)
    need(url.scheme=='https' and url.netloc==urlsplit(ORIGIN).netloc and not url.username and not url.query,'UI acquisition escaped exact TEST origin')
    need((url.path=='/site-workspace' and url.fragment in ('versions','packages','prebid')) or
         (url.path in ('/runtime-selection','/prebid-settings','/generate') and not url.fragment),
         'Only observed TEST UI pages are acquisition sources')
    return value

def ui(record,base,*,after=None,before=None):
    need(isinstance(record,dict) and record.get('kind') in ('authenticated-ui-observation','authenticated-ui-download'),'Actual authenticated UI observation missing')
    test_url(record.get('sourcePageUrl',''))
    need(not ({'status','headers','method','requestBody'}&set(record)),'UI evidence must not fabricate unavailable HTTP facts')
    captured=instant(record.get('capturedAt'))
    need(after is None or captured>=after,'UI acquisition predates its prerequisite')
    need(before is None or captured<before,'Previous-package acquisition was not before the new save')
    refs=record.get('dom');need(isinstance(refs,list) and refs,'Actual raw DOM capture references required')
    docs=[parsed(reference(ref,base)) for ref in refs]
    for doc in docs:
        need(isinstance(doc,dict) and isinstance(doc.get('text'),str) and isinstance(doc.get('controls'),list) and isinstance(doc.get('links'),list),'Read-only DOM capture shape missing')
        test_url(doc.get('url',''));at=instant(doc.get('capturedAt'))
        need(at<=captured and (after is None or at>=after) and (before is None or at<before),'Raw DOM capture chronology differs')
    need(record['sourcePageUrl'] in [doc['url'] for doc in docs],'Source page was not actually captured')
    return docs,captured

def selected_ui(record,base,pin,enabled,completed):
    docs,captured=ui(record,base,after=completed)
    modern=[doc for doc in docs if urlsplit(doc['url']).path=='/site-workspace' and urlsplit(doc['url']).fragment=='versions']
    if modern:
        need(len(modern)==1,'Exactly one observed Script setup page required');doc=modern[0]
        selected=[c for c in doc['controls'] if c.get('tagName')=='SELECT' and any(o.get('value')=='3.41.0:'+pin['runtimeSha256'] for o in c.get('selectedOptions',[]))]
        need(len(selected)==1 and selected[0]['selectedOptions']==[{'text':'3.41.0 · HTML · Optional Prebid','value':'3.41.0:'+pin['runtimeSha256']}],'Observed selected version/runtime pin differs')
        need('Script version 3.41.0 · HTML · GAM + optional Prebid · Preview · Saved version' in doc['text'],'Reopened UI does not mark3.41.0 as saved')
        dedicated=[(d,c) for d in docs for c in d['controls'] if c.get('id')=='enable-prebid']
        if dedicated:
            need(len(dedicated)==1,'Ambiguous dedicated saved Prebid mode')
            mode_doc,mode=dedicated[0]
            need(instant(mode_doc['capturedAt'])>=instant(doc['capturedAt']),'Dedicated mode observation predates version selection')
            need(mode.get('type')=='checkbox' and mode.get('checked') is enabled and mode_doc.get('textById',{}).get('saved-mode','').startswith('Saved mode: '+('Prebid enabled' if enabled else 'GPT only')+'.'),'Dedicated saved/reopened Prebid mode differs')
        else:
            modes=[c for c in doc['controls'] if c.get('name')=='script-mode-test-site']
            need(len(modes)==2 and all(c.get('tagName')=='INPUT' and c.get('type')=='radio' and c.get('value')=='on' and type(c.get('checked')) is bool for c in modes),'Observed Script setup radio group differs')
            need([c['checked'] for c in modes]==[not enabled,enabled],'Saved/reopened UI Prebid mode differs')
    else:
        versions=[(doc,c) for doc in docs for c in doc['controls'] if c.get('id')=='runtime']
        modes=[(doc,c) for doc in docs for c in doc['controls'] if c.get('id')=='enable-prebid']
        need(len(versions)==len(modes)==1,'Saved/reopened proof needs version and Prebid DOM controls')
        version_doc,version=versions[0];mode_doc,mode=modes[0]
        options=version.get('selectedOptions');need(isinstance(options,list) and len(options)==1 and re.search(r'(?<![\d.])3\.41\.0(?![\d.])',options[0].get('text','')),'Selected UI version differs')
        text=version_doc.get('textById',{});need(text.get('pin')=='Source: '+pin['runtimeSha256'] and text.get('saved')=='Saved selection: 3.41.0','Saved UI pin differs')
        need(mode.get('type')=='checkbox' and mode.get('checked') is enabled,'Saved UI mode differs')
        need(mode_doc.get('textById',{}).get('saved-mode','').startswith('Saved mode: '+('Prebid enabled' if enabled else 'GPT only')+'.'),'Observed saved-mode text differs')
    return captured

def download(record,base,*,after=None,before=None,ui_after=None):
    need(record.get('kind')=='authenticated-ui-download','Actual browser-download acquisition required')
    docs,captured=ui(record,base,after=ui_after);raw=reference(record['body'],base)
    complete=record.get('completedDownload');need(isinstance(complete,dict),'Completed browser-download receipt missing')
    source=complete.get('sourcePath');need(isinstance(source,str) and source.startswith('/') and '\0' not in source and not source.endswith(('.crdownload','.part')),'Actual completed-download source path required')
    receipt=parsed(reference(complete['receipt'],base));release=record.get('packageId')
    need(isinstance(release,str) and re.fullmatch(r'builtin-draft-[a-f0-9]{64}',release),'Observed saved package identity required')
    common={'kind':'browser-download-completed','method':'PlaywrightDownload.path','sourcePath':source,
        'packageId':release,'sourcePageUrl':record['sourcePageUrl'],'byteSize':len(raw),'sha256':sha(raw)}
    prior={**common,'capturedAt':record['capturedAt'],'control':'Download saved ZIP'}
    body_path=Path(record['body']['path']);body_path=body_path if body_path.is_absolute() else base/body_path
    current={**common,'completedAt':receipt.get('completedAt'),'destinationPath':str(body_path.resolve())}
    need(receipt in (prior,current),'Actual completed browser download does not bind original bytes/identity/source')
    downloaded=instant(receipt['completedAt'] if 'completedAt' in receipt else receipt['capturedAt'])
    need(downloaded<=captured and (after is None or downloaded>=after) and (before is None or downloaded<before),'Actual completed-download chronology differs')
    def original_link(link):
        return link.get('href')==ORIGIN+'/test-api/site-test-page/'+release and link.get('text')=='Open test page'
    need(any('Download saved ZIP' in doc['text'] and any(original_link(link) for link in doc['links']) for doc in docs),'Captured package UI lacks its exact saved package identity and download control')
    return raw,downloaded,release

def existing_library_sdk(value,base,modules,completed):
    """Exact existing-library original, separately witnessed before generation.

    This is not the approved feature1134 or private reference1111 baseline. The
    authenticated UI declared this exact existing build before the original ZIP
    was generated; native compatibility still requires actual SDK execution.
    """
    raw_ref=reference(value,base);descriptor=parsed(raw_ref)
    need(set(descriptor)=={'schemaVersion','kind','version','sha256','byteSize','modules','body','originalZip','intent','save','reopen'} and descriptor.get('schemaVersion')==1 and descriptor.get('kind')=='runtime341-existing-uploaded-library-sdk-reference','Distinct existing-library SDK reference required')
    need(descriptor['version']=='11.11.0' and descriptor['sha256']==LIBRARY1111_SHA and descriptor['byteSize']==430649 and descriptor['modules']==list(LIBRARY1111_MODULES),'Existing-library SDK exact identity differs')
    data=reference(descriptor['body'],base)
    need(len(data)==430649 and sha(data)==LIBRARY1111_SHA and data==unzip(reference(descriptor['originalZip'],base))['prebid.js'],'SDK reference is not the unmodified adjacent original ZIP member')
    header_end=data.find(b'*/');need(0<header_end<8192,'Existing SDK header boundary differs')
    header=data[:header_end].decode('utf-8');match=re.search(r'Modules:\s*([^\r\n]+)',header)
    declared=tuple(sorted(part.strip() for part in match.group(1).split(','))) if match else ()
    need(header.startswith('/* prebid.js v11.11.0\n') and declared==LIBRARY1111_MODULES,'Existing library actual SDK header/version/modules differ')
    times=[]
    for stage in ('intent','save','reopen'):
        docs,at=ui(descriptor[stage],base,after=completed);need(len(docs)==1 and urlsplit(docs[0]['url']).path=='/prebid-settings','Existing SDK library proof needs the actual dedicated UI')
        doc=docs[0];builds=[c for c in doc['controls'] if c.get('id')=='build'];modes=[c for c in doc['controls'] if c.get('id')=='enable-prebid']
        need(len(builds)==len(modes)==1 and builds[0].get('tagName')=='SELECT' and builds[0].get('value')=='test-pb-'+LIBRARY1111_SHA and len(builds[0].get('selectedOptions',[]))==1 and builds[0]['selectedOptions'][0].get('value')=='test-pb-'+LIBRARY1111_SHA,'Existing-library selected build ID differs')
        need('11.11.0 · SHA-256 '+LIBRARY1111_SHA in doc['text'] and modes[0].get('type')=='checkbox' and modes[0].get('checked') is True,'Existing library observed SHA/version/mode differs')
        if stage=='intent':need(', '.join(LIBRARY1111_MODULES) in doc['text'],'Existing-library pre-generation declared modules differ')
        else:
            need(builds[0]['selectedOptions'][0].get('text')=='11.11.0 · '+LIBRARY1111_SHA[:12]+' · saved choice' and doc.get('textById',{}).get('saved-mode','').startswith('Saved mode: Prebid enabled.'),'Existing-library saved/reopened selection not observed')
            if stage=='save':need(doc.get('textById',{}).get('message')=='Prebid settings saved. Back to Generate uses this exact selection.','Actual dedicated SDK save success missing')
        times.append(at)
    need(times==sorted(times),'Existing-library intent/save/reopen chronology differs')
    sdk=modules['native_assets'].NativeSdk('hosted-existing-library1111-c271','11.11.0',LIBRARY1111_SHA,LIBRARY1111_MODULES,data,False)
    proof={'kind':descriptor['kind'],'referenceSha256':sha(raw_ref),'version':sdk.version,'sha256':sdk.sha256,'byteSize':len(data),'modules':list(sdk.modules),'sourceKind':'unmodified-member-of-authenticated-UI-original-ZIP','nativeCompatibilityExecuted':False,'standardV1FeedbackClaimed':False,'lastLibraryObservation':descriptor['reopen']['capturedAt']}
    return sdk,proof,times[-1]

def deployment_proof(index,base,expected_commit):
    need(COMMIT.fullmatch(str(expected_commit)) and index['deployment']['commit']==expected_commit,'Exact expected TEST deployment commit required')
    proof=parsed(reference(index['deployment']['proof'],base))
    need(proof.get('sha')==expected_commit,'Workers Build proof belongs to another commit')
    rows=[r for r in proof.get('checks',[]) if r.get('name')=='Workers Builds: prebid-professor-test']
    need(len(rows)==1,'One exact Cloudflare TEST Workers Build check required');row=rows[0]
    need(row.get('head_sha')==expected_commit and row.get('status')=='completed' and row.get('conclusion')=='success','TEST Workers Build did not complete successfully')
    need(row.get('app',{}).get('slug')=='cloudflare-workers-and-pages' and row['app'].get('owner',{}).get('login')=='cloudflare','Wrong deployment check provider')
    build=row.get('external_id');need(isinstance(build,str) and re.fullmatch(UUID,build),'Workers Build identity missing')
    need(re.fullmatch(r'https://dash\.cloudflare\.com/[a-f0-9]+/workers/services/view/prebid-professor-test/production/builds/'+build,row.get('details_url','')),'Workers Build URL/service differs')
    versions=re.findall(r'Version ID: ('+UUID+r')',row.get('output',{}).get('summary',''))
    need(len(versions)==1 and build in row['output']['summary'],'Actual deployed Worker version missing')
    return {'commit':expected_commit,'buildId':build,'versionId':versions[0],'completedAt':row['completed_at'],
            'proofSha256':index['deployment']['proof']['sha256']},instant(row['completed_at'])

def unzip(raw):
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        items=archive.infolist();need(0<len(items)<=120 and len({x.filename for x in items})==len(items),'Duplicate/empty ZIP inventory')
        need(sum(x.file_size for x in items)<=12*1024*1024,'ZIP exceeds bounded original inventory')
        for item in items:
            need(0<item.file_size<=8*1024*1024 and not item.is_dir() and not item.flag_bits&1 and not stat.S_ISLNK(item.external_attr>>16),'Invalid/encrypted/symlink ZIP member')
            need(not item.filename.startswith('/') and '..' not in Path(item.filename).parts and '\\' not in item.filename,'Unsafe ZIP member')
        need(archive.testzip() is None,'Original ZIP CRC failed')
        return {item.filename:archive.read(item.filename) for item in items}

def package(raw,source,enabled,roles,modules,library_sdk=None,library_proof=None):
    files=unzip(raw);expected=BASE|({'prebid.js','deals-plan.json'} if enabled else set())
    need(set(files)==expected,'Hosted HTML341 ZIP inventory differs from its exact mode')
    manifest=parsed(files['manifest.json']);config=parsed(files['config.json']);pin=source['pin']
    need(manifest.get('kind')=='builtin-runtime-candidate' and type(manifest.get('schemaVersion')) is int and manifest['schemaVersion']==1 and manifest.get('completeRelease') is False,'Expected original TEST candidate metadata')
    need(manifest.get('siteId')==config.get('siteId')=='test-site','Hosted TEST package escaped its isolated site')
    need(manifest.get('runtime')==config.get('runtime')==pin,'Hosted package runtime differs from registered455 source')
    mode=manifest.get('mode');need(isinstance(mode,dict) and set(mode)=={'schemaVersion','requestedPrebid','effectivePrebid','projection','inactiveFormats'},'Hosted mode descriptor differs')
    need(type(mode['schemaVersion']) is int and mode['schemaVersion']==1 and mode['requestedPrebid'] is enabled and mode['effectivePrebid'] is enabled and mode['projection'] in (['native'] if enabled else ['gam-only','extended-gam']),'Hosted mode intent/projection differs')
    need(mode['inactiveFormats']==[],'This bounded hosted initial-GAM lane requires active inventory; inactive-video packages need separate format evidence')
    need(config.get('options',{}).get('enablePrebid') is enabled and config.get('core',{}).get('generatorProfileId')==pin['runtimeId'],'Hosted effective configuration differs')
    need(HASH.fullmatch(str(manifest.get('configHash'))) and ('snapshotHash' not in manifest or manifest['snapshotHash']==manifest['configHash']),'Invalid opaque server snapshot identity')
    need(set(manifest.get('files',{}))==expected-{'manifest.json'},'Hosted manifest inventory differs')
    inventory=[]
    for name,data in sorted(files.items()):
        if name!='manifest.json':need(manifest['files'][name]=={'byteSize':len(data),'sha256':sha(data)},'Hosted member length/hash differs: '+name)
        inventory.append({'name':name,'byteSize':len(data),'sha256':sha(data)})
    package_sha=sha(compact({'siteId':'test-site','inventory':inventory}))
    bindings=config.get('publisherBindings');need(isinstance(bindings,dict) and bindings,'Hosted logical bindings missing')
    logical={};doms=set()
    for binding in bindings.values():
        need(isinstance(binding,dict) and set(binding)=={'code','domId','gamPath','position'},'Hosted binding shape differs')
        code,dom,path=binding['code'],binding['domId'],binding['gamPath']
        need(all(isinstance(v,str) and v and '\0' not in v for v in (code,dom,path)) and path.startswith('/') and code not in logical and dom not in doms,'Hosted binding identity/path ambiguous')
        logical[code]=binding;doms.add(dom)
    need(set(bindings) in (set(logical),doms),'Hosted binding lookup namespace differs')
    units=config.get('core',{}).get('explicitUnits');need(isinstance(units,list) and units,'Hosted active native inventory missing')
    codes=[u.get('id') for u in units];need(len(set(codes))==len(codes) and set(codes) in (set(logical),doms),'Hosted core inventory escaped logical/DOM bindings')
    core_ns='identity' if all(b['code']==b['domId'] for b in logical.values()) else 'shared-key-set' if set(logical)==doms else 'logical' if set(codes)==set(logical) else 'publisher-dom'
    csv_rows=list(csv.reader(io.StringIO(files['publisher-integration.csv'].decode())))
    need(csv_rows and csv_rows[0]==['ad_unit','div_id','gam_path','position'] and sorted(csv_rows[1:])==sorted([[b['code'],b['domId'],b['gamPath'],'' if b['position'] is None else b['position']] for b in logical.values()]),'Hosted publisher integration CSV/config differs')
    need(isinstance(roles,dict) and {'primaryLogicalId','peerLogicalId','stickyLogicalId'}<=set(roles)<={'primaryLogicalId','peerLogicalId','stickyLogicalId','takeoverLogicalId'} and set(roles.values())<=set(logical) and len(set(roles.values()))==len(roles),'Hosted execution roles differ from actual effective inventory')
    sticky=config.get('options',{}).get('sticky',{});sticky_targets={v for k,v in sticky.items() if k in ('bottomAdUnitId','topAdUnitId') and v}
    sticky_codes={code for code,binding in logical.items() if code in sticky_targets or binding['domId'] in sticky_targets}
    need(roles['stickyLogicalId'] in sticky_codes,'Sticky execution role is not the saved Sticky selection')
    sdk=None
    if enabled:
        sdk=library_sdk if library_sdk is not None else modules['native_assets'].load_sdk(Path(source['sourceRoot']),'feature1134')
        need(files['prebid.js']==sdk.data,'Hosted adjacent SDK differs from approved actual bytes')
        modules['artifact_attestation']._bootstrap(manifest.get('nativeBootstrap'),sdk)
        build=manifest.get('prebidBuild');need(isinstance(build,dict) and build.get('version')==sdk.version and build.get('sha256')==sdk.sha256 and build.get('byteSize')==len(sdk.data) and sorted(build.get('modules',[]))==list(sdk.modules),'Hosted selected native build differs')
        if library_proof is not None:need(build.get('id')=='test-pb-'+LIBRARY1111_SHA,'Hosted selected existing-library build ID differs from actual UI')
        need(config.get('nativeBootstrap')==manifest['nativeBootstrap'] and config.get('prebidBuild')==build,'Hosted effective/native descriptors differ')
    else:
        need(all(obj.get(key) is None for obj in (manifest,config) for key in ('nativeBootstrap','prebidBuild')),'Hosted OFF keeps an active SDK descriptor')
        need(all(b'__AD_SDK_LEASE_341' not in files[name] for name in PROGRAMS),'Hosted OFF includes an SDK lease')
    return {'sourceKind':manifest['kind'],'acquisition':'hosted-test-original-zip-no-snapshot','originalSnapshotAvailable':False,
        'originalSnapshotSha256':None,'snapshot':None,'runtimeSha256':pin['runtimeSha256'],'mode':mode,'config':config,
        'effectiveConfigSha256':sha(files['config.json']),'serverSnapshotHash':manifest['configHash'],
        'zipSha256':sha(raw),'packageSha256':package_sha,'releaseId':'builtin-draft-'+package_sha,'inventory':inventory,
        'nativeBootstrap':manifest.get('nativeBootstrap'),'sdkSha256':sdk.sha256 if sdk else None,
        'sdkProfile':sdk.label if sdk else None,'existingSdkReference':library_proof if enabled else None,
        'roles':roles,'logicalBindings':logical,'coreInventoryNamespace':core_ns,'inactiveOnly':False,
        'fallbackGamPath':config.get('options',{}).get('takeOver',{}).get('codelessAdUnitPath'),
        'files':{name:{'sha256':sha(data),'byteSize':len(data)} for name,data in sorted(files.items())},
        'programHashes':{name:sha(files[name]) for name in PROGRAMS},'_rawFiles':files,'filesDir':None}

def public_artifact(artifact):
    return {key:value for key,value in artifact.items() if key not in ('_rawFiles','filesDir','snapshot')}

def _read_hosted_inputs(acquisition_index_path,expected_runtime_sha256,*,expected_test_origin,
                       expected_test_deployment_commit,helper_root=None,helper_head=None,partial_off=False):
    path=Path(acquisition_index_path).resolve();base=path.parent;raw=raw_file(path);index=parsed(raw)
    kind='runtime341-hosted-off-partial-acquisition' if partial_off else 'runtime341-hosted-test-acquisition'
    need(index.get('schemaVersion')==1 and index.get('kind')==kind and index.get('acquisitionKind')=='authenticated-ui-download' and index.get('partialOffOnly',False) is partial_off,'Distinct authenticated UI full/partial acquisition index required')
    need(expected_test_origin==ORIGIN and index.get('origin')==ORIGIN,'Exact configured TEST Worker origin required')
    root=Path(helper_root).resolve() if helper_root else Path(__file__).resolve().parents[2]
    modules,witness=load_helpers(root,helper_head)
    source=modules['artifact_attestation'].attest_source(index['source'],base)
    need(source['runtimeSha256']==expected_runtime_sha256 and HASH.fullmatch(expected_runtime_sha256),'Hosted runtime source455 differs')
    deployment,completed=deployment_proof(index,base,expected_test_deployment_commit)
    library_sdk=library_proof=library_at=None
    if index.get('existingSdkReference') is not None:
        need(not partial_off,'OFF partial evidence cannot acquire or imply a native SDK')
        library_sdk,library_proof,library_at=existing_library_sdk(index['existingSdkReference'],base,modules,completed)
    artifacts=[]
    for item in index.get('artifacts',[]):
        need(isinstance(item.get('key'),str) and re.fullmatch(r'[a-z0-9][a-z0-9-]{0,80}',item['key']) and type(item.get('expectedPrebid')) is bool,'Explicit safe hosted key/mode required')
        zip_raw,downloaded,release=download(item['download'],base,after=completed,ui_after=completed)
        artifact=package(zip_raw,source,item['expectedPrebid'],item.get('roles',{}),modules,library_sdk,library_proof);artifact['key']=item['key']
        need(release==artifact['releaseId'],'Observed saved package ID does not bind actual original ZIP inventory')
        saved=selected_ui(item['save'],base,source['pin'],item['expectedPrebid'],completed)
        reopened=selected_ui(item['reopen'],base,source['pin'],item['expectedPrebid'],completed)
        need(saved<=reopened<=downloaded,'Saved/reopened/downloaded acquisition order differs')
        if item['expectedPrebid'] and library_at is not None:need(library_at<=reopened,'Library observation must precede the selected package mode reopen')
        if item.get('availability') is not None:
            observed=selected_ui(item['availability'],base,source['pin'],item['expectedPrebid'],completed)
            need(observed>=downloaded,'Post-download availability observation predates original acquisition')
        artifact['acquisitionIndexSha256']=sha(raw);artifact['sourcePageUrl']=item['download']['sourcePageUrl'];artifacts.append(artifact)
    if partial_off:
        need(len(artifacts)==1 and artifacts[0]['mode']['effectivePrebid'] is False and index.get('oldPackages')==[],'Partial lane admits one original OFF only; no inferred ON or historical after evidence')
    else:
        need(len(artifacts)==2 and len({a['key'] for a in artifacts})==2 and {a['mode']['effectivePrebid'] for a in artifacts}=={True,False},'Acquire exactly the original hosted ON and OFF packages')
    first_save=min(selected_ui(item['save'],base,source['pin'],item['expectedPrebid'],completed) for item in index['artifacts'])
    last_download=max(download(item['download'],base,after=completed,ui_after=completed)[1] for item in index['artifacts'])
    old=[]
    for pair in index.get('oldPackages',[]):
        first,before_at,old_id=download(pair['before'],base,after=completed,before=first_save,ui_after=completed)
        last,after_at,new_id=download(pair['after'],base,after=last_download,ui_after=completed)
        need(old_id==new_id and first==last,'Previously saved original ZIP changed')
        unzip(first);old.append({'packageId':old_id,'sha256':sha(first),'beforeCapturedAt':pair['before']['capturedAt'],'afterCapturedAt':pair['after']['capturedAt'],'scope':'post-deployment-before-new-save versus after-new-downloads'})
    if not partial_off:need(len(old)==3 and len({p['packageId'] for p in old})==3,'All three actual previous-ZIP before/after preservation pairs required')
    return {'source':source,'deployment':deployment,'acquisitionIndexSha256':sha(raw),'artifacts':artifacts,
            'oldPackages':old,'existingSdkReference':library_proof,'helperWitness':witness,'modules':modules,'originalSnapshotAvailable':False,'partialOffOnly':partial_off}

def read_hosted_inputs(acquisition_index_path,expected_runtime_sha256,*,expected_test_origin,
                       expected_test_deployment_commit,helper_root=None,helper_head=None):
    return _read_hosted_inputs(acquisition_index_path,expected_runtime_sha256,
        expected_test_origin=expected_test_origin,expected_test_deployment_commit=expected_test_deployment_commit,
        helper_root=helper_root,helper_head=helper_head,partial_off=False)

def read_hosted_off_inputs(acquisition_index_path,expected_runtime_sha256,*,expected_test_origin,
                       expected_test_deployment_commit,helper_root=None,helper_head=None):
    """Bounded OFF acquisition only. Never establishes ON or historical preservation."""
    return _read_hosted_inputs(acquisition_index_path,expected_runtime_sha256,
        expected_test_origin=expected_test_origin,expected_test_deployment_commit=expected_test_deployment_commit,
        helper_root=helper_root,helper_head=helper_head,partial_off=True)


def refresh_policies(artifact):
    config=artifact['config'];core=config['core'];base=core.get('globalRefresh',{});rules=core.get('adUnitRules',{})
    rvo=config.get('revenueOptimization',{})
    need(not rvo.get('scopes'),'Hosted natural refresh lane requires no device/scoped policy overrides')
    for unit in rvo.get('units',{}).values():
        need(not unit.get('desktop') and not unit.get('mobile'),'Hosted natural refresh lane requires unambiguous saved policies')
    dom=artifact['coreInventoryNamespace']=='publisher-dom' or artifact['coreInventoryNamespace']=='shared-key-set' and artifact['mode']['projection']=='gam-only'
    sticky=config.get('options',{}).get('sticky',{});result={}
    for code,binding in artifact['logicalBindings'].items():
        policy={**base,**rules.get(binding['domId'] if dom else code,{}).get('refresh',{})}
        if code in (sticky.get('bottomAdUnitId'),sticky.get('topAdUnitId')) or binding['domId'] in (sticky.get('bottomAdUnitId'),sticky.get('topAdUnitId')):
            if sticky.get('refreshSeconds') is not None:policy['minSeconds']=sticky['refreshSeconds']
        need(type(policy.get('enabled')) is bool and not policy.get('requirePreviousViewable'),'Hosted refresh policy requires separate previous-viewable coverage')
        need(type(policy.get('minSeconds')) in (int,float) and 0<policy['minSeconds']<=300 and type(policy.get('minViewPct')) in (int,float) and 0<policy['minViewPct']<=100,'Hosted saved refresh policy is unsupported')
        result[code]=policy
    return result

def required_cases(artifact):
    return MINIMUM|({'hosted-natural-refresh'} if any(p['enabled'] for p in refresh_policies(artifact).values()) else set())

def parent_proof(before,after):
    from network_topology import compare_parent_topology
    return compare_parent_topology(before,after)

def source_identity(inputs):
    pin=inputs['source']['pin']
    return {'runtimeId':pin['runtimeId'],'version':pin['runtimeVersion'],'runtimeSha256':pin['runtimeSha256'],'sourceHead':inputs['source']['sourceHead']}

def visible_percent(fact):
    need(isinstance(fact,dict) and type(fact.get('hidden')) is bool and isinstance(fact.get('ancestors'),list),'Raw geometry visibility facts missing')
    def rectangle(value):
        need(isinstance(value,dict) and set(value)=={'left','right','top','bottom','width','height'} and all(type(v) in (int,float) and abs(v)<1e8 for v in value.values()),'Invalid native visibility rectangle')
        need(abs(value['right']-value['left']-value['width'])<0.01 and abs(value['bottom']-value['top']-value['height'])<0.01,'Native geometry dimensions disagree')
        return value
    rect=rectangle(fact['rect']);viewport=fact['viewport'];need(set(viewport)=={'width','height'} and all(type(v) in (int,float) and 0<v<1e6 for v in viewport.values()),'Invalid viewport')
    left,right=max(0,rect['left']),min(viewport['width'],rect['right']);top,bottom=max(0,rect['top']),min(viewport['height'],rect['bottom'])
    hidden=fact['hidden']
    for index,ancestor in enumerate(fact['ancestors']):
        style=ancestor['style'];box=rectangle(ancestor['rect'])
        need(set(style)=={'display','visibility','contentVisibility','opacity','overflowX','overflowY'} and all(isinstance(v,str) for v in style.values()),'Incomplete raw ancestor styles')
        need(style['display'] in ('none','contents','block','inline','inline-block','flex','inline-flex','grid','inline-grid','flow-root','list-item','table','inline-table','table-row-group','table-header-group','table-footer-group','table-row','table-column-group','table-column','table-cell','table-caption','ruby','ruby-base','ruby-text','ruby-base-container','ruby-text-container') and style['visibility'] in ('visible','hidden','collapse') and style['contentVisibility'] in ('visible','hidden','auto') and all(style[k] in ('visible','hidden','clip','scroll','auto','overlay') for k in ('overflowX','overflowY')),'Impossible computed visibility style')
        opacity=float(style['opacity']);need(math.isfinite(opacity) and 0<=opacity<=1,'Impossible computed opacity')
        need(type(ancestor.get('hidden')) is bool and isinstance(ancestor.get('tagName'),str),'Raw ancestor hidden/tag facts missing')
        hidden=hidden or ancestor['hidden'] or style['display']=='none' or style['visibility'] in ('hidden','collapse') or style['contentVisibility']=='hidden' or float(style['opacity'])==0
        if index>0 and ancestor['tagName']!='HTML' and style['overflowX']!='visible':left,right=max(left,box['left']),min(right,box['right'])
        if index>0 and ancestor['tagName']!='HTML' and style['overflowY']!='visible':top,bottom=max(top,box['top']),min(bottom,box['bottom'])
    return 0 if hidden or rect['width']<=0 or rect['height']<=0 else 100*max(0,right-left)*max(0,bottom-top)/(rect['width']*rect['height'])

def native_authority(row,artifact,native):
    state=row['state'];ready=state.get('runtime',{}).get('readiness') or {};consent=ready.get('consent',{})
    need(consent.get('ready') is True and type(consent.get('epoch')) is int and consent['epoch']>0,'Final actual CMP authority is missing')
    definitions=state.get('definitions');slots=state.get('nativeSlots')
    need(isinstance(definitions,list) and definitions and isinstance(slots,list),'Actual defineSlot/native getter ledger missing')
    def identity(slot):return (slot.get('object'),slot.get('nativeId'),slot.get('path'),tuple(slot.get('ancestorIds',[])))
    for call in state['gamCalls']:
        context=call.get('context',{});authority=context.get('readiness') or {};scope=authority.get('consent',{});lifecycle=authority.get('consentLifecycle',{})
        need(scope==consent and lifecycle.get('ready') is True and lifecycle.get('responseReceived') is True and lifecycle.get('nativeLocked') is True,'Actual pre-GAM CMP readiness/epoch differs from the decision in this no-revocation scenario')
        captured=context.get('nativeDefinitions')
        need(isinstance(captured,list),'Pre-GAM immutable native definitions missing')
        for slot in call['slots']:
            need(type(slot.get('object')) is int and slot['object']>0,'Actual native slot identity missing')
            matches=[d for d in definitions if identity(d)==identity(slot)]
            current=[d for d in slots if identity(d)==identity(slot)]
            need(len(matches)==len(current)==1 and matches[0].get('at')<=call['at'] and matches[0] in captured,'Native definition/current getter/context identity join differs')
            native._logical_slot(matches[0],artifact,context)
    if not artifact['mode']['effectivePrebid']:
        need(state.get('prebidVersion') is None and not ready.get('sdk') and state.get('instrumentation',{}).get('requestHook')=='waiting','OFF unexpectedly initialized a native SDK namespace')
        need(not any(state.get(key) for key in ('calls','auctions','bidRequests','responses','renders','wins','ends','nativeBids','seenNativeBids')) and not row['bidderRequests'],'OFF attempted native bidder/auction work')
        for attempt in row.get('blocked',[]):
            host,path=attempt.get('host'),attempt.get('path')
            google=isinstance(host,str) and (host in ('securepubads.g.doubleclick.net','googleads.g.doubleclick.net','pagead2.googlesyndication.com','ep1.adtrafficquality.google') or host.endswith('.safeframe.googlesyndication.com'))
            geo=host=='prebid-professor.mbaucal.workers.dev' and path=='/geo/v1/country'
            # Exact background fetch literal in the independently pinned native
            # pubads_impl.js. This host is not a generic Google/SSP allowance.
            gpt_map=host=='googleads6.g.doubleclick.net' and path=='/map/v6'
            need((google or geo or gpt_map) and isinstance(path,str) and not re.search(r'prebid|openrtb|translator',path,re.I),'OFF attempted an SDK/SSP or unexpected external request')

def validate_native_row(row,artifact,engine,modules):
    native=modules['native_qualification'];name=row.get('case')
    proof=native._case(row,artifact,engine,allowed_cases=required_cases(artifact))
    native_authority(row,artifact,native)
    from artifact_browser import fixture_page
    html=fixture_page(artifact['_rawFiles']['implementation.html'],row['program'],artifact['logicalBindings']).encode()
    need(row.get('fixturePage')=={'originalHtmlSha256':artifact['files']['implementation.html']['sha256'],'servedHtmlSha256':sha(html),'changes':['select-original-readable-or-minified-program','synthetic-container-geometry']},'Original HTML/canonical surrounding fixture bytes differ')
    need(row.get('hostedBinding')=={'acquisitionIndexSha256':artifact['acquisitionIndexSha256'],'zipSha256':artifact['zipSha256'],'originalSnapshotAvailable':False},'Native input is not the acquired hosted ZIP')
    gpt,pin=modules['native_assets'].load_gpt(Path(modules['native_assets'].__file__).resolve().parents[2]);resources=row['resources']
    need(row.get('gptPin')==pin,'Hosted native GPT pin differs')
    need(sorted((r['url'],r['sha256'],r['byteSize']) for r in resources if r['kind']=='gpt')==sorted((url,sha(data),len(data)) for url,data in gpt.items()),'Hosted actual GPT resource URL/bytes differ')
    origin='https://qa341-artifact.example.invalid/original/'
    for resource in resources:
        need(set(resource)=={'kind','url','sha256','byteSize'},'Unexpected native resource ledger shape')
        if resource['kind'] in ('wrapper','sdk','gpt'):continue
        need(resource['kind']=='package-asset' and isinstance(resource['url'],str) and resource['url'].startswith(origin),'Unknown hosted native resource type/origin')
        member=resource['url'][len(origin):]
        need(member in artifact['files'] and member not in PROGRAMS|{'prebid.js'} and resource=={'kind':'package-asset','url':origin+member,**artifact['files'][member]},'Native package asset differs from exact acquired member bytes')
    for kind,member in [('wrapper',row['program'])]+([('sdk','prebid.js')] if artifact['mode']['effectivePrebid'] else []):
        need([r for r in resources if r['kind']==kind]==[{'kind':kind,'url':origin+member,**artifact['files'][member]}],'Hosted original resource URL/bytes differ')
    if name=='hosted-natural-refresh':
        from collections import Counter
        state=row['state'];before=row['hostedRefreshInitial'];native._native_ledger(before['state'],before['wire'],artifact)
        need(state['gamCalls'][:len(before['state']['gamCalls'])]==before['state']['gamCalls'] and row['wire'][:len(before['wire'])]==before['wire'],'Natural refresh initial native ledger changed')
        def counts(s):return Counter(native._logical_slot(slot,artifact,call.get('context',{})) for call in s['gamCalls'] for slot in call['slots'])
        initial,final=counts(before['state']),counts(state);policies=refresh_policies(artifact)
        facts=row['hostedRefreshStartGeometry'];eligible=sorted(code for code in initial if policies[code]['enabled'] and visible_percent(facts[code])>=policies[code]['minViewPct'])
        need(eligible and row['hostedRefreshEligible']==eligible,'Natural refresh initial visible saved-policy subset differs')
        need(artifact['roles'].get('primaryLogicalId') in eligible and artifact['roles'].get('stickyLogicalId') in eligible,'Hosted natural refresh must exercise actual visible primary and Sticky roles')
        need(all(final[code]>=initial[code]+1 for code in eligible),'Natural refresh missed a visible eligible position')
        need(all(final[code]==initial[code] for code,p in policies.items() if not p['enabled']),'Disabled position refreshed')
        requested=[e for e in state['gptEvents'][len(before['state']['gptEvents']):] if e['type']=='slotRequested'];events=row['hostedRefreshRequests']
        need(len(events)==len(requested)>0,'Passive natural slotRequested visibility ledger differs')
        for event,actual in zip(events,requested):
            need(all(event[key]==actual['slot'][key] for key in ('nativeId','path','ancestorIds')) and event['at']==actual['at'],'Natural slotRequested order/identity/time differs')
            code=native._logical_slot(event,artifact,state['runtime']);policy=policies[code]
            need(policy['enabled'] and visible_percent(event['geometry'])>=policy['minViewPct'],'Natural refresh requested an ineligible hidden/clipped position')
        last_handoff={}
        for call in state['gamCalls']:
            for slot in call['slots']:
                code=native._logical_slot(slot,artifact,call.get('context',{}))
                if code in last_handoff:
                    need(call['at']-last_handoff[code]>=1000*max(30,policies[code]['minSeconds'],policies[code].get('minGapSeconds',0)),'Natural refresh violated its saved minimum request interval')
                last_handoff[code]=call['at']
        for slot in state['nativeSlots']:
            code=native._logical_slot(slot,artifact,state['runtime'])
            need(slot['targeting'].get('refresh_count')==[str(final[code]-1)],'Natural refresh_count differs from actual handoffs')
    return proof

def _qualify_hosted_native(acquisition_index_path,expected_runtime_sha256,*,expected_test_origin,
        expected_test_deployment_commit,native_reports,helper_root,helper_head,runner_root,runner_commit,partial_off=False):
    need(isinstance(native_reports,list) and native_reports,'Actual hosted original native reports are mandatory; input admission is not qualification')
    checker_root=Path(__file__).resolve().parents[2];checker_head=git(checker_root,'rev-parse','HEAD').decode().strip();checker_sha=sha(raw_file(__file__))
    need(sha(git(checker_root,'show',checker_head+':'+MODULE))==checker_sha,'Commit exact independent hosted checker before qualification')
    checker_witness={'root':str(checker_root),'commit':checker_head,'files':{MODULE:checker_sha}}
    reader=read_hosted_off_inputs if partial_off else read_hosted_inputs
    report_kind='runtime341-hosted-off-partial-native-observations' if partial_off else 'runtime341-hosted-native-observations'
    inputs=reader(acquisition_index_path,expected_runtime_sha256,expected_test_origin=expected_test_origin,
        expected_test_deployment_commit=expected_test_deployment_commit,helper_root=helper_root,helper_head=helper_head)
    runner=Path(runner_root).resolve();need(COMMIT.fullmatch(str(runner_commit)) and git(runner,'rev-parse','HEAD').decode().strip()==runner_commit,'Exact committed hosted runner required')
    own={p:sha(raw_file(runner/p)) for p in (ENTRY,MODULE)}
    for p,digest in own.items():need(sha(git(runner,'show',runner_commit+':'+p))==digest,'Uncommitted hosted runner/checker')
    artifacts={a['key']:a for a in inputs['artifacts']};coverage=set();runs=set();rows=[];refs=[]
    for ref in native_reports:
        path=Path(ref['path']);raw=native_report_file(path,ref['sha256']);report=parsed(raw)
        need(report.get('kind')==report_kind and report.get('partialOffOnly',False) is partial_off and report.get('acquisitionIndexSha256')==inputs['acquisitionIndexSha256'] and report.get('source')==source_identity(inputs),'Hosted native process input/source differs')
        need(report.get('runtime341Qualified') is False and report.get('fullAcceptance') is False and type(report.get('processExitCode')) is int and report.get('processExitCode')==0 and report.get('status')=='PASS' and report.get('engine') in ENGINES,'Hosted native process did not complete in its bounded scope')
        need(report.get('runnerWitness')=={'root':str(runner),'commit':runner_commit,'files':own} and report.get('helperWitness')==inputs['helperWitness'],'Hosted native execution closure differs')
        for name,digest in own.items():raw_file(path.parent/'harness-snapshot/runner'/name,digest)
        for name,digest in inputs['helperWitness']['files'].items():raw_file(path.parent/'harness-snapshot/helpers'/name,digest)
        isolation=report['networkIsolation'];parent=report['parentIsolation']
        from native_http import assert_private_network
        for sample in (isolation['before'],isolation['after']):assert_private_network(sample,parent['before'],loopback_up=False)
        need(isolation['before']==isolation['after'] and parent==parent_proof(parent['before'],parent['after']) and parent['topologyUnchanged'] is True,'Hosted native physical namespace/source changed')
        for row in report['cases']:
            artifact=artifacts[row['binding']['artifactKey']];proof=validate_native_row(row,artifact,report['engine'],inputs['modules'])
            key=(proof['artifactKey'],proof['program'],proof['case'],proof['engine'])
            need(key not in coverage and proof['runId'] not in runs,'Hosted native matrix/run reused');coverage.add(key);runs.add(proof['runId']);rows.append(proof)
        refs.append({'path':str(path.resolve()),'sha256':sha(raw)})
    expected={(a['key'],p,c,e) for a in artifacts.values() for p in PROGRAMS for c in (MINIMUM if partial_off else required_cases(a)) for e in ENGINES}
    need(coverage==expected and len(rows)>=(18 if partial_off else 36),'Hosted native ON/OFF/program/browser/CMP/refresh matrix incomplete')
    final=reader(acquisition_index_path,expected_runtime_sha256,expected_test_origin=expected_test_origin,
        expected_test_deployment_commit=expected_test_deployment_commit,helper_root=helper_root,helper_head=helper_head)
    need(final['acquisitionIndexSha256']==inputs['acquisitionIndexSha256'],'Hosted acquired original input changed')
    for name,digest in own.items():raw_file(runner/name,digest)
    for ref in refs:native_report_file(ref['path'],ref['sha256'])
    return {'schemaVersion':1,'kind':'runtime341-hosted-off-partial-qualification' if partial_off else 'runtime341-hosted-test-qualification','status':'PASS','runtime341Qualified':False,'fullAcceptance':False,
        'partialOffOnly':partial_off,'scope':'hosted-test-original-OFF-only-native-partial' if partial_off else 'hosted-test-original-ZIP-native-without-requested-snapshot','source':source_identity(inputs),
        'timingModel':{'kind':'controlled-browser-clock','wallTimeIntervalClaimed':False,'savedPoliciesModified':False},
        'checkerWitness':checker_witness,'coverage':{'total':len(rows),'rows':rows},'engineRefs':refs,'acquisitionIndexSha256':inputs['acquisitionIndexSha256'],
        'deployment':inputs['deployment'],'originalSnapshotAvailable':False,'oldPackages':inputs['oldPackages'],
        'limits':['Native DOM/SDK/GPT execute with the existing controlled Playwright browser clock. Saved intervals are virtual elapsed time; no wall-time30-second claim.']+(['Partial OFF minimum only: ON, historical preservation and natural refresh are not qualified.'] if partial_off else [])+['No raw D1 requested snapshot or local compiler-parity claim.','Original hosted wrapper/SDK execute against synthetic isolated SSP/GAM; no live SSP, publisher traffic or revenue proof.','An existing-library11.11 reference, when present, establishes exact selected bytes and native compatibility only; no feature1134/private-reference relabeling or standard-v1-feedback claim.','Blocked-request observations retain host/path only. The exact googleads6.g.doubleclick.net/map/v6 allowance is inferred from pinned GPT source; no captured method/query claim.']}


def qualify_runtime341_hosted(acquisition_index_path,expected_runtime_sha256,*,expected_test_origin,
        expected_test_deployment_commit,native_reports,helper_root,helper_head,runner_root,runner_commit):
    return _qualify_hosted_native(acquisition_index_path,expected_runtime_sha256,
        expected_test_origin=expected_test_origin,expected_test_deployment_commit=expected_test_deployment_commit,
        native_reports=native_reports,helper_root=helper_root,helper_head=helper_head,
        runner_root=runner_root,runner_commit=runner_commit,partial_off=False)


def qualify_runtime341_hosted_off_partial(acquisition_index_path,expected_runtime_sha256,*,expected_test_origin,
        expected_test_deployment_commit,native_reports,helper_root,helper_head,runner_root,runner_commit):
    """Qualify18 bounded OFF minimum cases; never a full hosted release gate."""
    return _qualify_hosted_native(acquisition_index_path,expected_runtime_sha256,
        expected_test_origin=expected_test_origin,expected_test_deployment_commit=expected_test_deployment_commit,
        native_reports=native_reports,helper_root=helper_root,helper_head=helper_head,
        runner_root=runner_root,runner_commit=runner_commit,partial_off=True)
