import '../../worker/runtime-canonical/install-app.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {changeSiteRuntime} from '../../worker/site-runtime/service.mjs';
import {runtimeCatalog,prepareSiteRuntimeSelection} from '../../worker/test-workspace/runtime-catalog.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';

const site='audit-site',actor='html-return@fixture.invalid';
const pin=version=>pinRuntime(runtimeCatalog.find(row=>row.version===version),{allowPreview:true});
const snapshot=f=>readPreviewSnapshot(f.env.DB.withSession('first-primary'),site,{includePrebid:true});
function fixture(version,enabled,id){
 const f=adminAuditStore({config:{enablePrebid:enabled,userSync:false}}),gets=[];
 const config=f.readConfig();config.builtinRuntimeSelection={schemaVersion:2,runtime:pin(version),prebid:null,requestedPrebidBuildId:id};
 config.runtimeControls.floors={enabled:false,currency:'EUR',hardFloor:0.04};config.keep={articleTags:['news'],branding:{center:false}};f.writeConfig(config);
 const key='publishers/'+site+'/prebid-builds/audit-prebid/prebid.js';
 f.sqlite.prepare('UPDATE prebid_builds SET file_key=?').run(key);f.objects.set(key,f.objects.get('audit/prebid.js'));f.metadata.set(key,f.metadata.get('audit/prebid.js'));
 f.sqlite.prepare("INSERT INTO prebid_builds(id,publisher_id,version,file_key,modules_json,status) SELECT 'retained-A',publisher_id,version,'publishers/audit-site/prebid-builds/retained-A/prebid.js',modules_json,'archived' FROM prebid_builds WHERE id='audit-prebid'").run();
 const get=f.env.BUILDS.get.bind(f.env.BUILDS);f.env.BUILDS.get=async key=>{gets.push(key);return get(key);};
 return Object.assign(f,{gets});
}
async function choose(f,version,enabled,revision){
 return changeSiteRuntime(f.env,site,actor,{action:'setup',revision:revision??await digest(await snapshot(f)),runtime:pin(version),allowPreview:true,enablePrebid:enabled});
}
for(const [from,to]of [['3.41.4','3.41.3'],['3.41.4','3.41.2'],['3.41.4','3.41.1'],['3.41.4','3.41.0']])for(const enabled of [false,true])for(const id of [null,'retained-A'])test(`${from} to ${to} ${enabled?'ON':'OFF'} retains ${id??'explicit null'} without adopting current SDK`,async()=>{
 const f=fixture(from,enabled,id);try{
  const before=await snapshot(f);await choose(f,to,enabled);const after=await snapshot(f),config=f.readConfig();
  assert.deepEqual(config.builtinRuntimeSelection.runtime,pin(to));assert.equal(config.builtinRuntimeSelection.requestedPrebidBuildId,id);assert.equal(config.builtinRuntimeSelection.prebid,null);assert.equal(config.enablePrebid,enabled);
  assert.deepEqual(config.keep,JSON.parse(before.config.config_json).keep);assert.equal(config.userSync,false);
  for(const key of ['site','units','maps','rules','bidders','overrides','prebidBuilds'])assert.deepEqual(after[key],before[key],key);
  assert.deepEqual(f.gets,[]);assert.deepEqual(f.log.puts,[]);
  await choose(f,'3.41.4',enabled);assert.equal(f.readConfig().builtinRuntimeSelection.requestedPrebidBuildId,id);assert.equal(f.readConfig().builtinRuntimeSelection.prebid,null);assert.deepEqual(f.gets,[]);
 }finally{f.close();}
});
for(const to of ['3.41.4','3.41.3','3.41.2','3.41.1','3.41.0'])test(`3414 to ${to} still verifies an explicitly retained current build`,async()=>{
 const f=fixture('3.41.4',false,'audit-prebid');try{
  await choose(f,to,true);assert.equal(f.readConfig().builtinRuntimeSelection.requestedPrebidBuildId,'audit-prebid');assert.equal(f.readConfig().builtinRuntimeSelection.prebid.id,'audit-prebid');
  assert(f.gets.length>0);assert(f.gets.every(key=>key==='publishers/'+site+'/prebid-builds/audit-prebid/prebid.js'));assert.deepEqual(f.log.puts,[]);
 }finally{f.close();}
});
test('an earlier-selector retry cannot authorize a different unowned build identity',async()=>{
 const f=fixture('3.41.4',false,'retained-A');try{
  const before=await snapshot(f);
  await assert.rejects(prepareSiteRuntimeSelection({siteId:site,snapshot:before,catalog:runtimeCatalog,expectedRevision:await digest(before),selection:{runtime:pin('3.41.4'),allowPreview:true,enablePrebid:false,prebidBuildId:'unowned-other'}},f.env.BUILDS),error=>error.code==='prebid_selection_required');
  assert.deepEqual(await snapshot(f),before);assert.deepEqual(f.gets,[]);
 }finally{f.close();}
});
test('an earlier-selector retry still refuses stale service revisions without config or audit writes',async()=>{
 const f=fixture('3.41.4',false,'retained-A');try{
  const stale=await digest(await snapshot(f)),config=f.readConfig();config.concurrent='preserved';f.writeConfig(config);
  const before=await snapshot(f),audits=f.sqlite.prepare('SELECT * FROM audit_log').all();
  await assert.rejects(choose(f,'3.41.4',false,stale),error=>error.status===409);
  assert.deepEqual(await snapshot(f),before);assert.deepEqual(f.sqlite.prepare('SELECT * FROM audit_log').all(),audits);assert.deepEqual(f.gets,[]);
 }finally{f.close();}
});
