import test from 'node:test';
import assert from 'node:assert/strict';
import {packageTestModel,renderPackageTestPage,testPageHeaders} from '../../worker/site-runtime/test-page.mjs';
import {readManagedTestPageState} from '../../worker/site-runtime/test-page-client.mjs';
const encode=new TextEncoder();
const files=(id='ad-runtime-3.34.0',version='3.34.0')=>({'config.json':encode.encode(JSON.stringify({siteId:'fixture',runtime:{runtimeId:id,runtimeVersion:version},core:{gamPath:'/123/site/',sizeMapsRaw:{display:[{viewport:[0,0],sizes:[[300,250]]}]},explicitUnits:[{id:'Billboard',type:'ATF',sizes:[[300,250]],sizeMapName:'display'}]},prebidBuild:null})),'ads.min.js':encode.encode('/* fixture */'),'min-height.css':encode.encode('#Billboard{min-height:250px}')});
test('only exact NEW334 receives managed controls; historical model shape and CSP stay unchanged',()=>{
 const managed=packageTestModel(files(),'fixture','release');assert.equal(managed.managedDisplay,true);
 const html=renderPackageTestPage(managed);assert.match(html,/data-managed-controls/);assert.match(html,/data-managed-ready disabled/);assert.doesNotMatch(html,/<input[^>]*data-managed-ready[^>]*checked/);assert.match(html,/does not grant CMP consent/);
 for(const [id,version]of [['ad-runtime-3.33.0','3.33.0'],['other','3.34.0'],['ad-runtime-3.34.0','3.33.0']]){
  const model=packageTestModel(files(id,version),'fixture','legacy');assert.equal(Object.hasOwn(model,'managedDisplay'),false);assert.doesNotMatch(renderPackageTestPage(model),/<(?:section|textarea|input)[^>]*data-managed-/);
 }
 assert.match(testPageHeaders['content-security-policy'],/^sandbox allow-scripts allow-popups;/);assert.doesNotMatch(testPageHeaders['content-security-policy'],/allow-same-origin/);
});
test('managed diagnostics validate identity, bounds and known phases and do not copy arbitrary data',()=>{
 const model={siteId:'fixture',runtimeVersion:'3.34.0'},state={protocol:'managed-display-v1',runtimeVersion:'3.34.0',siteId:'fixture',phase:'signals-pending',pageEpoch:1,resources:{activePages:1,activeSlots:2,activeTimers:0,observedElements:2,pendingGptCallbacks:0,pendingConsentCallbacks:0},keywords:{private:'do-not-copy'},tcString:'do-not-copy'};
 const runtime={protocol:state.protocol,inspect:()=>state};assert.deepEqual(readManagedTestPageState(runtime,model),{phase:'signals-pending',pageEpoch:1,resources:state.resources});
 for(const patch of [{siteId:'other'},{runtimeVersion:'3.33.0'},{phase:'private'},{pageEpoch:-1},{resources:{...state.resources,activeSlots:Infinity}}]){
  assert.equal(readManagedTestPageState({...runtime,inspect:()=>({...state,...patch})},model),null);
 }
 assert.equal(readManagedTestPageState({...runtime,inspect(){throw Error('private');}},model),null);
});
test('managed CMP replacement diagnostics retain only bounded public state',()=>{
 const model={siteId:'fixture',runtimeVersion:'3.38.1'},resources={activePages:1,activeSlots:1,activeTimers:1,observedElements:1,pendingGptCallbacks:0,pendingConsentCallbacks:0};
 for(const phase of ['cmp-api-changed','reload-required','cmp-no-response','startup-verifying']){
  const state={protocol:'managed-display-v1',...model,phase,pageEpoch:2,resources,tcString:'private-tc',keywords:{private:'private-value'}};
  const result=readManagedTestPageState({protocol:state.protocol,inspect:()=>state},model);
  assert.deepEqual(result,{phase,pageEpoch:2,resources});assert.doesNotMatch(JSON.stringify(result),/private/);
  state.phase=phase+'-unknown';assert.equal(readManagedTestPageState({protocol:state.protocol,inspect:()=>state},model),null);
 }
});
