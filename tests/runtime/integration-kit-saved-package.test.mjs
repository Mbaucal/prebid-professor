/** Real generation, SQLite registration, R2 stand-in, reopen and ZIP boundaries. */
import app from '../../worker/app-builtin-runtime-preview.ts';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {unzipSync} from 'fflate';
import {createHash} from 'node:crypto';
import {workspaceStore,ORIGIN,TEST_EMAIL,TEST_PASSWORD,TEST_SECRET} from '../support/test-workspace-store.mjs';
import {applyBidderAccountSchema} from '../support/bidder-account-schema.mjs';
import {memoryR2} from '../support/memory-r2.mjs';
import {siteRuntimeSettings,changeSiteRuntime} from '../../worker/site-runtime/service.mjs';
import {generatePackage,packageResponse,packageAssetResponse,readPackage,packageDownload} from '../../worker/site-runtime/releases.mjs';
import {expectedIntegrationKitFiles} from '../../shared/integration-kit/build.mjs';
import {verifyPackage} from '../../scripts/pages-release-verification.mjs';
import {packageState} from '../../worker/site-runtime/releases.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {defaultTakeOver} from '../../worker/test-workspace/takeover-settings.mjs';
import {runtimeCatalog,readPinnedSiteRuntime} from '../../worker/test-workspace/runtime-catalog.mjs';

const SITE='managed-kit-site',decode=bytes=>new TextDecoder().decode(bytes);
async function fixture(t){
 const f=workspaceStore();t.after(()=>f.close());
 f.sqlite.exec(readFileSync('migrations/0001_initial.sql','utf8').split('INSERT OR IGNORE INTO publishers')[0]);
 applyBidderAccountSchema(f.sqlite);
 const run=(sql,...args)=>f.sqlite.prepare(sql).run(...args);
 run('INSERT INTO publishers(id,name,domain,gam_path) VALUES(?,?,?,?)',SITE,'Synthetic publisher','publisher.invalid','/999/publisher/');
 run('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES(?,?,?)','cfg',SITE,JSON.stringify({enablePrebid:false,runtimeControls:{sticky:{bottomAdUnitId:''},floors:{enabled:false},output:{cleanComments:true}}}));
 run('INSERT INTO ad_units(id,publisher_id,code,type,media_type,size_map_key,enabled,sort_order) VALUES(?,?,?,?,?,?,?,?)','p1',SITE,'P1','ATF','banner','display',1,0);
 run('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)','map',SITE,'display',JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}]));
 run('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)','rule',SITE,'__DEFAULT__',JSON.stringify({timeout:1500,refresh:{enabled:false}}));
 const r2=memoryR2({prefix:`publishers/${SITE}/`});f.env.BUILDS=r2.bucket;
 const select=async version=>{
  const state=await siteRuntimeSettings(f.env,SITE),runtime=state.runtimes.find(row=>row.version===version);
  assert(runtime,`The explicit ${version} runtime must be registered before this integration test.`);
  await changeSiteRuntime(f.env,SITE,'tester',{action:'version',revision:state.revision,runtime:runtime.pin,allowPreview:true});
  return runtime.pin;
 };
 const config=()=>f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get(SITE).config_json;
 return {...f,r2,select,config};
}

test('React 3.30.4 generates and reopens a GAM-only HTML package without a managed kit or a publish',async t=>{
 const f=await fixture(t),pin=await f.select('3.30.4'),before=f.config();
 const {release}=await generatePackage(f.env,SITE,'tester',{notes:'React divs',revision:(await siteRuntimeSettings(f.env,SITE)).revision});
 const saved=await readPackage(f.env,SITE,release.id);
 assert.deepEqual(saved.manifest.runtime,pin);
 assert.equal(saved.manifest.integrationKitFormat,undefined);
 assert(!Object.keys(saved.files).some(name=>name.startsWith('integration/')||name==='prebid.js'||name==='deals-plan.json'));
 const verified=await verifyPackage(saved.files,{site_id:SITE,release_id:release.id,release_version:release.id});
 assert.equal(verified.releaseId,release.id);
 const downloaded=await packageDownload(f.env,SITE,release.id);
 assert.equal(downloaded.status,200);
 const zip=unzipSync(new Uint8Array(await downloaded.arrayBuffer()));
 assert.deepEqual(zip,saved.files);
 for(const bytes of Object.values(zip))assert.doesNotMatch(decode(bytes),/tessera|prebid-professor/i);
 for(const name of ['ads.js','ads.min.js'])assert.match(decode(zip[name]),/__ADS_SCAN/);
 assert.match(decode(zip['README.txt']),/refresh_policy=user_action/);
 assert.deepEqual(JSON.parse(decode(zip['gam-reporting.json'])).keys.refresh_policy.values,['initial','user_action','gam_only']);
 assert.equal(f.config(),before);
 assert.equal(f.sqlite.prepare('SELECT current_release_id FROM publishers WHERE id=?').get(SITE).current_release_id,null);
 const message='React 3.30.4 supports standard GAM display slots only. Disable Prebid and special formats or choose another version.';
 for(const mutate of [c=>{c.enablePrebid=true;},c=>{c.runtimeControls.sticky.bottomAdUnitId='P1';},
   c=>{c.runtimeControls.placementSignals={enabled:true};},c=>{c.runtimeControls.takeOver={...defaultTakeOver(),enabled:true};}]){
  const config=JSON.parse(before);mutate(config);
  f.sqlite.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').run(JSON.stringify(config),SITE);
  assert.equal((await siteRuntimeSettings(f.env,SITE)).validationIssue,message);
  assert.equal((await packageState(f.env,SITE)).error,message);
 }
});

test('real MAIN Generate keeps chosen kit format and exact saved ZIP bytes without changing publisher config',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,11,11,0,0,0)});
 const f=await fixture(t);
 await f.select('3.33.0');
 const old=await generatePackage(f.env,SITE,'tester',{notes:'Prior package',revision:(await siteRuntimeSettings(f.env,SITE)).revision});
 const oldPackage=await readPackage(f.env,SITE,old.release.id);
 const pin=await f.select('3.34.0'),before=f.config();
 Object.assign(f.env,{ADMIN_EMAIL:TEST_EMAIL,ADMIN_PASSWORD:TEST_PASSWORD,SESSION_SECRET:TEST_SECRET,ASSETS:{fetch(){throw Error('No remote asset fallback');}}});
 const login=await app.fetch(new Request('https://admin.invalid/api/auth/login',{method:'POST',headers:{origin:'https://admin.invalid','content-type':'application/json'},body:JSON.stringify({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env,{});
 assert.equal(login.status,303);const cookie=login.headers.get('set-cookie').split(';')[0];
 const states=[];
 for(const format of ['html','react','both']){
  const revision=(await siteRuntimeSettings(f.env,SITE)).revision;
  const response=await packageResponse(new Request('https://admin.invalid/api/package',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'generate',revision,notes:`${format} handoff`,integrationKitFormat:format})}),f.env,SITE,'tester');
  assert.equal(response.status,201,await response.clone().text());
  const {release}=await response.json(),saved=await readPackage(f.env,SITE,release.id);
  states.push(saved);
  const verified=await verifyPackage(saved.files,{site_id:SITE,release_id:release.id,release_version:release.id});
  assert.equal(verified.releaseId,release.id);
  assert.equal(verified.files.length,Object.keys(saved.files).length,'Pages verifies the complete saved format.');
  assert.deepEqual(saved.manifest.runtime,pin);
  assert.equal(saved.manifest.integrationKitFormat,format);
  const config=JSON.parse(decode(saved.files['config.json']));
  assert.equal(config.integrationKitFormat,format);assert.equal(config.options.enablePrebid,false);
  assert.deepEqual(Object.keys(saved.files).filter(name=>name.startsWith('integration/')).sort(),expectedIntegrationKitFiles(format));
  assert.equal(f.config(),before,'A Generate format is not a publisher configuration write.');
  const index=await packageAssetResponse(new Request('https://admin.invalid/index'),f.env,SITE,release.id,null);
  assert.equal(index.status,200);
  const {descriptor}=await index.json();assert.deepEqual(descriptor.runtime,pin);assert.equal(descriptor.integrationKitFormat,format);
  const fileName='integration/shared/ad-runtime-loader.js';
  const file=await packageAssetResponse(new Request('https://admin.invalid/files/'+encodeURIComponent(fileName)),f.env,SITE,release.id,fileName);
  assert.equal(file.status,200);assert.deepEqual(new Uint8Array(await file.arrayBuffer()),saved.files[fileName]);
  for(const name of [fileName,encodeURIComponent(fileName)]){
   const route=await app.fetch(new Request(`https://admin.invalid/api/publishers/${SITE}/builtin-releases/${release.id}/files/${name}`,{headers:{cookie}}),f.env,{});
   assert.equal(route.status,200,name);assert.deepEqual(new Uint8Array(await route.arrayBuffer()),saved.files[fileName]);
  }
  const gets=f.r2.log.gets.length;
  for(const name of ['integration%252Fshared%252Fad-runtime-loader.js','integration%2F..%2FREADME.txt','integration%5Cshared%5Cad-runtime-loader.js','integration%2Funknown.js']){
   const route=await app.fetch(new Request(`https://admin.invalid/api/publishers/${SITE}/builtin-releases/${release.id}/files/${name}`,{headers:{cookie}}),f.env,{});
   assert.equal(route.status,404,name);
  }
  assert.equal(f.r2.log.gets.length,gets,'Invalid paths are refused before storage reads.');
  const downloaded=await packageDownload(f.env,SITE,release.id);
  assert.equal(downloaded.status,200);
  const zip=unzipSync(new Uint8Array(await downloaded.arrayBuffer()));
  assert.deepEqual(zip,saved.files);
  assert.deepEqual((await readPackage(f.env,SITE,release.id)).files,saved.files,'Reopen reads immutable stored bytes.');
  for(const bytes of Object.values(saved.files))assert.doesNotMatch(decode(bytes),/Tessera/,'No internal product brand in this generated kit.');
 }
 for(const value of states.slice(1)){
  assert.deepEqual(value.files['ads.js'],states[0].files['ads.js'],'Integration format does not alter canonical runtime bytes.');
  assert.deepEqual(value.files['ads.min.js'],states[0].files['ads.min.js']);
 }
 assert.deepEqual((await readPackage(f.env,SITE,old.release.id)).files,oldPackage.files,'Earlier saved package remains exact.');
 assert.equal(f.sqlite.prepare('SELECT current_release_id FROM publishers WHERE id=?').get(SITE).current_release_id,null);
});

test('Pages refuses rehashed managed runtime substitution and incomplete profiles',async t=>{
 const f=await fixture(t);await f.select('3.34.0');
 const {release}=await generatePackage(f.env,SITE,'tester',{notes:'Pages boundary',revision:(await siteRuntimeSettings(f.env,SITE)).revision,integrationKitFormat:'both'});
 const saved=await readPackage(f.env,SITE,release.id);
 const expected={site_id:SITE,release_id:release.id,release_version:release.id};
 const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
 const encode=value=>new TextEncoder().encode(JSON.stringify(value));
 const rewrite=edit=>{
  const files=Object.fromEntries(Object.entries(saved.files).map(([name,bytes])=>[name,bytes.slice()]));
  const manifest=JSON.parse(decode(files['manifest.json']));
  edit(files,manifest);
  manifest.configHash=digest(files['config.json']);
  manifest.files=Object.fromEntries(Object.entries(files).filter(([name])=>name!=='manifest.json').map(([name,bytes])=>[name,{size:bytes.byteLength,sha256:digest(bytes)}]));
  files['manifest.json']=encode(manifest);return files;
 };
 const forged=rewrite(files=>{
  const config=JSON.parse(decode(files['config.json']));
  config.runtime.runtimeSha256='0'.repeat(64);files['config.json']=encode(config);
 });
 await assert.rejects(verifyPackage(forged,expected),/runtime pins differ/);
 const incomplete=rewrite(files=>{delete files['gam-reporting.json'];});
 await assert.rejects(verifyPackage(incomplete,expected),/inventory differs/);
 assert.deepEqual((await readPackage(f.env,SITE,release.id)).files,saved.files,'Rejected offline inputs never alter the saved package.');
});

test('managed selection and invalid saved settings retain an actionable typed refusal',async t=>{
 const f=await fixture(t),config=JSON.parse(f.config());config.runtimeControls.sticky.bottomAdUnitId='P1';
 f.sqlite.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').run(JSON.stringify(config),SITE);
 const before=f.config();
 await assert.rejects(f.select('3.34.0'),{code:'unsupported_configuration',status:422,message:'Managed display 3.34.0 supports ordinary in-page display positions, not Sticky.'});
 assert.equal(f.config(),before);assert.equal(f.r2.log.puts.length,0);
 config.runtimeControls.sticky.bottomAdUnitId='';
 f.sqlite.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').run(JSON.stringify(config),SITE);
 await f.select('3.34.0');
 const saved=JSON.parse(f.config());saved.enablePrebid=true;
 f.sqlite.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').run(JSON.stringify(saved),SITE);
 const snapshot=await readPreviewSnapshot(f.env.DB.withSession('first-primary'),SITE,{includePrebid:true});
 const message='Managed display 3.34.0 supports GAM/AdX only. Turn Prebid off explicitly before generating.';
 assert.throws(()=>readPinnedSiteRuntime({siteId:SITE,snapshot,catalog:runtimeCatalog},f.env.BUILDS),{code:'unsupported_configuration',status:422,message});
 assert.equal((await siteRuntimeSettings(f.env,SITE)).validationIssue,message);
 assert.equal((await packageState(f.env,SITE)).error,message);
 const corrupted=JSON.parse(snapshot.config.config_json);corrupted.builtinRuntimeSelection.runtime.runtimeSha256='0'.repeat(64);
 snapshot.config.config_json=JSON.stringify(corrupted);
 assert.throws(()=>readPinnedSiteRuntime({siteId:SITE,snapshot,catalog:runtimeCatalog},f.env.BUILDS),{code:'runtime_changed',status:409,message:'The selected runtime bytes or capabilities changed. Choose an explicit upgrade.'});
});

test('actual authenticated TEST file routes serve exact raw/encoded kit names and reject unsafe paths',async t=>{
 const {default:worker}=await import('../../worker/test-workspace/index.mjs');
 const f=workspaceStore();t.after(()=>f.close());
 const login=await worker.fetch(new Request(ORIGIN+'/api/auth/login',{method:'POST',headers:{origin:ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env);
 assert.equal(login.status,303);const cookie=login.headers.get('set-cookie').split(';')[0];
 const setup=await worker.fetch(new Request(ORIGIN+'/test-api/setup',{method:'POST',headers:{cookie,origin:ORIGIN,'content-type':'application/json'},body:JSON.stringify({confirm:'prepare-empty-test-database'})}),f.env);
 assert.equal(setup.status,200,await setup.clone().text());
 f.sqlite.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').run(JSON.stringify({enablePrebid:false,runtimeControls:{sticky:{bottomAdUnitId:''},floors:{enabled:false},output:{cleanComments:true}}}),'test-site');
 f.sqlite.exec("DELETE FROM ad_units; DELETE FROM size_maps; DELETE FROM unit_rules;");
 f.sqlite.prepare('INSERT INTO ad_units(id,publisher_id,code,type,media_type,size_map_key,enabled,sort_order) VALUES(?,?,?,?,?,?,?,?)').run('p1','test-site','P1','ATF','banner','display',1,0);
 f.sqlite.prepare('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)').run('display','test-site','display',JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}]));
 f.sqlite.prepare('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)').run('default','test-site','__DEFAULT__',JSON.stringify({refresh:{enabled:false},timeout:1500}));
 let state=await siteRuntimeSettings(f.env,'test-site');const runtime=state.runtimes.find(row=>row.version==='3.34.0');assert(runtime);
 await changeSiteRuntime(f.env,'test-site','tester',{action:'version',revision:state.revision,runtime:runtime.pin,allowPreview:true});
 state=await siteRuntimeSettings(f.env,'test-site');
 const {release}=await generatePackage(f.env,'test-site','tester',{notes:'Both integration paths',revision:state.revision,integrationKitFormat:'both'},{testOnly:true});
 const saved=await readPackage(f.env,'test-site',release.id,{testOnly:true});
 const fileName='integration/shared/ad-runtime-loader.js';
 for(const name of [fileName,encodeURIComponent(fileName)]){
  const response=await worker.fetch(new Request(`${ORIGIN}/test-api/releases/${release.id}/files/${name}`,{headers:{cookie}}),f.env);
  assert.equal(response.status,200,name);assert.deepEqual(new Uint8Array(await response.arrayBuffer()),saved.files[fileName]);
 }
 const index=await worker.fetch(new Request(`${ORIGIN}/test-api/releases/${release.id}/index`,{headers:{cookie}}),f.env);
 assert.equal(index.status,200);assert.equal((await index.json()).descriptor.integrationKitFormat,'both');
 for(const name of ['integration%252Fshared%252Fad-runtime-loader.js','integration%2F..%2FREADME.txt','integration%2Funknown.js']){
  const response=await worker.fetch(new Request(`${ORIGIN}/test-api/releases/${release.id}/files/${name}`,{headers:{cookie}}),f.env);
  assert.equal(response.status,404,name);
 }
});

test('invalid format and older script refuse before any package upload or configuration write',async t=>{
 const f=await fixture(t);
 await f.select('3.33.0');
 const before=f.config(),puts=f.r2.log.puts.length;
 await assert.rejects(generatePackage(f.env,SITE,'tester',{notes:'Not supported',revision:(await siteRuntimeSettings(f.env,SITE)).revision,integrationKitFormat:'react'}),/integration kits require/);
 assert.equal(f.config(),before);assert.equal(f.r2.log.puts.length,puts);
 await f.select('3.34.0');
 const current=f.config();
 for(const value of ['React',null,{},'']){
  const response=await packageResponse(new Request('https://admin.invalid/generate',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({action:'generate',revision:(await siteRuntimeSettings(f.env,SITE)).revision,notes:'Invalid format',integrationKitFormat:value})}),f.env,SITE,'tester');
  assert.equal(response.status,422,await response.clone().text());
  assert.equal(f.config(),current);assert.equal(f.r2.log.puts.length,puts);
 }
 assert.equal(f.sqlite.prepare('SELECT COUNT(*) AS total FROM releases').get().total,0);
});

test('MAIN reads reject a registered managed-runtime substitution before serving any saved asset',async t=>{
 const f=await fixture(t);await f.select('3.34.0');
 const {release}=await generatePackage(f.env,SITE,'tester',{notes:'Managed identity boundary',revision:(await siteRuntimeSettings(f.env,SITE)).revision,integrationKitFormat:'both'});
 const original=await readPackage(f.env,SITE,release.id);
 const next=(await siteRuntimeSettings(f.env,SITE)).runtimes.find(row=>row.version==='3.34.1');
 assert(next,'The reviewed successor must be registered for the mixed-pin regression.');
 const key=`publishers/${SITE}/releases/${release.id}/manifest.json`,object=f.r2.objects.get(key);
 const bytes=object.bytes.slice(),metadata={...object.customMetadata},manifest=JSON.parse(decode(bytes));
 // Model storage corruption with valid outer checksums, not a browser upload:
 // replace only the outer pin by another registered profile. Keep the original
 // saved config, its DB-bound hash, kit metadata and all actual script bytes.
 manifest.runtime=next.pin;object.bytes=new TextEncoder().encode(JSON.stringify(manifest));
 object.customMetadata={...object.customMetadata,sha256:createHash('sha256').update(object.bytes).digest('hex')};
 const puts=f.r2.log.puts.length;
 try{
  const results=await Promise.allSettled([
   readPackage(f.env,SITE,release.id),
   packageDownload(f.env,SITE,release.id),
   packageAssetResponse(new Request('https://admin.invalid/ads.js'),f.env,SITE,release.id,'ads.js'),
  ]);
  assert.equal(results[0].status,'rejected','Full MAIN reopen must cross-check the saved config pin.');
  assert.equal(results[1].status,'rejected','Server ZIP must refuse the same mixed identity.');
  assert.equal(results[2].status,'fulfilled');
  assert(results[2].value.status>=400,'Raw asset reads must refuse before returning any script bytes.');
  assert.equal(f.r2.log.puts.length,puts,'A rejected read cannot repair or rewrite storage.');
 }finally{object.bytes=bytes;object.customMetadata=metadata;}
 assert.deepEqual((await readPackage(f.env,SITE,release.id)).files,original.files,'Compatible historical bytes remain readable unchanged.');
});
