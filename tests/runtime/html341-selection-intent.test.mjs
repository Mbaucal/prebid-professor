import test from 'node:test';
import assert from 'node:assert/strict';
import {prepareSiteRuntimeSelection,readPinnedSiteRuntime,RuntimeSelectionError} from '../../worker/runtime-341/site-runtime-selection.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {sha256} from '../../worker/runtime/prebid-artifact-check-v2.mjs';

const modules=['consentManagementTcf','currency','ixBidAdapter','tcfControl'].sort();
const clone=value=>structuredClone(value);
const configOf=f=>JSON.parse(f.snapshot.config.config_json);
const withoutSelection=value=>{const {builtinRuntimeSelection,...rest}=value;return rest;};
const rejects=(operation,code)=>assert.rejects(operation,error=>error instanceof RuntimeSelectionError&&error.code===code);
async function fixture(){
  const f={reads:[],bodyReads:0,adapterCalls:0,requirementsCalls:0};
  f.runtime={id:'ad-runtime-3.41.0',version:'3.41.0',codeSha256:'a'.repeat(64),configSchemaVersion:1,channel:'preview',capabilities:['config-preview']};
  f.bytes=new TextEncoder().encode(`/* prebid.js v11.11.0\nModules: ${modules.join(', ')} */\nthrow Error('STATIC INSPECTION ONLY; NEVER EXECUTE');`);
  f.snapshot={site:{id:'test-site',name:'Synthetic site',domain:'example.invalid',gam_path:'/123/test/'},
    config:{config_json:JSON.stringify({enablePrebid:false,keywordGate:{enabled:true},bidViewability:{enabled:true},dynamicFloors:{enabled:true},
      runtimeControls:{sticky:{bottomAdUnitId:'Sticky'},adPositions:{TakeOver:{demand:'site',bidderParams:{keep:'requested'}}}},
      outstream:{units:{Video:{enabled:true,type:'outstream'}}},articleTags:{enabled:true},unrelated:{exact:[false,null,'saved']}})},
    units:[{code:'Billboard',type:'ATF',media_type:'banner',enabled:1,size_map_key:'display'}],
    maps:[{name:'display',map_json:'[{"viewport":[0,0],"sizes":[[300,250]]}]'}],rules:[{rule_key:'Billboard',rule_json:'{"refresh":{"enabled":false}}'}],
    bidders:[{bidder:'ix',params_json:'{"siteId":"synthetic"}',account_json:'{"adapter":"ix"}',enabled:1}],
    overrides:[{bidder:'ix',scope_type:'ad_unit',scope_key:'Billboard',params_json:'{"siteId":"override"}',enabled:1}],
    prebidBuilds:[{id:'pb-one',publisher_id:'test-site',version:'11.11.0',file_key:'publishers/test-site/prebid-builds/pb-one/prebid.js',modules_json:JSON.stringify(modules),status:'current'}]};
  f.metadata={sha256:await sha256(f.bytes),version:'11.11.0'};
  f.bucket={async get(key){f.reads.push(key);if(f.missing)return null;if(f.storageFailure)throw Error('PRIVATE_STORAGE');return {size:f.objectSize??f.bytes.byteLength,customMetadata:f.metadata,async arrayBuffer(){f.bodyReads++;return f.bytes.buffer.slice(f.bytes.byteOffset,f.bytes.byteOffset+f.bytes.byteLength);}};}};
  f.inputAdapter=(snapshot,runtime)=>{f.adapterCalls++;if(f.invalidConfig)throw Error('PRIVATE_CONFIGURATION');return {core:{generatorProfileId:runtime.id,enablePrebid:JSON.parse(snapshot.config.config_json).enablePrebid}};};
  f.requirementsAdapter=input=>{f.requirementsCalls++;return {required:input.core.enablePrebid,modules:input.core.enablePrebid?modules:[],issues:f.moduleIssue?[{code:'missing'}]:[]};};
  f.request={siteId:'test-site',snapshot:f.snapshot,catalog:[f.runtime],expectedRevision:await digest(f.snapshot),selection:{runtime:clone(pinRuntime(f.runtime,{allowPreview:true})),allowPreview:true,enablePrebid:false,prebidBuildId:null},inputAdapter:f.inputAdapter,requirementsAdapter:f.requirementsAdapter};
  f.prepare=()=>prepareSiteRuntimeSelection(f.request,f.bucket);
  f.resolve=()=>readPinnedSiteRuntime({...f.request},f.bucket);
  f.adopt=async plan=>{f.snapshot.config.config_json=plan.configJson;f.request.expectedRevision=await digest(f.snapshot);};
  f.on=()=>{f.request.selection.enablePrebid=true;f.request.selection.prebidBuildId='pb-one';};
  f.rebase=async()=>{f.request.expectedRevision=await digest(f.snapshot);};
  return f;
}

test('OFF intent preserves every dormant requested field and all inventory without compiler or R2 access',async()=>{
  const f=await fixture(),before=clone(f.snapshot),plan=await f.prepare(),next=JSON.parse(plan.configJson);
  assert.equal(plan.selection.schemaVersion,2);assert.equal(plan.selection.runtime.configSchemaVersion,1);
  assert.equal(plan.selection.prebid,null);assert.equal(plan.selection.requestedPrebidBuildId,null);
  assert.equal(plan.readiness.status,'off');assert.equal(plan.readiness.artifactReady,false);
  assert.deepEqual(withoutSelection(next),JSON.parse(before.config.config_json));
  assert.deepEqual(f.snapshot,before);assert.deepEqual(f.reads,[]);assert.equal(f.adapterCalls,0);
  assert.equal(Object.hasOwn(next,'userSync'),false);
});
test('pending ON saves intent with no build and refuses generation without adopting a current row',async()=>{
  const f=await fixture();f.request.selection.enablePrebid=true;
  const plan=await f.prepare();assert.equal(plan.selection.requestedPrebidBuildId,null);assert.equal(plan.selection.prebid,null);
  assert.equal(plan.readiness.status,'setup-required');assert.equal(plan.readiness.issues[0].code,'prebid_selection_required');
  await f.adopt(plan);await rejects(f.resolve,'prebid_selection_required');assert.deepEqual(f.reads,[]);
  assert.equal(configOf(f).enablePrebid,true);assert.equal(Object.hasOwn(configOf(f),'userSync'),false);
});
test('ON exact build can be checked at save and is rechecked at each generation without writing saved intent',async()=>{
  const f=await fixture();f.on();const plan=await f.prepare();
  assert.equal(plan.readiness.status,'checked');assert.equal(plan.readiness.artifactReady,false);
  assert.deepEqual(plan.selection.prebid,{id:'pb-one',version:'11.11.0',sha256:f.metadata.sha256,byteSize:f.bytes.byteLength,modules});
  await f.adopt(plan);const before=clone(f.snapshot),first=await f.resolve(),second=await f.resolve();
  assert.equal(first.prebid.report.status,'checked');assert.deepEqual(new Uint8Array(second.prebid.bytes),f.bytes);
  assert.equal(f.bodyReads,3);assert.deepEqual(f.snapshot,before);assert.equal(first.snapshot.prebidBuilds,undefined);
});
for(const userSync of [undefined,false,{enabled:false,ids:[]}])test(`ON OFF ON retains saved config and userSync ${JSON.stringify(userSync)}`,async()=>{
  const f=await fixture();if(userSync!==undefined){const c=configOf(f);c.userSync=userSync;f.snapshot.config.config_json=JSON.stringify(c);await f.rebase();}
  const original=configOf(f),inventory=clone({...f.snapshot,config:undefined});
  f.on();await f.adopt(await f.prepare());f.request.selection.enablePrebid=false;f.request.selection.prebidBuildId=null;
  const reads=f.reads.length,off=await f.prepare();assert.equal(f.reads.length,reads);
  assert.equal(off.selection.requestedPrebidBuildId,'pb-one');assert.equal(off.selection.prebid,null);await f.adopt(off);
  f.on();await f.adopt(await f.prepare());
  const reopened=JSON.parse(JSON.stringify(f.snapshot));f.snapshot=reopened;f.request.snapshot=reopened;
  const after=configOf(f);assert.deepEqual({...withoutSelection(after),enablePrebid:false},original);
  assert.deepEqual({...f.snapshot,config:undefined},inventory);assert.equal(Object.hasOwn(after,'userSync'),Object.hasOwn(original,'userSync'));
  assert.equal((await f.resolve()).prebid.report.status,'checked');
});
for(const reason of ['missing','modules','configuration','storage'])test(`incomplete ${reason} setup stays requested ON and cannot generate`,async()=>{
  const f=await fixture();f.on();f.missing=reason==='missing';f.moduleIssue=reason==='modules';f.invalidConfig=reason==='configuration';f.storageFailure=reason==='storage';
  const plan=await f.prepare();assert.equal(plan.selection.prebid,null);assert.equal(plan.selection.requestedPrebidBuildId,'pb-one');
  assert.equal(plan.readiness.status,'setup-required');assert.equal(plan.readiness.artifactReady,false);
  assert.equal(JSON.parse(plan.configJson).enablePrebid,true);assert.equal(JSON.stringify(plan).includes('PRIVATE_'),false);
  await f.adopt(plan);await assert.rejects(f.resolve,error=>error instanceof RuntimeSelectionError&&!error.message.includes('PRIVATE_'));
});
test('a pending exact build can later pass proof without mutating intent or substituting another build',async()=>{
  const f=await fixture();f.on();f.missing=true;await f.adopt(await f.prepare());const before=clone(f.snapshot);
  f.missing=false;const resolved=await f.resolve();assert.equal(resolved.prebid.report.build.id,'pb-one');assert.deepEqual(f.snapshot,before);
  assert.equal(configOf(f).builtinRuntimeSelection.prebid,null);
  f.snapshot.prebidBuilds[0].id='pb-two';await rejects(f.resolve,'prebid_selection_required');
});
test('unrelated saved option changes never adopt a replacement current SDK',async()=>{
  const f=await fixture();f.on();await f.adopt(await f.prepare());const c=configOf(f);c.unrelated.next=true;f.snapshot.config.config_json=JSON.stringify(c);
  f.snapshot.prebidBuilds[0].id='pb-two';await rejects(f.resolve,'prebid_selection_required');assert.equal(f.bodyReads,1);
  assert.equal(configOf(f).builtinRuntimeSelection.requestedPrebidBuildId,'pb-one');
});
test('reenabling a retained unavailable build saves pending ON without adopting its current replacement',async()=>{
  const f=await fixture();f.on();await f.adopt(await f.prepare());
  f.request.selection.enablePrebid=false;f.request.selection.prebidBuildId=null;await f.adopt(await f.prepare());
  f.snapshot.prebidBuilds[0].id='pb-two';f.snapshot.prebidBuilds[0].file_key='publishers/test-site/prebid-builds/pb-two/prebid.js';await f.rebase();
  const reads=f.reads.length;f.on();const pending=await f.prepare();
  assert.equal(pending.selection.requestedPrebidBuildId,'pb-one');assert.equal(pending.selection.prebid,null);
  assert.equal(pending.readiness.status,'setup-required');assert.equal(pending.readiness.issues[0].code,'prebid_selection_required');
  assert.equal(JSON.parse(pending.configJson).enablePrebid,true);assert.equal(f.reads.length,reads);
  await f.adopt(pending);await rejects(f.resolve,'prebid_selection_required');
  f.request.selection.prebidBuildId='unrelated';await rejects(f.prepare,'prebid_selection_required');
});
for(const enabled of [false,true])test(`historical schema1 SDK choice survives a 341 upgrade ${enabled?'ON':'OFF'} when a different build is current`,async()=>{
  const f=await fixture(),c=configOf(f);
  c.enablePrebid=enabled;
  c.builtinRuntimeSelection={schemaVersion:1,runtime:pinRuntime({...f.runtime,id:'ad-runtime-3.33.0',version:'3.33.0',codeSha256:'b'.repeat(64)},{allowPreview:true}),
    prebid:{id:'pb-one',version:'11.11.0',sha256:f.metadata.sha256,byteSize:f.bytes.byteLength,modules}};
  f.snapshot.config.config_json=JSON.stringify(c);
  f.snapshot.prebidBuilds[0].id='pb-two';f.snapshot.prebidBuilds[0].file_key='publishers/test-site/prebid-builds/pb-two/prebid.js';
  await f.rebase();f.request.selection.enablePrebid=enabled;f.request.selection.prebidBuildId=enabled?'pb-one':null;
  const before=clone(f.snapshot),plan=await f.prepare();
  assert.equal(plan.selection.requestedPrebidBuildId,'pb-one');assert.equal(plan.selection.prebid,null);
  assert.equal(plan.readiness.status,enabled?'setup-required':'off');assert.deepEqual(f.reads,[]);
  assert.deepEqual(withoutSelection(JSON.parse(plan.configJson)),withoutSelection(c));assert.deepEqual(f.snapshot,before);
  await f.adopt(plan);if(enabled)await rejects(f.resolve,'prebid_selection_required');else assert.equal((await f.resolve()).prebid,null);
  assert.deepEqual(f.reads,[]);
  f.request.selection.enablePrebid=true;f.request.selection.prebidBuildId='pb-two';
  const explicit=await f.prepare();assert.equal(explicit.selection.requestedPrebidBuildId,'pb-two');assert.equal(explicit.selection.prebid.id,'pb-two');
  assert.deepEqual(f.reads,['publishers/test-site/prebid-builds/pb-two/prebid.js']);
});
test('a historical selection without an SDK pin stays pending and does not adopt its ambient current row',async()=>{
  const f=await fixture(),c=configOf(f);c.enablePrebid=true;
  c.builtinRuntimeSelection={schemaVersion:1,runtime:pinRuntime({...f.runtime,id:'ad-runtime-3.33.0',version:'3.33.0'},{allowPreview:true}),prebid:null};
  f.snapshot.config.config_json=JSON.stringify(c);await f.rebase();f.request.selection.enablePrebid=true;
  const plan=await f.prepare();assert.equal(plan.selection.requestedPrebidBuildId,null);assert.equal(plan.selection.prebid,null);
  assert.equal(plan.readiness.status,'setup-required');assert.deepEqual(f.reads,[]);assert.equal(Object.hasOwn(JSON.parse(plan.configJson),'userSync'),false);
});
test('changed exact SDK bytes cannot inherit a previously checked pin',async()=>{
  const f=await fixture();f.on();await f.adopt(await f.prepare());
  f.bytes=new TextEncoder().encode(new TextDecoder().decode(f.bytes)+'\n// changed');f.metadata.sha256=await sha256(f.bytes);
  await rejects(f.resolve,'prebid_pin_changed');
});
test('an owned upload above the serving limit remains pending intent and never reads its body or acquires a checked pin',async()=>{
  const f=await fixture();f.on();f.objectSize=8*1024*1024+1;
  const before=clone(f.snapshot),plan=await f.prepare();
  assert.equal(plan.selection.requestedPrebidBuildId,'pb-one');assert.equal(plan.selection.prebid,null);
  assert.equal(plan.readiness.status,'setup-required');assert.equal(plan.readiness.issues[0].code,'prebid_size_unsupported');
  assert.match(plan.readiness.issues[0].message,/8 MB/);assert.equal(f.bodyReads,0);assert.deepEqual(f.snapshot,before);
  await f.adopt(plan);await rejects(f.resolve,'prebid_size_unsupported');assert.equal(f.bodyReads,0);
  f.request.selection.enablePrebid=false;f.request.selection.prebidBuildId=null;
  const reads=f.reads.length,off=await f.prepare();assert.equal(off.selection.requestedPrebidBuildId,'pb-one');assert.equal(off.selection.prebid,null);assert.equal(f.reads.length,reads);
});
for(const property of ['publisher_id','file_key','status'])test(`foreign or inactive ${property} is rejected before storage`,async()=>{
  const f=await fixture();f.on();f.snapshot.prebidBuilds[0][property]=property==='file_key'?'publishers/other/prebid-builds/pb-one/prebid.js':property==='status'?'archived':'other';await f.rebase();
  await rejects(f.prepare,'prebid_verification_failed');assert.deepEqual(f.reads,[]);
});
test('ambiguous builds allow unbound ON intent but generation never selects one',async()=>{
  const f=await fixture();f.request.selection.enablePrebid=true;f.snapshot.prebidBuilds.push({...f.snapshot.prebidBuilds[0],id:'pb-two'});await f.rebase();
  await f.adopt(await f.prepare());await rejects(f.resolve,'prebid_selection_required');assert.deepEqual(f.reads,[]);
});
test('stale snapshot and altered public runtime pins fail before any storage access',async()=>{
  const f=await fixture();f.on();f.snapshot.site.name='changed';await rejects(f.prepare,'configuration_changed');
  await f.rebase();f.request.selection.runtime.runtimeSha256='b'.repeat(64);await rejects(f.prepare,'runtime_changed');assert.deepEqual(f.reads,[]);
});
test('341 selection schema does not accept historical or cross-version runtime selection',async()=>{
  const f=await fixture();f.request.selection.runtime.runtimeVersion='3.40.1';await rejects(f.prepare,'runtime_unavailable');
  f.request.selection.runtime.runtimeVersion='3.41.0';await f.adopt(await f.prepare());const c=configOf(f);c.builtinRuntimeSelection.schemaVersion=1;f.snapshot.config.config_json=JSON.stringify(c);
  await rejects(f.resolve,'invalid_selection');
});
test('selection inputs are cloned before awaiting and accessors never execute',async()=>{
  const f=await fixture(),pending=f.prepare();f.snapshot.site.name='late mutation';f.request.selection.enablePrebid=true;
  const plan=await pending;assert.equal(JSON.parse(plan.configJson).enablePrebid,false);
  const g=await fixture();Object.defineProperty(g.request.selection,'source',{enumerable:true,get(){assert.fail('getter executed');}});
  await rejects(g.prepare,'invalid_input');
});
test('OFF strict generation validates effective compiler settings without reading an available SDK',async()=>{
  const f=await fixture();await f.adopt(await f.prepare());const result=await f.resolve();
  assert.equal(result.prebid,null);assert.deepEqual(f.reads,[]);assert.equal(f.adapterCalls,1);
  assert.deepEqual(configOf(f).runtimeControls.adPositions.TakeOver,{demand:'site',bidderParams:{keep:'requested'}});
});
