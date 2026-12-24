import '../../worker/runtime-canonical/install.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {changeSiteRuntime,siteRuntimeSettings} from '../../worker/site-runtime/service.mjs';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {runtimeCatalog,readPinnedSiteRuntime} from '../../worker/test-workspace/runtime-catalog.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {canonicalSources} from '../../.generated/browser-canonical-source.mjs';
import {verifiedPackageTestModel,renderPackageTestPage} from '../../worker/site-runtime/test-page.mjs';
import {installHtml341TestContext} from '../../worker/site-runtime/test-page-client.mjs';
import {testPage341Files,reindex341} from '../support/site-test-page341-fixture.mjs';

const site='test-site',actor='html3413-platform@fixture.invalid';
const pin=version=>pinRuntime(runtimeCatalog.find(row=>row.version===version)??runtimeReleaseHistory.find(row=>row.version===version),{allowPreview:true});
const snapshot=f=>readPreviewSnapshot(f.env.DB.withSession('first-primary'),site,{includePrebid:true});
function fixture(prior='3.40.1',requested=null){
 const f=adminAuditStore({config:{enablePrebid:false,userSync:false}});
 // The shared fixture starts with audit-site; this branch's authorized HTML
 // settings path deliberately admits only its existing test-site.
 f.sqlite.prepare("INSERT INTO publishers(id,name,domain,gam_path) SELECT ?,name,?,gam_path FROM publishers WHERE id='audit-site'").run(site,site+'.example.invalid');
 for(const table of f.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table'").all()){
  if(f.sqlite.prepare('PRAGMA table_info('+table.name+')').all().some(column=>column.name==='publisher_id'))
   f.sqlite.prepare('UPDATE '+table.name+" SET publisher_id=? WHERE publisher_id='audit-site'").run(site);
 }
 f.sqlite.prepare("DELETE FROM publishers WHERE id='audit-site'").run();
 f.readConfig=()=>JSON.parse(f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get(site).config_json);
 f.writeConfig=config=>f.sqlite.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').run(JSON.stringify(config),site);
 const config=f.readConfig();
 config.runtimeControls.floors={enabled:false,currency:'EUR',hardFloor:0.04};
 config.keep={branding:{center:false},articleTags:['news','culture']};
 config.builtinRuntimeSelection=prior.startsWith('3.41.')
  ?{schemaVersion:2,runtime:pin(prior),prebid:null,requestedPrebidBuildId:requested}
  :{schemaVersion:1,runtime:pin(prior),prebid:null};
 f.writeConfig(config);return f;
}
const choose=async(f,version='3.41.3',enabled=false,revision=null)=>changeSiteRuntime(f.env,site,actor,
 {action:'setup',revision:revision??await digest(await snapshot(f)),runtime:pin(version),allowPreview:true,enablePrebid:enabled},{testOnly:true});
async function unchangedOnRefusal(f,pattern){
 const before=await snapshot(f),audit=f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all();
 await assert.rejects(choose(f),pattern);
 assert.deepEqual(await snapshot(f),before);assert.deepEqual(f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all(),audit);assert.deepEqual(f.log.puts,[]);
}

test('offering 3.41.3 stays read-only until exact Preview selection and retains saved settings',async()=>{
 const f=fixture();try{
  const before=await snapshot(f),settings=await siteRuntimeSettings(f.env,site,{testOnly:true});
  assert.equal(settings.runtimes.filter(row=>row.version==='3.41.3').length,1);
  assert.deepEqual(settings.selected,pin('3.40.1'));assert.deepEqual(await snapshot(f),before);
  await choose(f);const after=await snapshot(f),config=f.readConfig();
  assert.deepEqual(config.builtinRuntimeSelection,{schemaVersion:2,runtime:pin('3.41.3'),prebid:null,requestedPrebidBuildId:null});
  assert.equal(config.enablePrebid,false);assert.equal(config.userSync,false);assert.deepEqual(config.keep,JSON.parse(before.config.config_json).keep);
  for(const key of ['site','units','maps','rules','bidders','overrides','prebidBuilds'])assert.deepEqual(after[key],before[key],key);
  const resolved=await readPinnedSiteRuntime({siteId:site,snapshot:after,catalog:runtimeCatalog},f.env.BUILDS);
  assert.equal(resolved.prebid,null);assert.deepEqual(resolved.pin,pin('3.41.3'));assert.deepEqual(f.log.puts,[]);
 }finally{f.close();}
});

test('3.41.3 retains migration and actual saved-settings preflight before any write',async()=>{
 for(const prior of ['3.30.4','3.35.4']){
  const f=fixture(prior);try{await unchangedOnRefusal(f,/HTML 3\.41\.3 requires a separate integration migration/);}finally{f.close();}
 }
 const f=fixture();try{
  const config=f.readConfig();config.runtimeControls.adPositions={P1:{demand:'gam'}};f.writeConfig(config);
  await unchangedOnRefusal(f,/TakeOver needs demand, closing and frequency settings/);
 }finally{f.close();}
});

for(const requested of [null,'retained-archived'])test('3.41.3 round trip to frozen selectors keeps dormant '+String(requested),async()=>{
 const f=fixture('3.41.3',requested);try{
  const before=await snapshot(f);let reads=0;f.env.BUILDS.get=async()=>{reads++;throw Error('No SDK should be adopted');};
  for(const version of ['3.41.2','3.41.1','3.41.0','3.41.3']){
   await choose(f,version);const config=f.readConfig();assert.deepEqual(config.builtinRuntimeSelection.runtime,pin(version));
   assert.equal(config.builtinRuntimeSelection.requestedPrebidBuildId,requested);assert.equal(config.builtinRuntimeSelection.prebid,null);assert.equal(config.enablePrebid,false);
  }
  assert.equal(reads,0);assert.deepEqual(f.readConfig().keep,JSON.parse(before.config.config_json).keep);assert.deepEqual(f.log.puts,[]);
 }finally{f.close();}
});

test('3.41.3 saved test page reserves its own idle context with the unchanged canonical SDK factory',async()=>{
 // Synthetic saved-package metadata proves platform admission only; this does
 // not execute a generated wrapper, SDK or ad request.
 const value=await testPage341Files({prebid:true,projection:'native'});
 value.config.runtime=pin('3.41.3');value.manifest.runtime=structuredClone(value.config.runtime);reindex341(value);
 const model=await verifiedPackageTestModel(value.files,'site341','saved3413',{sourceKind:'release'}),html=renderPackageTestPage(model);
 const canonical=canonicalSources['worker/runtime-3412/browser-sdk-lease.mjs'].createSdkLease3412;
 assert.equal(model.runtimeId,'ad-runtime-3.41.3');assert(html.includes('value:('+canonical+'),writable:false,configurable:false}'));
 const page={URL,location:{href:'https://preview.invalid/api/sites/site341/releases/saved3413/test'},atob};
 const source=html.match(/<script>(Object\.defineProperty\(window,'__AD_PREVIEW_SDK_FACTORY_3413'.*?)<\/script>/s)[1];
 vm.runInNewContext(source,{window:page});const lease=installHtml341TestContext(page,model);
 const context=Object.getOwnPropertyDescriptor(page,'__AD_AB_SDK_3413');
 assert.equal(context.writable,false);assert.equal(context.configurable,false);assert.equal(context.value.runtimeId,'ad-runtime-3.41.3');
 assert.equal(context.value.rootLease,lease);assert.equal(lease.snapshot().status,'idle');assert.equal(lease.snapshot().requests,0);
 assert.equal(page.__AD_AB_SDK_3412,undefined);assert.equal(page.googletag,undefined);assert.deepEqual(Buffer.from(value.files['prebid.js']),Buffer.from(model.assets.prebid,'base64'));
});
