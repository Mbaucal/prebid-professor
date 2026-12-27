import assert from 'node:assert/strict';
import test from 'node:test';
import {descriptor as previous} from '../../.generated/runtime-3401-manifest.mjs';
import {previewInput as previousInput} from '../../worker/runtime-3401/snapshot.mjs';
import {previewInput,compilationInput341} from '../../worker/runtime-341/snapshot.mjs';
import {compileRuntime341} from '../../worker/runtime-341/compiler.mjs';
import {compileRuntime3401} from '../../worker/runtime-3401/compiler.mjs';
import {prebidRequirements} from '../../worker/runtime-341/prebid-requirements.mjs';
import {createArtifactBuilder341} from '../../worker/runtime-341/artifact-candidate.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {publisherSnapshot,genericSnapshot,STAMP} from '../support/runtime339-fixtures.mjs';
const descriptor={...previous,id:'ad-runtime-3.41.0',version:'3.41.0',codeSha256:'a'.repeat(64),capabilities:[...previous.capabilities,'dual-mode-html']};
const decode=x=>new TextDecoder().decode(x);
test('OFF display/Sticky uses exact qualified 3.40.1 behavior with only owned identity changed',()=>{
 for(const snapshot of [publisherSnapshot('alo'),publisherSnapshot('biz'),genericSnapshot()]){
  const saved=structuredClone(snapshot),a=previousInput(snapshot,previous,STAMP),b=previewInput(snapshot,descriptor,STAMP);
  const source=compileRuntime3401(a).adsJs,next=compileRuntime341(b).adsJs;
  assert.equal(next,source.replace('"ad-runtime-3.40.1"','"ad-runtime-3.41.0"'));
  assert.deepEqual(snapshot,saved);
  assert.deepEqual(b.options,a.options);assert.deepEqual(b.revenueOptimization,a.revenueOptimization);
  assert.equal(prebidRequirements(b).required,false);
  assert.throws(()=>compileRuntime341({...b}),/validated snapshot/);
 }
});
test('OFF retains requested native-only policies in the original snapshot; effective policies are inactive',()=>{
 const snapshot=genericSnapshot(),config=JSON.parse(snapshot.config.config_json);
 Object.assign(config.runtimeControls,{keywordGate:{enabled:true,key:'category',values:['News'],pauseRefresh:true},bidViewability:{enabled:true,firePixels:true},dynamicFloors:{enabled:true,endpoint:'https://publisher.fixture.invalid/floors.json'}});
 snapshot.config.config_json=JSON.stringify(config);const saved=structuredClone(snapshot),input=previewInput(snapshot,descriptor,STAMP),value=compilationInput341(input);
 assert.deepEqual(snapshot,saved);assert.deepEqual(value.originalSnapshot,saved);
 assert.equal(value.config.runtimeControls.keywordGate.enabled,false);
 assert.deepEqual(value.config.runtimeControls.bidViewability,{enabled:false,firePixels:false});
 assert.equal(value.config.runtimeControls.dynamicFloors.enabled,false);
 assert.equal(prebidRequirements(input).required,false);
 assert.throws(()=>previewInput({...snapshot,config:{config_json:JSON.stringify({...config,runtimeControls:{...config.runtimeControls,bidViewability:{enabled:false,firePixels:true}}})}},descriptor,STAMP),/Enable bid viewability/);
});
test('OFF original candidate inventory and raw requested snapshot lineage remain distinct from effective config',async()=>{
 const snapshot=genericSnapshot(),config=JSON.parse(snapshot.config.config_json);config.runtimeControls.keywordGate={enabled:true,key:'category',values:['News']};snapshot.config.config_json=JSON.stringify(config);
 const saved=structuredClone(snapshot),result=await createArtifactBuilder341(descriptor)({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:STAMP});
 assert.deepEqual(snapshot,saved);assert.equal(Object.keys(result.files).length,11);assert(!result.files['prebid.js']);assert(!result.files['deals-plan.json']);
 assert.equal(result.manifest.configHash,await digest(snapshot));assert.deepEqual(result.manifest.mode,{schemaVersion:1,requestedPrebid:false,effectivePrebid:false,projection:'gam-only',inactiveFormats:[]});
 const output=JSON.parse(decode(result.files['config.json']));assert.equal(output.nativeBootstrap,null);assert.equal(result.manifest.nativeBootstrap,null);assert.equal(output.options.enablePrebid,false);
 assert(!decode(result.files['ads.js']).includes('__AD_SDK_LEASE_341'));
 assert(!JSON.stringify(output).includes('"enabled":true,"key":"category"'));
});
test('OFF preserves every native-only saved preference while generating only effective GAM settings',async()=>{
 const snapshot=genericSnapshot(),config=JSON.parse(snapshot.config.config_json);
 config.prebidBidCache={enabled:true,maxBidAgeSeconds:75,positionOverrides:{Rectangle:true}};config.adaptiveAuctionTimeout={enabled:true};config.userSync={userIds:[{name:'id5Id',params:{partner:0}}]};
 Object.assign(config.runtimeControls,{floors:{enabled:true,currency:'USD',hardFloor:0.25,bidderFloors:{openx:0.2},rules:{}},currencyConversion:{enabled:true},schain:{enabled:true,nodes:[{asi:'ssp.invalid',sid:'saved-account',hp:1}]},
 bidderRules:{schemaVersion:1,enabled:true,rules:[{id:'saved',name:'Saved',enabled:true,bidder:'openx',positions:['Rectangle'],countries:{mode:'all',values:[],unknown:'allow'},devices:['desktop']}]},
 contextualSignals:{schemaVersion:1,enabled:true,sourceKey:'category',gam:{enabled:true},bidders:[{bidder:'openx',taxonomy:'iab-content-2.2'}],mappings:[]},keywordGate:{enabled:true,key:'category',values:['Promotion'],pauseRefresh:true},bidViewability:{enabled:true,firePixels:true},dynamicFloors:{enabled:true,endpoint:'https://model.fixture.invalid/data.json'}});
 snapshot.bidders=[{bidder:'openx',enabled:1,params_json:'incomplete inactive SSP parameters',account_json:'incomplete inactive account'}];snapshot.overrides=[{bidder:'openx',enabled:1,scope_type:'adunit',scope_key:'Rectangle',params_json:'incomplete inactive override'}];snapshot.config.config_json=JSON.stringify(config);const original=structuredClone(snapshot),input=previewInput(snapshot,descriptor,STAMP),value=compilationInput341(input);
 assert.deepEqual(value.originalSnapshot,original);assert.equal(input.adaptiveAuctionTimeout.enabled,false);assert.equal(input.bidCache,null);assert.deepEqual(input.bidderAccounts,[]);assert.equal(input.deals,null);assert.equal(input.bidderRules.enabled,false);assert.deepEqual(input.contextualSignals.bidders,[]);assert.equal(input.contextualSignals.gam.enabled,true);assert.equal(input.options.floors.enabled,false);assert.equal(input.options.currencyConversion.enabled,false);assert.equal(input.options.schain,undefined);assert.deepEqual(input.core.bidders,[]);assert.deepEqual(input.core.userSync.userIds,[]);
 const result=await createArtifactBuilder341(descriptor)({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:STAMP});assert.deepEqual(snapshot,original);assert.equal(Object.keys(result.files).length,11);assert(!result.files['prebid.js']);assert.equal(result.manifest.nativeBootstrap,null);assert.equal(prebidRequirements(input).required,false);
});
