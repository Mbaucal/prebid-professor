import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {canonicalSources} from '../../.generated/browser-canonical-source.mjs';
import {packageTestModel,verifiedPackageTestModel,renderPackageTestPage} from '../../worker/site-runtime/test-page.mjs';
import {installHtml341TestContext,readHtml341PreviewCapabilities,testPageUnitForSlot} from '../../worker/site-runtime/test-page-client.mjs';
import {createSdkLease341} from '../../worker/runtime-341/browser-sdk-lease.mjs';
import {testPage341Files,reindex341} from '../support/site-test-page341-fixture.mjs';
const model=fixture=>verifiedPackageTestModel(fixture.files,'site341','saved341',{sourceKind:fixture.manifest.kind==='builtin-runtime-release'?'release':'candidate'});

test('341 archived native and extended configurations keep L, D and exact GAM path separate',async()=>{
  for(const prebid of [false,true]){
    const fixture=await testPage341Files({prebid,projection:prebid?'native':'extended-gam'}),before=fixture.files['ads.min.js'].slice(),result=await model(fixture);
    assert.deepEqual(result.units.map(unit=>[unit.id,unit.logicalId,unit.domId,unit.expectedGamPath]),[['SavedL','SavedL','authored-D','/987/custom/exact']]);assert.equal(result.cmpLifecycleStartup,true);assert.equal(result.managedDisplay,undefined);
    assert.deepEqual(Buffer.from(result.assets.ads,'base64'),Buffer.from(before));assert.deepEqual(Buffer.from(result.assets.prebid||'','base64'),Buffer.from(fixture.files['prebid.js']||[]));
    const html=renderPackageTestPage(result);assert(html.includes('id="authored-D" class="wrapperAd"'));assert(!html.includes('id="SavedL" class="wrapperAd"'));assert.equal(Boolean(result.nativeBootstrap),prebid);
  }
  const off=await model(await testPage341Files());assert.equal(off.units[0].id,'SavedL');assert.equal(off.units[0].domId,'authored-D');assert.equal(off.nativeBootstrap,null);assert(!renderPackageTestPage(off).includes("<script>Object.defineProperty(window,'__AD_PREVIEW_SDK_FACTORY_341'"));
});

test('341 requires a registered pin, route-owned lineage and byte-exact complete inventory',async()=>{
  const fixture=await testPage341Files({prebid:true});assert.throws(()=>packageTestModel(fixture.files,'site341','saved341'),/verified archived bytes/);assert.throws(()=>packageTestModel(fixture.files,'site341','saved341',{}),/verified archived bytes/);
  await assert.rejects(verifiedPackageTestModel(fixture.files,'site341','saved341',{sourceKind:'candidate'}),/candidate lineage/);
  const candidate=await testPage341Files({sourceKind:'candidate'});assert.equal((await model(candidate)).html341,true);
  for(const change of [
    f=>{f.config.runtime={...f.config.runtime,runtimeSha256:'0'.repeat(64)};f.manifest.runtime=f.config.runtime;reindex341(f);},
    f=>{f.files['ads.min.js'][0]^=1;},
    f=>{f.files['extra.js']=new Uint8Array([1]);},
    f=>{f.manifest.mode.effectivePrebid=false;f.files['manifest.json']=new TextEncoder().encode(JSON.stringify(f.manifest));},
  ]){const altered=await testPage341Files({prebid:true});change(altered);await assert.rejects(model(altered));}
  const sri=await testPage341Files({prebid:true});sri.config.nativeBootstrap.integrity='sha384-'+'A'.repeat(64);sri.manifest.nativeBootstrap=sri.config.nativeBootstrap;reindex341(sri);await assert.rejects(model(sri),/integrity differs/);
});

test('inactive OFF accepts zero inventory while ordinary empty packages remain invalid',async()=>{
  const inactive=await model(await testPage341Files({projection:'extended-gam',inactive:true}));assert.equal(inactive.inactive,true);assert.deepEqual(inactive.units,[]);assert.equal(inactive.assets.prebid,null);const html=renderPackageTestPage(inactive);assert(html.includes('GPT and Prebid stay off'));assert(!html.includes("<script>Object.defineProperty(window,'__AD_PREVIEW_SDK_FACTORY_341'"));
  const invalid=await testPage341Files({projection:'extended-gam',inactive:true});invalid.manifest.mode.inactiveFormats=[];reindex341(invalid);await assert.rejects(model(invalid),/empty inventory/);
  const mismatch=await testPage341Files({projection:'extended-gam',inactive:true});mismatch.config.publisherBindings['inactive-D'].code='DifferentL';reindex341(mismatch);await assert.rejects(model(mismatch),/inactive formats differ/);
});

test('verification snapshots bytes before hashing and refuses ambiguous public D bindings',async()=>{
  const fixture=await testPage341Files({prebid:true}),original=fixture.files['ads.min.js'].slice(),sdk=fixture.files['prebid.js'].slice(),pending=model(fixture);
  fixture.files['ads.min.js'].fill(0);fixture.files['prebid.js'].fill(0);const result=await pending;
  assert.deepEqual(Buffer.from(result.assets.ads,'base64'),Buffer.from(original));assert.deepEqual(Buffer.from(result.assets.prebid,'base64'),Buffer.from(sdk));
  const duplicate=await testPage341Files();duplicate.config.core.explicitUnits.push({...duplicate.config.core.explicitUnits[0],id:'second-D'});duplicate.config.publisherBindings['second-D']={...duplicate.config.publisherBindings['authored-D'],domId:'second-D'};reindex341(duplicate);await assert.rejects(model(duplicate),/ambiguous/);
});

test('canonical SDK factory is emitted raw outside the client bundle and constructs an idle private context only',async()=>{
  const fixture=await testPage341Files({prebid:true}),result=await model(fixture),html=renderPackageTestPage(result),canonical=canonicalSources['worker/runtime-341/browser-sdk-lease.mjs'].createSdkLease341;
  assert(html.includes('value:('+canonical+'),writable:false,configurable:false}'));assert.equal(canonical,Function.prototype.toString.call(createSdkLease341));
  const win={URL,location:{href:'https://preview.invalid/api/sites/site341/releases/saved341/test'},atob};
  const source=html.match(/<script>(Object\.defineProperty\(window,'__AD_PREVIEW_SDK_FACTORY_341'.*?)<\/script>/s)[1];vm.runInNewContext(source,{window:win});
  assert.equal(Function.prototype.toString.call(win.__AD_PREVIEW_SDK_FACTORY_341),canonical);
  const lease=installHtml341TestContext(win,result),context=Object.getOwnPropertyDescriptor(win,'__AD_AB_SDK_341');
  assert.equal(context.writable,false);assert.equal(context.configurable,false);assert(Object.isFrozen(context.value));assert(Object.isFrozen(context.value.descriptor.requiredModules));
  assert.deepEqual(Object.keys(context.value).sort(),['schemaVersion','runtimeId','descriptor','owner','rootLease','baseUrl','nonce'].sort());assert.equal(context.value.rootLease,lease);assert.equal(lease.snapshot().status,'idle');assert.equal(lease.snapshot().requests,0);assert.equal(win.pbjs.que.length,1);assert.equal(win.pbjs.libLoaded,undefined);assert.equal(win.googletag,undefined);assert.equal(context.value.assetBytes,undefined);
  assert.throws(()=>installHtml341TestContext(win,result),/already exists/);
  const off={};assert.equal(installHtml341TestContext(off,{html341:true,nativeBootstrap:null}),null);assert.equal(Object.keys(off).length,0);
});

test('isolated preview queues native no-storage policy without calling or adopting a foreign SDK',async()=>{
  const result=await model(await testPage341Files({prebid:true}));let status='idle',configured=0,current;
  const lease={snapshot:()=>({status}),owns:pb=>status==='ready'&&pb===current};
  const win={location:{href:'https://preview.invalid/test'},atob};
  Object.defineProperty(win,'__AD_PREVIEW_SDK_FACTORY_341',{value:()=>lease});
  installHtml341TestContext(win,result);current=win.pbjs;const callback=current.que[0];
  current.setConfig=value=>{assert.deepEqual(value,{deviceAccess:false});configured++;};current.getConfig=()=>false;
  callback();assert.equal(configured,0);status='loading';callback();assert.equal(configured,1);
  status='ready';assert.equal(readHtml341PreviewCapabilities(win,lease).policy,'applied');
  win.pbjs={setConfig(){throw Error('foreign method called');}};callback();assert.equal(configured,1);
  assert.equal(readHtml341PreviewCapabilities(win,lease).policy,'pending-or-unavailable');
  for(const pb of [{libLoaded:true,que:[]},{que:[],setConfig(){throw Error('foreign called');}},Object.create({requestBids(){}})]){
    const other={...win,pbjs:pb};Object.defineProperty(other,'__AD_PREVIEW_SDK_FACTORY_341',{value:()=>{throw Error('factory must stay untouched');}});
    assert.throws(()=>installHtml341TestContext(other,result),/foreign/);assert.equal(other.pbjs,pb);
  }
});

test('isolated capability policy precedes an existing native command queue without replacing its callbacks',async()=>{
  const result=await model(await testPage341Files({prebid:true}));let status='idle',applied=false;
  const observed=[],first=()=>{assert.equal(applied,true);observed.push('first');},second=()=>observed.push('second'),queue=[first,second];
  const win={location:{href:'https://preview.invalid/test'},atob,pbjs:{que:queue}};
  Object.defineProperty(win,'__AD_PREVIEW_SDK_FACTORY_341',{value:()=>({snapshot:()=>({status})})});
  installHtml341TestContext(win,result);assert.equal(win.pbjs.que,queue);assert.equal(queue[1],first);assert.equal(queue[2],second);
  win.pbjs.setConfig=value=>{assert.deepEqual(value,{deviceAccess:false});applied=true;};status='loading';
  for(const callback of queue)callback();assert.deepEqual(observed,['first','second']);
});

test('N slot mapping requires its unique real host under authored D and leaves getters untouched',()=>{
  const outer={id:'authored-D',isConnected:true,contains(node){return node===host;}},host={id:'native-N',isConnected:true},foreign={id:'foreign',isConnected:true},nodes=[outer,host];
  const doc={querySelectorAll:()=>nodes},unit={id:'SavedL',logicalId:'SavedL',domId:'authored-D'},slot={getSlotElementId:()=>host.id};
  assert.equal(testPageUnitForSlot(slot,[unit],doc,true),'SavedL');assert.equal(slot.getSlotElementId(),'native-N');assert.equal(testPageUnitForSlot({getSlotElementId:()=>outer.id},[unit],doc,true),'SavedL');
  nodes.push({...host});assert.equal(testPageUnitForSlot(slot,[unit],doc,true),null);nodes.pop();host.isConnected=false;assert.equal(testPageUnitForSlot(slot,[unit],doc,true),null);host.isConnected=true;nodes.push(foreign);assert.equal(testPageUnitForSlot({getSlotElementId:()=>foreign.id},[unit],doc,true),null);
  assert.equal(testPageUnitForSlot({getSlotElementId:()=> 'Legacy'},[{id:'Legacy'}],{},false),'Legacy');
});
