import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import vm from 'node:vm';
import {parse} from 'acorn';
import * as plain from '../../worker/experiments/ab-loader-1.7.10.mjs';
import * as counted from '../../worker/experiments/ab-loader-1.7.11.mjs';
import registry from '../../worker/experiments/ab-loader-registry.json' with {type:'json'};
import {createSdkLease3412} from '../../worker/runtime-3412/browser-sdk-lease.mjs';
import {composeAbBundle,checkAbCompatibility,abTestIdentity,abGamIdentity} from '../../worker/experiments/ab-bundle.mjs';
import {html341SourceLineage} from '../../worker/experiments/html341-source.mjs';
import {html3411PackageFixture} from '../support/html3411-package-fixture.mjs';
import {describeCandidate} from '../../worker/runtime/draft-release-store.mjs';
import {PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE} from '../../shared/runtime-branding/public-contract-v1.mjs';
import {createAbTest,readAbTest} from '../../worker/experiments/ab-store.mjs';
import {memoryR2} from '../support/memory-r2.mjs';
import {pageCountingConfig} from '../support/ab-page-count-page.mjs';
import {validateAbMemoryMeasurement,previewAbMemoryMeasurements} from '../../worker/experiments/ab-measurement.mjs';
const encode=value=>new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value));
const decode=bytes=>new TextDecoder().decode(bytes),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const site='test-site';
// Registered loader identities are checked directly. Controlled admission arms
// below are synthetic; they are never native SDK or release qualification.
async function draft(label,{on=false,main=false,version='3.41.4-preview.2',sdk='sdk',descriptorChange=false,inactive=false,badInactive=false,inactiveGpt=false}={}){
 const f=html3411PackageFixture({prebidEnabled:on}),{files,manifest,config}=f;
 manifest.runtime.capabilities.push('neutral-publisher-output','consent-lifecycle','refresh-dispatch','revenue-optimization');manifest.runtime.capabilities.sort();
 manifest.runtime.runtimeVersion=version;manifest.runtime.runtimeId='ad-runtime-'+version;config.runtime=structuredClone(manifest.runtime);
 config.core={generatorProfileId:config.runtime.runtimeId,gamPath:'/123/site/',explicitUnits:inactive?[]:[{id:'AuthorDiv'}]};config.options.sticky={};config.consentLifecycle={mode:'recover',stallAfterMs:30000};config.revenueOptimization={scopes:{__DEFAULT__:{refreshBatchWindowMs:label==='A'?2000:250}}};
 if(inactive){manifest.mode.projection='extended-gam';manifest.mode.inactiveFormats=[badInactive?'OtherCode':'LogicalBanner'];}
 const source=`(function(){'use strict';if(window.__AD_RUNTIME_STARTED||existingAdRuntime(window))return;window.__AD_RUNTIME_STARTED={siteId:'test-site',version:'synthetic'};if(existingAdRuntime(window))return;${PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE}\nwindow.executedArm=${JSON.stringify(label)};window.armContext=window.__AD_AB_SDK_3414_PREVIEW2;})();`;
 files['ads.js']=files['ads.min.js']=encode(source);
 files['implementation.html']=encode('<script src="./'+(main?'ads.js':'ads.min.js')+'"></script>'+(inactive&&!inactiveGpt?'':'\n<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js" crossorigin="anonymous"></script>'));
 if(on){files['prebid.js']=encode('controlled static SDK bytes '+sdk);Object.assign(manifest.prebidBuild,{sha256:hash(files['prebid.js']),byteSize:files['prebid.js'].length,modules:['consentManagementTcf','tcfControl','pubmaticBidAdapter']});
  Object.assign(manifest.nativeBootstrap,{sha256:manifest.prebidBuild.sha256,byteSize:manifest.prebidBuild.byteSize,integrity:'sha384-'+createHash('sha384').update(files['prebid.js']).digest('base64'),requiredModules:descriptorChange?['consentManagementTcf','tcfControl','pubmaticBidAdapter']:['consentManagementTcf','tcfControl']});
  config.nativeBootstrap=structuredClone(manifest.nativeBootstrap);config.prebidBuild=structuredClone(manifest.prebidBuild);}
 if(main)config.enablePrebid=on;
 files['config.json']=encode(config);manifest.configHash=main?hash(files['config.json']):'b'.repeat(64);
 manifest.files=Object.fromEntries(Object.entries(files).filter(([name])=>name!=='manifest.json').map(([name,bytes])=>[name,{byteSize:bytes.length,sha256:hash(bytes)}]));
 let id;if(main){id='builtin-release-'+hash(encode(label+sdk));Object.assign(manifest,{kind:'builtin-runtime-release',completeRelease:true,releaseId:id,snapshotHash:'b'.repeat(64),prebidEnabled:on});}
 files['manifest.json']=encode(manifest);if(!main)id=(await describeCandidate(site,{files})).descriptor.releaseId;
 return {files,release:{id,...(main?{publisher_id:site,notes:label}:{siteId:site,note:label})},manifest,config};
}
const options={site,name:'HTML341 test',testId:'html341',trafficBPercent:50};
async function bundle(extra={}){return composeAbBundle({...options,a:await draft('A',extra),b:await draft('B',extra),...extra});}
function page(source,{foreign=false,registryConflict=false,nonce='root-nonce',selected='A'}={}){
 const scripts=[],timers=new Map();let serial=0;
 const tag={src:'https://publisher.invalid/path/ads.js',nonce,getAttribute:key=>key==='data-ad-gpt'?'after-wrapper':null};
 const document={currentScript:tag,baseURI:'https://publisher.invalid/',scripts:[],head:{appendChild(script){scripts.push(script);script.parentNode=this;},removeChild(script){scripts.splice(scripts.indexOf(script),1);}},createElement(){return {setAttribute(){}};}};
 const win={document,URL,location:{origin:'https://publisher.invalid',search:''},crypto:{getRandomValues(values){values.fill(selected==='B'?0xffffffff:0);return values;}},googletag:{cmd:[]},setTimeout(fn,ms){timers.set(++serial,{fn,ms});return serial;},clearTimeout(id){timers.delete(id);},Uint32Array};win.window=win;
 if(foreign)Object.defineProperty(win,'__AD_AB_SDK_3414_PREVIEW2',{value:Object.freeze({foreign:true}),writable:false,configurable:false});
 if(registryConflict)Object.defineProperty(win,'__AD_SDK_LEASE_3412',{value:Object.freeze({foreign:true}),writable:false,configurable:false});
 vm.createContext(win);vm.runInContext(source,win);return {win,document,scripts,timers};
}
test('new plain/counted templates retain canonical factory and immutable old templates',async()=>{
 for(const loader of [plain,counted]){parse(loader.AB_LOADER_TEMPLATE.replace('__AD_AB_CONFIG__','{}'),{ecmaVersion:2015});assert.equal(loader.AB_LOADER_TEMPLATE.split(createSdkLease3412.toString()).length,2);assert.equal(hash(loader.AB_LOADER_TEMPLATE),registry[loader.AB_LOADER_VERSION].sha256);}
 for(const version of ['1.6.2','1.7.2','1.7.3','1.7.4','1.7.5','1.7.6','1.7.7','1.7.8','1.7.9']){const old=await import('../../worker/experiments/ab-loader-'+version+'.mjs');assert.equal(hash(old.AB_LOADER_TEMPLATE),registry[version].sha256);}
});
for(const on of [false,true])for(const main of [false,true])test(`exact3414 ${on?'ON':'OFF'} ${main?'release':'candidate'} bundle binds lineage and preserves original arm bytes`,async()=>{
 const a=await draft('A',{on,main}),b=await draft('B',{on,main}),out=await composeAbBundle({...options,a,b});
 assert.equal(out.record.loader.version,'1.7.10');assert.deepEqual(abGamIdentity(out.record),{key:'VersionId',value:options.testId,label:'Version ID'});assert.equal(out.record.pageCounting,undefined);assert.equal(out.record.sources.A.sourceKind,main?'release':'candidate');assert.equal(out.record.sources.A.requestedSnapshotSha256,'b'.repeat(64));assert.equal(out.record.sources.A.effectiveConfigSha256,hash(a.files['config.json']));
 assert.deepEqual(out.files['r/'+a.release.id+'/ads.js'],a.files['ads.min.js']);assert.equal(Boolean(out.files['prebid.js']),on);assert.deepEqual(out.record.nativeBootstrap,a.config.nativeBootstrap);
 const original=abTestIdentity(out.record),changed=structuredClone(out.record);changed.sources.A.requestedSnapshotSha256='c'.repeat(64);assert.notEqual(abTestIdentity(changed),original);
});
test('counted3414 must be explicit and immutable store round-trips its new identity',async()=>{
 const a=await draft('A',{on:true}),b=await draft('B',{on:true}),out=await composeAbBundle({...options,a,b,pageCounting:pageCountingConfig()});assert.equal(out.record.loader.version,'1.7.11');assert.deepEqual(out.record.pageCounting,pageCountingConfig());assert.deepEqual(abGamIdentity(out.record),{key:'VersionId',value:options.testId,label:'Version ID'});
 const r2=memoryR2();const saved=await createAbTest(r2.bucket,{...options,a,b,pageCounting:pageCountingConfig(),actor:{email:'fixture@example.invalid'}});const read=await readAbTest(r2.bucket,site,saved.record.id);assert.deepEqual(read.record.sources,saved.record.sources);assert.deepEqual(read.record.nativeBootstrap,saved.record.nativeBootstrap);assert.deepEqual(read.record.pageCounting,pageCountingConfig());assert.deepEqual(abGamIdentity(read.record),{key:'VersionId',value:options.testId,label:'Version ID'});
});
test('mixed runtime/mode/SDK/descriptor pairs refuse before any bundle storage',async()=>{
 for(const pair of [[{}, {version:'3.41.2'}],[{}, {version:'3.40.1'}],[{on:true},{}],[{on:true},{on:true,sdk:'different'}],[{on:true},{on:true,descriptorChange:true}]]){
  const a=await draft('A',pair[0]),b=await draft('B',pair[1]);const result=await checkAbCompatibility({...options,a,b});assert.equal(result.compatible,false);await assert.rejects(composeAbBundle({...options,a,b}));}
});
test('root ownership is captured before arm execution but SDK is never fetched until caller ensure',async()=>{
 const out=await bundle({on:true}),p=page(decode(out.files['ads.js']));assert.equal(p.scripts.length,1);assert.match(p.scripts[0].src,/\/r\/builtin-draft-/);assert.equal(p.win.pbjs,undefined);
 const installed=Object.getOwnPropertyDescriptor(p.win,'__AD_AB_SDK_3414_PREVIEW2'),context=installed.value;assert.equal(installed.writable,false);assert.equal(installed.configurable,false);assert.equal(Object.isFrozen(context),true);assert.equal(context.baseUrl,'https://publisher.invalid/path/ads.js');assert.equal(context.nonce,'root-nonce');assert.equal(context.rootLease.snapshot().requests,0);
 const script=p.scripts[0];p.document.currentScript=script;vm.runInContext(decode(out.files[new URL(script.src).pathname.replace('/path/','')]),p.win);p.document.currentScript=null;script.onload();assert.equal(p.win.armContext,context);
 // Explicit simulated CMP permission; this is loader ownership QA, not a CMP or native runtime acceptance.
 const promise=context.rootLease.ensure();assert.equal(p.scripts.filter(s=>s.src==='https://publisher.invalid/path/prebid.js').length,1);assert.equal(p.scripts.at(-1).integrity,context.descriptor.integrity);assert.equal(p.scripts.at(-1).nonce,'root-nonce');
 Object.assign(p.win.pbjs,{libLoaded:true,version:context.descriptor.version,requestBids(){},setConfig(){},onEvent(){}});p.scripts.at(-1).onload();assert.equal((await promise).status,'ready');assert.equal(context.rootLease.owns(p.win.pbjs),true);
 p.win.pbjs={libLoaded:true};assert.equal(context.rootLease.owns(p.win.pbjs),false);
});
for(const flag of ['foreign','registryConflict'])test(`foreign ${flag} holds ON launch without overwrite or SDK/arm requests`,async()=>{
 const out=await bundle({on:true}),p=page(decode(out.files['ads.js']),{[flag]:true});assert.equal(p.scripts.length,0);assert.equal(p.win.AdVariant.snapshot().status,'sdk-ownership-conflict');if(flag==='foreign')assert.equal(p.win.__AD_AB_SDK_3414_PREVIEW2.foreign,true);
});
test('OFF root has no SDK/context/wait and launches directly',async()=>{
 const out=await bundle(),p=page(decode(out.files['ads.js']));assert.equal(p.scripts.length,1);assert.equal(p.win.__AD_AB_SDK_3414_PREVIEW2,undefined);assert.equal(p.win.__AD_SDK_LEASE_3412,undefined);assert.equal(p.win.pbjs,undefined);assert.equal([...p.timers.values()].some(timer=>timer.ms===3000),false);
});
test('source helper refuses candidate/release hash-kind confusion and SRI corruption',async()=>{
 const a=await draft('A',{on:true});assert.equal((await html341SourceLineage(a.files,a.manifest,a.config,'candidate')).requestedSnapshotSha256,'b'.repeat(64));
 await assert.rejects(html341SourceLineage(a.files,a.manifest,a.config,'release'));a.files['prebid.js']=encode('tampered');await assert.rejects(html341SourceLineage(a.files,a.manifest,a.config,'candidate'));
});
for(const main of [false,true])for(const count of [false,true])for(const selected of ['A','B'])test(`explicit inactive ${main?'release':'candidate'} ${count?'counted':'plain'} ${selected} finishes without SDK/GPT/request or library wait`,async()=>{
 const a=await draft('A',{inactive:true,main}),b=await draft('B',{inactive:true,main});
 const out=await composeAbBundle({...options,a,b,...(count?{pageCounting:pageCountingConfig()}:{})}),p=page(decode(out.files['ads.js']),{selected});
 assert.equal(out.record.arms.A.noRequests,true);assert.equal(out.record.arms.B.noRequests,true);assert.equal(out.record.prebid,null);assert.equal(out.record.nativeBootstrap,null);
 assert.equal(decode(out.files['implementation.html']).includes('data-ad-gpt='),false);assert.equal(decode(out.files['implementation.html']).includes('/tag/js/gpt.js'),false);
 const script=p.scripts[0];p.document.currentScript=script;vm.runInContext(decode(out.files[new URL(script.src).pathname.replace('/path/','')]),p.win);p.document.currentScript=null;script.onload();
 const state=p.win.AdVariant.snapshot();assert.equal(state.runtimeStarted,true);assert.equal(state.executionArm,selected);assert.equal(state.armStatus,'loaded');assert.equal(p.scripts.length,1);
 assert.equal(p.win.__AD_AB_SDK_3414_PREVIEW2,undefined);assert.equal(p.win.__AD_SDK_LEASE_3412,undefined);assert.equal(p.win.pbjs,undefined);assert.equal([...p.timers.values()].some(timer=>[3000,8000].includes(timer.ms)),false);
 assert.deepEqual(out.files['r/'+a.release.id+'/ads.js'],a.files['ads.min.js']);
});
for(const selected of ['A','B'])test(`mixed inactive/active OFF pair starts GPT only for active selected arm ${selected}`,async()=>{
 const a=await draft('A',{inactive:true}),b=await draft('B'),out=await composeAbBundle({...options,a,b}),p=page(decode(out.files['ads.js']),{selected});
 assert.equal(out.record.arms.A.noRequests,true);assert.equal(out.record.arms.B.noRequests,false);assert.match(decode(out.files['implementation.html']),/data-ad-gpt="after-wrapper"/);
 const script=p.scripts[0];p.document.currentScript=script;vm.runInContext(decode(out.files[new URL(script.src).pathname.replace('/path/','')]),p.win);p.document.currentScript=null;script.onload();
 assert.equal(p.win.AdVariant.snapshot().armStatus,'loaded');assert.equal(p.scripts.filter(script=>script.src==='https://securepubads.g.doubleclick.net/tag/js/gpt.js').length,selected==='B'?1:0);
});
test('inactive admission refuses missing binding coherence or an added native library tag',async()=>{
 for(const change of [{badInactive:true},{inactiveGpt:true}]){
  const a=await draft('A',{inactive:true,...change}),b=await draft('B',{inactive:true});await assert.rejects(composeAbBundle({...options,a,b}));
 }
});
for(const count of [false,true])test(`Preview2 ${count?'counted':'plain'} actual memory export retains its exact neutral reporting identity`,async()=>{
 const out=await bundle({inactive:true,...(count?{pageCounting:pageCountingConfig()}:{})});
 const p=page(decode(out.files['ads.js'])),script=p.scripts[0];p.document.currentScript=script;
 vm.runInContext(decode(out.files[new URL(script.src).pathname.replace('/path/','')]),p.win);p.document.currentScript=null;script.onload();
 const value=p.win.AdVariant.measurement();
 const plan={schemaVersion:1,kind:'tessera-ab-report-plan',id:'abm-'+'d'.repeat(64),site:value.site,experimentId:value.experimentId,testId:value.testId,
  recordSha256:'f'.repeat(64),zipSha256:out.record.bundle.zipSha256,loader:value.loader,trafficBPercent:value.trafficBPercent,
  arms:Object.fromEntries(['A','B'].map(side=>[side,{...value.arms[side],runtimeVersion:'3.41.4-preview.2',runtimeSha256:'b'.repeat(64)}])),prebidSha256:null,
  report:{networkCode:'123',inventoryPath:'/123/site/',startDate:'2026-12-25',endDate:'2026-12-25',currency:'EUR',timeZone:'Europe/Belgrade',revenueBasis:'net',revenueMetric:'total'},
  source:{savedPackageScopeVerified:true,gamReportSourceVerified:false},measurement:{collection:'disabled',coverage:'unknown',revenueReady:false},
  createdAt:value.createdAt,createdBy:'qa@example.invalid'};
 assert.equal(value.kind,'ad-ab-memory-measurement');assert.equal(value.loader.version,count?'1.7.11':'1.7.10');
 assert.equal(validateAbMemoryMeasurement(plan,value),value);
 const preview=previewAbMemoryMeasurements(plan,[value]);assert.equal(preview.kind,'ad-ab-memory-preview');
 assert.equal(preview.revenueReady,false);assert.equal(preview.coverage,'unknown');assert.equal(preview.winner,null);
 const changed=structuredClone(value);changed.loader.version='1.7.12';assert.throws(()=>validateAbMemoryMeasurement({...plan,loader:changed.loader},changed));
});
test('Preview3 arms have no reviewed A/B loader and are refused by name before any bundle',async()=>{
 for(const on of [false,true]){
  const a=await draft('A',{on,version:'3.41.4-preview.3'}),b=await draft('B',{on,version:'3.41.4-preview.3'});
  await assert.rejects(composeAbBundle({...options,a,b}),error=>error.code==='cmp-loader-unavailable'&&/Preview3 has no reviewed A\/B loader/.test(error.message));
  for(const loaderVersion of ['1.7.10','1.7.11'])await assert.rejects(composeAbBundle({...options,a,b,loaderVersion}),error=>error.code==='cmp-loader-unavailable');
  const mixed=await draft('B',{on});await assert.rejects(composeAbBundle({...options,a,b:mixed}),error=>error.code==='cmp-loader-unavailable');
 }
});
test('Preview4 arms have no reviewed A/B loader and are refused by name before any bundle',async()=>{
 for(const on of [false,true]){
  const a=await draft('A',{on,version:'3.41.4-preview.4'}),b=await draft('B',{on,version:'3.41.4-preview.4'});
  await assert.rejects(composeAbBundle({...options,a,b}),error=>error.code==='cmp-loader-unavailable'&&/Preview4 has no reviewed A\/B loader/.test(error.message));
  for(const loaderVersion of ['1.7.10','1.7.11'])await assert.rejects(composeAbBundle({...options,a,b,loaderVersion}),error=>error.code==='cmp-loader-unavailable');
  const mixed=await draft('B',{on});await assert.rejects(composeAbBundle({...options,a,b:mixed}),error=>error.code==='cmp-loader-unavailable');
 }
});
