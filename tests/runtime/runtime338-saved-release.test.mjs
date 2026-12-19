/** MAIN's saved archive must retain the selected CMP profile and its install order. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {unzipSync} from 'fflate';
import {workspaceStore} from '../support/test-workspace-store.mjs';
import {applyBidderAccountSchema} from '../support/bidder-account-schema.mjs';
import {memoryR2} from '../support/memory-r2.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {siteRuntimeSettings,changeSiteRuntime} from '../../worker/site-runtime/service.mjs';
import {generatePackage,readPackage,packageDownload} from '../../worker/site-runtime/releases.mjs';

const SITE='independent-cmp-release',ACTOR='operator@example.invalid';
const decode=bytes=>new TextDecoder().decode(bytes);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const vendor=new URL('../../vendor/prebid/ad-viewability-managed-11.34.0-2/',import.meta.url);
const SDK=new Uint8Array(readFileSync(new URL('prebid.js',vendor)));
const SDK_CONFIG=JSON.parse(readFileSync(new URL('prebid-config.json',vendor),'utf8'));

async function fixture(t,{prebid}){
 const f=workspaceStore();t.after(()=>f.close());
 f.sqlite.exec(readFileSync(new URL('../../migrations/0001_initial.sql',import.meta.url),'utf8').split('INSERT OR IGNORE INTO publishers')[0]);
 applyBidderAccountSchema(f.sqlite);
 const snapshot=bidCacheSite(),config=JSON.parse(snapshot.config.config_json);config.enablePrebid=prebid;
 const sql=(statement,...args)=>f.sqlite.prepare(statement).run(...args);
 sql('INSERT INTO publishers(id,name,domain,gam_path) VALUES(?,?,?,?)',SITE,'Independent CMP publisher','cmp-publisher.example.invalid','/9876543/independent/');
 sql('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES(?,?,?)','config',SITE,JSON.stringify(config));
 for(const unit of snapshot.units)sql('INSERT INTO ad_units(id,publisher_id,code,type,media_type,size_map_key,enabled,sort_order) VALUES(?,?,?,?,?,?,?,?)',unit.code,SITE,unit.code,unit.type,unit.media_type,unit.size_map_key,unit.enabled,unit.sort_order);
 for(const map of snapshot.maps)sql('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)',map.name,SITE,map.name,map.map_json);
 for(const rule of snapshot.rules)sql('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)',rule.rule_key,SITE,rule.rule_key,rule.rule_json);
 const r2=memoryR2({prefix:`publishers/${SITE}/`});f.env.BUILDS=r2.bucket;
 if(prebid){
  for(const bidder of snapshot.bidders)sql('INSERT INTO bidders(id,publisher_id,bidder,params_json,enabled) VALUES(?,?,?,?,?)',bidder.bidder,SITE,bidder.bidder,bidder.params_json,1);
  const fileKey=`publishers/${SITE}/prebid-builds/native/prebid.js`;
  sql('INSERT INTO prebid_builds(id,publisher_id,version,file_key,modules_json,status) VALUES(?,?,?,?,?,?)','native',SITE,SDK_CONFIG.version,fileKey,JSON.stringify(SDK_CONFIG.modules),'current');
  await r2.bucket.put(fileKey,SDK,{onlyIf:new Headers({'If-None-Match':'*'}),httpMetadata:{cacheControl:'private, no-store'},customMetadata:{sha256:sha(SDK),version:SDK_CONFIG.version}});
 }
 async function select(version){
  const state=await siteRuntimeSettings(f.env,SITE),runtime=state.runtimes.find(row=>row.version===version);
  assert(runtime,`${version} must be explicitly offered`);
  await changeSiteRuntime(f.env,SITE,ACTOR,{action:'version',revision:state.revision,runtime:runtime.pin,allowPreview:true});
 }
 async function generate(notes){
  const {release}=await generatePackage(f.env,SITE,ACTOR,{revision:(await siteRuntimeSettings(f.env,SITE)).revision,notes});
  return readPackage(f.env,SITE,release.id);
 }
 return {...f,select,generate};
}

for(const [version,prebid]of [['3.38.0',false],['3.38.1',false],['3.38.1',true],['3.38.2',false],['3.38.2',true]])test(version+' '+(prebid?'Prebid':'GAM-only')+' MAIN saved ZIP keeps CMP instructions and explicit profile without changing an old release',async t=>{
 const f=await fixture(t,{prebid});
 await f.select('3.30.0');const previous=await f.generate('Prior saved release');
 const oldZip=new Uint8Array(await(await packageDownload(f.env,SITE,previous.release.id)).arrayBuffer());
 if(prebid)assert.match(decode(previous.files['README.txt']),/Upload prebid\.js unchanged and load it before ads\.js/,'historical installation guidance is retained');
 await f.select(version);
 const before=f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get(SITE).config_json;
 const saved=await f.generate('CMP lifecycle staging package');
 assert.equal(saved.manifest.runtime.runtimeVersion,version);assert.equal(saved.manifest.runtime.runtimeId,'ad-runtime-'+version);
 assert(saved.manifest.runtime.capabilities.includes('consent-lifecycle'));
 assert.equal(Boolean(saved.files['prebid.js']),prebid);
 assert.equal(Boolean(saved.files['deals-plan.json']),version!=='3.38.0');
 assert.equal(Boolean(saved.files['integration/manifest.json']),version==='3.38.1');
 const guide=decode(saved.files['README.txt']);
 assert.match(guide,/CMP lifecycle/);assert.match(guide,/CMP stub first/);
 assert.match(guide,/Load ads\.js synchronously.*before.*GPT/);
 assert.match(guide,/Pages publication does the same/);assert.match(guide,/load the ad script only once/);
 assert.doesNotMatch(guide,/load prebid\.js (?:unchanged and load it )?before (?:ads\.js|the ad script)/i);
 assert.doesNotMatch(guide,/Upload prebid\.js unchanged and load it before ads\.js/);
 assert.doesNotMatch(guide,/load ads\.js with the defer tag/);
 for(const [name,bytes]of Object.entries(saved.files))if(name.endsWith('README.txt'))assert.doesNotMatch(decode(bytes),/The (?:helper|loader) loads GPT(?:,| and)/,name+': native SDKs must follow the wrapper');
 assert.doesNotMatch(guide,/Tessera release|Tessera's Pages/);
 assert.match(guide,/Saved release: builtin-release-/,'the selected compiler instructions survive MAIN generation');
 const download=await packageDownload(f.env,SITE,saved.release.id);assert.equal(download.status,200);
 const files=unzipSync(new Uint8Array(await download.arrayBuffer()));assert.deepEqual(files,saved.files);
 for(const [name,bytes]of Object.entries(files))if(name!=='manifest.json')assert.equal(sha(bytes),saved.manifest.files[name].sha256,name);
 if(prebid)assert.deepEqual(files['prebid.js'],SDK,'the exact checked SDK is copied unchanged');
 assert.deepEqual((await readPackage(f.env,SITE,saved.release.id)).files,saved.files);
 assert.deepEqual((await readPackage(f.env,SITE,previous.release.id)).files,previous.files);
 assert.deepEqual(new Uint8Array(await(await packageDownload(f.env,SITE,previous.release.id)).arrayBuffer()),oldZip);
 assert.equal(f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get(SITE).config_json,before);
 assert.equal(f.sqlite.prepare('SELECT current_release_id FROM publishers WHERE id=?').get(SITE).current_release_id,null,'generation does not publish');
});
