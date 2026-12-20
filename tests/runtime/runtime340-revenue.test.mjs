import assert from 'node:assert/strict';
import test from 'node:test';
import {descriptor} from '../../.generated/runtime-340-manifest.mjs';
import {descriptor as previous} from '../../.generated/runtime-339-manifest.mjs';
import {previewInput} from '../../worker/test-workspace/runtime-catalog.mjs';
import {publisherSnapshot, genericSnapshot, STAMP} from '../support/runtime339-fixtures.mjs';
import {batchWindows,normalizeRevenue,resolveRevenue} from '../../shared/revenue-optimization/settings.mjs';

const fixture=(scopes)=>{
  const snapshot=genericSnapshot(),config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.revenueOptimization={schemaVersion:1,scopes};
  snapshot.config.config_json=JSON.stringify(config);
  return snapshot;
};
test('site, group, unit and device override per field. Zero, false and campaign protection survive',()=>{
  const settings=normalizeRevenue({schemaVersion:1,scopes:{
    __DEFAULT__:{refreshBatchWindowMs:250,all:{distancePx:500,adaptive:true},mobile:{distancePx:420},advertiserIds:[88]},
    __BTF__:{all:{distancePx:350},mobile:{distancePx:275},lineItemIds:[55]},
    Unit:{refreshBatchWindowMs:0,mobile:{distancePx:0,adaptive:false},advertiserIds:[77,88]},
  }},[{code:'Unit'}]);
  const result=resolveRevenue(settings,'Unit','BTF');
  assert.deepEqual(result.desktop,{distancePx:350,adaptive:true});
  assert.deepEqual(result.mobile,{distancePx:0,adaptive:false});
  assert.deepEqual(result.advertiserIds,[88,77]);
  assert.deepEqual(result.lineItemIds,[55]);
  assert.equal(result.refreshBatchWindowMs,0);
  assert.equal(result.sources.mobile.distancePx,'Unit / mobile');
  delete settings.scopes.Unit.mobile.distancePx;
  assert.equal(resolveRevenue(settings,'Unit','BTF').mobile.distancePx,275);
  assert.equal(resolveRevenue(settings,'Unit','ATF').mobile.distancePx,420);
});
test('unsupported combinations stop before packaging. Explicit opt-out restores parent generation',()=>{
  const input=fixture({Rail_A:{mobile:{mode:'lazy',distancePx:0}}}), saved=structuredClone(input);
  const next=previewInput(input,descriptor,STAMP);
  assert.deepEqual(input,saved);
  assert(Object.values(next.revenueOptimization.units).some(u=>u.mobile.distancePx===0));
  assert.throws(()=>previewInput(input,previous,STAMP),/revenue settings require/);
  assert.doesNotThrow(()=>previewInput(genericSnapshot(),previous,STAMP));
  assert.throws(()=>previewInput(fixture({Unknown:{refreshBatchWindowMs:500}}),descriptor,STAMP),/missing position/);
  const config=JSON.parse(input.config.config_json);
  config.enablePrebid=true;
  input.config.config_json=JSON.stringify(config);
  assert.throws(()=>previewInput(input,descriptor,STAMP),/does not support Prebid/);
});
test('all grouping choices are explicit and invalid settings fail closed',()=>{
  assert.deepEqual(batchWindows,[0,100,250,500,1000,2000]);
  for(const ms of batchWindows){
    const snapshot=fixture({__DEFAULT__:{refreshBatchWindowMs:ms}});
    for(const value of Object.values(previewInput(snapshot,descriptor,STAMP).revenueOptimization.units))
      assert.equal(value.refreshBatchWindowMs,ms);
  }
  for(const s of [{refreshBatchWindowMs:20},{advertiserIds:[0]},{lineItemIds:['100']},{all:{unexpected:true}},{mobile:{distancePx:0.4}}])
    assert.throws(()=>previewInput(fixture({__DEFAULT__:s}),descriptor,STAMP));
});
test('inactive optimizations keep the reference package request configuration',()=>{
  for(const snap of [publisherSnapshot('biz'),publisherSnapshot('alo'),genericSnapshot()]){
    const a=previewInput(snap,previous,STAMP,{enabled:false}),b=previewInput(snap,descriptor,STAMP,{enabled:false});
    for(const key of ['lazyRules','publisherBindings','options'])assert.deepEqual(b[key],a[key]);
    assert.deepEqual(b.core.adUnitRules,a.core.adUnitRules);
    assert.deepEqual(b.core.sizeMapsRaw,a.core.sizeMapsRaw);
    for(const u of Object.values(b.revenueOptimization.units)){
      assert.deepEqual([u.desktop,u.mobile,u.refreshBatchWindowMs],[{},{},2000]);
    }
  }
});
