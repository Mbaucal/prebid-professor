import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultLayoutPolicy,normalizeContainerLayoutSettings,legacyContainerLayoutControls,hasAdvancedContainerLayoutSettings} from '../../shared/container-layout/settings-v2.mjs';
import {defaultPublisherCompatibility,normalizePublisherCompatibility,legacyPublisherCompatibility,hasAdvancedPublisherCompatibility} from '../../shared/publisher-compatibility/settings-v2.mjs';
import {requireRuntime339Settings} from '../../worker/runtime-339/settings-guard.mjs';
test('new settings default to the historical behavior and keep independent inactive recovery choices',()=>{
  const policy=defaultLayoutPolicy();assert.equal(policy.centering,'inherit');assert.equal(policy.recoverEmptyFixedParent,false);
  const settings=normalizeContainerLayoutSettings({containerRecovery:{enabled:false},layoutPolicies:{Rail_A:{recoverEmptyFixedParent:true}}},['Rail_A']);
  assert.equal(settings.containerRecovery.enabled,false);assert.equal(settings.layoutPolicies.Rail_A.recoverEmptyFixedParent,true);
  assert.deepEqual(legacyContainerLayoutControls(settings),{containerRecovery:{enabled:false},layoutPolicies:{Rail_A:{availableSpace:policy.availableSpace,contentAlignment:policy.contentAlignment}}});
  const publisher=defaultPublisherCompatibility();assert.equal(publisher.articleTagsMode,'legacy');assert.equal(publisher.fallbackToTags,false);
  assert.equal(normalizePublisherCompatibility(legacyPublisherCompatibility(publisher)).articleTagsMode,'legacy');
});
test('new policy validation preserves strict legacy checks and rejects unknown or invalid fields',()=>{
  for(const policy of [{centering:'left'},{recoverEmptyFixedParent:'true'},{mystery:true},{availableSpace:{enabled:true,unknown:1}}])assert.throws(()=>normalizeContainerLayoutSettings({layoutPolicies:{Rail_A:policy}},['Rail_A']));
  assert.throws(()=>normalizeContainerLayoutSettings({layoutPolicies:{Missing:{centering:'center'}}},['Rail_A']),/does not exist/);
  assert.throws(()=>normalizeContainerLayoutSettings({layoutPolicies:{Rail_A:{contentAlignment:{enabled:true}}}},['Rail_A']),/reference width/);
  for(const value of [{articleTagsMode:'split'},{fallbackToTags:1},{unknown:true},{units:{Missing:{domId:'wrong'}}}])assert.throws(()=>normalizePublisherCompatibility(value,['Rail_A']));
  const accessor={};Object.defineProperty(accessor,'articleTagsMode',{enumerable:true,get(){throw Error('must not read');}});assert.throws(()=>normalizePublisherCompatibility(accessor),/unsupported field/);
});
test('active additions require their explicit capability while inactive defaults can use a parent projection',()=>{
  const old={capabilities:[]},current={capabilities:['per-unit-centering','fixed-parent-recovery','article-tags-values']};
  for(const controls of [{layoutPolicies:{Rail_A:{centering:'publisher-css'}}},{layoutPolicies:{Rail_A:{recoverEmptyFixedParent:true}}},{publisherCompatibility:{articleTagsMode:'multiple'}},{publisherCompatibility:{fallbackToTags:true}}]){
    const config={runtimeControls:controls};assert.throws(()=>requireRuntime339Settings(config,old),error=>error.status===422&&/3\.39\.0/.test(error.message));assert.doesNotThrow(()=>requireRuntime339Settings(config,current));
  }
  const config={runtimeControls:{layoutPolicies:{Rail_A:defaultLayoutPolicy()},publisherCompatibility:defaultPublisherCompatibility()}};
  assert.equal(hasAdvancedContainerLayoutSettings(config),false);assert.equal(hasAdvancedPublisherCompatibility(config),false);assert.doesNotThrow(()=>requireRuntime339Settings(config,old));
});
