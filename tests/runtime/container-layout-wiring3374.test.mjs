import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeCatalog,previewInput,buildArtifactCandidate,prebidRequirementsForRuntime} from '../../worker/test-workspace/runtime-catalog.mjs';
import {assertSnapshotCompilerCompatibility} from '../../worker/compiler-input-compatibility.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {describeCandidate} from '../../worker/runtime/draft-release-store.mjs';
import {positionFixture} from '../support/position-runtime-fixture.mjs';
import {novostiFixture,NOVOSTI_STAMP} from '../support/novosti-compatibility-fixture.mjs';
import {defaultPublisherCompatibility} from '../../shared/publisher-compatibility/settings.mjs';
import {defaultContainerLayoutSettings} from '../../shared/container-layout/settings.mjs';
import {configurationErrorMessage} from '../../worker/runtime/configuration-error.mjs';
const descriptor=runtimeCatalog.find(row=>row.version==='3.37.4'),stamp='20261218_140000';
function generic(compatibility){
 const snapshot=positionFixture(false),config=JSON.parse(snapshot.config.config_json);delete config.runtimeControls.adPositions;
 snapshot.site={id:'universal-layout-test',name:'Any publisher',domain:'any.example.invalid',gam_path:'/987654/any-publisher/'};
 snapshot.units=snapshot.units.filter(unit=>unit.code!=='Overlay');snapshot.units[0].code='GenericTop';snapshot.units[1].code='GenericFeed';
 config.runtimeControls.publisherCompatibility={...defaultPublisherCompatibility(),enabled:compatibility};snapshot.config.config_json=JSON.stringify(config);return snapshot;
}
test('3.37.4 is explicit GAM-only Preview with two generic capabilities and no default switch',()=>{
 assert.equal(runtimeCatalog[0].id,'tessera-positions-preview-1');assert.equal(descriptor.id,'ad-runtime-3.37.4');assert.equal(descriptor.channel,'preview');
 for(const capability of ['publisher-compatibility','container-recovery','layout-policies'])assert(descriptor.capabilities.includes(capability));
});
for(const compatibility of [false,true])test(`arbitrary publisher with compatibility ${compatibility?'on':'off'} exports default generic recovery without inferred layout policies`,async()=>{
 const snapshot=generic(compatibility),before=structuredClone(snapshot),pin=pinRuntime(descriptor,{allowPreview:true});
 const input=previewInput(snapshot,descriptor,stamp);assert.deepEqual(input.containerRecovery,{enabled:true});assert.deepEqual(input.layoutPolicies,{});
 assert.deepEqual(prebidRequirementsForRuntime(input,JSON.parse(snapshot.config.config_json)),{required:false,modules:[],issues:[]});
 const candidate=await buildArtifactCandidate({snapshot,pin,buildTimestamp:stamp}),code=new TextDecoder().decode(candidate.files['ads.js']),config=JSON.parse(new TextDecoder().decode(candidate.files['config.json']));
 assert.deepEqual(config.containerRecovery,{enabled:true});assert.deepEqual(config.layoutPolicies,{});assert.equal(config.options.enablePrebid,false);assert.match(code,/__AD_CONTAINER_READINESS/);
 assert.doesNotMatch(code,/novosti\.rs|citulje\.novosti|\.obituary-|\.category-section|Branding_Left/);assert(candidate.files['publisher-integration.csv']);assert.equal(candidate.files['prebid.js'],undefined);
 assert.equal((await describeCandidate(snapshot.site.id,candidate)).descriptor.runtime.runtimeVersion,'3.37.4');assert.deepEqual(snapshot,before);
});
test('new profile keeps inherited Prebid and special-format refusals explicit',async()=>{
 const snapshot=generic(false),config=JSON.parse(snapshot.config.config_json);config.enablePrebid=true;snapshot.config.config_json=JSON.stringify(config);
 assert.throws(()=>previewInput(snapshot,descriptor,stamp),/Container recovery 3\.37\.4 requires GAM \/ AdX only/);
 const ready=generic(false);assert.throws(()=>previewInput(ready,descriptor,stamp,{enabled:true}),/supports Banner, Branding and Sticky/);
 await assert.rejects(buildArtifactCandidate({snapshot:ready,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:stamp,prebid:{}}),/do not attach Prebid/);
});
test('explicit saved layout settings cannot be silently ignored by older selected runtimes',()=>{
 const snapshot=novostiFixture(),config=JSON.parse(snapshot.config.config_json);Object.assign(config.runtimeControls,defaultContainerLayoutSettings());snapshot.config.config_json=JSON.stringify(config);
 for(const old of runtimeCatalog.filter(row=>!row.capabilities.includes('layout-policies'))){
  assert.throws(()=>previewInput(snapshot,old,stamp),/Saved container layout settings require script 3\.37\.4/);
  assert.throws(()=>assertSnapshotCompilerCompatibility(snapshot,old),/Saved container layout settings require script 3\.37\.4/);
 }
});
test('CMP publisher layout is supported while unrelated profiles retain the explicit refusal',()=>{
 const snapshot=novostiFixture(),config=JSON.parse(snapshot.config.config_json);Object.assign(config.runtimeControls,defaultContainerLayoutSettings());snapshot.config.config_json=JSON.stringify(config);
 const cmp=runtimeCatalog.find(row=>row.version==='3.38.0');
 assert.doesNotThrow(()=>assertSnapshotCompilerCompatibility(snapshot,cmp));
 assert.deepEqual(previewInput(snapshot,cmp,stamp).containerRecovery,{enabled:true});
 for(const version of ['3.38.1','3.38.2','3.37.3']){
  const unrelated=runtimeCatalog.find(row=>row.version===version);
  assert.throws(()=>assertSnapshotCompilerCompatibility(snapshot,unrelated),error=>/require script/.test(error.message)&&/3\.37\.4 or 3\.38\.0/.test(configurationErrorMessage(error)));
 }
});
test('removing only new settings restores byte-identical old selected packages',async()=>{
 const snapshot=novostiFixture(),old=runtimeCatalog.find(row=>row.version==='3.37.3'),pin=pinRuntime(old,{allowPreview:true});
 const baseline=await buildArtifactCandidate({snapshot,pin,buildTimestamp:NOVOSTI_STAMP}),restored=structuredClone(snapshot),config=JSON.parse(restored.config.config_json);
 Object.assign(config.runtimeControls,defaultContainerLayoutSettings());restored.config.config_json=JSON.stringify(config);assert.throws(()=>previewInput(restored,old,NOVOSTI_STAMP),/require script 3\.37\.4/);
 delete config.runtimeControls.containerRecovery;delete config.runtimeControls.layoutPolicies;restored.config.config_json=JSON.stringify(config);
 const after=await buildArtifactCandidate({snapshot:restored,pin,buildTimestamp:NOVOSTI_STAMP});assert.deepEqual(Object.keys(after.files),Object.keys(baseline.files));
 for(const name of Object.keys(baseline.files))assert.deepEqual(after.files[name],baseline.files[name],name+' must retain its old bytes');
});
