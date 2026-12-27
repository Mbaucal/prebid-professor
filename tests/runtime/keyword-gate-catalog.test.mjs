import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeCatalog,runtimeDescriptor,previewInput,prepareSiteRuntimeSelection,readPinnedSiteRuntime} from '../../worker/test-workspace/runtime-catalog.mjs';
import {assertSnapshotCompilerCompatibility} from '../../worker/compiler-input-compatibility.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

const at='20261210_100000';
const current=()=>runtimeCatalog.find(row=>row.id==='ad-runtime-3.33.0');
function saved({rule,prebid=false}={}){
  const snapshot=bidCacheSite(),config=JSON.parse(snapshot.config.config_json);
  config.enablePrebid=prebid;
  if(rule!==undefined)config.runtimeControls.keywordGate=rule;
  snapshot.config.config_json=JSON.stringify(config);
  return snapshot;
}
async function selection(snapshot,runtime){
  return {siteId:snapshot.site.id,snapshot,catalog:runtimeCatalog,expectedRevision:await digest(snapshot),
    selection:{runtime:pinRuntime(runtime,{allowPreview:true}),allowPreview:true,enablePrebid:false,prebidBuildId:null}};
}

test('keyword rule is an explicit new profile with all inherited capabilities and no default switch',()=>{
  const runtime=current();assert(runtime);assert.equal(runtime.channel,'preview');
  for(const capability of ['keyword-prebid-gate','dynamic-price-floors','bid-viewability','bid-cache','bidder-schain','neutral-publisher-output'])assert(runtime.capabilities.includes(capability),capability);
  assert.notEqual(runtimeDescriptor,runtime);assert.equal(runtimeDescriptor,runtimeCatalog[0]);
});

test('an enlarged catalog plans and reopens exact old/new GAM-only pins without storage or upgrade',async()=>{
  for(const version of ['3.30.0','3.30.1','3.30.2','3.30.3','3.30.4','3.31.0','3.32.0','3.33.0','3.34.0','3.34.1','3.35.0','3.35.1','3.35.2','3.35.3','3.35.4']){
    const runtime=runtimeCatalog.find(row=>row.version===version),snapshot=saved(),before=structuredClone(snapshot),calls=[];
    const bucket={get(){calls.push('get');throw Error('Unexpected storage read');}};
    const plan=await prepareSiteRuntimeSelection(await selection(snapshot,runtime),bucket);
    assert.equal(plan.selection.runtime.runtimeVersion,version);assert.equal(plan.selection.prebid,null);
    assert.equal(plan.persisted,false);assert.deepEqual(snapshot,before);
    const reopened=structuredClone(snapshot);reopened.config.config_json=plan.configJson;
    const result=await readPinnedSiteRuntime({siteId:reopened.site.id,snapshot:reopened,catalog:runtimeCatalog},bucket);
    assert.equal(result.descriptor.id,runtime.id);assert.equal(result.prebid,null);assert.deepEqual(calls,[]);
  }
});

test('enabled rule cannot be silently discarded by any previous selected compiler',async()=>{
  for(const version of ['3.30.0','3.30.1','3.30.2','3.30.3','3.30.4','3.31.0','3.32.0']){
    const runtime=runtimeCatalog.find(row=>row.version===version);
    const snapshot=saved({prebid:true,rule:{enabled:true,key:'ad_mode',values:['promo'],pauseRefresh:true}}),before=structuredClone(snapshot),calls=[];
    assert.throws(()=>previewInput(snapshot,runtime,at),/3\.33\.0/);
    assert.throws(()=>assertSnapshotCompilerCompatibility(snapshot,runtime),/3\.33\.0/);
    await assert.rejects(prepareSiteRuntimeSelection(await selection(snapshot,runtime),{get(){calls.push('get');throw Error('Unexpected');}}),error=>error.code==='unsupported_configuration'&&/3\.33\.0/.test(error.message));
    assert.deepEqual(snapshot,before);assert.deepEqual(calls,[]);
  }
});

test('dormant values do not alter old compiler input or the original saved configuration',()=>{
  for(const version of ['3.30.0','3.30.1','3.30.2','3.30.3','3.30.4','3.31.0','3.32.0']){
    const runtime=runtimeCatalog.find(row=>row.version===version),absent=saved();
    const dormant=saved({rule:{enabled:false,key:'ad_mode',values:['promo'],pauseRefresh:false}}),before=structuredClone(dormant);
    assert.deepEqual(previewInput(dormant,runtime,at),previewInput(absent,runtime,at));assert.deepEqual(dormant,before);
  }
});

test('filtering new profiles for the frozen legacy selector preserves stale-pin and unrelated-catalog errors',async()=>{
  const old=runtimeCatalog.find(row=>row.version==='3.30.0'),snapshot=saved();
  const stale=await selection(snapshot,old);stale.selection.runtime={...stale.selection.runtime,runtimeSha256:'0'.repeat(64)};
  await assert.rejects(prepareSiteRuntimeSelection(stale),error=>error.code==='runtime_changed');
  const malformed=await selection(snapshot,old);malformed.catalog=[...runtimeCatalog,{...current(),id:'unrelated-profile',version:'1.0.0'}];
  await assert.rejects(prepareSiteRuntimeSelection(malformed),error=>error.code==='invalid_catalog');
});
