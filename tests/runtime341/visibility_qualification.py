"""Independent native window/page visibility gate for unchanged originals."""
import json
import re
from collections import Counter
from pathlib import Path
from urllib.parse import urlsplit
from zipfile import ZipFile
from io import BytesIO

from artifact_attestation import (COMMIT,attest_fixtures,check,exact,git,parsed,read_file,record,same,schema_one,sha256,valid_hash)
from native_assets import load_gpt
from native_qualification import (ENGINES,PROGRAMS,MAX_EVIDENCE_BYTES,NAMESPACE,_native_ledger,case_binding,harness_files,source_identity)
from startup_qualification import _network_sample
from sticky_qualification import _cycles
from synthetic_responses import gam_wire_id

KEYS=frozenset(['on-refresh','off-refresh','on-sticky-global-off','off-sticky-global-off'])
CASES=frozenset(['early-load-hidden','refresh-hidden'])
BASELINE_SHA='9414b3bc2d9f15e3fe9ec44073328bacdf71fe78c403ffc4810b7949498be337'
ARCHIVE_ZIP_SHA='3a441b8b54157bc558fc20df27d7a233cb9a22dfd0cefe4ae70cde7834780a35'
DISPATCH_SHA='19b8b41daa8edb273ba0dc783719291bcbff8a9f6eaefb84661aad00e91b204d'
PAGE='https://qa341-native-tabs.example.invalid/original/implementation.html'

# A separate, newly reviewed receipt. The unavailable legacy9414 bytes are never
# reconstructed, and immutable CI8 producer labels continue to name that history.
RECOVERY_BASELINE_SHA='967c08cb866bfae1b621ef7a06c8756017fc82a84123327e7078147cf4b63604'
RECOVERY_SOURCE_HEAD='f85434578f09208a255e1e7321830647383f14e7'
RECOVERY_FIXTURES_SHA='12024a6b22a44b00e74699f5a26a61e4ef2a69747d5e335221273af20a370dbf'
RECOVERY_OUTER_SHA='21f53da8958dcb80a5d03f3a26a39390564c43c14ffe71d288eefe37eccc0cba'
RECOVERY_ADS_SHA='2df05fad2e8da653abf62c3d9d1e68968b05b79ff3068b91a89158ac73d8e540'
RECOVERY_FUNCTIONS=[{'name': 'active',
  'header': 'function active() {',
  'bytes': 73,
  'sha256': '5308e48c9c8a2c7011c2aa4a0d8c7d3764635028fb1d6ef6888988a41e53283b'},
 {'name': 'createGamPageRequestMarker',
  'header': 'function createGamPageRequestMarker(win, config) {',
  'bytes': 5091,
  'sha256': '421c5f486f38c196ff27e13ed30fd884d1847c9c673d0a5b504f2c24f3638bf0'},
 {'name': 'decision',
  'header': 'function decision(item) {',
  'bytes': 1030,
  'sha256': '0cc6e4f3563021e323feb8db5638459b39fffd995f37fef049bc15eb65695632'},
 {'name': 'deliver',
  'header': 'function deliver(service, pending, settings, retried) {',
  'bytes': 1522,
  'sha256': '2fe41b6cf713df6c4c891fc0af569ec191cd4e72234283043302f769065bdddc'},
 {'name': 'dispatch',
  'header': 'function dispatch(service, list, options, send, state) {',
  'bytes': 5906,
  'sha256': '537e80bbfca6b31c3487c3e8f7adb78806f3f6ffe8d42bb41197b6b665a8a064'},
 {'name': 'fetchBidsAndRefresh',
  'header': 'function fetchBidsAndRefresh(slotList) {',
  'bytes': 685,
  'sha256': 'da9525890143e6da19963ec7a421074fa0b08d1584b2ba7bfc6ab784d8c79d2d'},
 {'name': 'pageActive',
  'header': 'function pageActive() {',
  'bytes': 185,
  'sha256': 'b719729cdefe8f74c06c26f629796f444a25b6b71e05c734d6eaf39826f509b1'},
 {'name': 'slotHasCurrentViewportSizes',
  'header': 'function slotHasCurrentViewportSizes(code) {',
  'bytes': 640,
  'sha256': 'f76f6b1adf82521d188a1f97c29fadea1048bd884692a88c22ac97927a2a4360'},
 {'name': 'startATF',
  'header': 'function startATF(slots) {',
  'bytes': 511,
  'sha256': '51228e7c0b7dfbe1ff6a293b273630aecc7433718fd585d3ea8e1113de6c0af9'},
 {'name': 'startATFConfigured',
  'header': 'function startATFConfigured(atfSlots) {',
  'bytes': 650,
  'sha256': 'b0f9a68b0933de9f02d5a57f9aa2d31979edacb44f3b2822a80a3afcb2f0864c'},
 {'name': 'whenConsent',
  'header': 'function whenConsent(fn) {',
  'bytes': 674,
  'sha256': 'ddc02447d3e3da01aeaadbce12f9f224e000cae9959d45882c022b5e3cb14150'}]
RECOVERY_SLOT_FILTERS={'withSticky': {'header': 'function adViewportInitialSlots(slots) {',
                'bytes': 375,
                'sha256': '7d50f7bf5c14fad4e41d1c78a06f02b8ef4588c4b2ef2238141ca2cdd09042a4'},
 'withoutSticky': {'header': 'function adViewportInitialSlots(slots) {',
                   'bytes': 330,
                   'sha256': '89f2b2c26bcaea830745e18d0c83b506d663c11751a135034e9e0e288af6249e'}}


def _policy_function(raw,pin):
    """Exact reviewed complete-function byte windows; no permissive JS parser."""
    header=pin['header'].encode('ascii')
    check(raw.count(header)==1,'Recovered policy function is missing or duplicated: '+pin.get('name',pin['header']))
    start=raw.index(header);body=raw[start:start+pin['bytes']]
    check(len(body)==pin['bytes']and body.endswith(b'}')and sha256(body)==pin['sha256'],
          'Recovered policy function body/length/hash differs: '+pin.get('name',pin['header']))
    return body


def _policy_bodies(raw):
    bodies={pin['name']:_policy_function(raw,pin)for pin in RECOVERY_FUNCTIONS}
    check(b'if (!operations) return true;'in bodies['dispatch']and
          b'if (!active()) return "inactive";'in bodies['decision']and
          b'document.visibilityState !== "visible"'in bodies['pageActive']and
          b'if (!consent.ready)'in bodies['whenConsent']and b'lifecycle.consume()'in bodies['whenConsent']and
          b'consent.epoch !== deliveryEpoch'in bodies['deliver']and
          b'_adInitialStarted.has(slot)'in bodies['startATF']and b'_adInitialStarted.add(slot)'in bodies['startATF']and
          all(b'document.hidden'not in bodies[name]and b'visibilityState'not in bodies[name]
              for name in ['whenConsent','deliver','startATF']),
          'Recovered initial/consent/automatic-refresh policy semantics differ')
    return bodies


def _recovered_baseline(baseline):
    exact(baseline,['schemaVersion','kind','recovery','actualArchived3401','source','fixture','criticalFunctionPins',
                    'initialSlotFilterPins','comparedOriginalKeys','comparison','native3401ExecutionClaimed','policy','limits'],
          'New recovered baseline receipt')
    check(schema_one(baseline['schemaVersion'])and baseline['kind']=='runtime341-recovered-original-initial-policy'and
          same(baseline['recovery'],{'lostComparisonSha256':BASELINE_SHA,'lostComparisonAvailable':False,'oldBytesRecreated':False,
                                    'reason':'execution-environment-filesystem-rollback'})and
          baseline['native3401ExecutionClaimed']is False and baseline['comparison']=='exact-pinned-function-body-bytes-with-explicit-Sticky-specialization'and
          baseline['comparedOriginalKeys']==['off-refresh','off-sticky-global-off']and
          same(baseline['criticalFunctionPins'],RECOVERY_FUNCTIONS)and same(baseline['initialSlotFilterPins'],RECOVERY_SLOT_FILTERS),
          'Recovered receipt impersonated legacy bytes or changed its bounded comparison')
    archived=record(baseline['actualArchived3401'],'Retained actual3401 archive')
    check(archived.get('archiveSha256')==RECOVERY_OUTER_SHA and archived.get('originalZipSha256')==ARCHIVE_ZIP_SHA and
          archived.get('adsJsSha256')==RECOVERY_ADS_SHA and archived.get('innerMember')=='originals/Tessera-3.40.1-TEST-mixed-original.zip',
          'Recovered baseline is not the retained actual hosted3401 original')
    outer_raw=read_file(Path(archived['archive']),expected=RECOVERY_OUTER_SHA)
    with ZipFile(BytesIO(outer_raw))as outer:
        check(outer.testzip()is None,'Recovered outer acquisition archive CRC differs')
        original=outer.read(archived['innerMember'])
    check(sha256(original)==ARCHIVE_ZIP_SHA,'Recovered original3401 ZIP hash differs')
    with ZipFile(BytesIO(original))as package:
        check(package.testzip()is None,'Recovered original3401 ZIP CRC differs')
        ads=package.read('ads.js')
    check(sha256(ads)==RECOVERY_ADS_SHA,'Recovered original3401 wrapper differs')
    _policy_bodies(ads);_policy_function(ads,RECOVERY_SLOT_FILTERS['withSticky'])
    return {'kind':'newly-recomputed-retained-original-policy','receiptSha256':RECOVERY_BASELINE_SHA,
            'legacyComparisonSha256':BASELINE_SHA,'legacyComparisonBytesAvailable':False,
            'archivedOriginalZipSha256':ARCHIVE_ZIP_SHA,'functionBodySha256':{p['name']:p['sha256']for p in RECOVERY_FUNCTIONS},
            'native3401ExecutionClaimed':False,'sourceHead':RECOVERY_SOURCE_HEAD}


def _recovered_baseline_inputs(baseline,inputs):
    check(same(baseline['source'],source_identity(inputs))and inputs['source']['sourceHead']==RECOVERY_SOURCE_HEAD and
          inputs['fixturesSha256']==RECOVERY_FIXTURES_SHA==baseline['fixture']['sha256']and
          Path(inputs['fixturesPath']).resolve()==Path(baseline['fixture']['path']).resolve(),
          'Recovered baseline is not bound to exact independently attested CI8 source/originals')
    found=set()
    for artifact in inputs['artifacts']:
        if artifact['key']not in ['off-refresh','off-sticky-global-off']:continue
        check(artifact['mode']['effectivePrebid']is False,'Recovered policy comparison requires original OFF wrappers')
        raw=read_file(Path(artifact['filesDir'])/'ads.js',expected=artifact['programHashes']['ads.js'])
        _policy_bodies(raw)
        sticky=bool(artifact['roles'].get('stickyLogicalId'))
        check(sticky==(artifact['key']=='off-sticky-global-off'),'Recovered original Sticky role/specialization differs')
        _policy_function(raw,RECOVERY_SLOT_FILTERS['withSticky'if sticky else'withoutSticky'])
        found.add(artifact['key'])
    check(found=={'off-refresh','off-sticky-global-off'},'Recovered baseline omitted a genuine current OFF original')


def _initial_policy_baseline(path,expected_runtime_sha256):
    raw=read_file(Path(path));digest=sha256(raw)
    check(digest in [BASELINE_SHA,RECOVERY_BASELINE_SHA],'Initial policy receipt is neither exact historical nor reviewed recovery proof')
    baseline=record(parsed(raw,'Reviewed initial policy'),'Initial policy')
    if digest==RECOVERY_BASELINE_SHA:
        check(baseline.get('source',{}).get('runtimeSha256')==expected_runtime_sha256,'Recovered policy runtime differs')
        return baseline,_recovered_baseline(baseline)
    check(baseline.get('source',{}).get('runtimeSha256')==expected_runtime_sha256 and baseline.get('dispatchIdentical')is True and
          set(baseline.get('dispatchCanonicalHashes',{}).values())=={DISPATCH_SHA},'Initial delivery classification/source differs')
    archived=baseline['actualArchived3401'];archive=read_file(Path(archived['archive']),expected=archived['archiveSha256'])
    with ZipFile(BytesIO(archive))as outer:
        check(outer.testzip()is None,'Historical acquisition archive CRC differs');original=outer.read(archived['innerMember'])
    check(sha256(original)==ARCHIVE_ZIP_SHA,'Actual archived3401 ZIP differs')
    with ZipFile(BytesIO(original))as package:check(package.testzip()is None and sha256(package.read('ads.js'))==archived['adsJsSha256'],'Historical original wrapper/CRC differs')
    return None,{'kind':'original-reviewed-receipt','receiptSha256':BASELINE_SHA,'archivedOriginalZipSha256':ARCHIVE_ZIP_SHA,'native3401ExecutionClaimed':False}



V2_KEYS=frozenset(['networkNamespace','userNamespace','interfaces','devicesSha256','routesSha256','ipv6RoutesSha256','routes','ipv6Routes','loopbackFlags','loopbackUp'])
V2_SOURCE={'url':'https://kernel.googlesource.com/pub/scm/linux/kernel/git/torvalds/linux.git/+/627b7865c062ff642c0000f3a4775f1a44b986a4/net/ipv6/ip6_fib.c',
           'function':'ipv6_route_native_seq_show','commit':'627b7865c062ff642c0000f3a4775f1a44b986a4'}
V2_LIMITS=['Current supported Linux proc grammar only; no IPv4 counter normalization or IPv6 field7 normalization.',
           'devicesSha256 is retained and shape-checked only: raw net/dev text is absent, so no independent rehash or counter-only claim.',
           'Pure comparison of supplied snapshots; no collection, host changes or native/runtime/release acceptance.']


def _route_projection_v2(snapshot):
    check(isinstance(snapshot,dict)and set(snapshot)==V2_KEYS,'Parent v2 snapshot differs from exact supported members')
    for key,prefix in [('networkNamespace','net'),('userNamespace','user')]:
        check(isinstance(snapshot[key],str)and re.fullmatch(prefix+r':\[[1-9][0-9]*\]',snapshot[key]),'Parent v2 kernel namespace differs')
    interface=lambda value:isinstance(value,str)and value not in ['.','..']and re.fullmatch(r'[A-Za-z0-9_.:-]{1,15}',value)
    names=snapshot['interfaces'];flags=snapshot['loopbackFlags']
    check(isinstance(names,list)and names and all(interface(value)for value in names)and names==sorted(set(names))and 'lo'in names and
          valid_hash(snapshot['devicesSha256'])and type(flags)is int and 0<=flags<=0xffffffff and flags&8 and
          type(snapshot['loopbackUp'])is bool and snapshot['loopbackUp']==bool(flags&1),'Parent v2 interface/loopback/device digest facts differ')
    tables={}
    for text,digest in [('routes','routesSha256'),('ipv6Routes','ipv6RoutesSha256')]:
        value=snapshot[text]
        check(isinstance(value,str)and value.isascii()and len(value)<=1024*1024 and not re.search(r'[^\x09\x0a\x20-\x7e]',value)and
              snapshot[digest]==sha256(value.encode('ascii')),'Parent v2 route bytes/shape/hash differ')
        tables[text]=value.splitlines(keepends=True)
        check(len(tables[text])<=8192 and all(row.strip()for row in tables[text]),'Parent v2 route table has unsupported blank/extra rows')
    hexn=lambda value,width:isinstance(value,str)and re.fullmatch(r'[0-9a-fA-F]{'+str(width)+'}',value)is not None
    if tables['routes']:
        check(tables['routes'][0].split()==['Iface','Destination','Gateway','Flags','RefCnt','Use','Metric','Mask','MTU','Window','IRTT'],
              'Parent v2 IPv4 header differs')
        for line in tables['routes'][1:]:
            row=line.split()
            check(len(row)==11 and interface(row[0])and row[0]in names and all(hexn(row[i],8)for i in [1,2,7])and
                  re.fullmatch(r'[0-9a-fA-F]{4,8}',row[3])and
                  all(re.fullmatch(r'(?:0|[1-9][0-9]{0,19})',row[i])and int(row[i])<=2**64-1 for i in [4,5,6,8,9,10]),
                  'Parent v2 IPv4 route columns/values differ')
    normalized=[];refs=[]
    for index,line in enumerate(tables['ipv6Routes']):
        tokens=list(re.finditer(r'\S+',line));row=[token[0]for token in tokens]
        check(len(row)==10 and all(hexn(row[i],32)for i in [0,2,4])and
              all(hexn(row[i],2)and int(row[i],16)<=128 for i in [1,3])and
              all(hexn(row[i],8)for i in [5,6,7,8])and row[7]=='00000000'and interface(row[9])and row[9]in names,
              'Parent v2 IPv6 route grammar or constant-zero field differs')
        normalized.append(line[:tokens[6].start()]+'<ipv6-fib6-ref>'+line[tokens[6].end():]);refs.append(row[6])
    return {'schemaVersion':2,'networkNamespace':snapshot['networkNamespace'],'userNamespace':snapshot['userNamespace'],
            'interfaces':list(names),'loopbackFlags':flags,'loopbackUp':snapshot['loopbackUp'],
            'routes':snapshot['routes'],'ipv6Routes':''.join(normalized)},refs


def _parent_v2(parent):
    before=record(parent.get('before'),'Parent v2 before');after=record(parent.get('after'),'Parent v2 after')
    first,old=_route_projection_v2(before);last,new=_route_projection_v2(after)
    check(same(first,last),'Parent v2 routing semantics/bytes/namespace/interface/flags changed')
    volatile=[]
    if before['devicesSha256']!=after['devicesSha256']:
        volatile.append({'kind':'existing-v1-devices-digest-volatility','field':'devicesSha256','before':before['devicesSha256'],'after':after['devicesSha256'],
                         'rawDeviceTextAvailable':False,'independentlyRecomputed':False})
    for index,(original,current)in enumerate(zip(old,new)):
        if original!=current:volatile.append({'kind':'ipv6-fib6-refcount','rowIndex':index,'columnIndex':6,'field':'fib6_ref','before':original,'after':current})
    digest=lambda value:sha256(json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=True,allow_nan=False).encode())
    expected={'schemaVersion':2,'kind':'linux-proc-parent-network-topology-v2','before':before,'after':after,
              'rawUnchanged':same(before,after),'topologyUnchanged':True,'normalizedTopology':{'before':first,'after':last},
              'normalizedTopologySha256':{'before':digest(first),'after':digest(last)},'rawRouteChecksumsIndependentlyVerified':True,
              'changedSnapshotFields':sorted(key for key in V2_KEYS if not same(before[key],after[key])),'namedVolatileChanges':volatile,
              'comparison':{'ipv4Policy':'all-fields-and-bytes-strict','ipv6Policy':'current-format-only-field6-fib6_ref;field7-constant-zero',
                            'devicesPolicy':'existing-v1-digest-only-exception;no-raw-dev-text','source':V2_SOURCE},'limits':V2_LIMITS}
    check(same(parent,expected),'Parent v2 projection/digests/raw equality/named exceptions were misreported or broadened')
    return {'rawUnchanged':expected['rawUnchanged'],'topologyUnchanged':True,'comparisonVersion':2,
            'namedVolatileChanges':volatile,'devicesDigestIndependentlyRecomputed':False}


def _parent_network(parent):
    """Only the raw full-counter digest may be volatile under schema1."""
    parent=record(parent,'Native visibility parent network proof')
    if parent.get('schemaVersion')==2:return _parent_v2(parent)
    before=record(parent.get('before'),'Parent before');after=record(parent.get('after'),'Parent after')
    required={'networkNamespace','userNamespace','interfaces','devicesSha256','routesSha256','ipv6RoutesSha256','routes','ipv6Routes','loopbackFlags','loopbackUp'}
    check(required<=set(before)and set(before)==set(after),'Native visibility parent sample fields differ')
    for sample in [before,after]:
        for name,prefix in [('networkNamespace','net:['),('userNamespace','user:[')]:
            check(isinstance(sample.get(name),str)and NAMESPACE.fullmatch(sample[name])and sample[name].startswith(prefix),'Parent kernel namespace missing')
        names=sample.get('interfaces');flags=sample.get('loopbackFlags')
        check(isinstance(names,list)and names and all(isinstance(v,str)and v for v in names)and names==sorted(set(names))and 'lo'in names and
              type(flags)is int and flags>=0 and flags&8 and type(sample.get('loopbackUp'))is bool and sample['loopbackUp']==bool(flags&1)and
              valid_hash(sample.get('devicesSha256')),'Parent network/interface/loopback counter facts invalid')
        for digest,text in [('routesSha256','routes'),('ipv6RoutesSha256','ipv6Routes')]:
            check(isinstance(sample.get(text),str)and sample.get(digest)==sha256(sample[text].encode()),'Retained parent route bytes/digest disagree')
    raw_equal=same(before,after);check(parent.get('unchanged')is raw_equal,'Parent raw equality was misreported')
    project=lambda sample:{k:v for k,v in sample.items()if k!='devicesSha256'}
    first,last=project(before),project(after)
    check(same(first,last),'Parent network topology, flags, routes or namespace changed')
    comparison=parent.get('comparison')
    if comparison is None:
        check(raw_equal,'Legacy parent proof requires exact raw before/after equality')
    else:
        digest=lambda value:sha256(json.dumps(value,sort_keys=True,separators=(',',':'),allow_nan=False).encode())
        check(same(comparison,{'schemaVersion':1,'kind':'all-network-facts-except-proc-net-dev-full-counter-digest',
              'excludedFields':['devicesSha256'],'beforeSha256':digest(first),'afterSha256':digest(last)})and
              parent.get('topologyUnchanged')is True and parent.get('devicesDigestChanged')is(before['devicesSha256']!=after['devicesSha256']),
              'Versioned parent topology projection is missing, broadened or inconsistent')
    return {'rawUnchanged':raw_equal,'topologyUnchanged':True,'excludedFields':[]if comparison is None else['devicesSha256']}


def _isolation(receipt):
    result=_parent_network(receipt.get('parentIsolation'));parent=receipt['parentIsolation']['before'];network=record(receipt.get('networkIsolation'),'Native child network')
    samples=[_network_sample(network.get('before'),False),_network_sample(network.get('loopbackEnabled'),True),_network_sample(network.get('after'),True)]
    for key,prefix in [('networkNamespace','net:['),('userNamespace','user:[')]:
        value=samples[0].get(key);check(isinstance(value,str)and NAMESPACE.fullmatch(value)and value.startswith(prefix)and
              value!=parent[key]and all(sample.get(key)==value for sample in samples),'Visibility browser did not retain a fresh isolated namespace')
    check(same({k:v for k,v in samples[1].items()if k!='devicesSha256'},
               {k:v for k,v in samples[2].items()if k!='devicesSha256'}),'Private loopback topology changed during browser execution')
    return result


KEYBOARD_KIND='native-owned-X11-XTest-CtrlT-CtrlW'
BLANK_URLS=frozenset(['about:blank','about:newtab','chrome://newtab/'])
FIREFOX_ACTIVITY='tests/runtime341/native_firefox_activity.mjs'
FIREFOX_ACTIVITY_SHA='306593eb06cade23532b15584f8d2041f2144e3715042e4d336486253bfb1289'
FIREFOX_SCRIPTS={'registrySha256':'c7ac45ebde23ef8fab64ea0b315d0024ac9199bbbb4f2bec2bc4b6144affacb8',
                 'resetSha256':'dbcb66ea6a728fc03d9bfa95c33d6bf6b9c5af3ca37b817a7f1a38b010e181d3'}
FIREFOX_SOURCES={
 'chrome/juggler/content/content/main.js':'274efc3b6f8b97f05b4c554fc69672f7f9969e0e607d53a5e091afd3d5b5ee44',
 'chrome/juggler/content/Helper.js':'4875ec793cf2bda6f084fe4c0722eb3ddf948c1de1b19a5f0b0c91ceda196948',
 'chrome/remote/content/marionette/evaluate.sys.mjs':'60c1fb04ee7513b80312e2a7100ccc86eb84980a10e78b0a17199d6efc0290e6',
 'chrome/remote/content/marionette/driver.sys.mjs':'8b60184b0ee76db755b5853e91816baacab2e0d4f26301045842678931b33426'}


def _firefox_activity_reset(value,original,namespace,bridge,helper_sha):
    value=record(value,'Native Firefox activity reset')
    check(helper_sha==FIREFOX_ACTIVITY_SHA and value.get('kind')=='owned-native-Firefox-Juggler-override-reset'and
          value.get('mode')=='restore-native-activity-before-actual-key-input'and value.get('syntheticVisibility')is False and
          value.get('SDKOrDOMPatched')is False,'Firefox reset is not the independently reviewed native-only operation')
    owner=record(value.get('owner'),'Exact Firefox reset owner');exact(owner,['pageGuid','contextGuid','url','targetId','mainFrameId'],'Firefox reset owner')
    check(all(owner.get(k)==original[k]for k in ['pageGuid','contextGuid','url'])and isinstance(owner.get('targetId'),str)and owner['targetId']and
          re.fullmatch(r'mainframe-[1-9][0-9]*',str(owner.get('mainFrameId'))),'Firefox reset did not own this exact original page/context/URL')
    identity=record(value.get('nativeIdentity'),'Native Firefox parent identity')
    exact(identity,['targetId','url','browsingContextId','browserId','userContextId','mainFrameId','chromeWindowBrowsingContextId','innerWindowId'],'Firefox native identity')
    integer=lambda v:type(v)is int and 0<v<=9007199254740991
    check(all(integer(identity.get(k))for k in ['browsingContextId','browserId','chromeWindowBrowsingContextId','innerWindowId'])and
          type(identity.get('userContextId'))is int and identity['userContextId']==0 and
          all(identity.get(k)==owner[k]for k in ['targetId','url','mainFrameId'])and
          identity['mainFrameId']=='mainframe-'+str(identity['browserId'])and same(identity,value.get('afterNativeIdentity')),
          'Firefox native target/mainframe/default-context/document identity changed')
    before=record(value.get('before'),'Before native override reset');after=record(value.get('after'),'After native override reset')
    for row in [before,after]:
        exact(row,['forceActiveState','overrideHasFocus','state','hidden','url','browsingContextId','browserId','innerWindowId','topBrowsingContextId','ownState','ownHidden','getters'],'Native reset facts')
        getters=record(row.get('getters'),'Native reset getters');exact(getters,['hidden','visibilityState'],'Native reset getter inventory')
        check(row.get('state')=='visible'and row.get('hidden')is False and row.get('ownState')is False and row.get('ownHidden')is False and
              row.get('url')==owner['url']and all(type(row.get(k))is int and row[k]==identity[k]for k in ['browsingContextId','browserId','innerWindowId'])and
              type(row.get('topBrowsingContextId'))is int and row['topBrowsingContextId']==identity['browsingContextId']and
              all(isinstance(v,str)and '[native code]'in v for v in getters.values()),
              'Firefox reset did not retain the naturally visible original document/native getters')
    check(before['forceActiveState']is True and before['overrideHasFocus']is True and after['forceActiveState']is False and after['overrideHasFocus']is False and
          same({k:v for k,v in before.items()if k not in ['forceActiveState','overrideHasFocus']},
               {k:v for k,v in after.items()if k not in ['forceActiveState','overrideHasFocus']}),
          'Firefox reset changed more than the two native boolean automation overrides')
    ownership=record(value.get('ownership'),'Owned Firefox native listener')
    check(ownership.get('browserPid')==bridge['browserPid']and type(ownership.get('browserPid'))is int and
          ownership.get('networkNamespace')==namespace and ownership.get('listener')=='127.0.0.1'and
          type(ownership.get('port'))is int and 1023<ownership['port']<65536 and type(ownership.get('clientPort'))is int and
          0<ownership['clientPort']<65536 and ownership['clientPort']!=ownership['port']and
          isinstance(ownership.get('listenerInode'),str)and re.fullmatch(r'[1-9][0-9]*',ownership['listenerInode'])and
          ownership.get('exactPIDOwnsListener')is True and ownership.get('oneOwnedClient')is True and
          isinstance(ownership.get('profilePath'),str)and re.fullmatch(r'/tmp/qa341-native-firefox-[A-Za-z0-9_-]+',ownership['profilePath']),
          'Firefox privileged native listener escaped its exact owned PID/private namespace/ephemeral profile')
    sources=record(value.get('sources'),'Exact installed Firefox automation sources')
    exact(sources,['files','omniSha256','executableSha256','helperSha256'],'Firefox installed source witness')
    check(same(sources.get('files'),FIREFOX_SOURCES)and sources.get('helperSha256')==helper_sha and
          valid_hash(sources.get('omniSha256'))and valid_hash(sources.get('executableSha256'))and same(value.get('boundedScripts'),FIREFOX_SCRIPTS),
          'Firefox native reset script/installed-source witness differs')
    return ownership


def _tab_pair(pair,original,engine,count):
    pair=record(pair,'Actual native initialized tab pair')
    check(pair.get('ok')is True and pair.get('control')=='native-owned-keyboard-tab-pair'and pair.get('engine')==engine and
          pair.get('original')==original and pair.get('contextGuid')==original['contextGuid']and
          isinstance(pair.get('lease'),str)and re.fullmatch(r'[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}',pair['lease'])and
          type(pair.get('initializedPageCount'))is int and pair['initializedPageCount']==count and
          pair.get('state')==('owned-blank-pair'if count==2 else'original-only')and pair.get('firefoxTabWindowIdClaimed')is False and type(pair.get('closeReady'))is bool,
          'Native keyboard tab lease/context/page identity or initialized count differs')
    blank=pair.get('blank')
    if count==2:
        check(isinstance(blank,dict)and set(blank)=={'pageGuid','url','contextGuid'}and isinstance(blank['pageGuid'],str)and blank['pageGuid'].startswith('page@')and
              blank['pageGuid']!=original['pageGuid']and blank['url']in BLANK_URLS and blank['contextGuid']==original['contextGuid'],
              'Native control acquired an unrelated or nonblank tab')
    else:check(blank is None and pair.get('retiredBlankNativeClosed')is True,'Native close left an unrelated page or lacked its native closed lifecycle')
    windows=pair.get('chromiumNativeWindows');check(isinstance(windows,list),'Native Chromium target/window observation missing')
    if engine=='chromium':
        guids={original['pageGuid']}|({blank['pageGuid']}if blank else set())
        check(pair.get('chromiumPrimaryFocusEmulationDisabled')is True and len(windows)==count and
              {row.get('pageGuid')for row in windows}==guids and
              all(type(row.get('windowId'))is int and row['windowId']>=0 and isinstance(row.get('targetId'),str)and row['targetId']for row in windows)and
              len({row['windowId']for row in windows})==1 and len({row['targetId']for row in windows})==count,
              'Native Chromium pages did not remain actual same-window targets with primary focus emulation disabled')
    else:check(not windows and pair.get('chromiumPrimaryFocusEmulationDisabled')is False,'Firefox falsely claimed Chromium window identity')
    return pair


def _keyboard_control(native,hidden,engine):
    original={'pageGuid':native['pageGuid'],'url':native['pageUrl'],'contextGuid':native.get('originalContextGuid')}
    check(isinstance(original['contextGuid'],str)and original['contextGuid']and native.get('usedMapUnmap')is False and
          native.get('tabSwitchClaimed')is(not hidden)and native.get('action')==('hide-via-new-native-tab'if hidden else'return-via-owned-native-blank-close'),
          'Native keyboard transition was mislabeled or used window unmap')
    pair=_tab_pair(native.get('pair'),original,engine,2 if hidden else 1)
    check(pair['closeReady']is False,'Native normal pair observation falsely claimed a closing command')
    version=native.get('xtestVersion');first=native.get('before');last=native.get('after')
    check(isinstance(version,dict)and type(version.get('major'))is int and version['major']>=2 and type(version.get('minor'))is int and version['minor']>=0 and
          isinstance(first,dict)and isinstance(last,dict)and first.get('state')==('visible'if hidden else'hidden')and first.get('hidden')is not hidden and
          last.get('state')==('hidden'if hidden else'visible')and last.get('hidden')is hidden and
          first.get('getter')==last.get('getter')and '[native code]'in str(first.get('getter'))and
          all(value.get('ownState')is False and value.get('ownHidden')is False for value in [first,last]),
          'Native keyboard action/extension did not retain its actual original visibility/getter facts')
    chord=record(native.get('nativeControl'),'Actual XTest accelerator')
    check(chord.get('control')==('actual-XTest-Ctrl+T'if hidden else'actual-XTest-Ctrl+W')and chord.get('keysReleased')is True and chord.get('usedMapUnmap')is False,
          'Native keyboard accelerator/cleanup differs')
    events=chord.get('events');check(isinstance(events,list)and len(events)==4,'Native accelerator must record all four balanced key events')
    modifier,letter=events[0].get('keycode'),events[1].get('keycode')
    check(type(modifier)is int and type(letter)is int and 0<modifier<256 and 0<letter<256 and modifier!=letter and
          same(events,[{'keycode':modifier,'pressed':True},{'keycode':letter,'pressed':True},{'keycode':letter,'pressed':False},{'keycode':modifier,'pressed':False}]),
          'Native accelerator keys were ambiguous, unbalanced or not released')
    focus=record(chord.get('focus'),'Actual retained native input focus');ancestry=focus.get('focusAncestry')
    check(type(focus.get('window'))is int and type(focus.get('focusWindow'))is int and focus.get('window')==native['window']and isinstance(ancestry,list)and ancestry and len(ancestry)==len(set(ancestry))and
          all(type(value)is int and value>0 for value in ancestry)and ancestry[0]==focus.get('focusWindow')and ancestry[-1]==native['window'],
          'Native accelerator focus did not belong to the retained owned window')
    if hidden:
        check(chord.get('preInputProof')is None,'New-tab input used an invented close guard')
        blank=native.get('blank');check(isinstance(blank,dict)and blank.get('visibilityState')=='visible'and blank.get('hidden')is False and
              blank.get('ownState')is False and blank.get('ownHidden')is False and
              blank.get('outerWidth')==native['windowGeometry']['width']and blank.get('outerHeight')==native['windowGeometry']['height'],
              'Actual new blank was not selected in the retained same-size native window')
    else:
        check(native.get('blankClosed')is True,'Native Ctrl+W did not close the exact created blank')
        proof=record(chord.get('preInputProof'),'Final native close guard')
        _tab_pair(proof.get('pair'),original,engine,2)
        check(proof.get('checkedAfterNativeFocus')is True and proof['pair'].get('closeReady')is True and proof['pair']['lease']==pair['lease']and
              proof.get('blank')=={'state':'visible','hidden':False}and proof.get('original',{}).get('state')=='hidden'and proof['original'].get('hidden')is True and
              proof['original'].get('ownState')is False and proof['original'].get('ownHidden')is False and proof['original'].get('getter')==first['getter'],
              'Final native close guard did not recheck only the selected blank after actual focus')


def _native_transition(control,action,engine,namespace,bridge,display,firefox_helper_sha=None):
    before=record(control.get('before'),'Before native visibility');after=record(control.get('after'),'After native visibility')
    hidden=action=='hide';expected='hidden'if hidden else'visible'
    check(control.get('action')==action and before.get('state')==('visible'if hidden else'hidden')and before.get('hidden')is not hidden and
          after.get('state')==expected and after.get('hidden')is hidden and
          isinstance(before.get('getter'),str)and '[native code]'in before['getter']and before['getter']==after.get('getter')and
          all(value.get('ownState')is False and value.get('ownHidden')is False for value in [before,after]),
          'Visibility was not a native getter transition without instance overrides')
    old=before.get('events');new=after.get('events');check(isinstance(old,list)and isinstance(new,list)and new[:len(old)]==old,'Native visibility history was rewritten')
    changes=[event for event in new[len(old):]if event.get('state')==expected and event.get('hidden')is hidden and event.get('trusted')is True and type(event.get('at'))is int]
    check(changes,'No trusted native visibility event accompanied the actual getter change')
    native=record(control.get('nativeControl'),'Actual native controller');guid=native.get('pageGuid');url=native.get('url',native.get('pageUrl'))
    check(isinstance(guid,str)and guid.startswith('page@')and url==PAGE,'Native controller did not identify the exact original owned page')
    if engine=='webkit':
        check(native.get('control')=='native-Emulation.setActiveAndFocused'and native.get('engine')=='webkit'and native.get('active')is not hidden and native.get('ok')is True,
              'WebKit native page-proxy control differs')
    else:
        keyboard=native.get('control')==KEYBOARD_KIND
        check((keyboard or native.get('control')=='native-owned-X11-window-unmap-map'and native.get('tabSwitchClaimed')is False and native.get('hidden')is hidden)and
              native.get('networkNamespace')==namespace and native.get('browserPid')==bridge['browserPid']and
              type(native.get('windowPid'))is int and native['windowPid']>1 and type(native.get('window'))is int and native['window']>0 and
              type(native.get('xvfbPid'))is int and native['xvfbPid']>1 and re.fullmatch(r':[0-9]+',str(native.get('display'))),
              'Native window controller lacks its exact private display/PID/window provenance')
        check(display and display.get('networkNamespace',display.get('nativeNamespace'))==namespace and display.get('unixOnly')is True and
              '-nolisten'in display.get('command',[])and 'tcp'in display['command'],'Native window display was not admitted private UNIX-only Xvfb')
        inventory=native.get('inventory');check(isinstance(inventory,list),'Native X11 admission inventory missing')
        selected=[entry for entry in inventory if entry.get('window')==native['window']and entry.get('pid')==native['windowPid']]
        check(len(selected)==1,'Native X11 controlled window is absent/ambiguous')
        # New schema proves normal-window geometry as well as retained PID.
        check('admissionReason'in native,'Native window lacks the reviewed repeated PID/normal-window/geometry admission')
        if 'admissionReason'in native:
            chosen=selected[0];visible=[entry for entry in inventory if entry.get('pidOwned')is True and entry.get('windowClass')==1 and entry.get('overrideRedirect')is False and entry.get('mapState')==2]
            check(chosen.get('pidOwned')is True and chosen.get('windowClass')==1 and chosen.get('overrideRedirect')is False and
                  chosen.get('mapState')==(2 if keyboard or hidden else 0)and len(visible)==(1 if keyboard or hidden else 0),
                  'Exact original normal owned native window became ambiguous')
            title=native.get('title');page_title=native.get('originalPageTitle')
            check(isinstance(page_title,str)and page_title and (title is None or isinstance(title,str))and
                  (title in [None,'']or page_title in title)and title==chosen.get('title')and
                  native['admissionReason']==('sole-owned-normal-window-with-empty-title'if title in [None,'']else'sole-owned-normal-window-with-original-title'),
                  'Native window title/provenance contradicts exact original page admission')
            geometry=native.get('originalPageGeometry');root=native.get('rootGeometry');g=chosen.get('geometry')
            check(isinstance(geometry,dict)and isinstance(root,dict)and isinstance(g,dict)and
                  all(type(geometry.get(k))is int and geometry[k]>0 for k in ['innerWidth','innerHeight','outerWidth','outerHeight'])and
                  g.get('width')==geometry['outerWidth']and g.get('height')==geometry['outerHeight']and
                  g['width']>=geometry['innerWidth']and g['height']>=geometry['innerHeight']and
                  type(root.get('width'))is int and type(root.get('height'))is int and
                  g.get('x',root['width'])<root['width']and g.get('y',root['height'])<root['height']and
                  g.get('x',0)+g['width']>0 and g.get('y',0)+g['height']>0,
                  'Native window geometry does not bind the one original viewport/private display')
        if keyboard:
            check(same(native.get('windowGeometry'),selected[0].get('geometry')),
                  'Native keyboard blank geometry is not the actual retained admitted window')
            _keyboard_control(native,hidden,engine)
            if engine=='firefox':
                original={'pageGuid':guid,'url':url,'contextGuid':native['originalContextGuid']}
                _firefox_activity_reset(native.get('firefoxNativeActivityReset'),original,namespace,bridge,firefox_helper_sha)
                check(before['getter']==native['firefoxNativeActivityReset']['after']['getters']['visibilityState'],
                      'Firefox native transition is not the getter observed after the visible native reset')
            else:check(native.get('firefoxNativeActivityReset')is None,'A non-Firefox control falsely claimed a privileged Firefox reset')
    return changes[-1]['at'],guid


def _counts(state):return Counter(slot['nativeId']for call in state['gamCalls']for slot in call['slots'])


def _visibility_case(row,artifact,engine,namespace,bridge,display,assets,gpt_pin,firefox_helper_sha=None):
    check(schema_one(row.get('schemaVersion')) and row.get('kind')=='runtime341-native-early-tab-case'and row.get('engine')==engine and
          row.get('program')in PROGRAMS and row.get('case')in CASES and row.get('runtime341Qualified')is False and row.get('fullAcceptance')is False and
          same(row.get('binding'),case_binding(artifact,row['program'])),'Native visibility case/original mode/config/SDK/source differs')
    check(not row.get('errors')and not row.get('error'),'Native visibility observation contains an execution error')
    controls=row.get('visibilityControls');check(isinstance(controls,list)and len(controls)==2,'A native hidden/visible pair is mandatory')
    hide,guid=_native_transition(controls[0],'hide',engine,namespace,bridge,display,firefox_helper_sha);show,return_guid=_native_transition(controls[1],'show',engine,namespace,bridge,display,firefox_helper_sha)
    check(guid==return_guid and show-hide>=35000,'Native original page did not remain hidden for35 seconds of controlled browser time')
    if engine!='webkit':
        first,last=controls[0]['nativeControl'],controls[1]['nativeControl']
        check(all(first.get(key)==last.get(key)for key in ['window','windowPid','browserPid','xvfbPid','display','networkNamespace','pageGuid','pageUrl']),
              'Native hide/restore changed the owned browser window or exact original page')
        if first.get('control')==KEYBOARD_KIND or last.get('control')==KEYBOARD_KIND:
            close=last.get('nativeControl',{}).get('preInputProof',{}).get('pair',{})
            check(first.get('control')==last.get('control')==KEYBOARD_KIND and first['pair']['lease']==last['pair']['lease']==close.get('lease')and
                  first['pair']['blank']==close.get('blank')and first.get('originalContextGuid')==last.get('originalContextGuid'),
                  'Native Ctrl+W did not close the same initialized owned blank that Ctrl+T created')
            if engine=='chromium':
                windows=[first['pair']['chromiumNativeWindows'],close['chromiumNativeWindows'],last['pair']['chromiumNativeWindows']]
                initial={value['pageGuid']:(value['windowId'],value['targetId'])for value in windows[0]}
                check(all(all(initial.get(value['pageGuid'])==(value['windowId'],value['targetId'])for value in group)for group in windows[1:]),
                      'Native Chromium original/blank targets changed their retained browser window identity')
            else:check(same(first.get('firefoxNativeActivityReset'),last.get('firefoxNativeActivityReset')),
                       'Firefox reset was replaced or repeated between the genuine native tab actions')
    resources=row.get('resources');check(isinstance(resources,list)and same(row.get('gptPin'),gpt_pin),'Native visibility resource/GPT pin missing')
    wrappers=[v for v in resources if v.get('kind')=='wrapper'];sdks=[v for v in resources if v.get('kind')=='sdk']
    check(len(wrappers)==1 and wrappers[0].get('sha256')==artifact['programHashes'][row['program']]and wrappers[0].get('byteSize')==artifact['files'][row['program']]['byteSize'],
          'Native visibility wrapper bytes differ from original member')
    for value in resources:
        if value.get('kind')=='gpt':check(value.get('url')in assets and value.get('sha256')==sha256(assets[value['url']])and value.get('byteSize')==len(assets[value['url']]),'Native visibility GPT resource differs')
    pending=record(row.get('pending'),'Pending consent visibility checkpoint');initial=record(row.get('initial'),'Initial visibility checkpoint');hidden=record(row.get('hidden'),'Hidden visibility checkpoint')
    state=record(row.get('state'),'Final native visible state')
    check(not pending.get('wire')and not pending['state'].get('calls')and not pending['state'].get('auctions')and not pending['state'].get('gamCalls')and
          not any(v.get('kind')=='sdk'for v in pending.get('resources',[])),'Pending CMP released SDK/auction/GAM')
    # The historical pending checkpoint does not store resources. Its native SDK
    # lease request counter is an independent retained pre-grant observation.
    sdk_pending=(pending['state'].get('runtime',{}).get('readiness')or{}).get('sdk')
    check(not sdk_pending or sdk_pending.get('requests',0)==0,'Pending CMP requested the native SDK')
    core=artifact['config']['core'];global_policy=core.get('globalRefresh',{});dom=artifact['coreInventoryNamespace']=='publisher-dom'or artifact['coreInventoryNamespace']=='shared-key-set'and artifact['mode']['projection']=='gam-only'
    policies={logical:{**global_policy,**core.get('adUnitRules',{}).get(binding['domId']if dom else logical,{}).get('refresh',{})}for logical,binding in artifact['logicalBindings'].items()}
    eligible={logical for logical,policy in policies.items()if policy.get('enabled')is True}
    check(eligible and all(policies[v].get('minSeconds')==30 for v in eligible)and same(row.get('savedRefreshPolicies'),policies)and row.get('refreshEligibleLogicalIds')==sorted(eligible),'Actual saved refresh eligibility differs')
    sticky=artifact['roles'].get('stickyLogicalId')
    if sticky:check(global_policy.get('enabled')is False and eligible=={sticky},'Sticky visibility case did not retain global OFF/only Sticky ON')
    owners={};native={}
    for slot in initial['state']['nativeSlots']:
        matches=[logical for logical,binding in artifact['logicalBindings'].items()if slot['path']==binding['gamPath']and binding['domId']in slot['ancestorIds']]
        check(len(matches)==1,'Native original slot has no unique saved DOM/GAM owner');owners[slot['nativeId']]=matches[0];native[matches[0]]=slot['nativeId']
    check(len(owners)==len(artifact['logicalBindings'])and set(owners.values())==set(artifact['logicalBindings'])and row.get('nativeRefreshOwners')==owners and
          row.get('refreshEligibleNativeIds')==sorted(native[v]for v in eligible),'Native refresh positions were relabeled')
    first=initial['state'];mid=hidden['state'];on=artifact['mode']['effectivePrebid'];expected=Counter({v:1 for v in owners})
    originals={value['nativeId']:value for value in first['nativeSlots']}
    for snapshot in [first,mid,state]:
        check({value['nativeId']for value in snapshot['nativeSlots']}==set(owners),'Visibility transition retired/replaced an original native position')
        for slot in snapshot['nativeSlots']:
            original=originals[slot['nativeId']]
            check(all(same(slot.get(key),original.get(key))for key in ['nativeId','object','path','ancestorIds'])and
                  sum(value.get('kind')=='in-page'and all(same(value.get(key),original.get(key))for key in ['nativeId','object','path','ancestorIds'])for value in snapshot['definitions'])==1,
                  'Native current getter/handoff is not anchored to its original actual defineSlot object')
        if on:
            observed=[value for value in snapshot['runtime']['publisher']['slots']if value.get('current')is True]
            initial_owners=[value for value in first['runtime']['publisher']['slots']if value.get('current')is True]
            check(same(observed,initial_owners)and len(observed)==len(owners)and
                  all(value.get('nativeId')==native.get(value.get('logicalId'))and value.get('domId')==artifact['logicalBindings'][value['logicalId']]['domId']and
                      type(value.get('generation'))is int and value['generation']>0 for value in observed),
                  'Native visibility changed the owned logical/DOM/native generation')
    check(_counts(first)==expected and _counts(mid)==expected and _counts(state)==Counter({n:2 if l in eligible else 1 for n,l in owners.items()}),
          'Hidden delivery duplicated INITIAL, advanced refresh, or suppressed the healthy visible return')
    for point in [initial,hidden]:_native_ledger(point['state'],point['wire'],artifact)
    ledger=_native_ledger(state,row.get('wire'),artifact)
    for native_id,logical in owners.items():
        count=2 if logical in eligible else 1;expected_counts=[[str(index)]for index in range(count)]
        handed=[slot for call in state['gamCalls']for slot in call['slots']if slot['nativeId']==native_id]
        serialized=[entry for request in row['wire']for entry in request['entries']if entry['wireId']==gam_wire_id(native_id)]
        check([slot['targeting'].get('refresh_count')for slot in handed]==expected_counts and
              [entry['targeting'].get('refresh_count')for entry in serialized]==expected_counts and
              all(value['targeting'].get('position')==[logical]for value in handed+serialized),
              'Actual native handoff and serialized wire reporting are not single/current per owned position')
        filled=[event for event in state['gptEvents']if event.get('type')=='slotRenderEnded'and event['slot'].get('nativeId')==native_id]
        check(len(filled)==count and all(event.get('empty')is False and event['slot'].get('object')==originals[native_id]['object']and event['slot'].get('path')==originals[native_id]['path']for event in filled),
              'Healthy visible return did not complete its actual filled native GPT delivery')
        if on:
            for slot in handed:
                adid=slot.get('targeting',{}).get('hb_adid');check(isinstance(adid,list)and len(adid)==1,'Native visibility positive has no one selected real native bid')
                selected=[bid for bid in state['seenNativeBids']if bid.get('adId')==adid[0]and bid.get('nativeId')==native_id and bid.get('status')=='rendered']
                check(len(selected)==1 and any(value.get('adId')==adid[0]and value.get('bid',{}).get('nativeId')==native_id and value.get('hasDocument')is True for value in state['renders']),
                      'Native visible positive did not render the selected same-position native bid')
    check(hidden['visibility'].get('state')=='hidden'and hidden['visibility'].get('hidden')is True and
          same(initial['wire'],hidden['wire'])and len(mid['gamCalls'])==len(first['gamCalls'])and
          all(_cycles(mid,logical,artifact)==_cycles(first,logical,artifact)==1 for logical in native)and
          all(_cycles(state,logical,artifact)==(2 if logical in eligible else 1)for logical in native),
          'Genuine hidden period changed a per-position request/cycle or wire ledger')
    for snapshot,count_fn in [(first,lambda n:['0']),(mid,lambda n:['0']),(state,lambda n:['1'if owners[n]in eligible else'0'])]:
        check(all(slot['nativeId']in owners and slot.get('targeting',{}).get('refresh_count')==count_fn(slot['nativeId'])for slot in snapshot['nativeSlots']),
              'Native refresh_count advanced hidden or a disabled peer refreshed')
    if row['case']=='early-load-hidden':
        check(initial['visibility'].get('state')=='hidden'and initial['visibility'].get('hidden')is True and
              row.get('initialPolicy',{}).get('comparisonSha256')==BASELINE_SHA and row['initialPolicy'].get('archivedOriginalZipSha256')==ARCHIVE_ZIP_SHA and
              row['initialPolicy'].get('canonicalInitialDispatchSha256')==DISPATCH_SHA and row['initialPolicy'].get('native3401ExecutionClaimed')is False and
              same(first['calls'],mid['calls'])and same(first['auctions'],mid['auctions']),
              'Initial hidden control differs from the reviewed3401 once-only policy')
    else:
        started=row.get('auctionStarted',initial)['state']
        check(len(mid['calls'])==len(started['calls'])and len(mid['auctions'])==len(started['auctions']),
              'A further automatic native auction began while genuinely hidden')
        if on:
            fresh=started['calls'][len(first['calls']):]
            check(row.get('heldNativeRequests')and len(started['auctions'])>len(first['auctions'])and fresh and
                  all({unit['nativeId']for unit in call['units']}=={native[v]for v in eligible}for call in fresh),
                  'The hidden race did not start at a real eligible native refresh auction')
    if on:
        lease=state['runtime']['readiness']['sdk'];check(len(sdks)==1 and sdks[0].get('sha256')==artifact['sdkSha256']and sdks[0].get('byteSize')==artifact['nativeBootstrap']['byteSize']and
              lease.get('status')=='ready'and lease.get('requests')==1 and state['instrumentation'].get('nativeRequestPointerUnchanged')is True and
              state.get('calls')and state.get('auctions')and row.get('bidderRequests')and
              first['runtime']['operations']['counters']['handed']==mid['runtime']['operations']['counters']['handed'],
              'Native SDK was changed/reloaded or hidden cancellation advanced handed accounting')
    else:check(not sdks and not state.get('calls')and not state.get('auctions')and not state.get('bidRequests')and not row.get('bidderRequests'),
               'OFF visibility added SDK requests, demand or auction waiting')
    return {'engine':engine,'artifactKey':artifact['key'],'program':row['program'],'case':row['case'],'binding':row['binding'],'ledger':ledger,'nativePageGuid':guid}


def _browser_bridge(value,engine,source_sha):
    bridge=record(value,'Actual owned native browser bridge');endpoint=urlsplit(str(bridge.get('endpoint')))
    check(bridge.get('kind')=='native-visibility-bridge'and bridge.get('engine')==engine and bridge.get('ready')is True and bridge.get('playwrightVersion')=='1.62.0'and
          bridge.get('sourceSha256')==source_sha and valid_hash(bridge.get('coreSha256'))and
          isinstance(bridge.get('browserVersion'),str)and bridge['browserVersion']and type(bridge.get('browserPid'))is int and bridge['browserPid']>1 and
          endpoint.scheme=='ws'and endpoint.hostname=='127.0.0.1'and endpoint.port and not endpoint.username and not endpoint.password and
          endpoint.path.startswith('/')and len(endpoint.path)>1 and not endpoint.query and not endpoint.fragment,
          'Native bridge/browser source or private endpoint differs')
    if engine!='webkit':check(bridge.get('headful')is True,'Native Chromium/Firefox bridge was not actually headed')
    return bridge


def qualify_runtime341_visibility(fixture_groups,expected_runtime_sha256,*,baseline_proof_path):
    recovered,baseline_proof=_initial_policy_baseline(baseline_proof_path,expected_runtime_sha256)
    check(isinstance(fixture_groups,list)and fixture_groups,'Native visibility raw fixture/receipt groups are mandatory')
    expected={(engine,key,program,name)for engine in ENGINES for key in KEYS for program in PROGRAMS for name in CASES};seen=set();coverage=[];refs=[]
    for group in fixture_groups:
        exact(group,['fixturesPath','harnessRoot','harnessHead','receipts'],'Native visibility input group');inputs=attest_fixtures(group['fixturesPath']);check(inputs['source']['runtimeSha256']==expected_runtime_sha256,'Native visibility original source differs')
        if recovered is not None:_recovered_baseline_inputs(recovered,inputs)
        artifacts={a['key']:a for a in inputs['artifacts']};root=Path(group['harnessRoot']).resolve();head=group['harnessHead']
        check(isinstance(head,str)and COMMIT.fullmatch(head)and git(root,'rev-parse','HEAD').decode().strip()==head,'Native visibility harness witness HEAD differs')
        files=harness_files(root);check('tests/runtime341/native_visibility_bridge.mjs'in files,'Native bridge is outside declared closure')
        for path,digest in files.items():check(sha256(git(root,'show',head+':'+path))==digest,'Native visibility helper is not its committed witness')
        assets,pin=load_gpt(root)
        check(isinstance(group['receipts'],list)and group['receipts'],'Native visibility group has no complete process')
        for ref in group['receipts']:
            exact(ref,['engine','path','sha256'],'Native visibility receipt reference');engine=ref['engine'];check(engine in ENGINES,'Unknown native engine')
            path=Path(ref['path']).resolve();receipt=record(parsed(read_file(path,expected=ref['sha256'],maximum=MAX_EVIDENCE_BYTES),'Native visibility receipt'),'Native visibility receipt')
            check(receipt.get('kind')=='runtime341-native-early-tab-evidence'and schema_one(receipt.get('schemaVersion')) and receipt.get('status')=='PASS'and receipt.get('engine')==engine and
                  type(receipt.get('processExitCode'))is int and receipt['processExitCode']==0 and receipt.get('runtime341Qualified')is False and receipt.get('fullAcceptance')is False and
                  same(receipt.get('source'),source_identity(inputs))and receipt.get('fixturesSha256')==inputs['fixturesSha256'],
                  'Native visibility process did not complete the exact original source')
            check(receipt.get('harnessSha256')==files==receipt.get('harnessAfterSha256')and same(receipt.get('committedHarness'),{'sourceRoot':str(root),'sourceHead':head,'files':files}),
                  'Native visibility execution/committed helper closure differs')
            for name,digest in files.items():check(sha256(read_file(path.parent/'harness-snapshot'/name))==digest,'Executed native bridge/helper bytes differ')
            isolation=_isolation(receipt);bridge=_browser_bridge(receipt.get('bridge'),engine,files['tests/runtime341/native_visibility_bridge.mjs'])
            if engine!='webkit':check(receipt.get('headful')is True,'Chromium/Firefox visibility requires actual private headful window control')
            rows=receipt.get('cases');check(isinstance(rows,list)and rows and len(rows)==receipt.get('total')==receipt.get('passedCases'),'Native visibility process omitted cases')
            fresh_pids=set();fresh_contexts=set();fresh_logs=set();fresh_profiles=set();leases=set()
            for row in rows:
                actual_bridge=bridge
                if engine=='firefox'and receipt.get('browserIsolation')=='fresh-ephemeral-persistent-default-context-per-case':
                    actual_bridge=_browser_bridge(row.get('nativeBrowser'),engine,files['tests/runtime341/native_visibility_bridge.mjs'])
                    context=actual_bridge.get('defaultContextGuid');log=row.get('nativeBrowserLogDirectory')
                    if not fresh_pids:check(same(actual_bridge,bridge),'Firefox process descriptor is not its first observed fresh case browser')
                    check(actual_bridge['browserVersion']==bridge['browserVersion']and actual_bridge['coreSha256']==bridge['coreSha256'],
                          'Firefox per-case native browser/toolchain version changed')
                    check(actual_bridge.get('persistentDefaultContext')is True and actual_bridge.get('profilePolicy')=='fresh-mkdtemp-owned-profile-removed-after-each-case'and
                          isinstance(context,str)and context and context not in fresh_contexts and actual_bridge['browserPid']not in fresh_pids and
                          isinstance(log,str)and Path(log).name.startswith('native-browser-')and log not in fresh_logs and
                          all(value.get('nativeControl',{}).get('originalContextGuid')==context for value in row.get('visibilityControls',[])),
                          'Firefox case did not use its own fresh ephemeral default context/browser/profile')
                    fresh_contexts.add(context);fresh_pids.add(actual_bridge['browserPid']);fresh_logs.add(log)
                elif row.get('nativeBrowser')is not None:
                    check(same(row['nativeBrowser'],bridge),'Native case browser differs from its process bridge')
                key=row.get('binding',{}).get('artifactKey');obligation=(engine,key,row.get('program'),row.get('case'))
                check(obligation in expected and obligation not in seen and key in artifacts,'Native visibility obligation is unknown/duplicated')
                proof=_visibility_case(row,artifacts[key],engine,receipt['networkIsolation']['before']['networkNamespace'],actual_bridge,receipt.get('display'),assets,pin,files.get(FIREFOX_ACTIVITY))
                control=row['visibilityControls'][0]['nativeControl']
                if control.get('control')==KEYBOARD_KIND:
                    lease=control['pair']['lease'];check(lease not in leases,'Native keyboard tab lease was reused across original cases');leases.add(lease)
                    if engine=='firefox':
                        owner=control['firefoxNativeActivityReset']['ownership'];profile=owner['profilePath'];closed=row.get('nativeBrowserRetirement')
                        check(profile not in fresh_profiles and isinstance(closed,dict)and closed.get('closed')is True and closed.get('ok')is True,
                              'Firefox native service/profile was reused or its close command did not finish')
                        retired=closed.get('retirement')
                        check(isinstance(retired,dict)and retired.get('kind')=='owned-native-Firefox-retirement'and
                              all(retired.get(k)==owner[k]for k in ['browserPid','port','networkNamespace','profilePath'])and
                              all(retired.get(k)is True for k in ['profileRemoved','browserProcessExited','listenerRetired']),
                              'Firefox privileged service/PID/profile did not physically retire after its one original case')
                        fresh_profiles.add(profile)
                seen.add(obligation);coverage.append(proof)
            refs.append({**ref,'isolation':isolation,'harnessRoot':str(root),'harnessHead':head,'fixturesSha256':inputs['fixturesSha256']})
    check(seen==expected,'Native visibility requires all16 original cases in each of Chromium/Firefox/WebKit')
    return {'schemaVersion':1,'kind':'runtime341-native-visibility-qualification','status':'PASS','scope':'partial-native-window-visibility',
            'runtime341Qualified':False,'fullAcceptance':False,'runtimeSha256':expected_runtime_sha256,'receipts':refs,'initialPolicyBaseline':baseline_proof,
            'coverage':{'total':len(coverage),'rows':coverage},
            'timingModel':{'kind':'controlled-browser-clock','wallTimeIntervalClaimed':False,'savedPoliciesModified':False},
            'limits':['Reviewed native XTest tab accelerators, owned-window control or WebKit native-page visibility transitions; exact controller kind is retained. Initial once-only delivery preserves the reviewed actual archived3401 policy.',
                      'Hidden dwell is controlled browser-clock elapsed time; trusted native tab events/getters are genuine, without a35-second wall-time claim.',
                      'Firefox native boolean automation overrides are cleared in one exact owned document before native input; no DOM getter/event substitution. Collected executable/omni digests are retained; the four shipped automation source hashes and bounded scripts are independently pinned.']}
