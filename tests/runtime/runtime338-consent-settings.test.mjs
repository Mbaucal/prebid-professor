import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultConsentLifecycleSettings,normalizeConsentLifecycleSettings,hasConsentLifecycleSettings,readSavedConsentLifecycleSettings,requireConsentLifecycleRuntime} from '../../shared/consent-lifecycle/settings.mjs';
import {configurationErrorMessage,knownConfigurationError} from '../../worker/runtime/configuration-error.mjs';

test('new profile defaults recover without creating a saved setting for older scripts',()=>{
  assert.deepEqual(normalizeConsentLifecycleSettings(undefined),{mode:'recover',stallAfterMs:30000});
  const config={runtimeControls:{sticky:{bottomAdUnitId:'Footer'}}};
  assert.equal(hasConsentLifecycleSettings(config),false);
  assert.deepEqual(readSavedConsentLifecycleSettings(config),{settings:null,validationIssue:null});
  assert.doesNotThrow(()=>requireConsentLifecycleRuntime(config,{version:'3.37.4',capabilities:[]}));
  const one=defaultConsentLifecycleSettings();one.mode='observe';assert.equal(defaultConsentLifecycleSettings().mode,'recover');
});
test('explicit choices are normalized without changing the input or accepting serving overrides',()=>{
  const source={mode:'observe',stallAfterMs:45000},copy=structuredClone(source);
  assert.deepEqual(normalizeConsentLifecycleSettings(source),source);assert.deepEqual(source,copy);
  for(const value of [null,false,[],{mode:'bypass'},{mode:'recover',gdprApplies:false},{fallback:'limited-ads'},{stallAfterMs:0},{stallAfterMs:30000.5},{stallAfterMs:'30000'},{stallAfterMs:120001}])assert.throws(()=>normalizeConsentLifecycleSettings(value));
});
test('saved choices require the explicitly selected lifecycle capability and malformed settings remain reviewable',()=>{
  const config={runtimeControls:{consentLifecycle:{mode:'recover',stallAfterMs:30000}}},before=structuredClone(config);
  assert.throws(()=>requireConsentLifecycleRuntime(config,{capabilities:['consent-readiness']}),/3\.38\.0/);
  assert.doesNotThrow(()=>requireConsentLifecycleRuntime(config,{capabilities:['consent-lifecycle']}));assert.deepEqual(config,before);
  const malformed={runtimeControls:{consentLifecycle:{mode:'fallback'}}};assert.match(readSavedConsentLifecycleSettings(malformed).validationIssue,/mode/);assert.deepEqual(malformed.runtimeControls.consentLifecycle,{mode:'fallback'});
});
test('Generate can explain a saved recovery choice on an older script without exposing compiler failures',()=>{
  let failure;
  try{requireConsentLifecycleRuntime({runtimeControls:{consentLifecycle:{mode:'recover'}}},{capabilities:[]});}catch(error){failure=error;}
  assert.ok(failure);
  assert.equal(knownConfigurationError(failure),true);
  assert.match(configurationErrorMessage(failure),/Select a compatible script explicitly/);
  assert.doesNotMatch(configurationErrorMessage(Error('private compiler detail')),/private compiler detail/);
});
