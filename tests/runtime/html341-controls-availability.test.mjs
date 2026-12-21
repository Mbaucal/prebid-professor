// Readiness unit checks: injected catalog/compiler adapters, genuine approved
// SDK bytes and real immutable inspectors. Not generated-runtime/native QA.
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {approvedViewabilityBuilds} from '../../shared/bid-viewability/approved-builds.mjs';
import {approvedManagedViewabilityBuilds} from '../../shared/bid-viewability/managed-approved-builds.mjs';
import {createHtml341ControlAvailability,isHtml341Intent} from '../../worker/site-runtime/html341-controls-availability.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const approved=approvedViewabilityBuilds[0],nativeBytes=new Uint8Array(await readFile(approved.artifact));
const managed=approvedManagedViewabilityBuilds[0],managedBytes=new Uint8Array(await readFile(managed.artifact));
const descriptor={id:'ad-runtime-3.41.0',version:'3.41.0',channel:'preview',configSchemaVersion:1,codeSha256:'f'.repeat(64),
  capabilities:['config-preview','bid-viewability','dynamic-price-floors','keyword-prebid-gate']};
const fields=['bidViewability','dynamicFloors','keywordGate'];
function fixture({enabled=true,buildId='owned-a',source=approved,bytes=nativeBytes}={}) {
  const config={enablePrebid:enabled,unchanged:{value:false},runtimeControls:{
    floors:{enabled:true,currency:'EUR',hardFloor:.04,bidderFloors:{},rules:{}},
    bidViewability:{enabled:true,firePixels:false},
    dynamicFloors:{enabled:true,endpoint:'https://publisher.fixture.invalid/floors.json'},
    keywordGate:{enabled:true,key:'category',values:['News'],pauseRefresh:false},
  },builtinRuntimeSelection:{schemaVersion:2,runtime:pinRuntime(descriptor,{allowPreview:true}),prebid:null,requestedPrebidBuildId:buildId}};
  const row={id:'owned-a',publisher_id:'fixture-site',version:source.version,file_key:'publishers/fixture-site/prebid-builds/owned-a/prebid.js',modules_json:JSON.stringify(source.modules),status:'current',uploaded_at:'2026-12-21'};
  let stored=structuredClone(config),content=bytes.slice(),metadata={sha256:source.sha256,version:source.version},bodyReads=0,gets=0,snapshots=0;
  let afterGet=()=>{},extraBuild=null,inventory=[{code:'P1',enabled:1,type:'ATF'}];
  const snapshot=()=>({site:{id:'fixture-site',domain:'fixture.invalid',gam_path:'/123/fixture/'},config:{config_json:JSON.stringify(stored)},
    units:structuredClone(inventory),bidders:[{bidder:'pubmatic',enabled:1}],overrides:[],maps:[],rules:[],prebidBuilds:[structuredClone(row),...(extraBuild?[structuredClone(extraBuild)]:[])]});
  const env={DB:{withSession(value){assert.equal(value,'first-primary');return this;}},BUILDS:{async get(key){
    gets++;assert.equal(key,row.file_key);afterGet();const copy=content.slice();
    return {size:copy.length,customMetadata:{...metadata},async arrayBuffer(){bodyReads++;return copy.buffer;}};
  }}};
  const available=createHtml341ControlAvailability({catalog:[descriptor],readSnapshot:async()=>{snapshots++;return snapshot();},
    previewInput:s=>({config:JSON.parse(s.config.config_json)}),prebidRequirements:input=>({required:true,
      modules:['consentManagementTcf','tcfControl','pubmaticBidAdapter','currency','priceFloors',...(input.config.runtimeControls.bidViewability.enabled?['adViewability']:[])].sort(),issues:[]})});
  return {config,row,env,available,snapshot,counts:()=>({gets,bodyReads,snapshots}),setStored:value=>{stored=structuredClone(value);},stored:()=>structuredClone(stored),
    setBytes:value=>{content=value.slice();},setMetadata:value=>{metadata=value;},afterGet:action=>{afterGet=action;},
    addCurrentBuild:()=>{extraBuild={...row,id:'other',file_key:'publishers/fixture-site/prebid-builds/other/prebid.js'};},
    changeInventory:()=>{inventory.push({code:'P2',enabled:1,type:'BTF'});}};
}

for(const field of fields)test(field+' OFF keeps valid requested settings inactive with zero storage access',async()=>{
  const f=fixture({enabled:false}),before=structuredClone(f.config);
  const result=await f.available(field,{},'fixture-site',f.config);
  assert.deepEqual(result,{eligible:false,editable:true,requestedEnabled:true,effectiveEnabled:false,status:'inactive',validationIssue:null,reason:'Saved for Prebid. Inactive while Prebid is off.'});
  assert.deepEqual(f.config,before);assert.deepEqual(f.counts(),{gets:0,bodyReads:0,snapshots:0});
  assert(!Object.hasOwn(f.config,'userSync'));
});

for(const field of fields)test(field+' pending ON stays editable without selecting an ambient current SDK',async()=>{
  const f=fixture({buildId:null}),before=structuredClone(f.config);
  const result=await f.available(field,f.env,'fixture-site',f.config);
  assert.equal(result.eligible,false);assert.equal(result.editable,true);assert.equal(result.status,'setup-required');
  assert.deepEqual(f.config,before);assert.deepEqual(f.counts(),{gets:0,bodyReads:0,snapshots:0});
});

for(const field of fields)test(field+' retained A never adopts current B or reads its bytes',async()=>{
  const f=fixture(),before=structuredClone(f.config);f.row.id='current-b';f.row.file_key='publishers/fixture-site/prebid-builds/current-b/prebid.js';
  const result=await f.available(field,f.env,'fixture-site',f.config);
  assert.equal(result.status,'setup-required');assert.match(result.reason,/requested.*current build/);assert.equal(f.counts().gets,0);
  assert.deepEqual(f.config,before);
});

for(const field of fields)test(field+' readiness uses exact owned approved bytes and all current requirements',async()=>{
  const f=fixture(),before=structuredClone(f.config),fetch=globalThis.fetch;let outbound=0;
  globalThis.fetch=async()=>{outbound++;throw Error('No network');};
  try {
    assert.deepEqual(await f.available(field,f.env,'fixture-site',f.config),{eligible:true,editable:true,requestedEnabled:true,effectiveEnabled:true,status:'checked',validationIssue:null,reason:null});
    assert.deepEqual(f.config,before);assert.equal(outbound,0);assert.deepEqual(f.counts(),{gets:1,bodyReads:1,snapshots:2});
  } finally {globalThis.fetch=fetch;}
});

test('readiness never substitutes a stale saved pin or forgives byte/header tampering',async()=>{
  for(const mutate of [
    f=>{f.config.builtinRuntimeSelection.prebid={id:'owned-a',version:approved.version,sha256:'0'.repeat(64),byteSize:nativeBytes.length,modules:approved.modules};f.setStored(f.config);},
    f=>{const bytes=nativeBytes.slice();bytes[bytes.length-1]^=1;f.setBytes(bytes);},
    f=>{f.row.modules_json=JSON.stringify(approved.modules.filter(name=>name!=='adViewability'));},
    f=>{f.setMetadata({});},
  ]) {
    const f=fixture();mutate(f);const before=structuredClone(f.config),result=await f.available('bidViewability',f.env,'fixture-site',f.config);
    assert.equal(result.eligible,false);assert.equal(result.effectiveEnabled,false);assert.equal(result.status,'setup-required');assert.deepEqual(f.config,before);
  }
});

test('oversized chosen SDK stays pending and its body is never read',async()=>{
  const f=fixture();f.env.BUILDS.get=async()=>({size:8*1024*1024+1,customMetadata:{sha256:approved.sha256},async arrayBuffer(){throw Error('Must not read');}});
  const result=await f.available('keywordGate',f.env,'fixture-site',f.config);
  assert.equal(result.eligible,false);assert.match(result.reason,/8 MB package limit/);assert.equal(f.config.builtinRuntimeSelection.requestedPrebidBuildId,'owned-a');
});

test('foreign paths, publisher ownership and ambiguous current rows never read an unrelated SDK',async()=>{
  for(const mutate of [f=>{f.row.file_key='publishers/other/prebid-builds/owned-a/prebid.js';},f=>{f.row.publisher_id='other';},f=>{f.row.status='archived';},f=>f.addCurrentBuild()]) {
    const f=fixture();mutate(f);const result=await f.available('keywordGate',f.env,'fixture-site',f.config);
    assert.equal(result.eligible,false);assert.equal(f.counts().gets,0);
  }
});

test('SDK and inventory/config races cannot return a checked status',async()=>{
  for(const mutate of [f=>{f.row.status='archived';},f=>{const config=f.stored();config.changedDuringProof=true;f.setStored(config);},f=>f.changeInventory()]) {
    const f=fixture();f.afterGet(()=>mutate(f));const result=await f.available('keywordGate',f.env,'fixture-site',f.config);
    assert.equal(result.eligible,false);assert.match(result.reason,/changed/);assert.equal(result.status,'setup-required');
  }
});

test('managed v2 feedback is not relabeled as standard HTML v1',async()=>{
  const f=fixture({source:managed,bytes:managedBytes}),before=structuredClone(f.config);
  const result=await f.available('bidViewability',f.env,'fixture-site',f.config);
  assert.equal(result.eligible,false);assert.match(result.reason,/reviewed Prebid display feedback build/);assert.deepEqual(f.config,before);
});

test('manual floor prerequisites warn without removing editable dynamic intent',async()=>{
  const f=fixture();f.config.runtimeControls.floors.enabled=false;f.setStored(f.config);
  const result=await f.available('dynamicFloors',f.env,'fixture-site',f.config);
  assert.equal(result.editable,true);assert.equal(result.eligible,false);assert.match(result.reason,/Enable and save manual floors/);assert.equal(f.counts().gets,0);
  assert.equal(f.config.runtimeControls.dynamicFloors.enabled,true);
});

test('malformed saved settings/accessors are diagnosed without executing getters or changing intent',async()=>{
  const f=fixture({enabled:false});f.config.runtimeControls.bidViewability={enabled:false,firePixels:true};
  assert.equal((await f.available('bidViewability',{},'fixture-site',f.config)).status,'invalid');
  let calls=0;const hostile={};Object.defineProperty(hostile,'runtimeControls',{enumerable:true,get(){calls++;return {};}});
  assert.equal((await f.available('keywordGate',{},'fixture-site',hostile)).status,'invalid');assert.equal(calls,0);
});

test('classification does not treat capabilities or neighboring versions as the dual HTML intent',()=>{
  const f=fixture();assert(isHtml341Intent(f.config));
  for(const version of ['3.40.1','3.41.1','3.38.2']) {
    const config=structuredClone(f.config);config.builtinRuntimeSelection.runtime.runtimeVersion=version;assert(!isHtml341Intent(config));
  }
  const old=structuredClone(f.config);old.builtinRuntimeSelection.schemaVersion=1;assert(!isHtml341Intent(old));
  assert.equal(sha(nativeBytes),approved.sha256);
});
