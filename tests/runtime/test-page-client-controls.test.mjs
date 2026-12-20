import test from 'node:test';
import assert from 'node:assert/strict';
import {readTestPageConsent,readManagedTestPageState,createConsentWaitObserver} from '../../worker/site-runtime/test-page-client.mjs';
import {installManualTestConsent,manualTestConsentReport} from '../../worker/site-runtime/test-page-consent.mjs';

const pendingPhases=['cmp-api-changed','reload-required','cmp-no-response','startup-verifying'];
const availability={started:true,ads:'ready',prebid:'disabled'};
test('all CMP startup and replacement phases remain pending and expose only public diagnostics',()=>{
 for(const phase of pendingPhases){
  const consent={phase,ready:false,epoch:2,tcString:'private-tc',vendor:{consents:{1:true}}};
  const runtime={snapshot:()=>({consent,events:[{identity:'private-id'}]})};
  assert.deepEqual(readTestPageConsent(runtime,availability),{status:'available',phase,ready:false,epoch:2});
  assert.doesNotMatch(JSON.stringify(readTestPageConsent(runtime,availability)),/private|vendor|events/);
  consent.ready=true;assert.equal(readTestPageConsent(runtime,availability).status,'unavailable');
  consent.ready=false;consent.phase=phase+'-unknown';assert.equal(readTestPageConsent(runtime,availability).status,'unavailable');
 }
 assert.equal(readTestPageConsent({snapshot:()=>({consent:{phase:'decision-ready',ready:false,epoch:1}})},availability).status,'unavailable');
});

test('new pending phases retain passive observation without treating an API event as a user decision',()=>{
 let now=0;const observe=createConsentWaitObserver(()=>now);
 for(const phase of pendingPhases){
  const state={status:'available',phase,ready:false};
  assert.deepEqual(observe(state),{phase,observedSeconds:0,prolonged:false});
  now+=31000;assert.deepEqual(observe(state),{phase,observedSeconds:31,prolonged:false});
 }
 assert.equal(observe({status:'available',phase:'decision-ready',ready:true}),null);
});

test('managed archive diagnostics retain exact identity, bounded resource counts and new pending phases',()=>{
 const model={siteId:'fixture',runtimeVersion:'3.34.0'},resources={activePages:1,activeSlots:2,activeTimers:0,observedElements:2,pendingGptCallbacks:1,pendingConsentCallbacks:1};
 for(const phase of ['signals-pending',...pendingPhases]){
  const state={protocol:'managed-display-v1',...model,phase,pageEpoch:3,resources,tcString:'private-tc',keywords:{private:'keyword'}};
  const runtime={protocol:state.protocol,inspect:()=>state};
  assert.deepEqual(readManagedTestPageState(runtime,model),{phase,pageEpoch:3,resources});
  assert.doesNotMatch(JSON.stringify(readManagedTestPageState(runtime,model)),/private|keywords|tcString/);
  for(const patch of [{siteId:'other'},{runtimeVersion:'3.33.0'},{phase:'unknown'},{pageEpoch:-1},{resources:{...resources,activeSlots:1000001}},{resources:{...resources,pendingConsentCallbacks:NaN}}]){
   assert.equal(readManagedTestPageState({...runtime,inspect:()=>({...state,...patch})},model),null);
  }
 }
 assert.equal(readManagedTestPageState({protocol:'managed-display-v1',inspect(){throw Error('private');}},model),null);
});

function isolatedContext(path=`/test-api/site-test-page/builtin-draft-${'a'.repeat(64)}`){
 const win={origin:'null',location:{pathname:path},document:{querySelectorAll:()=>[{}]}};win.top=win;return win;
}
test('manual handoff is an explicit choice confined to a real opaque saved-package page',()=>{
 for(const requested of [undefined,false,null,1,'true']){
  const win=isolatedContext();assert.throws(()=>installManualTestConsent(win,requested));assert.equal(win.__tcfapi,undefined);
 }
 for(const change of [{origin:'https://publisher.invalid'},{top:{}},{location:{pathname:'/test-page'}},{document:{querySelectorAll:()=>[]}},{document:{querySelectorAll:()=>[{},{}]}}]){
  const win=Object.assign(isolatedContext(),change);assert.throws(()=>installManualTestConsent(win,true));assert.equal(win.__tcfapi,undefined);
 }
 const receipt=installManualTestConsent(isolatedContext(),true);
 assert.deepEqual(manualTestConsentReport(true,receipt),{requested:true,active:true,mode:'test-page-only-override',synthetic:true,publisherConsentVerified:false});
 assert.equal(manualTestConsentReport(true,{scope:'test-page-only',synthetic:true}).active,false);
});

test('manual startup never replaces an existing provider or an unknown CMP marker',()=>{
 for(const previous of [()=>{},null,{},'unknown']){
  const win=isolatedContext();win.__tcfapi=previous;
  assert.throws(()=>installManualTestConsent(win,true),/CMP API already exists/);assert.equal(win.__tcfapi,previous);
  assert.equal(manualTestConsentReport(true,null).active,false);
 }
});

test('the synthetic handoff has private-free snapshots and independent listener lifetimes',()=>{
 const win=isolatedContext();installManualTestConsent(win,true);let first;
 win.__tcfapi('getTCData',2,(data,ok)=>{assert.equal(ok,true);first=data;});
 assert.deepEqual(first,{cmpStatus:'loaded',eventStatus:'tcloaded',gdprApplies:false,tcString:''});
 first.gdprApplies=true;win.__tcfapi('getTCData',2,data=>assert.equal(data.gdprApplies,false));
 const ids=[];for(let n=0;n<2;n++)win.__tcfapi('addEventListener',2,(data,ok)=>{assert.equal(ok,true);ids.push(data.listenerId);});
 assert.notEqual(ids[0],ids[1]);
 win.__tcfapi('removeEventListener',2,(removed,ok)=>{assert.equal(ok,true);assert.equal(removed,true);},ids[0]);
 win.__tcfapi('removeEventListener',2,removed=>assert.equal(removed,false),ids[0]);
 win.__tcfapi('unsupported',2,(data,ok)=>{assert.equal(data,null);assert.equal(ok,false);});
 assert.throws(()=>{win.__tcfapi=()=>{};},TypeError);
});
