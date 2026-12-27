import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {descriptor341,STAMP341} from '../support/runtime341-native-fixture.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {prepareInactive341,compileInactive341,createInactiveCandidate341,normalizeInactiveOutstream341} from '../../worker/runtime-341/inactive.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {sha256} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
const decode=bytes=>new TextDecoder().decode(bytes);
function fixture(){
  const snapshot=bidCacheSite({outstream:true}),config=JSON.parse(snapshot.config.config_json);
  snapshot.site.gam_path='/123,456/saved/';snapshot.units=snapshot.units.filter(unit=>unit.code==='P2');
  config.enablePrebid=false;
  config.runtimeControls.outstream.units.P2={format:'outstream'};
  config.runtimeControls.publisherCompatibility={schemaVersion:1,enabled:true,sendPosition:true,units:{P2:{domId:'authored-video',gamCode:'saved-video'}}};
  config.userSync={syncEnabled:true,userIds:[{name:'id5Id',params:{partner:2039}}]};
  snapshot.config.config_json=JSON.stringify(config);
  // Incomplete dormant activation is saved intent, never a serving proof.
  snapshot.bidders[0].params_json='{unfinished';
  return snapshot;
}
function change(snapshot,callback){const config=JSON.parse(snapshot.config.config_json);callback(config);snapshot.config.config_json=JSON.stringify(config);return snapshot;}
const prepared=snapshot=>prepareInactive341(snapshot,descriptor341,STAMP341);
const args=snapshot=>({snapshot,pin:pinRuntime(descriptor341,{allowPreview:true}),buildTimestamp:STAMP341});
test('pure video OFF owns exact eleven files, original snapshot digest and effective no-request projection',async()=>{
  const snapshot=fixture(),original=structuredClone(snapshot),input=prepared(snapshot),result=await createInactiveCandidate341(args(snapshot),input);
  assert.deepEqual(snapshot,original);assert.equal(Object.keys(result.files).length,11);
  assert.deepEqual(Object.keys(result.files).sort(),['README.txt','ads.js','ads.min.js','config.json','div-export.csv','gam-reporting.json','implementation.html','manifest.json','min-height.css','publisher-integration.csv','sticky.css']);
  assert.deepEqual(result.manifest.mode,{schemaVersion:1,requestedPrebid:false,effectivePrebid:false,projection:'extended-gam',inactiveFormats:['P2']});
  assert.equal(result.manifest.configHash,await digest(original));assert.equal(result.manifest.nativeBootstrap,null);
  const config=JSON.parse(decode(result.files['config.json']));assert.deepEqual(config.core.explicitUnits,[]);assert.equal(config.options.enablePrebid,false);
  assert.deepEqual(config.publisherBindings,{'authored-video':{code:'P2',domId:'authored-video',gamPath:'/123,456/saved/saved-video',position:'P2'}});
  assert.equal(config.nativeBootstrap,null);assert.equal(config.prebidBuild,null);assert.deepEqual(config.core.bidders,[]);assert.deepEqual(config.core.userSync.userIds,[]);
  assert(!decode(result.files['config.json']).includes('unfinished'));assert(!decode(result.files['config.json']).includes('2039'));
  const implementation=decode(result.files['implementation.html']);assert.deepEqual([...implementation.matchAll(/<script[^>]*src="([^"]+)"/g)].map(match=>match[1]),['./ads.min.js']);
  assert.equal(decode(result.files['div-export.csv']),'ad_unit,type,html\n');
  assert(decode(result.files['publisher-integration.csv']).includes('"P2","authored-video","/123,456/saved/saved-video","P2"'));
  for(const[name,proof]of Object.entries(result.manifest.files)){assert.equal(result.files[name].byteLength,proof.byteSize);assert.equal(await sha256(result.files[name]),proof.sha256);}
});
test('both unchanged programs initialize diagnostics without SDK, GPT, DOM or network access',async()=>{
  const snapshot=fixture(),result=await createInactiveCandidate341(args(snapshot),prepared(snapshot));
  for(const name of ['ads.js','ads.min.js']){
    const source=decode(result.files[name]);parse(source,{ecmaVersion:2015});
    let calls=0;const context={window:{}};
    for(const key of ['document','googletag','pbjs','fetch','XMLHttpRequest','Image','setTimeout','setInterval'])Object.defineProperty(context,key,{get(){calls++;throw Error('Unexpected '+key);}});
    vm.createContext(context);vm.runInContext(source,context);assert.equal(calls,0);
    const snapshot=context.window.__AD_RUNTIME_DIAGNOSTICS.snapshot();assert.equal(snapshot.status,'inactive');assert.equal(snapshot.activeUnits,0);assert.equal(snapshot.configuredUnits,1);assert.equal(snapshot.prebidEnabled,false);
    snapshot.inactiveFormats.push('tamper');assert.equal(context.window.__AD_RUNTIME_DIAGNOSTICS.snapshot().inactiveFormats.length,1);
    assert.equal(context.window.ADOPS_SITE_ID,'bc-site');assert.equal(context.window.ADOPS_GENERATOR_PROFILE,'ad-runtime-3.41.0');
    const owned=context.window.__AD_RUNTIME_DIAGNOSTICS;vm.runInContext(source,context);assert.equal(context.window.__AD_RUNTIME_DIAGNOSTICS,owned);assert.equal(calls,0);
  }
});
test('existing valid runtime and foreign diagnostic ownership are preserved',()=>{
  const source=compileInactive341(prepared(fixture())).adsJs;
  const window={ADS_BUILD_TS:'20260101_000000',ADOPS_RELEASE:'20260101_000000',ADOPS_SITE_ID:'foreign-site',ADOPS_GENERATOR_PROFILE:'foreign-profile'};
  vm.runInNewContext(source,{window});assert.equal(window.ADOPS_SITE_ID,'foreign-site');assert.equal(window.__AD_RUNTIME_STARTED,undefined);
  const foreign={snapshot(){return 'foreign';}},other={__AD_RUNTIME_DIAGNOSTICS:foreign};vm.runInNewContext(source,{window:other});assert.equal(other.__AD_RUNTIME_DIAGNOSTICS,foreign);
});
test('forged, mutated and wrong-pin inputs fail closed',async()=>{
  const snapshot=fixture(),input=prepared(snapshot);
  assert.throws(()=>compileInactive341(structuredClone(input)),/unchanged validated/);
  input.options.enablePrebid=true;assert.throws(()=>compileInactive341(input),/unchanged validated/);
  await assert.rejects(createInactiveCandidate341({...args(snapshot),pin:{...args(snapshot).pin,runtimeSha256:'b'.repeat(64)}},prepared(snapshot)),/Pinned runtime changed/);
  await assert.rejects(createInactiveCandidate341({...args(snapshot),prebid:{}},prepared(snapshot)),/cannot attach/);
  const changed=structuredClone(snapshot);changed.site.name='changed';await assert.rejects(createInactiveCandidate341(args(changed),prepared(snapshot)),/configuration changed/);
});
test('input mutation during asynchronous generation cannot mint a candidate',async()=>{
  const snapshot=fixture(),input=prepared(snapshot),promise=createInactiveCandidate341(args(snapshot),input);
  input.core.siteId='mutated';await assert.rejects(promise,/unchanged validated/);
});
test('mixed or active inventory and invalid GAM/maps cannot enter the all-inactive path',()=>{
  for(const mutate of [
    snapshot=>change(snapshot,config=>{config.enablePrebid=true;}),
    snapshot=>change(snapshot,config=>{config.runtimeControls.outstream.units.P2.format='banner-outstream';}),
    snapshot=>change(snapshot,config=>{config.runtimeControls.outstream.units.P2.format='banner';}),
    snapshot=>change(snapshot,config=>{config.runtimeControls.sticky.bottomAdUnitId='P2';}),
    snapshot=>change(snapshot,config=>{config.runtimeControls.takeOver={enabled:true};}),
    snapshot=>{snapshot.maps=[];},snapshot=>{snapshot.site.gam_path='/';},snapshot=>{snapshot.site.gam_path='/123/saved//bad';},
  ]){const snapshot=fixture();mutate(snapshot);assert.throws(()=>prepared(snapshot));}
});
test('network-root and MCM prefixes retain their saved GAM path without requiring a parent ad unit',()=>{
  for(const path of ['/999','/999/','/999,123/']){
    const snapshot=fixture();snapshot.site.gam_path=path;
    assert.equal(prepared(snapshot).publisherBindings['authored-video'].gamPath,path.replace(/\/?$/,'/')+'saved-video');
  }
});
test('dormant outstream validation supports mixed saved intent but refuses explicitly malformed values',()=>{
  const snapshot=fixture();change(snapshot,config=>{config.runtimeControls.outstream.units.P2={format:'banner-outstream',partner:{activationConfirmed:false}};});
  assert.equal(normalizeInactiveOutstream341(snapshot).units.P2.partner.activationConfirmed,false);
  for(const row of [{format:'wrong'},{format:'outstream',playerSize:[0,300]},{format:'outstream',minDuration:40,maxDuration:30},{format:'outstream',partner:{activationConfirmed:'yes'}},{format:'outstream',cacheUrl:'http://cache.invalid/'},{format:'banner',playerSizing:'stretch'}]){
    const changed=change(fixture(),config=>{config.runtimeControls.outstream.units.P2=row;});assert.throws(()=>normalizeInactiveOutstream341(changed));
  }
});
test('configuration accessors, sparse arrays, unsupported prototypes and cycles are refused without executing getters',()=>{
  let calls=0;const getter=fixture();Object.defineProperty(getter.site,'name',{enumerable:true,get(){calls++;return 'executed';}});assert.throws(()=>prepared(getter),/unsupported property/);assert.equal(calls,0);
  const sparse=fixture();sparse.extra=[,1];assert.throws(()=>prepared(sparse),/holes/);
  const prototype=fixture();prototype.extra=new Date();assert.throws(()=>prepared(prototype),/plain JSON/);
  const cycle=fixture();cycle.extra=cycle;assert.throws(()=>prepared(cycle),/plain JSON/);
});
