import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeCatalog,previewInput,buildArtifactCandidate} from '../../worker/test-workspace/runtime-catalog.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {positionFixture} from '../support/position-runtime-fixture.mjs';

const stamp='20261207_120000';
const legacy=runtimeCatalog.find(runtime=>runtime.version==='3.28.0');
const freeze=value=>{
  if(value&&typeof value==='object'){
    Object.values(value).forEach(freeze);
    Object.freeze(value);
  }
  return value;
};
function configured(snapshot,change){
  const config=JSON.parse(snapshot.config.config_json);
  change(config);
  return {...snapshot,config:{...snapshot.config,config_json:JSON.stringify(config)}};
}

test('retained placement metadata preserves old program bytes and original snapshot provenance',async()=>{
  const baseline=positionFixture(false);
  baseline.units[0].code='__proto__';
  for(const code of ['constructor','prototype'])baseline.units.push({...baseline.units[0],code,sort_order:baseline.units.length});
  const snapshot=freeze(configured(baseline,config=>{
    config.runtimeControls.placementSignals=JSON.parse('{"schemaVersion":1,"units":{"__proto__":{"pos":1,"gpid":"/123/test/__proto__"},"constructor":{"pos":0},"prototype":{"pos":3}}}');
  }));
  const before=JSON.stringify(snapshot),pin=pinRuntime(legacy,{allowPreview:true});
  assert.deepEqual(previewInput(snapshot,legacy,stamp),previewInput(baseline,legacy,stamp));
  const previous=await buildArtifactCandidate({snapshot:baseline,pin,buildTimestamp:stamp});
  const candidate=await buildArtifactCandidate({snapshot,pin,buildTimestamp:stamp});
  assert.deepEqual(Object.keys(candidate.files),Object.keys(previous.files));
  for(const [name,bytes] of Object.entries(previous.files)){
    if(name!=='manifest.json')assert.deepEqual(candidate.files[name],bytes,name);
  }
  assert.equal(candidate.manifest.configHash,await digest(snapshot));
  assert.notEqual(candidate.manifest.configHash,previous.manifest.configHash);
  assert.deepEqual(candidate.manifest.files,previous.manifest.files);
  assert.equal(Object.hasOwn(candidate.manifest.files,'manifest.json'),false);
  assert.deepEqual(JSON.parse(new TextDecoder().decode(candidate.files['manifest.json'])),candidate.manifest);
  assert.deepEqual({...candidate.manifest,configHash:previous.manifest.configHash},previous.manifest);
  assert.equal(JSON.stringify(snapshot),before,'raw saved snapshot is not mutated');
});

test('the old-version boundary keeps unrelated unsafe configuration checks',()=>{
  const snapshot=configured(positionFixture(false),config=>{
    config.runtimeControls.placementSignals=JSON.parse('{"schemaVersion":1,"units":{"__proto__":{"pos":1}}}');
    config.runtimeControls.output=JSON.parse('{"cleanComments":true,"__proto__":{"unexpected":true}}');
  });
  assert.throws(()=>previewInput(snapshot,legacy,stamp),/unsafe property/);
});
