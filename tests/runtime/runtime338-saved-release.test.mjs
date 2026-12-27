/** Internal CMP artifact qualification and read-only historical MAIN archives.
 * Archive rows below are local fixtures, not new packages produced by MAIN Generate.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {unzipSync} from 'fflate';
import {workspaceStore} from '../support/test-workspace-store.mjs';
import {applyBidderAccountSchema} from '../support/bidder-account-schema.mjs';
import {memoryR2} from '../support/memory-r2.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {runtimeCatalog,previewInput,prebidRequirementsForRuntime,buildArtifactCandidate} from '../../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {inspectPrebidArtifact} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {describeCandidate,saveDraftRelease,readDraftRelease} from '../../worker/runtime/draft-release-store.mjs';
import {readPackage,packageDownload} from '../../worker/site-runtime/releases.mjs';

const SITE='independent-cmp-release',ACTOR='operator@example.invalid',STAMP='20261219_150000';
const encode=value=>new TextEncoder().encode(value),decode=bytes=>new TextDecoder().decode(bytes);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const vendor=new URL('../../vendor/prebid/ad-viewability-managed-11.34.0-2/',import.meta.url);
const SDK=new Uint8Array(readFileSync(new URL('prebid.js',vendor)));
const SDK_CONFIG=JSON.parse(readFileSync(new URL('prebid-config.json',vendor),'utf8'));
const profile=version=>{const runtime=runtimeCatalog.find(row=>row.version===version);assert(runtime,`${version} remains an internal exact descriptor`);return runtime;};

async function fixture(t,{prebid}){
 const f=workspaceStore();t.after(()=>f.close());
 f.sqlite.exec(readFileSync(new URL('../../migrations/0001_initial.sql',import.meta.url),'utf8').split('INSERT OR IGNORE INTO publishers')[0]);
 applyBidderAccountSchema(f.sqlite);
 f.sqlite.exec(readFileSync(new URL('../../worker/runtime/sql/builtin-draft-storage.sql',import.meta.url),'utf8'));
 const snapshot=bidCacheSite(),config=JSON.parse(snapshot.config.config_json);config.enablePrebid=prebid;
 config.builtinRuntimeSelection={schemaVersion:1,runtime:pinRuntime(profile('3.30.0'),{allowPreview:true}),prebid:null};
 snapshot.site={id:SITE,name:'Independent CMP publisher',domain:'cmp-publisher.example.invalid',gam_path:'/9876543/independent/'};
 snapshot.config.config_json=JSON.stringify(config);if(!prebid)snapshot.bidders=[];
 const sql=(statement,...args)=>f.sqlite.prepare(statement).run(...args);
 sql('INSERT INTO publishers(id,name,domain,gam_path) VALUES(?,?,?,?)',...Object.values(snapshot.site));
 sql('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES(?,?,?)','config',SITE,snapshot.config.config_json);
 for(const unit of snapshot.units)sql('INSERT INTO ad_units(id,publisher_id,code,type,media_type,size_map_key,enabled,sort_order) VALUES(?,?,?,?,?,?,?,?)',unit.code,SITE,unit.code,unit.type,unit.media_type,unit.size_map_key,unit.enabled,unit.sort_order);
 for(const map of snapshot.maps)sql('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)',map.name,SITE,map.name,map.map_json);
 for(const rule of snapshot.rules)sql('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)',rule.rule_key,SITE,rule.rule_key,rule.rule_json);
 const r2=memoryR2({prefix:`publishers/${SITE}/`});f.env.BUILDS=r2.bucket;
 const store={isolation:'explicit-test-store',db:f.env.DB,bucket:r2.bucket};
 if(prebid){
  for(const bidder of snapshot.bidders)sql('INSERT INTO bidders(id,publisher_id,bidder,params_json,enabled) VALUES(?,?,?,?,?)',bidder.bidder,SITE,bidder.bidder,bidder.params_json,1);
  const fileKey=`publishers/${SITE}/prebid-builds/native/prebid.js`;
  const build={id:'native',publisher_id:SITE,version:SDK_CONFIG.version,file_key:fileKey,modules_json:JSON.stringify(SDK_CONFIG.modules),status:'current'};
  snapshot.prebidBuilds=[build];
  sql('INSERT INTO prebid_builds(id,publisher_id,version,file_key,modules_json,status) VALUES(?,?,?,?,?,?)',...Object.values(build));
  await r2.bucket.put(fileKey,SDK,{onlyIf:new Headers({'If-None-Match':'*'}),httpMetadata:{cacheControl:'private, no-store'},customMetadata:{sha256:sha(SDK),version:SDK_CONFIG.version}});
 }
 async function candidate(version){
  const runtime=profile(version),pin=pinRuntime(runtime,{allowPreview:true});let checked=null;
  if(prebid){
   const input=previewInput(snapshot,runtime,STAMP),requirements=prebidRequirementsForRuntime(input,config,SDK_CONFIG.version);
   assert.deepEqual(requirements.issues,[]);
   const report=await inspectPrebidArtifact({siteId:SITE,builds:snapshot.prebidBuilds,requirements},r2.bucket);
   assert.equal(report.status,'checked','the actual native SDK must pass the selected internal profile requirements');
   checked={report,bytes:SDK.buffer.slice(SDK.byteOffset,SDK.byteOffset+SDK.byteLength)};
  }
  return buildArtifactCandidate({snapshot,pin,prebid:checked,buildTimestamp:STAMP});
 }
 // Seed the immutable MAIN storage contract directly. This is archive-reader
 // evidence only; it grants no runtime-selection or generation bypass.
 async function archive(candidate,note){
  const described=await describeCandidate(SITE,candidate),id=`builtin-release-${described.descriptor.packageSha256}`;
  const files={...candidate.files},publicConfig=JSON.parse(decode(files['config.json']));
  Object.assign(publicConfig,{site:{id:SITE},version:id,enablePrebid:prebid,demandMode:prebid?'prebid':'gam-adx-only'});
  files['config.json']=encode(JSON.stringify(publicConfig,null,2)+'\n');
  const manifest={...candidate.manifest,kind:'builtin-runtime-release',completeRelease:true,releaseId:id,version:id,
   snapshotHash:candidate.manifest.configHash,configHash:sha(files['config.json']),status:'archived',generatedBy:ACTOR,files:{}};
  const key=name=>`publishers/${SITE}/releases/${id}/${name}`;
  for(const [name,bytes]of Object.entries(files))if(name!=='manifest.json')manifest.files[name]={key:key(name),size:bytes.length,byteSize:bytes.length,sha256:sha(bytes)};
  files['manifest.json']=encode(JSON.stringify(manifest,null,2)+'\n');
  for(const [name,bytes]of Object.entries(files))await r2.bucket.put(key(name),bytes,{onlyIf:new Headers({'If-None-Match':'*'}),httpMetadata:{cacheControl:'private, no-store'},customMetadata:{sha256:sha(bytes),kind:'builtin-runtime-release'}});
  sql('INSERT INTO releases(id,publisher_id,version,status,config_hash,ads_js_key,ads_min_js_key,prebid_js_key,config_key,manifest_key,notes,created_by) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',id,SITE,id,'archived',manifest.configHash,key('ads.js'),key('ads.min.js'),prebid?key('prebid.js'):null,key('config.json'),key('manifest.json'),note,ACTOR);
  return readPackage(f.env,SITE,id);
 }
 return {...f,store,candidate,archive};
}

for(const [version,prebid]of [['3.38.0',false],['3.38.1',false],['3.38.1',true],['3.38.2',false],['3.38.2',true]])test(version+' '+(prebid?'Prebid':'GAM-only')+' internal CMP artifact and historical MAIN archive retain exact bytes and startup order',async t=>{
 const f=await fixture(t,{prebid}),before=f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get(SITE).config_json;
 const previous=await f.archive(await f.candidate('3.30.0'),'Prior archive fixture');
 const oldZip=new Uint8Array(await(await packageDownload(f.env,SITE,previous.release.id)).arrayBuffer());
 const candidate=await f.candidate(version),pin=pinRuntime(profile(version),{allowPreview:true});
 assert.deepEqual(candidate.manifest.runtime,pin);assert(candidate.manifest.runtime.capabilities.includes('consent-lifecycle'));
 assert.equal(Boolean(candidate.files['prebid.js']),prebid);
 assert.equal(Boolean(candidate.files['deals-plan.json']),version!=='3.38.0');
 assert.equal(Boolean(candidate.files['integration/manifest.json']),version==='3.38.1');
 const guide=decode(candidate.files['README.txt']);
 assert.match(guide,/CMP lifecycle/);assert.match(guide,/CMP stub first, this wrapper second, and native GPT\/Prebid libraries afterwards/);
 assert.match(guide,/Waiting, errors and unknown scope never grant consent/);
 assert.doesNotMatch(guide,/load prebid\.js (?:unchanged and load it )?before (?:ads\.js|the ad script)/i);
 assert.doesNotMatch(guide,/Upload prebid\.js unchanged and load it before ads\.js/);
 assert.doesNotMatch(guide,/load ads\.js with the defer tag/);
 for(const [name,bytes]of Object.entries(candidate.files))if(name.endsWith('README.txt'))assert.doesNotMatch(decode(bytes),/The (?:helper|loader) loads GPT(?:,| and)/,name+': native SDKs must follow the wrapper');
 if(version==='3.38.1'){
  const loader=decode(candidate.files['integration/shared/ad-runtime-loader.js']);
  assert(loader.indexOf('var loading = scriptOnce(runtimeUrl')>=0);
  assert(loader.indexOf('var loading = scriptOnce(runtimeUrl')<loader.indexOf('return sdk.then(function() { return scriptOnce(gptUrl'));
 }else{
  const html=decode(candidate.files['implementation.html']),wrapper=html.indexOf('src="./ads.min.js"'),gpt=html.indexOf('securepubads.g.doubleclick.net/tag/js/gpt.js');
  assert(wrapper>=0&&gpt>wrapper,'the actual HTML example loads the wrapper before GPT');
  if(prebid)assert(html.indexOf('src="./prebid.js"')>wrapper&&html.indexOf('src="./prebid.js"')<gpt,'the exact Prebid file follows the wrapper and precedes GPT');
 }
 const draft=await saveDraftRelease(f.store,{siteId:SITE,candidate,actor:ACTOR,note:'Internal CMP package qualification'});
 const reopened=await readDraftRelease(f.store,{siteId:SITE,releaseId:draft.draft.id});assert(reopened);assert.deepEqual(reopened.files,candidate.files);
 const saved=await f.archive(candidate,'Historical CMP archive fixture');assert.deepEqual(saved.manifest.runtime,pin);
 for(const name of ['ads.js','ads.min.js','README.txt','implementation.html'])assert.deepEqual(saved.files[name],candidate.files[name],name+': the archive fixture retains compiled bytes');
 const download=await packageDownload(f.env,SITE,saved.release.id);assert.equal(download.status,200);
 const files=unzipSync(new Uint8Array(await download.arrayBuffer()));assert.deepEqual(files,saved.files);
 for(const [name,bytes]of Object.entries(files))if(name!=='manifest.json')assert.equal(sha(bytes),saved.manifest.files[name].sha256,name);
 if(prebid){assert.deepEqual(reopened.files['prebid.js'],SDK);assert.deepEqual(files['prebid.js'],SDK,'the checked native SDK is unchanged through draft and MAIN archive reads');}
 assert.deepEqual((await readPackage(f.env,SITE,saved.release.id)).files,saved.files);
 assert.deepEqual((await readPackage(f.env,SITE,previous.release.id)).files,previous.files);
 assert.deepEqual(new Uint8Array(await(await packageDownload(f.env,SITE,previous.release.id)).arrayBuffer()),oldZip);
 assert.equal(f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get(SITE).config_json,before,'internal qualification and archive reads never change the active saved pin');
 assert.equal(f.sqlite.prepare('SELECT current_release_id FROM publishers WHERE id=?').get(SITE).current_release_id,null,'local archive fixtures never activate or publish a package');
});
