import '../../worker/runtime-canonical/install-app.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {changeSiteRuntime,siteRuntimeSettings} from '../../worker/site-runtime/service.mjs';
import {getDealSettings} from '../../worker/site-runtime/deal-settings.mjs';
import {outstreamSettingsResponse} from '../../worker/site-runtime/outstream-settings.mjs';
import {outstreamContext} from '../../shared/outstream/selected-settings.mjs';
import {activatePrebidBuild} from '../../worker/prebid-builds.ts';
import {updatePrebidMode} from '../../worker/prebid-mode.ts';
import {runtimeCatalog,readPinnedSiteRuntime} from '../../worker/test-workspace/runtime-catalog.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {isPublicMainRuntime} from '../../worker/site-runtime/public-runtime-policy.mjs';
import {isHtml341Runtime,html341PackageInventory} from '../../shared/runtime-html/artifact-profile.mjs';
import {hasPublisherIntegration} from '../../shared/publisher-compatibility/package-profile-current.mjs';
import {isHtml341Intent} from '../../worker/site-runtime/html341-controls-availability.mjs';

const site='audit-site',actor='3411-test@fixture.invalid';
const patch=runtimeCatalog.find(row=>row.version==='3.41.1'),legacy=runtimeCatalog.find(row=>row.version==='3.33.0');
const pin=pinRuntime(patch,{allowPreview:true});
const outstream={schemaVersion:1,units:{P1:{format:'banner-outstream',playerSize:[300,250],minDuration:1,maxDuration:30,playbackMethod:2,placement:3,plcmt:4,
  partner:{bidder:'pubmatic',adapter:'pubmatic',outstreamAU:'fixture',activationConfirmed:true},cacheUrl:'https://prebid.adnxs.com/pbc/v1/cache'}}};
const snapshot=f=>readPreviewSnapshot(f.env.DB.withSession('first-primary'),site,{includePrebid:true});
async function fixture(){
 const f=adminAuditStore({config:{enablePrebid:false,savedTargeting:{articleTags:['news'],tags:['local'],adsKeywords:{topic:['culture']}},userSync:false}});
 const c=f.readConfig();c.builtinRuntimeSelection={schemaVersion:1,runtime:pinRuntime(runtimeCatalog.find(row=>row.version==='3.40.1'),{allowPreview:true}),prebid:null};
 c.prebidBidCache={enabled:true,maxBidAgeSeconds:30};c.runtimeControls={sticky:{bottomAdUnitId:''},outstream:structuredClone(outstream),floors:{enabled:false,currency:'EUR',hardFloor:0.04}};f.writeConfig(c);
 f.sqlite.prepare("UPDATE bidders SET params_json=? WHERE publisher_id=?").run(JSON.stringify({publisherId:'fixture',adSlot:'fixture'}),site);
 const key='publishers/'+site+'/prebid-builds/audit-prebid/prebid.js';f.sqlite.prepare('UPDATE prebid_builds SET file_key=? WHERE publisher_id=?').run(key,site);
 f.env.BUILDS.head=async name=>{const bytes=f.objects.get(name);return bytes?{size:bytes.length,customMetadata:f.metadata.get(name)}:null;};
 f.objects.set(key,f.objects.get('audit/prebid.js'));f.metadata.set(key,f.metadata.get('audit/prebid.js'));
 return f;
}
async function choose(f,runtime,enablePrebid){return changeSiteRuntime(f.env,site,actor,{action:'setup',revision:await digest(await snapshot(f)),runtime:pinRuntime(runtime,{allowPreview:true}),allowPreview:true,enablePrebid});}
const activate=f=>activatePrebidBuild(new Request('https://fixture.invalid/build',{method:'POST'}),f.env,site,'audit-prebid');
const mode=(f,enabled)=>updatePrebidMode(new Request('https://fixture.invalid/mode',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({enabled})}),f.env,site);
const resolve=f=>snapshot(f).then(saved=>readPinnedSiteRuntime({siteId:site,snapshot:saved,catalog:runtimeCatalog},f.env.BUILDS));

test('3411 is offered as an exact HTML Preview without selecting or rewriting a saved site',async()=>{
 const f=await fixture();try{
  const before=await snapshot(f),state=await siteRuntimeSettings(f.env,site);
  assert(isPublicMainRuntime(pin));assert.equal(patch.channel,'preview');assert(state.runtimes.some(row=>row.pin.runtimeId===patch.id));assert.deepEqual(await snapshot(f),before);
  assert(isHtml341Runtime(pin));assert(hasPublisherIntegration(pin));assert(isHtml341Intent({builtinRuntimeSelection:{schemaVersion:2,runtime:pin}}));
  assert.equal(html341PackageInventory(pin,{prebidEnabled:false}).length,11);assert.equal(html341PackageInventory(pin,{prebidEnabled:true}).length,13);
  assert.equal(isHtml341Runtime({...pin,runtimeVersion:'3.41.0'}),false,'a cross-version ID is not a family member');
 }finally{f.close();}
});
test('saved outstream can bind its first 3411 SDK and survive OFF ON with all dormant settings',async()=>{
 const f=await fixture();try{
  const before=f.readConfig(),inventory=await snapshot(f);await choose(f,patch,true);
  assert.equal(f.readConfig().builtinRuntimeSelection.prebid,null);
  const response=await activate(f),body=await response.json();assert.equal(response.status,200);assert.equal(body.readinessIssue,null);
  const selected=f.readConfig().builtinRuntimeSelection.prebid;assert.equal(selected.id,'audit-prebid');assert.equal(selected.version,'11.34.0');
  assert((await resolve(f)).prebid);assert.equal((await resolve(f)).snapshot.prebidBuilds,undefined,'package snapshot excludes inspection-only build rows');
  assert.equal((await mode(f,false)).status,200);assert.equal(f.readConfig().builtinRuntimeSelection.prebid,null);assert.equal(f.readConfig().builtinRuntimeSelection.requestedPrebidBuildId,'audit-prebid');
  const off=await resolve(f);assert.equal(off.prebid,null);assert.equal(off.snapshot.prebidBuilds,undefined);
  assert.equal((await mode(f,true)).status,200);assert.deepEqual(f.readConfig().builtinRuntimeSelection.prebid,selected);assert((await resolve(f)).prebid);
  const after=f.readConfig();for(const key of ['savedTargeting','userSync','prebidBidCache','runtimeControls'])assert.deepEqual(after[key],before[key],key);
  const saved=await snapshot(f);for(const key of ['units','maps','rules','bidders','overrides','prebidBuilds'])assert.deepEqual(saved[key],inventory[key],key);
  const key='publishers/'+site+'/prebid-builds/audit-prebid/prebid.js';f.objects.set(key,new TextEncoder().encode('changed body'));
  await assert.rejects(resolve(f),error=>error.code==='prebid_verification_failed','prior metadata never authorizes changed SDK bytes');
 }finally{f.close();}
});
test('3411 OFF exposes incomplete TakeOver validation and keeps the saved field',async()=>{
 const f=await fixture();try{
  const c=f.readConfig();c.runtimeControls.adPositions={P1:{demand:'gam'}};f.writeConfig(c);await choose(f,patch,false);
  await assert.rejects(resolve(f),error=>error.status===422&&error.message==='TakeOver needs demand, closing and frequency settings.');
  assert.deepEqual(f.readConfig().runtimeControls.adPositions,{P1:{demand:'gam'}});
 }finally{f.close();}
});
for(const version of ['3.41.0','3.41.1'])test(`pending ${version} ON can explicitly choose legacy ON without losing the pending SDK preference`,async()=>{
 const f=await fixture();try{
  const c=f.readConfig();delete c.runtimeControls.outstream;c.enablePrebid=true;
  c.builtinRuntimeSelection={schemaVersion:2,runtime:pinRuntime(runtimeCatalog.find(row=>row.version===version),{allowPreview:true}),prebid:null,requestedPrebidBuildId:null};f.writeConfig(c);
  await choose(f,legacy,true);assert.equal(f.readConfig().enablePrebid,true);assert.equal(f.readConfig().builtinRuntimeSelection.runtime.runtimeVersion,'3.33.0');
  assert.equal(f.readConfig().builtinRuntimeSelection.prebid.id,'audit-prebid');assert.equal(f.readConfig().builtinRuntimePrebidIntent.requestedPrebidBuildId,null);
  await choose(f,patch,true);assert.equal(f.readConfig().builtinRuntimeSelection.requestedPrebidBuildId,null);assert.equal(f.readConfig().builtinRuntimeSelection.prebid,null);
  await assert.rejects(resolve(f),error=>error.code==='prebid_selection_required');
 }finally{f.close();}
});

test('3411 modes keep current Deals and Outstream adapters editable through exact family dispatch',async()=>{
 const f=await fixture();try{
  for(const enabled of [false,true]){
   await choose(f,patch,enabled);const before=await snapshot(f);
   assert.equal((await getDealSettings(f.env,site)).servingAvailable,true);
   const response=await outstreamSettingsResponse(new Request('https://fixture.invalid/outstream'),f.env,site,actor);
   assert.equal(response.status,200);const body=await response.json();assert.equal(body.runtimeEligible,true);assert.deepEqual(body.outstream,outstream);
   const context=outstreamContext(before);assert.equal(context.positionScoped,true);assert.equal(context.responsiveSizing,true);assert.equal(context.gamCodeCompatibility,true);
   assert.deepEqual(await snapshot(f),before,'reading dormant controls never changes saved settings');
  }
 }finally{f.close();}
});
