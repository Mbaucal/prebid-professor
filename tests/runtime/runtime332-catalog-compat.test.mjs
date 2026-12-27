import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeCatalog,runtimeDescriptor,previewInput,prepareSiteRuntimeSelection,readPinnedSiteRuntime} from '../../worker/test-workspace/runtime-catalog.mjs';
import {assertSnapshotCompilerCompatibility} from '../../worker/compiler-input-compatibility.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

const at='20261209_100000',model='https://publisher.example.invalid/floors/v1.json';
const current=runtimeCatalog.find(row=>row.id==='ad-runtime-3.32.0');
function saved({dynamic,prebid=false}={}){
  const snapshot=bidCacheSite(),config=JSON.parse(snapshot.config.config_json);
  config.enablePrebid=prebid;
  config.runtimeControls.floors={enabled:true,currency:'EUR',hardFloor:0.04,bidderFloors:{},rules:{}};
  if(dynamic!==undefined)config.runtimeControls.dynamicFloors=dynamic;
  snapshot.config.config_json=JSON.stringify(config);return snapshot;
}
async function request(snapshot,runtime){
  return {siteId:snapshot.site.id,snapshot,catalog:runtimeCatalog,expectedRevision:await digest(snapshot),
    selection:{runtime:pinRuntime(runtime,{allowPreview:true}),allowPreview:true,enablePrebid:false,prebidBuildId:null}};
}

test('new profile is explicit and retains inherited neutral/viewability capabilities without changing the default',()=>{
  assert(current);assert.equal(current.version,'3.32.0');assert.equal(current.channel,'preview');
  for(const capability of ['config-preview','neutral-publisher-output','bid-viewability','dynamic-price-floors','bid-cache','bidder-schain'])assert(current.capabilities.includes(capability),capability);
  assert.notEqual(runtimeDescriptor.id,current.id);assert.equal(runtimeDescriptor,runtimeCatalog[0]);
});

test('full enlarged catalog still plans and resolves exact legacy 3.30 and versioned 3.31 without storage or upgrade',async()=>{
  for(const version of ['3.30.0','3.31.0']){
    const runtime=runtimeCatalog.find(row=>row.version===version),snapshot=saved(),before=structuredClone(snapshot),calls=[];
    const bucket={get(){calls.push('get');throw Error('No GAM-only storage read');}};
    const plan=await prepareSiteRuntimeSelection(await request(snapshot,runtime),bucket);
    assert.equal(plan.selection.runtime.runtimeVersion,version);assert.equal(plan.selection.prebid,null);
    assert.deepEqual(snapshot,before);assert.equal(plan.persisted,false);
    const selected=structuredClone(snapshot);selected.config.config_json=plan.configJson;
    const result=await readPinnedSiteRuntime({siteId:selected.site.id,snapshot:selected,catalog:runtimeCatalog},bucket);
    assert.equal(result.descriptor.id,runtime.id);assert.equal(result.prebid,null);assert.deepEqual(calls,[]);
  }
});

test('dynamic ON cannot be silently discarded by older compilers or selectors and never reads storage on refusal',async()=>{
  for(const version of ['3.30.0','3.31.0']){
    const runtime=runtimeCatalog.find(row=>row.version===version),snapshot=saved({dynamic:{enabled:true,endpoint:model},prebid:true}),before=structuredClone(snapshot),calls=[];
    assert.throws(()=>previewInput(snapshot,runtime,at),/3\.32\.0/);
    assert.throws(()=>assertSnapshotCompilerCompatibility(snapshot,runtime),/3\.32\.0/);
    const input=await request(snapshot,runtime);
    await assert.rejects(prepareSiteRuntimeSelection(input,{get(){calls.push('get');throw Error('Unexpected');}}),error=>error.code==='unsupported_configuration'&&/3\.32\.0/.test(error.message));
    assert.deepEqual(calls,[]);assert.deepEqual(snapshot,before);
  }
});

test('dormant or absent dynamic choices leave the old compiler input unchanged and never edit the saved snapshot',()=>{
  for(const version of ['3.30.0','3.31.0']){
    const runtime=runtimeCatalog.find(row=>row.version===version),absent=saved(),dormant=saved({dynamic:{enabled:false,endpoint:model}}),before=structuredClone(dormant);
    assert.deepEqual(previewInput(dormant,runtime,at),previewInput(absent,runtime,at));
    assert.deepEqual(dormant,before);
  }
});

test('legacy pin-conflict priority stays ahead of feature validation and filtering cannot hide unrelated catalog errors',async()=>{
  const runtime=runtimeCatalog.find(row=>row.version==='3.30.0'),snapshot=saved({dynamic:{enabled:true,endpoint:model}}),input=await request(snapshot,runtime);
  input.selection.runtime={...input.selection.runtime,runtimeSha256:'0'.repeat(64)};
  await assert.rejects(prepareSiteRuntimeSelection(input),error=>error.code==='runtime_changed');
  const malformed=await request(saved(),runtime);
  malformed.catalog=[...runtimeCatalog,{...current,id:'unrelated-profile',version:'1.0.0'}];
  await assert.rejects(prepareSiteRuntimeSelection(malformed),error=>error.code==='invalid_catalog');
});
