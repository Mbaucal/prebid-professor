// Independent of the SDK and of application state. The companion delivery test
// executes complete saved package bytes with full control over its GPT surface.
import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {GPT_CONFIG_SOURCE,migrateGpt534} from '../../worker/runtime-3414-preview4/gpt-targeting.mjs';
import {patchRuntime3414Preview4} from '../../worker/runtime-3414-preview4/compiler.mjs';

function receiver(){
  const data=new Map();
  return {data,getConfig(key){
    assert.equal(key,'targeting');return {targeting:Object.fromEntries(data)};
  },setConfig(config){
    assert.deepEqual(Object.keys(config),['targeting']);
    assert(config.targeting,'No global targeting clear');
    for(const [k,v] of Object.entries(config.targeting))if(v===null)data.delete(k);else data.set(k,v);
  }};
}
test('Preview4 reads safely and clears one key without crossing page and slot scopes',()=>{
  const slot=receiver(),page=receiver(),service={};
  page.pubads=()=>service;
  const api=runInNewContext(GPT_CONFIG_SOURCE+';adGpt534',{googletag:page});
  for(const scope of ['slot','both']){
    const target=api(slot,scope),root=api(service,scope==='both'?'both':'page');
    target.put('hb_adid','x');root.put('hb_adid','y');target.put('position','P1');
    root.put('articleTags',['Sport','Fudbal']);
    root.read('articleTags').pop();
    assert.deepEqual([...root.read('articleTags')],['Sport','Fudbal']);
    assert.deepEqual([...target.read('hb_adid')],['x']);
    target.remove('hb_adid');
    assert.deepEqual([...target.read('hb_adid')],[]);
    assert.equal(root.read('hb_adid')[0],'y');
    assert.equal(target.read('position')[0],'P1');
    assert(!root.keys().includes('position'));
    assert.deepEqual([...root.read('constructor')],[]);
    target.put('__proto__','literal');assert.equal(slot.data.get('__proto__'),'literal');
  }
});
function example(extra=''){
  return '(function(){"use strict";if(!initializeAdRuntimeMetadata(window,[0,0,0,"ad-runtime-3.41.4-preview.3"]))return;'+
    'function createPublisherIntegration(slot,binding){slot.setTargeting("position",binding.position);}'+
    'googletag.pubads().setCentering(true);googletag.pubads().enableSingleRequest();slot.getTargeting("hb_bidder");'+extra+'})();';
}
test('Reject renamed ownership, whole-map clearing, opaque calls and double application',()=>{
  for(const invalid of ['other.setTargeting("x","y");','slot.clearTargeting();','slot.getTargetingKeys(1);','var f=slot.getTargeting;','slot.setTargeting("position",b.position);']){
    assert.throws(()=>migrateGpt534(example(invalid),'gam-only'),/Preview4/);
  }
  const source=example('pbjs.setTargetingForGPTAsync();pbjs.onEvent("setTargeting", fn);');
  const patched=patchRuntime3414Preview4(source,'gam-only');
  assert(patched.includes('pbjs.setTargetingForGPTAsync();pbjs.onEvent("setTargeting", fn);'));
  assert(patched.includes('slot.setConfig({targeting:{position:binding.position}})'));
  assert.throws(()=>patchRuntime3414Preview4(patched,'gam-only'),/identity/);
  assert.throws(()=>patchRuntime3414Preview4(source,'other'),/projection/);
});
