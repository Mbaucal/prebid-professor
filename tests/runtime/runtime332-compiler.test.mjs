import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'acorn';
import {previewInput} from '../../worker/runtime-332/snapshot.mjs';
import {compileRuntime332} from '../../worker/runtime-332/compiler.mjs';
import {prebidRequirements} from '../../worker/runtime-332/prebid-requirements.mjs';
import {previewInput as parentInput} from '../../worker/runtime-331/snapshot.mjs';
import {compileRuntime331} from '../../worker/runtime-331/compiler.mjs';
import {descriptor as parent} from '../../.generated/runtime-331-manifest.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

const descriptor={...parent,id:'ad-runtime-3.32.0',version:'3.32.0',capabilities:[...parent.capabilities,'dynamic-price-floors']};
const stamp='20261209_100000';
function site(enabled,feedback=false){
  const snapshot=bidCacheSite({cache:{enabled:true,maxBidAgeSeconds:120},takeOver:true,outstream:true});
  const config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.floors={enabled:true,currency:'EUR',hardFloor:0.04,bidderFloors:{pubmatic:0.05},rules:{'banner|300x250|desktop':0.06}};
  config.runtimeControls.dynamicFloors={enabled,endpoint:'https://floor-model.example.invalid/model.json'};
  config.runtimeControls.bidViewability={enabled:feedback,firePixels:false};
  config.runtimeControls.schain={enabled:true,version:'1.0',complete:1,nodes:[{asi:'example.invalid',sid:'ad-runtime-3.31.0',hp:1}]};
  snapshot.bidders[0].params_json='{"publisherId":"1","adSlot":"3.31.0"}';
  snapshot.config.config_json=JSON.stringify(config);return snapshot;
}
test('new snapshot preserves the saved publisher configuration, IDs and manual fallback',()=>{
  const snapshot=site(true),before=structuredClone(snapshot),input=previewInput(snapshot,descriptor,stamp);
  assert.deepEqual(snapshot,before);assert.equal(input.core.generatorProfileId,descriptor.id);
  assert.deepEqual(input.dynamicFloors,{enabled:true,endpoint:'https://floor-model.example.invalid/model.json'});
  assert.equal(input.options.floors.rules['banner|300x250|desktop'],0.06);
  assert.equal(input.options.schain.nodes[0].sid,'ad-runtime-3.31.0');
  assert.throws(()=>compileRuntime332(structuredClone(input)),/validated snapshot/);
});
test('OFF is inherited331 output apart from owned metadata/cache versions, including feedback ON',()=>{
  for(const feedback of [false,true]){
    const snapshot=site(false,feedback),config=JSON.parse(snapshot.config.config_json);delete config.runtimeControls.dynamicFloors;
    const previousSite={...snapshot,config:{config_json:JSON.stringify(config)}};
    const previous=compileRuntime331(parentInput(previousSite,parent,stamp)).adsJs;
    const compiled=compileRuntime332(previewInput(snapshot,descriptor,stamp)).adsJs;
    const normalized=compiled.replace('"20261209_100000","20261209_100000","bc-site","ad-runtime-3.32.0"','"20261209_100000","20261209_100000","bc-site","ad-runtime-3.31.0"')
      .replace('var AD_BID_CACHE={"version":"3.32.0"','var AD_BID_CACHE={"version":"3.31.0"')
      .replace("runtimeVersion:\"3.32.0\",snapshot:_adViewability.snapshot","runtimeVersion:'3.31.0',snapshot:_adViewability.snapshot");
    assert.equal(normalized,previous);assert(!compiled.includes('__AD_FLOORS'));assert(!compiled.includes('createDynamicFloorsController'));
    assert(compiled.includes('"adSlot":"3.31.0"'));assert(compiled.includes('"sid":"ad-runtime-3.31.0"'));
  }
});
test('ON patches one initial native configuration and one owned request, preserving special-unit scope',()=>{
  const input=previewInput(site(true,true),descriptor,stamp),source=compileRuntime332(input).adsJs;
  parse(source,{ecmaVersion:2015});
  assert.equal((source.match(/function createDynamicFloorsController\(/g)||[]).length,1);
  assert.equal((source.match(/_adDynamicFloors.configuration\(pbjs,/g)||[]).length,1);
  assert.equal((source.match(/options.dynamicFloors.prepare\(next.adUnits,next.auctionId\)/g)||[]).length,1);
  assert(source.includes('"allowedCodes":["Billboard","P1"]'));
  assert(source.indexOf('options.dynamicFloors.prepare(next.adUnits,next.auctionId)')<source.indexOf('options.cacheRequest(next.adUnits,next.auctionId)'));
  assert(source.includes("protocol:'ad-dynamic-floors-1',runtimeVersion:'3.32.0'"));
  assert(source.includes('runtimeVersion:"3.32.0",snapshot:_adViewability.snapshot'));
  assert(!/tessera/i.test(source));
});
test('unsupported modes are refused and pinned native module requirements are explicit',()=>{
  for(const mutate of [config=>{config.enablePrebid=false;},config=>{config.runtimeControls.floors.enabled=false;},config=>{config.runtimeControls.floors.currency='GBP';}]){
    const snapshot=site(true),config=JSON.parse(snapshot.config.config_json);mutate(config);snapshot.config.config_json=JSON.stringify(config);
    assert.throws(()=>previewInput(snapshot,descriptor,stamp),/require|manual|Enable/i);
  }
  assert.throws(()=>previewInput(site(true),parent,stamp),/3.32/);
  const input=previewInput(site(true),descriptor,stamp);
  for(const version of ['11.11.0','11.34.0']){
    const requirements=prebidRequirements(input,{},version);assert.deepEqual(requirements.issues,[]);
    for(const module of ['priceFloors','currency','openxBidAdapter','pubmaticBidAdapter','schain'])assert(requirements.modules.includes(module),module);
  }
  assert(prebidRequirements(input,{},'11.33.0').issues.some(issue=>issue.code==='dynamic_floors_native_version'));
});
test('case-colliding positions cannot activate a model that would cross-apply across separate refreshes',()=>{
  const snapshot=site(true);snapshot.units.push({...snapshot.units[1],code:'p1',sort_order:5});
  const before=structuredClone(snapshot);
  assert.throws(()=>previewInput(snapshot,descriptor,stamp),/case-insensitive unique ad unit codes/);
  assert.deepEqual(snapshot,before);
  const config=JSON.parse(snapshot.config.config_json);config.runtimeControls.dynamicFloors.enabled=false;snapshot.config.config_json=JSON.stringify(config);
  assert.doesNotThrow(()=>previewInput(snapshot,descriptor,stamp));
});
