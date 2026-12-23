import '../../worker/runtime-canonical/install-test-workspace.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {changeSiteRuntime,siteRuntimeSettings,siteRuntimeResponse} from '../../worker/site-runtime/service.mjs';
import {runtimeCatalog,readPinnedSiteRuntime} from '../../worker/test-workspace/runtime-catalog.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {activatePrebidBuild} from '../../worker/prebid-builds.ts';
import {runtimeReadme3412} from '../../worker/runtime-3412/artifact-candidate.mjs';
import {configurationErrorMessage} from '../../worker/runtime-3412/configuration-error.mjs';

const site='audit-site',actor='3412-setup@fixture.invalid';
const descriptor=runtimeCatalog.find(row=>row.version==='3.41.2');
// TEST retains historical pins even when it does not offer those integrations.
const pin=version=>pinRuntime(runtimeCatalog.find(row=>row.version===version)??runtimeReleaseHistory.find(row=>row.version===version),{allowPreview:true});
const snapshot=f=>readPreviewSnapshot(f.env.DB.withSession('first-primary'),site,{includePrebid:true});
async function fixture(){
 const f=adminAuditStore({config:{enablePrebid:false,userSync:false}});
 const c=f.readConfig();c.builtinRuntimeSelection={schemaVersion:1,runtime:pin('3.40.1'),prebid:null};
 c.runtimeControls.floors={enabled:false,currency:'EUR',hardFloor:0.04};
 c.keep={branding:{center:false},articleTags:['news','culture']};f.writeConfig(c);
 const key='publishers/'+site+'/prebid-builds/audit-prebid/prebid.js';
 f.sqlite.prepare('UPDATE prebid_builds SET file_key=?').run(key);
 f.objects.set(key,f.objects.get('audit/prebid.js'));f.metadata.set(key,f.metadata.get('audit/prebid.js'));
 f.env.BUILDS.head=async name=>f.objects.has(name)?{size:f.objects.get(name).length,customMetadata:f.metadata.get(name)}:null;
 return f;
}
async function choose(f,enabled,version='3.41.2',action='setup'){
 return changeSiteRuntime(f.env,site,actor,{action,revision:await digest(await snapshot(f)),runtime:pin(version),allowPreview:true,...(action==='setup'?{enablePrebid:enabled}:{})});
}
async function refuseWithoutWrites(f,enabled,pattern){
 const before=await snapshot(f),audit=f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all(),configRow=f.sqlite.prepare('SELECT * FROM publisher_configs').all();
 await assert.rejects(choose(f,enabled),pattern);
 assert.deepEqual(await snapshot(f),before);assert.deepEqual(f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all(),audit);assert.deepEqual(f.sqlite.prepare('SELECT * FROM publisher_configs').all(),configRow);assert.deepEqual(f.log.puts,[]);
}
test('3412 validates actual OFF settings before CAS and preserves all rejected settings',async()=>{
 const f=await fixture();try{
  const c=f.readConfig();c.runtimeControls.adPositions={P1:{demand:'gam'}};f.writeConfig(c);
  await refuseWithoutWrites(f,false,/TakeOver needs demand, closing and frequency settings/);
  await refuseWithoutWrites(f,true,/TakeOver needs demand, closing and frequency settings/);
 }finally{f.close();}
});
for(const prior of ['3.30.4','3.35.4'])for(const source of ['pin','legacy'])test(`3412 refuses ${prior} ${source} conversion without changing the integration`,async()=>{
 const f=await fixture();try{
  const c=f.readConfig();if(source==='pin')c.builtinRuntimeSelection={schemaVersion:1,runtime:pin(prior),prebid:null};
  else{delete c.builtinRuntimeSelection;c.generatorProfileId='ad-runtime-'+prior;}f.writeConfig(c);
  await refuseWithoutWrites(f,false,/separate integration migration.*React or managed/);
 }finally{f.close();}
});
test('ordinary HTML and unknown legacy metadata are not blocked by publisher or domain',async()=>{
 const f=await fixture();try{
  const before=await snapshot(f);await choose(f,false);
  assert.equal(f.readConfig().builtinRuntimeSelection.runtime.runtimeVersion,'3.41.2');
  const after=await snapshot(f);for(const key of ['site','units','maps','rules','bidders','overrides','prebidBuilds'])assert.deepEqual(after[key],before[key],key);
  assert.deepEqual(f.readConfig().keep,JSON.parse(before.config.config_json).keep);
 }finally{f.close();}
});
test('3412 keeps actual Branding, article tags, CMP and revenue settings through explicit OFF ON OFF saves',async()=>{
 const f=await fixture();try{
  const c=f.readConfig();Object.assign(c.runtimeControls,{
   containerRecovery:{enabled:true},layoutPolicies:{P1:{centering:'publisher-css',recoverEmptyFixedParent:true}},
   publisherCompatibility:{schemaVersion:1,enabled:true,keywordSource:'global-binding',duplicateDomIds:'visible-only',sendPosition:true,legacyRefreshBucket:true,articleTagsMode:'multiple',fallbackToTags:true,units:{P1:{domId:'PublisherP1',gamPath:'/123/audit/saved',position:'article'}}},
   consentLifecycle:{mode:'recover',stallAfterMs:30000},
   revenueOptimization:{schemaVersion:1,scopes:{__DEFAULT__:{refreshBatchWindowMs:250,advertiserIds:[123],lineItemIds:[456],mobile:{mode:'lazy',distancePx:500,adaptive:true,maxPx:1500,estimateMs:800}}}},
  });f.writeConfig(c);const before=await snapshot(f);
  for(const enabled of [false,true,false]){await choose(f,enabled);assert.deepEqual(f.readConfig().runtimeControls,c.runtimeControls);assert.deepEqual(f.readConfig().keep,c.keep);}
  const after=await snapshot(f);for(const key of ['site','units','maps','rules','bidders','overrides','prebidBuilds'])assert.deepEqual(after[key],before[key],key);
 }finally{f.close();}
});
test('pending ON remains savable, explicitly selected SDK becomes complete, and 3411 preference survives',async()=>{
 const f=await fixture();try{
  const c=f.readConfig();c.builtinRuntimeSelection={schemaVersion:2,runtime:pin('3.41.1'),prebid:null,requestedPrebidBuildId:'saved-missing'};f.writeConfig(c);
  await choose(f,true);assert.equal(f.readConfig().builtinRuntimeSelection.requestedPrebidBuildId,'saved-missing');
  assert.equal((await siteRuntimeSettings(f.env,site)).prebid.setupComplete,false);
  const response=await activatePrebidBuild(new Request('https://fixture.invalid/build',{method:'POST'}),f.env,site,'audit-prebid');
  assert.equal(response.status,200,JSON.stringify(await response.json()));
  const state=await siteRuntimeSettings(f.env,site);assert.equal(state.prebid.setupComplete,true);assert.match(state.prebid.message,/Selected Prebid file: 11\.34\.0 \(audit-prebid\)/);
  assert.equal(f.readConfig().builtinRuntimeSelection.requestedPrebidBuildId,'audit-prebid');
  assert.equal(f.readConfig().userSync,false);assert.deepEqual(f.readConfig().keep,c.keep);
 }finally{f.close();}
});
test('concrete ON outstream errors refuse Save with the position and size, not a generic validation error',async()=>{
 const f=await fixture();try{
  await choose(f,true);const response=await activatePrebidBuild(new Request('https://fixture.invalid/build',{method:'POST'}),f.env,site,'audit-prebid');assert.equal(response.status,200);
  const c=f.readConfig();c.runtimeControls.outstream={schemaVersion:1,units:{P1:{format:'banner-outstream',playerSize:[640,360],minDuration:1,maxDuration:30,playbackMethod:2,placement:3,plcmt:4,partner:{bidder:'pubmatic',adapter:'pubmatic',outstreamAU:'fixture',activationConfirmed:true},cacheUrl:'https://prebid.adnxs.com/pbc/v1/cache'}}};f.writeConfig(c);
  const before=await snapshot(f),audit=f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all(),configRow=f.sqlite.prepare('SELECT * FROM publisher_configs').all();
  const result=await siteRuntimeResponse(new Request('https://fixture.invalid/setup',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'setup',revision:await digest(before),runtime:pin('3.41.2'),allowPreview:true,enablePrebid:true})}),f.env,site,actor,{testOnly:true});
  assert.equal(result.status,422);assert.match((await result.json()).error,/P1: add 640×360 to this position’s size map/);
  assert.deepEqual(await snapshot(f),before);assert.deepEqual(f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all(),audit);assert.deepEqual(f.sqlite.prepare('SELECT * FROM publisher_configs').all(),configRow);
 }finally{f.close();}
});
test('SDK byte verification failure is pending rather than ready, and Generate rechecks it',async()=>{
 const f=await fixture();try{
  await choose(f,true);const response=await activatePrebidBuild(new Request('https://fixture.invalid/build',{method:'POST'}),f.env,site,'audit-prebid');assert.equal(response.status,200);
  f.objects.set('publishers/'+site+'/prebid-builds/audit-prebid/prebid.js',new TextEncoder().encode('changed bytes'));
  await choose(f,true);const state=await siteRuntimeSettings(f.env,site);assert.equal(state.prebid.setupComplete,false);
  await assert.rejects(readPinnedSiteRuntime({siteId:site,snapshot:await snapshot(f),catalog:runtimeCatalog},f.env.BUILDS),error=>error.code==='prebid_verification_failed');
 }finally{f.close();}
});
for(const version of ['3.41.1','3.41.2'])test(`${version} version-only migration preserves absent userSync; explicit OFF to legacy ON initializes only absent settings`,async()=>{
 const f=await fixture();try{
  const c=f.readConfig();delete c.userSync;c.enablePrebid=true;c.builtinRuntimeSelection={schemaVersion:2,runtime:pin(version),prebid:null,requestedPrebidBuildId:null};f.writeConfig(c);
  await choose(f,true,'3.24.0','version');assert.equal(Object.hasOwn(f.readConfig(),'userSync'),false);
  const off=f.readConfig();off.enablePrebid=false;f.writeConfig(off);await choose(f,true,'3.24.0');assert.equal(Object.hasOwn(f.readConfig(),'userSync'),true);
 }finally{f.close();}
});
test('new README explains one wrapper and native child identity in both native projections',()=>{
 for(const enabled of [false,true]){
  const text=runtimeReadme3412(descriptor,enabled,enabled?'gam-prebid':'gam-extended');
  assert.match(text,/Choose either ads\.js or ads\.min\.js/);assert.match(text,/implementation\.html references ads\.min\.js as its single-wrapper example/);
  assert.match(text,/remove its old wrapper and any separate prebid\.js script tag/);
  assert.match(text,/Authored publisher HTML divs and their IDs remain the host containers/);assert.match(text,/ad-slot-3412-N/);
  assert.doesNotMatch(text,/Upload ads\.min\.js/);
 }
 assert.doesNotMatch(runtimeReadme3412(descriptor,false,'gam-only'),/ad-slot-3412-N/);
});
test('public sizing diagnostic accepts exact known Unicode GAM code and hides unknown failures',()=>{
 const message='Vest:Култура: add 640×360 to this position’s size map at each enabled breakpoint or choose a matching player size.';
 assert.equal(configurationErrorMessage(Error(message)),message);
 assert.match(configurationErrorMessage(Error('storage secret /private/key')),/Resolve configuration validation first/);
});
