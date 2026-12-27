/** Exercise MAIN's saved-release and ZIP boundaries, not only compiler candidates. */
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
import {generatePackage,readPackage,packageDownload,packageAssetResponse} from '../../worker/site-runtime/releases.mjs';

const SITE='neutral-release-site',ACTOR='operator@example.invalid';
const decode=bytes=>new TextDecoder().decode(bytes);
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const hashes=files=>Object.fromEntries(Object.entries(files).map(([name,bytes])=>[name,sha(bytes)]));
const vendor=new URL('../../vendor/prebid/tanjug-11.34.0/',import.meta.url);
const PREBID=new Uint8Array(readFileSync(new URL('prebid.js',vendor)));
const PREBID_CONFIG=JSON.parse(readFileSync(new URL('prebid-config.json',vendor),'utf8'));
const VENDOR_SHA='384daae36c4fb334e16229d7f3e4b7a2c2caf9c0344580bdca7b185c756bb10b';

async function fixture(t,{prebid=false,publisherText=false}={}){
 const f=workspaceStore();t.after(()=>f.close());
 f.sqlite.exec(readFileSync(new URL('../../migrations/0001_initial.sql',import.meta.url),'utf8').split('INSERT OR IGNORE INTO publishers')[0]);
 applyBidderAccountSchema(f.sqlite);
 const snapshot=bidCacheSite(),config=JSON.parse(snapshot.config.config_json);
 config.enablePrebid=prebid;
 const code=publisherText?'Tessera_Billboard':'Billboard';
 const gamPath=publisherText?'/999/Tessera_Publisher/':'/999/publisher/';
 const siteName=publisherText?'Publisher-supplied Tessera title':'Synthetic publisher';
 const domain=publisherText?'tessera.publisher.example.invalid':'publisher.example.invalid';
 const sql=(statement,...args)=>f.sqlite.prepare(statement).run(...args);
 sql('INSERT INTO publishers(id,name,domain,gam_path) VALUES(?,?,?,?)',SITE,siteName,domain,gamPath);
 sql('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES(?,?,?)','config',SITE,JSON.stringify(config));
 const unit=snapshot.units[0];
 sql('INSERT INTO ad_units(id,publisher_id,code,type,media_type,size_map_key,enabled,sort_order) VALUES(?,?,?,?,?,?,?,?)','unit',SITE,code,unit.type,unit.media_type,unit.size_map_key,unit.enabled,0);
 for(const map of snapshot.maps)sql('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)',map.name,SITE,map.name,map.map_json);
 for(const rule of snapshot.rules)sql('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)',rule.rule_key,SITE,rule.rule_key,rule.rule_json);
 if(prebid)for(const bidder of snapshot.bidders){
  const params=JSON.parse(bidder.params_json);
  if(publisherText&&bidder.bidder==='openx')params.delDomain='tessera.publisher.example.invalid';
  sql('INSERT INTO bidders(id,publisher_id,bidder,params_json,enabled) VALUES(?,?,?,?,?)',bidder.bidder,SITE,bidder.bidder,JSON.stringify(params),1);
 }
 const r2=memoryR2({prefix:`publishers/${SITE}/`});f.env.BUILDS=r2.bucket;
 if(prebid){
  assert.equal(sha(PREBID),VENDOR_SHA,'the checked-in third-party build must remain exact');
  const fileKey=`publishers/${SITE}/prebid-builds/vendor-fixture/prebid.js`;
  sql('INSERT INTO prebid_builds(id,publisher_id,version,file_key,modules_json,status) VALUES(?,?,?,?,?,?)','vendor-fixture',SITE,PREBID_CONFIG.version,fileKey,JSON.stringify(PREBID_CONFIG.modules),'current');
  await r2.bucket.put(fileKey,PREBID,{onlyIf:new Headers({'If-None-Match':'*'}),httpMetadata:{cacheControl:'private, no-store'},customMetadata:{sha256:VENDOR_SHA,version:PREBID_CONFIG.version}});
 }
 async function select(version){
  const state=await siteRuntimeSettings(f.env,SITE),runtime=state.runtimes.find(row=>row.version===version);
  assert(runtime,`${version} must be explicitly registered`);
  await changeSiteRuntime(f.env,SITE,ACTOR,{action:'version',revision:state.revision,runtime:runtime.pin,allowPreview:true});
 }
 async function generate(notes){
  const {release}=await generatePackage(f.env,SITE,ACTOR,{revision:(await siteRuntimeSettings(f.env,SITE)).revision,notes});
  return readPackage(f.env,SITE,release.id);
 }
 return {...f,r2,select,generate,code,gamPath,siteName};
}

async function verifySavedAndDownloaded(f,saved,{prebid=false,neutral=true}={}){
 assert.equal(saved.manifest.kind,'builtin-runtime-release');
 assert.equal(saved.manifest.completeRelease,true);
 assert.equal(saved.manifest.runtime.runtimeVersion,'3.30.0');
 assert.equal(saved.manifest.runtime.runtimeId,'ad-runtime-3.30.0');
 for(const name of ['README.txt','ads.js','ads.min.js','config.json','manifest.json','implementation.html','div-export.csv','gam-reporting.json','deals-plan.json','min-height.css','sticky.css'])assert(saved.files[name],`${name} is saved`);
 assert.equal(Boolean(saved.files['prebid.js']),prebid);
 for(const [name,bytes]of Object.entries(saved.files)){
  if(neutral)assert.doesNotMatch(decode(bytes),/tessera/i,`${name}: saved public output has no tool branding`);
  if(name!=='manifest.json')assert.equal(sha(bytes),saved.manifest.files[name].sha256,`${name}: final saved manifest checksum`);
  const response=await packageAssetResponse(new Request('https://fixture.invalid/artifact'),f.env,SITE,saved.release.id,name);
  assert.equal(response.status,200,name);
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()),bytes,`${name}: artifact endpoint preserves saved bytes`);
 }
 const response=await packageDownload(f.env,SITE,saved.release.id);
 assert.equal(response.status,200);
 assert.equal(response.headers.get('content-type'),'application/zip');
 const zipped=new Uint8Array(await response.arrayBuffer()),unzipped=unzipSync(zipped);
 assert.deepEqual(unzipped,saved.files,'the downloadable archive contains the exact final saved files');
 if(neutral)for(const [name,bytes]of Object.entries(unzipped))assert.doesNotMatch(decode(bytes),/tessera/i,`${name}: ZIP output has no tool branding`);
 if(prebid){
  assert.equal(sha(unzipped['prebid.js']),VENDOR_SHA);
  assert.deepEqual(unzipped['prebid.js'],PREBID,'third-party Prebid is copied byte for byte');
 }
 assert.deepEqual((await readPackage(f.env,SITE,saved.release.id)).files,saved.files,'reopen returns immutable saved bytes');
 return zipped;
}

test('GAM-only MAIN Generate saves a completely neutral 3.30 package and keeps a prior 3.29 release untouched',async t=>{
 const f=await fixture(t);
 await f.select('3.29.0');
 const previous=await f.generate('Prior saved package');
 const oldHashes=hashes(previous.files);
 const oldZip=new Uint8Array(await(await packageDownload(f.env,SITE,previous.release.id)).arrayBuffer());
 const oldRow=f.sqlite.prepare('SELECT * FROM releases WHERE id=?').get(previous.release.id);
 assert.match(decode(previous.files['README.txt']),/Tessera/,'the legacy fixture includes its original branding');
 await f.select('3.30.0');
 const saved=await f.generate('Neutral package');
 await verifySavedAndDownloaded(f,saved);
 assert.match(decode(saved.files['README.txt']),/Pages publication does the same/,'the final saved installation appendix is inspected');
 assert.match(decode(saved.files['README.txt']),/load the ad script only once/);
 assert.equal(f.sqlite.prepare('SELECT current_release_id FROM publishers WHERE id=?').get(SITE).current_release_id,null,'generating does not publish');
 const reopened=await readPackage(f.env,SITE,previous.release.id);
 assert.deepEqual(hashes(reopened.files),oldHashes);
 assert.deepEqual(reopened.files,previous.files);
 assert.deepEqual(f.sqlite.prepare('SELECT * FROM releases WHERE id=?').get(previous.release.id),oldRow);
 assert.deepEqual(new Uint8Array(await(await packageDownload(f.env,SITE,previous.release.id)).arrayBuffer()),oldZip,'the old ZIP is not rewritten by new generation');
});

test('Prebid MAIN Generate saves neutral 3.30 files while retaining the exact checked vendor build',async t=>{
 const f=await fixture(t,{prebid:true});
 await f.select('3.30.0');
 const saved=await f.generate('Neutral Prebid package');
 await verifySavedAndDownloaded(f,saved,{prebid:true});
 assert.equal(saved.manifest.prebidBuild.sha256,VENDOR_SHA);
 assert.match(decode(saved.files['README.txt']),/Upload prebid\.js unchanged and load it before ads\.js/);
});

test('saved 3.30 generation preserves publisher-supplied brand text rather than globally replacing strings',async t=>{
 const f=await fixture(t,{prebid:true,publisherText:true});
 await f.select('3.30.0');
 const beforeConfig=f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get(SITE).config_json;
 const saved=await f.generate('Publisher text is data');
 await verifySavedAndDownloaded(f,saved,{prebid:true,neutral:false});
 const config=JSON.parse(decode(saved.files['config.json']));
 assert.equal(config.core.gamPath,f.gamPath);
 assert(config.core.explicitUnits.some(row=>row.id===f.code));
 for(const name of ['ads.js','ads.min.js']){
  assert(decode(saved.files[name]).includes(f.code),`${name}: exact publisher GAM code`);
  assert(decode(saved.files[name]).includes(f.gamPath),`${name}: exact publisher GAM path`);
  assert(decode(saved.files[name]).includes('tessera.publisher.example.invalid'),`${name}: exact partner parameter`);
 }
 assert(decode(saved.files['implementation.html']).includes(f.siteName));
 assert(decode(saved.files['div-export.csv']).includes(f.code));
 assert.equal(f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get(SITE).config_json,beforeConfig,'stored publisher configuration is not scrubbed');
});
