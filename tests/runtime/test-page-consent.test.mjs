import test from 'node:test';
import assert from 'node:assert/strict';
import {installManualTestConsent,manualTestConsentReport} from '../../worker/site-runtime/test-page-consent.mjs';

const main = site => `/api/publishers/${site}/builtin-releases/builtin-release-${'a'.repeat(64)}/test-page`;
function context(path=main('site-a')) {
  const win={origin:'null',location:{pathname:path},document:{querySelectorAll:()=>[{}]}};
  win.top=win;
  return win;
}

test('manual consent handoff is opt-in and limited to actual isolated test routes',()=>{
  for(const requested of [undefined,false,null,1,'true']){
    const win=context();assert.throws(()=>installManualTestConsent(win,requested));assert.equal(win.__tcfapi,undefined);
  }
  for(const make of [()=>({...context(),origin:'https://publisher.invalid'}),()=>({...context(),top:{}}),()=>({...context(),document:{querySelectorAll:()=>[]}}),()=>({...context(),document:{querySelectorAll:()=>[{},{}]}})]){
    const win=make();assert.throws(()=>installManualTestConsent(win,true));assert.equal(win.__tcfapi,undefined);
  }
  for(const path of ['/','/ads.js',main('site-a')+'/files/ads.js','/test-api/site-test-page/arbitrary','/test-api/site-test-page/builtin-draft-short','/api/publishers/site-a/builtin-releases/builtin-release-short/test-page']){
    const win=context(path);assert.throws(()=>installManualTestConsent(win,true));assert.equal(win.__tcfapi,undefined);
  }
  for(const path of [main('site-a'),main('unrelated-site'),`/test-api/site-test-page/builtin-draft-${'b'.repeat(64)}`]){
    const win=context(path),receipt=installManualTestConsent(win,true);
    assert.equal(manualTestConsentReport(true,receipt).active,true);assert.equal(typeof win.__tcfapi,'function');
  }
});

test('a real or unknown CMP is never replaced by the diagnostic handoff',()=>{
  for(const previous of [()=>{},null,{},'unknown']){
    const win=context();win.__tcfapi=previous;
    assert.throws(()=>installManualTestConsent(win,true),/CMP API already exists/);assert.equal(win.__tcfapi,previous);
  }
  const win=context();installManualTestConsent(win,true);
  assert.throws(()=>installManualTestConsent(win,true),/CMP API already exists/);
});

test('test TCF callbacks use artificial non-applicability and isolated listener lifetimes',()=>{
  const win=context();installManualTestConsent(win,true);const calls=[];
  win.__tcfapi('ping',2,(data,ok)=>calls.push({data,ok}));
  assert.deepEqual(calls.pop(),{data:{cmpLoaded:true,cmpStatus:'loaded',gdprApplies:false,apiVersion:'2.2'},ok:true});
  win.__tcfapi('getTCData',2,(data,ok)=>calls.push({data,ok}));
  const first=calls.pop();assert.equal(first.ok,true);assert.equal(first.data.gdprApplies,false);assert.equal(first.data.eventStatus,'tcloaded');assert.equal(first.data.tcString,'');
  first.data.gdprApplies=true;
  win.__tcfapi('getTCData',2,(data)=>assert.equal(data.gdprApplies,false));
  const ids=[];for(let n=0;n<2;n++)win.__tcfapi('addEventListener',2,(data,ok)=>{assert.equal(ok,true);ids.push(data.listenerId);});
  assert.notEqual(ids[0],ids[1]);
  win.__tcfapi('removeEventListener',2,(removed,ok)=>{assert.equal(removed,true);assert.equal(ok,true);},ids[0]);
  win.__tcfapi('removeEventListener',2,(removed)=>assert.equal(removed,false),ids[0]);
  win.__tcfapi('unsupported',2,(data,ok)=>{assert.equal(data,null);assert.equal(ok,false);});
  assert.doesNotThrow(()=>win.__tcfapi('ping',2,null));
  assert.throws(()=>{win.__tcfapi=()=>{};},TypeError);
});

test('reports distinguish an unchecked/requested choice from a genuinely installed test handoff',()=>{
  assert.deepEqual(manualTestConsentReport(false,null),{requested:false,active:false,mode:'publisher-cmp',synthetic:false,publisherConsentVerified:false});
  assert.equal(manualTestConsentReport(true,null).active,false);
  assert.equal(manualTestConsentReport(true,{scope:'test-page-only',synthetic:true,publisherConsentVerified:false}).active,false);
  const receipt=installManualTestConsent(context(),true),report=manualTestConsentReport(true,receipt);
  assert.deepEqual(report,{requested:true,active:true,mode:'test-page-only-override',synthetic:true,publisherConsentVerified:false});
  assert.equal(Object.isFrozen(receipt),true);
  // A fresh document has no inherited API or active receipt; no storage or URL option is used.
  assert.equal(context().__tcfapi,undefined);assert.equal(manualTestConsentReport(false,null).active,false);
});
