import '../../worker/runtime-canonical/install-test-workspace.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {descriptor} from '../../.generated/runtime-3412-manifest.mjs';
import {canonicalSources} from '../../.generated/browser-canonical-source.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {createSdkLease3412} from '../../worker/runtime-3412/browser-sdk-lease.mjs';
import {verifiedPackageTestModel,renderPackageTestPage} from '../../worker/site-runtime/test-page.mjs';
import {installHtml341TestContext,readHtml341PreviewCapabilities} from '../../worker/site-runtime/test-page-client.mjs';
import {testPage341Files,reindex341} from '../support/site-test-page341-fixture.mjs';

// Controlled archived-package admission metadata uses the actual new registered
// pin and unchanged approved SDK bytes. This is not generated-runtime serving
// or native SDK qualification; construction must remain idle throughout.
async function fixture(prebid){
 const value=await testPage341Files({prebid,projection:prebid?'native':'extended-gam'});
 value.config.runtime=pinRuntime(descriptor,{allowPreview:true});value.manifest.runtime=structuredClone(value.config.runtime);
 reindex341(value);return value;
}
const model=value=>verifiedPackageTestModel(value.files,'site341','saved341',{sourceKind:'release'});
const win=()=>({URL,location:{href:'https://preview.invalid/api/sites/site341/releases/saved341/test'},atob});

test('3412 test page emits its exact raw canonical SDK factory outside the client bundle',async()=>{
 const value=await fixture(true),before=value.files['prebid.js'].slice(),result=await model(value),html=renderPackageTestPage(result);
 const canonical=canonicalSources['worker/runtime-3412/browser-sdk-lease.mjs'].createSdkLease3412;
 assert.equal(result.runtimeId,'ad-runtime-3.41.2');assert.equal(canonical,Function.prototype.toString.call(createSdkLease3412));
 assert(html.includes('value:('+canonical+'),writable:false,configurable:false}'));
 assert(!html.includes("Object.defineProperty(window,'__AD_PREVIEW_SDK_FACTORY_3411'"));
 assert.deepEqual(Buffer.from(result.assets.prebid,'base64'),Buffer.from(before));assert.deepEqual(value.files['prebid.js'],before);
 const page=win(),source=html.match(/<script>(Object\.defineProperty\(window,'__AD_PREVIEW_SDK_FACTORY_3412'.*?)<\/script>/s)[1];
 vm.runInNewContext(source,{window:page});assert.equal(Function.prototype.toString.call(page.__AD_PREVIEW_SDK_FACTORY_3412),canonical);
 const lease=installHtml341TestContext(page,result),context=Object.getOwnPropertyDescriptor(page,'__AD_AB_SDK_3412');
 assert.equal(context.writable,false);assert.equal(context.configurable,false);assert(Object.isFrozen(context.value));assert(Object.isFrozen(context.value.descriptor.requiredModules));
 assert.equal(context.value.runtimeId,'ad-runtime-3.41.2');assert.equal(context.value.rootLease,lease);assert.equal(lease.snapshot().status,'idle');assert.equal(lease.snapshot().requests,0);
 assert.equal(page.pbjs.que.length,1);assert.equal(page.pbjs.libLoaded,undefined);assert.equal(page.googletag,undefined);assert.equal(page.__AD_AB_SDK_3411,undefined);
 assert.throws(()=>installHtml341TestContext(page,result),/already exists/);
});
test('3412 extended OFF test page preserves authored hosts without emitting or installing an SDK factory',async()=>{
 const result=await model(await fixture(false)),html=renderPackageTestPage(result),page={};
 assert.equal(result.nativeBootstrap,null);assert.equal(result.assets.prebid,null);assert.equal(result.units[0].domId,'authored-D');assert.equal(result.units[0].logicalId,'SavedL');
 assert(!html.includes("Object.defineProperty(window,'__AD_PREVIEW_SDK_FACTORY_"));assert.equal(installHtml341TestContext(page,result),null);assert.deepEqual(page,{});
});
test('3412 requires its own immutable canonical factory and never adopts an older context',async()=>{
 const result=await model(await fixture(true)),page=win();
 Object.defineProperty(page,'__AD_PREVIEW_SDK_FACTORY_3411',{value:()=>{throw Error('Older factory must stay unused');}});
 assert.throws(()=>installHtml341TestContext(page,result),/saved SDK factory is unavailable/);assert.equal(page.pbjs,undefined);
});
test('3412 test context rejects foreign accessor, inherited and already-loaded SDK namespaces without calls',async()=>{
 const result=await model(await fixture(true));
 for(const make of [()=>Object.defineProperty(win(),'pbjs',{get(){throw Error('Getter must not run');}}),()=>Object.assign(win(),{pbjs:{libLoaded:true,que:[]}}),()=>Object.assign(win(),{pbjs:Object.create({requestBids(){throw Error('Foreign method must stay unused');}})})]){
  const page=make(),before=Object.getOwnPropertyDescriptor(page,'pbjs');
  Object.defineProperty(page,'__AD_PREVIEW_SDK_FACTORY_3412',{value:()=>{throw Error('Factory must remain unused');}});
  assert.throws(()=>installHtml341TestContext(page,result),/foreign/);assert.deepEqual(Object.getOwnPropertyDescriptor(page,'pbjs'),before);assert.equal(page.__AD_AB_SDK_3412,undefined);
 }
});
test('3412 no-storage queue is first, keeps saved callbacks and never configures a replaced foreign SDK',async()=>{
 const result=await model(await fixture(true));let phase='idle',configured=0,current,observed=[];
 const lease={snapshot:()=>({status:phase}),owns:pb=>phase==='ready'&&pb===current};
 const first=()=>observed.push('saved-first'),second=()=>observed.push('saved-second'),page={...win(),pbjs:{que:[first,second]}};
 Object.defineProperty(page,'__AD_PREVIEW_SDK_FACTORY_3412',{value:()=>lease});
 installHtml341TestContext(page,result);current=page.pbjs;
 assert.equal(current.que[1],first);assert.equal(current.que[2],second);assert.equal(current.que.length,3);
 const policy=current.que[0];current.setConfig=value=>{assert.deepEqual(value,{deviceAccess:false});configured++;};current.getConfig=()=>false;
 policy();assert.equal(configured,0);phase='loading';policy();assert.equal(configured,1);phase='ready';assert.equal(readHtml341PreviewCapabilities(page,lease).policy,'applied');
 first();second();assert.deepEqual(observed,['saved-first','saved-second']);
 page.pbjs={setConfig(){throw Error('Foreign SDK must not be configured');}};policy();assert.equal(configured,1);assert.equal(readHtml341PreviewCapabilities(page,lease).policy,'pending-or-unavailable');
});
