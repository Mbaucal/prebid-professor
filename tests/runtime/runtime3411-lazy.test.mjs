import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {descriptor} from '../../.generated/runtime-3411-manifest.mjs';
import {descriptor as oldDescriptor} from '../../.generated/runtime-341-manifest.mjs';
import {previewInput,compilationInput3411,bindNativeVersion3411} from '../../worker/runtime-3411/snapshot.mjs';
import {compileRuntime3411} from '../../worker/runtime-3411/compiler.mjs';
import {mintVerifiedBootstrap3411} from '../../worker/runtime-3411/native-bootstrap.mjs';
import {prebidRequirements} from '../../worker/runtime-3411/prebid-requirements.mjs';
import {previewInput as oldInput,bindNativeVersion341} from '../../worker/runtime-341/snapshot.mjs';
import {compileRuntime341} from '../../worker/runtime-341/compiler.mjs';
import {mintVerifiedBootstrap341} from '../../worker/runtime-341/native-bootstrap.mjs';
import {checkedPrebid341} from '../support/runtime341-native-fixture.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {runtimeReadme3411} from '../../worker/runtime-3411/artifact-candidate.mjs';
const stamp='20261222_180000';
function legacyFunction(source){
 let result=null;function walk(n){if(!n||typeof n!=='object')return;if(n.type==='FunctionDeclaration'&&n.id.name==='wireLazyBtf'){assert.equal(result,null);result=source.slice(n.start,n.end);return;}for(const child of Object.values(n))if(Array.isArray(child))child.forEach(walk);else if(child&&typeof child==='object')walk(child);}
 walk(parse(source,{ecmaVersion:2015}));assert(result,'the default BTF observer is emitted');return result;
}
function probe(source,{retired=false}={}){
 const callbacks=[],requests=[],host={id:'ad-slot-3411-test'},slot={id:'owned-slot'};
 const context={window:{adSlots:{P1:slot}},Object,Array,normalizePx:()=>350,isMobile:()=>false,LAZY_PREFETCH_PIXELS_MOBILE:350,LAZY_PREFETCH_PIXELS_DESKTOP:350,LAZY_THRESHOLD:0,LAZY_DISPLAY_IN_VIEW_PCT:50,
  HAS_PREBID:false,BIDDERS:[],STICKY_TARGET_ID:'',STICKY_TOP_TARGET_ID:'',adLazyRule:()=>null,getUnitConfigById:()=>({type:'BTF'}),
  _adPublisher:{element:()=>host,codeForElement:el=>el===host&&!retired?'P1':null},
  IntersectionObserver:function(fn){callbacks.push(fn);this.observe=()=>{};this.unobserve=()=>{};},
  fetchBidsAndRefresh:slots=>requests.push(...slots),log(){},setTimeout(){},_adReady:{dispatch:(_service,slots)=>requests.push(...slots)},googletag:{cmd:{push:fn=>fn()},pubads:()=>({})},applyHbVerTargetingForSlots(){},
 };
 vm.runInNewContext(legacyFunction(source)+'\nwireLazyBtf();',context);
 for(const fn of callbacks)fn([{target:host,isIntersecting:true,intersectionRatio:1}],{unobserve(){}});
 return {requests,slot};
}
for(const mode of ['native','extended-gam'])test('Automatic BTF resolves the native child to its current logical owner in '+mode,async()=>{
 const snapshot=bidCacheSite({takeOver:mode==='extended-gam'}),config=JSON.parse(snapshot.config.config_json);config.enablePrebid=mode==='native';snapshot.config.config_json=JSON.stringify(config);snapshot.units.find(u=>u.code==='P1').type='BTF';
 snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:800,refresh:{enabled:false}})}];const original=structuredClone(snapshot);
 const input=previewInput(snapshot,descriptor,stamp),old=oldInput(snapshot,oldDescriptor,stamp);assert.equal(compilationInput3411(input).mode.projection,mode);assert.deepEqual(input.lazyRules,{});
 let token,oldToken;if(config.enablePrebid){const proof=await checkedPrebid341(snapshot);bindNativeVersion3411(input,proof.prebid.report.build.version);bindNativeVersion341(old,proof.prebid.report.build.version);const req=prebidRequirements(input,undefined,proof.prebid.report.build.version);token=await mintVerifiedBootstrap3411(input,proof.prebid,req);oldToken=await mintVerifiedBootstrap341(old,proof.prebid,req);}
 const current=compileRuntime3411(input,token).adsJs,prior=compileRuntime341(old,oldToken).adsJs;
 const before=probe(prior),after=probe(current),stale=probe(current,{retired:true});assert.deepEqual(before.requests,[],'3.41.0 demonstrates the regression on the same default path');assert.deepEqual(after.requests,[after.slot]);assert.deepEqual(stale.requests,[],'a retired child cannot trigger a replacement slot request');assert.deepEqual(snapshot,original);
});
test('3.41.1 ordinary GAM-only compilation retains the qualified 3.40.1 path',()=>{
 const snapshot=bidCacheSite(),config=JSON.parse(snapshot.config.config_json);config.enablePrebid=false;snapshot.config.config_json=JSON.stringify(config);const input=previewInput(snapshot,descriptor,stamp);assert.equal(compilationInput3411(input).mode.projection,'gam-only');const js=compileRuntime3411(input).adsJs;assert(!js.includes('createSdkLease3411'));assert(!js.includes('createPublisher3411'));assert(js.includes('ad-runtime-3.41.1'));
});
test('generated operational instructions are complete and accurate for both modes',()=>{
 for(const enabled of [false,true]){
  const text=runtimeReadme3411(descriptor,enabled,enabled?'native':'gam-only');
  for(const term of ['__AD_CMP.snapshot()','__AD_REVENUE.snapshot()','zero-width','Duplicated publisher IDs','refresh batch window','Sticky pauses','publisher-integration.csv','adsKeywords','articleTags','enabled:false'])assert(text.includes(term),term);
  assert(!text.includes('only effective public settings'));assert(!text.includes('upload only ads.min.js'));
  if(enabled){assert(text.includes('SSPs that report adUnitCode'));assert(text.includes('three seconds'));assert(text.includes('before the native auction and again after it'));}
  else{assert(text.includes('GAM / AdX only'));assert(text.includes('No prebid.js file is needed'));assert(!text.includes('before the native auction'));assert(!text.includes('If Prebid fails'));}
 }
});
