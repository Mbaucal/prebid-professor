import test from 'node:test';
import assert from 'node:assert/strict';
import {defaultContainerLayoutSettings,defaultLayoutPolicy,normalizeContainerLayoutSettings,hasContainerLayoutSettings,readSavedContainerLayoutSettings} from '../../shared/container-layout/settings.mjs';

test('new profile defaults enable generic recovery and keep optional layout policies off',()=>{
  assert.deepEqual(normalizeContainerLayoutSettings(undefined),{containerRecovery:{enabled:true},layoutPolicies:{}});
  const first=defaultContainerLayoutSettings();first.layoutPolicies.X=defaultLayoutPolicy();first.containerRecovery.enabled=false;
  assert.deepEqual(defaultContainerLayoutSettings(),{containerRecovery:{enabled:true},layoutPolicies:{}});
  assert.equal(defaultLayoutPolicy().availableSpace.enabled,false);assert.equal(defaultLayoutPolicy().contentAlignment.enabled,false);
  assert.equal(defaultLayoutPolicy().contentAlignment.referenceOuterWidth,0);
});
test('arbitrary logical units accept independent structural layout policies without publisher compatibility',()=>{
  const input={publisherCompatibility:{enabled:false},otherSavedFlag:{keep:true},containerRecovery:{enabled:false},layoutPolicies:{
    GenericAd:{availableSpace:{enabled:true,anchor:'carrier-left',carrierSelector:'section[data-side="left"] > .carrier',intrinsicCapSelector:'.feed .column, #alternate'}},
    RightSkin:{contentAlignment:{enabled:true,side:'right',containerSelector:'.skin',referenceOuterWidth:345.5,minViewportWidth:1300,gapPx:-6}},
  }};
  const before=structuredClone(input),result=normalizeContainerLayoutSettings(input,[{code:'GenericAd'},{code:'RightSkin'}]);
  assert.equal(result.containerRecovery.enabled,false);assert.equal(result.layoutPolicies.GenericAd.availableSpace.enabled,true);
  assert.equal(result.layoutPolicies.RightSkin.contentAlignment.side,'right');assert.equal(result.layoutPolicies.RightSkin.contentAlignment.referenceOuterWidth,345.5);
  assert.equal(result.layoutPolicies.RightSkin.availableSpace.enabled,false);assert.deepEqual(input,before,'Normalization never changes saved controls');
  result.layoutPolicies.RightSkin.contentAlignment.gapPx=20;assert.equal(input.layoutPolicies.RightSkin.contentAlignment.gapPx,-6);
});
test('policies bind to known logical codes and reject ambiguous or unknown inventory',()=>{
  assert.throws(()=>normalizeContainerLayoutSettings({layoutPolicies:{Missing:{}}},['Other']),/does not exist/);
  assert.throws(()=>normalizeContainerLayoutSettings({layoutPolicies:JSON.parse('{"__proto__":{}}')}),/invalid/);
  assert.throws(()=>normalizeContainerLayoutSettings({layoutPolicies:{'invalid code':{}}}),/invalid/);
  assert.deepEqual(normalizeContainerLayoutSettings({layoutPolicies:{Logical:{}}},[{code:'Logical'}]).layoutPolicies.Logical,defaultLayoutPolicy());
});
test('present malformed containers and unknown keys fail closed',()=>{
  for(const value of [null,false,[],1,'settings'])assert.throws(()=>normalizeContainerLayoutSettings(value),/object/);
  for(const value of [null,false,[],1,'settings'])assert.throws(()=>normalizeContainerLayoutSettings({containerRecovery:value}),/object/);
  for(const value of [null,false,[],1,'settings'])assert.throws(()=>normalizeContainerLayoutSettings({layoutPolicies:value}),/object/);
  for(const input of [{containerRecovery:{unknown:true}},{layoutPolicies:{X:{unknown:{}}}},{layoutPolicies:{X:{availableSpace:{unknown:true}}}},{layoutPolicies:{X:{contentAlignment:{unknown:true}}}}])assert.throws(()=>normalizeContainerLayoutSettings(input,['X']),/unknown field/);
  for(const value of ['true',1,null])assert.throws(()=>normalizeContainerLayoutSettings({containerRecovery:{enabled:value}}),/boolean/);
});
test('enabled alignment requires an explicit structural ancestor and measured reference width',()=>{
  for(const value of [{enabled:true},{enabled:true,containerSelector:'.skin'},{enabled:true,referenceOuterWidth:486}])assert.throws(()=>normalizeContainerLayoutSettings({layoutPolicies:{Any:{contentAlignment:value}}},['Any']),/needs a container selector and a positive reference width/);
  assert.throws(()=>normalizeContainerLayoutSettings({layoutPolicies:{Any:{contentAlignment:{side:'center'}}}},['Any']),/left or right/);
  assert.throws(()=>normalizeContainerLayoutSettings({layoutPolicies:{Any:{availableSpace:{anchor:'right'}}}},['Any']),/center or carrier-left/);
  assert.throws(()=>normalizeContainerLayoutSettings({layoutPolicies:{Any:{availableSpace:{anchor:'carrier-left'}}}},['Any']),/carrier selector/);
});
test('selector grammar and finite numeric bounds reject unusable policy values',()=>{
  for(const selector of ['[','.skin::before','div + .skin','.skin:hover','a{color:red}','.x\n.y','a'.repeat(513)])assert.throws(()=>normalizeContainerLayoutSettings({layoutPolicies:{X:{availableSpace:{carrierSelector:selector}}}},['X']),/selector/);
  for(const [field,value] of [['referenceOuterWidth',Infinity],['minViewportWidth',-1],['gapPx',NaN],['referenceOuterWidth','486'],['gapPx',100001]])assert.throws(()=>normalizeContainerLayoutSettings({layoutPolicies:{X:{contentAlignment:{[field]:value}}}},['X']),/finite number/);
});
test('saved validation issues remain visible without rewriting legacy controls',()=>{
  const old={runtimeControls:{sticky:{bottomAdUnitId:'Footer'}}},before=structuredClone(old);
  assert.equal(hasContainerLayoutSettings(old),false);assert.equal(readSavedContainerLayoutSettings(old,['Footer']).validationIssue,null);assert.deepEqual(old,before);
  const malformed={runtimeControls:{containerRecovery:null,sticky:{bottomAdUnitId:'Footer'}}};
  const read=readSavedContainerLayoutSettings(malformed,['Footer']);assert.match(read.validationIssue,/object/);assert.equal(hasContainerLayoutSettings(malformed),true);assert.equal(malformed.runtimeControls.containerRecovery,null);
});
