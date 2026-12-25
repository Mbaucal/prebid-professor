/** Authenticated isolated TEST bridge qualification with actual registered
 * generator/SDK bytes. This executes no advertising SDK or browser runtime. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve,dirname} from 'node:path';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import worker from '../../worker/test-workspace/index.mjs';
import {workspaceStore,ORIGIN,TEST_EMAIL,TEST_PASSWORD} from '../support/test-workspace-store.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {testRuntimeIdentities} from '../../worker/test-workspace/runtime-availability.mjs';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {descriptor,sourceComponents} from '../../.generated/runtime-3411-manifest.mjs';
import {runtime3411Source} from '../../scripts/prepare-runtime3411.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {saveDraftRelease} from '../../worker/runtime/draft-release-store.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),decode=bytes=>new TextDecoder().decode(bytes),BASE='7b5cc6ae7ce5d820fd723fa8b4a70a87d9300b23';
const sdk=new Uint8Array(readFileSync('vendor/prebid/ad-viewability-11.34.0-1/prebid.js')),fixtures=[];
const output=resolve(process.env.TESSERA3411_TEST_EVIDENCE_DIR??'.generated/runtime3411-test-bridge'),cases=[],gates=[];
const sourceHead=execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim(),cleanSource=execFileSync('git',['status','--porcelain','--untracked-files=no'],{encoding:'utf8'}).trim()==='';
const harnessFiles=['tests/runtime/runtime3411-test-bridge.test.mjs','tests/support/test-workspace-store.mjs','worker/test-workspace/index.mjs','worker/test-workspace/boundary.mjs','worker/test-workspace/site-workspace.mjs','worker/test-workspace/site-draft.mjs','worker/test-workspace/prebid-files.mjs','worker/test-workspace/prebid-settings.mjs','worker/test-workspace/runtime-catalog.mjs','worker/test-workspace/package-cleanup.mjs','worker/site-runtime/service.mjs','worker/site-runtime/setup-state.mjs','worker/site-runtime/releases.mjs','worker/prebid-mode.ts'];
const harness={sourceRoot:process.cwd(),sourceHead,files:Object.fromEntries(harnessFiles.map(path=>[path,sha(readFileSync(path))]))};
const canonical=value=>JSON.stringify(value,(_key,row)=>row&&typeof row==='object'&&!Array.isArray(row)?Object.fromEntries(Object.keys(row).sort().map(key=>[key,row[key]])):row);
function evidence(path,value){const bytes=value instanceof Uint8Array?value:Buffer.from(typeof value==='string'?value:JSON.stringify(value,null,2)+'\n'),target=resolve(output,path);mkdirSync(dirname(target),{recursive:true});writeFileSync(target,bytes);return {path:target,sha256:sha(bytes)};}
test.after(()=>{const stable=harnessFiles.every(path=>sha(readFileSync(path))===harness.files[path])&&execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim()===sourceHead,completed=cases.length===2&&gates.length===6&&stable;evidence('receipt.json',{schemaVersion:1,kind:'runtime3411-test-authenticated-bridge',status:completed?'PASS':'INCOMPLETE',completed,scope:'actual authenticated TEST Worker Requests/Responses with SQLite and private R2 fixture; not hosted/native execution',source:{runtimeId:descriptor.id,version:descriptor.version,runtimeSha256:descriptor.codeSha256,sourceHead,cleanSource,stable},harness,gates,cases});});
test.afterEach(()=>{while(fixtures.length)fixtures.pop().close();});
async function call(f,path,{method='GET',body,raw,headers={},cookie=f.cookie,origin=ORIGIN}={}){
 const response=await worker.fetch(new Request(ORIGIN+path,{method,headers:{...(cookie?{cookie}:{}),...(method!=='GET'?{origin}:{}),...(body?{'content-type':'application/json'}:{}),...headers},body:raw??(body?JSON.stringify(body):undefined)}),f.env);
 const data=response.headers.get('content-type')?.includes('application/json')?await response.clone().json():null;return {response,data};
}
async function json(f,path,options={},status=200){const result=await call(f,path,options);assert.equal(result.response.status,status,JSON.stringify(result.data));return result.data;}
async function fixture(userSync){const f=workspaceStore({prebidFiles:true});fixtures.push(f);f.evidencePrefix=userSync===false?'false':'absent';f.artifacts=[];f.abPackages=[];
 const login=await call(f,'/api/auth/login',{method:'POST',raw:new URLSearchParams({email:TEST_EMAIL,password:TEST_PASSWORD}),headers:{'content-type':'application/x-www-form-urlencoded'},cookie:null});assert.equal(login.response.status,303);f.cookie=login.response.headers.get('set-cookie').split(';')[0];
 await json(f,'/test-api/setup',{method:'POST',body:{confirm:'prepare-empty-test-database'}});
 if(userSync!==undefined){const c=JSON.parse(f.sqlite.prepare('SELECT config_json FROM publisher_configs').get().config_json);c.userSync=userSync;f.sqlite.prepare('UPDATE publisher_configs SET config_json=?').run(JSON.stringify(c));}
 return f;}
const state=f=>readPreviewSnapshot(f.env.DB,'test-site',{includePrebid:true});
const config=f=>JSON.parse(f.sqlite.prepare('SELECT config_json FROM publisher_configs').get().config_json);
async function choose(f,version){const s=await json(f,'/test-api/runtime-selection'),runtime=s.runtimes.find(row=>row.version===version);assert(runtime,version);return json(f,'/test-api/runtime-selection',{method:'POST',body:{expectedRevision:s.revision,selection:{runtime:runtime.pin,allowPreview:true,enablePrebid:s.enablePrebid,prebidBuildId:s.prebidBuildId}}});}
async function sharedSetup(f,enabled){const s=await json(f,'/test-api/site-runtime'),runtime=s.runtimes.find(row=>row.version==='3.41.1');assert.equal(s.runtimes.length,34);return json(f,'/test-api/site-runtime',{method:'POST',body:{action:'setup',revision:s.revision,runtime:runtime.pin,allowPreview:true,enablePrebid:enabled}});}
async function mode(f,enabled,id=null){const s=await json(f,'/test-api/prebid-settings');return json(f,'/test-api/prebid-settings',{method:'POST',body:{expectedRevision:s.revision,acknowledge:true,version:'11.34.0',options:s.options,draft:{...s.draft,enablePrebid:enabled,buildId:id??s.draft.buildId,bidders:id?[{bidder:'pubmatic',params:{publisherId:'synthetic',adSlot:'synthetic'},enabled:true}]:s.draft.bidders}}});}
async function generate(f,note,{shared=false}={}){
 const {prebidBuilds,...original}=await state(f);let result,saved,id;
 if(shared){const ready=await json(f,'/test-api/site-packages');assert.equal(ready.ready,true,ready.error);result=await json(f,'/test-api/site-packages',{method:'POST',body:{action:'generate',revision:ready.revision,notes:note}},201);id=result.release.id;saved=result;const index=await json(f,'/test-api/releases/'+id+'/index');result={...result,descriptor:index.descriptor};}
 else{result=await json(f,'/test-api/generate',{method:'POST',body:{acknowledge:true,takeOverEnabled:false}});saved=await json(f,'/test-api/save',{method:'POST',body:{receipt:result.receipt,acknowledge:true,note}});id=saved.draft.id;}
 const download=await call(f,'/test-api/releases/'+id+'/download');
 assert.equal(download.response.status,200,JSON.stringify(download.data));const bytes=new Uint8Array(await download.response.arrayBuffer()),files=unzipSync(bytes),manifest=JSON.parse(decode(files['manifest.json']));
 const prefix=f.evidencePrefix+'/'+id;for(const[name,value]of Object.entries(files))evidence(prefix+'/files/'+name,value);
 const snapshot=evidence(prefix+'/original-snapshot.json',original),digestInput=evidence(prefix+'/snapshot-digest-input.json',canonical(original));assert.equal(digestInput.sha256,await digest(original));assert.equal(manifest.configHash,await digest(original));
 const zip=evidence(prefix+'/original.zip',bytes),provenance=evidence(prefix+'/operation.json',{operation:shared?'shared-generate-and-save':'review-then-save',generationStatus:shared?201:200,saveStatus:shared?201:200,downloadStatus:200,descriptor:result.descriptor,saved,zip});
 f.artifacts.push({key:f.evidencePrefix+'-'+id,filesDir:resolve(output,prefix,'files'),sourceKind:manifest.kind,originalSnapshot:{...snapshot,expectedConfigHash:await digest(original),digestInputPath:digestInput.path,digestInputSha256:digestInput.sha256},sdkReference:files['prebid.js']?{profile:'feature1134',sha256:sha(sdk),modules:manifest.prebidBuild.modules}:null,acquisition:{kind:'local-parity',zip,provenance}});
 return {id,bytes,files,manifest,result};
}
function invariant(snapshot){const value=structuredClone(snapshot),c=JSON.parse(value.config.config_json);delete c.enablePrebid;c.builtinRuntimeSelection.prebid=null;value.config.config_json=JSON.stringify(c);return value;}

test('TEST retains all 60 prior history rows byte-for-byte, offers all 30 old choices plus exact 3411, 3412, 3413 and 3414, and matches the frozen 3411 source closure',async()=>{
 const before=execFileSync('git',['show',BASE+':worker/runtime/runtime-releases.json'],{encoding:'utf8'}),now=readFileSync('worker/runtime/runtime-releases.json','utf8');assert.equal(JSON.parse(before).length,60);assert.equal(runtimeReleaseHistory.length,65);assert.deepEqual(runtimeReleaseHistory.slice(5),JSON.parse(before));assert.deepEqual(runtimeReleaseHistory.slice(0,5).map(row=>row.id),['ad-runtime-3.41.4-preview.2','ad-runtime-3.41.4','ad-runtime-3.41.3','ad-runtime-3.41.2','ad-runtime-3.41.1']);assert.equal(runtimeReleaseHistory[3].codeSha256,'a37c7575f64472ab5ad9bc1cf8efd5b3610415ce42a0ade68b704024d78155ef');assert.equal(runtimeReleaseHistory[3].sourceCommit,'30c0e8bce9f7663974da62c2c9ecf1d5ceb3d697');assert(now.endsWith(before.slice(before.indexOf('\n')+1)));
 assert.equal(runtimeCatalog.length,34);assert.deepEqual(testRuntimeIdentities.map(([id,version])=>id+'@'+version).sort(),runtimeCatalog.map(row=>row.id+'@'+row.version).sort());assert.equal(runtimeCatalog.filter(row=>row.id==='ad-runtime-3.41.1').length,1);assert(runtimeCatalog.some(row=>row.id==='tessera-demand-v1'));assert(runtimeCatalog.some(row=>row.id==='tessera-creatives-preview-1'));
 assert.equal(runtimeReleaseHistory[1].codeSha256,'443c5fe1c87ae1931cbf14d4af25b4e59d66d38558de6fe58e7782902be1f2a8');assert.equal(runtimeReleaseHistory[0].codeSha256,'456b3c37ec74d917254b534143aecfafc1fe4d893f682a1d0516110d843e2ac7');assert.equal(runtimeCatalog.some(row=>row.version==='3.41.5'),false);
 const fresh=await runtime3411Source(process.cwd());assert.equal(fresh.codeSha256,descriptor.codeSha256);assert.deepEqual(fresh.components,sourceComponents);assert.equal(sourceComponents.length,479);assert.equal(runtimeReleaseHistory.find(row=>row.id===descriptor.id).codeSha256,descriptor.codeSha256);gates.push('source-registry');
});
for(const userSync of [undefined,false])test(`authenticated TEST original packages and A/B retain schema2 mode/build intent, userSync ${String(userSync)}`,async()=>{
 const f=await fixture(userSync);await choose(f,'3.40.1');const old=await generate(f,'Original 3401 retained');if(userSync===false)await sharedSetup(f,true);else await choose(f,'3.41.1');
 await mode(f,true);let s=await json(f,'/test-api/prebid-settings');assert.equal(s.draft.enablePrebid,true);assert.equal(s.draft.buildId,null);assert(s.validationIssue);assert.equal(s.dualModeHtml,true);
 const beforePending=f.objects.size,pending=await call(f,'/test-api/generate',{method:'POST',body:{acknowledge:true,takeOverEnabled:false}});assert([409,422].includes(pending.response.status));assert.equal(f.objects.size,beforePending);
 const upload=await json(f,'/test-api/prebid/upload',{method:'POST',raw:sdk,headers:{'content-type':'application/javascript','x-tessera-upload':'prebid-test-file'}});const id=upload.file.id;
 await mode(f,true,id);s=await json(f,'/test-api/prebid-settings');assert.equal(s.validationIssue,null);assert.equal(s.draft.buildId,id);assert.equal(s.version,'11.34.0');assert.equal(config(f).builtinRuntimeSelection.schemaVersion,2);assert.equal(config(f).builtinRuntimeSelection.prebid.sha256,sha(sdk));const baseline=invariant(await state(f));
 const on=await generate(f,'3411 ON A',{shared:userSync===false});assert.equal(Object.keys(on.files).length,13);assert.deepEqual(on.files['prebid.js'],sdk);assert.equal(on.manifest.runtime.runtimeSha256,descriptor.codeSha256);assert.equal(on.manifest.nativeBootstrap.sha256,sha(sdk));
 await mode(f,false);assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,id);assert.equal(config(f).builtinRuntimeSelection.prebid,null);assert.deepEqual(invariant(await state(f)),baseline);
 const off=await generate(f,'3411 OFF A',{shared:userSync===false});assert.equal(Object.keys(off.files).length,11);assert.equal(off.files['prebid.js'],undefined);assert.equal(off.files['deals-plan.json'],undefined);assert.equal(off.manifest.nativeBootstrap,null);assert(!decode(off.files['ads.js']).includes('__AD_SDK_LEASE_3411'));
 await mode(f,true);assert.deepEqual(invariant(await state(f)),baseline);assert.equal(config(f).builtinRuntimeSelection.prebid.sha256,sha(sdk));const again=await generate(f,'3411 ON B');assert.equal(Object.keys(again.files).length,13);assert.deepEqual(again.files['prebid.js'],sdk);
 assert.equal(Object.hasOwn(config(f),'userSync'),userSync!==undefined);if(userSync!==undefined)assert.equal(config(f).userSync,userSync);
 const listed=await json(f,'/test-api/ab-packages');assert(listed.arms.some(row=>row.id===on.id&&row.runtimeVersion==='3.41.1'));assert(listed.arms.some(row=>row.id===old.id&&row.runtimeVersion==='3.40.1'));
 for(const counted of [false,true]){const name='341_'+(userSync===false?'false':'absent')+'_'+(counted?'counted':'plain'),saved=await json(f,'/test-api/ab-packages',{method:'POST',body:{name,testId:name,releaseA:on.id,releaseB:again.id,trafficBPercent:50,pageCounting:counted}},201);assert.equal(saved.test.loaderVersion,counted?'1.7.3':'1.7.2');
  const record=await json(f,'/test-api/ab-packages/'+saved.test.id+'/record');assert.equal(record.nativeBootstrap.sha256,sha(sdk));assert.equal(record.sources.A.sourceKind,'candidate');const recordRef=evidence(f.evidencePrefix+'/ab-'+(counted?'counted':'plain')+'/record.json',record);
  const zip=await call(f,'/test-api/ab-packages/'+saved.test.id+'/download');assert.equal(zip.response.status,200);const zipBytes=new Uint8Array(await zip.response.arrayBuffer()),files=unzipSync(zipBytes);assert.equal(sha(zipBytes),zip.response.headers.get('x-content-sha256'));assert.deepEqual(files['prebid.js'],sdk);assert.deepEqual(files['r/'+on.id+'/ads.js'],on.files['ads.min.js']);assert.deepEqual(files['r/'+again.id+'/ads.js'],again.files['ads.min.js']);f.abPackages.push({record:recordRef,zip:evidence(f.evidencePrefix+'/ab-'+(counted?'counted':'plain')+'/original.zip',zipBytes),loaderVersion:record.loader.version});
 }
 const puts=f.log.puts.length;await json(f,'/test-api/ab-packages',{method:'POST',body:{name:'Mixed refused',testId:'mixed_'+String(userSync===false),releaseA:on.id,releaseB:off.id,trafficBPercent:50,pageCounting:false}},422);assert.equal(f.log.puts.length,puts);
 const downloaded=await call(f,'/test-api/releases/'+old.id+'/download');assert.deepEqual(new Uint8Array(await downloaded.response.arrayBuffer()),old.bytes);assert.equal(f.sqlite.prepare("SELECT count(*) n FROM releases WHERE status IN ('production','staging')").get().n,0);cases.push({userSync:userSync===undefined?'absent':'explicit-false',invariantSha256:sha(canonical(invariant(await state(f)))),finalSnapshot:evidence(f.evidencePrefix+'/final-snapshot.json',await state(f)),artifacts:f.artifacts,abPackages:f.abPackages,oldZipUnchanged:true});
});

test('new 3411 TEST endpoints retain authentication, same-origin, site and 8 MiB upload boundaries',async()=>{
 const f=await fixture();await choose(f,'3.41.1');
 const denied=await call(f,'/test-api/prebid-settings',{cookie:null});assert.equal(denied.response.status,401);
 const s=await json(f,'/test-api/prebid-settings');await json(f,'/test-api/prebid-settings',{method:'POST',origin:'https://foreign.invalid',body:{expectedRevision:s.revision,acknowledge:true,draft:s.draft,version:s.version,options:s.options}},403);
 const over=await call(f,'/test-api/prebid/upload',{method:'POST',raw:'x',headers:{'content-type':'application/javascript','x-tessera-upload':'prebid-test-file','content-length':String(8*1024*1024+1)}});assert.equal(over.response.status,413);
 const shared=await json(f,'/test-api/site-runtime'),runtime=shared.runtimes.find(row=>row.version==='3.41.1').pin;const body={action:'setup',revision:shared.revision,runtime,allowPreview:true,enablePrebid:true};
 assert.equal((await call(f,'/test-api/site-runtime',{cookie:null})).response.status,401);await json(f,'/test-api/site-runtime',{method:'POST',origin:'https://foreign.invalid',body},403);for(const extra of [{siteId:'foreign'},{testOnly:true}])await json(f,'/test-api/site-runtime',{method:'POST',body:{...body,...extra}},422);
 const puts=f.log.puts.length;await json(f,'/test-api/ab-packages',{method:'POST',body:{siteId:'foreign',name:'Bad',testId:'bad',releaseA:'x',releaseB:'x',trafficBPercent:50,pageCounting:false}},422);assert.equal(f.log.puts.length,puts);gates.push('auth-origin-site-size');
});

test('authenticated historical selection A migrates to pending 3411 without adopting ambient B; explicit OFF selection may replace intent',async()=>{
 const f=await fixture(false);await choose(f,'3.24.0');
 const upload=bytes=>json(f,'/test-api/prebid/upload',{method:'POST',raw:bytes,headers:{'content-type':'application/javascript','x-tessera-upload':'prebid-test-file'}});
 const a=(await upload(sdk)).file.id;await mode(f,true,a);assert.equal(config(f).builtinRuntimeSelection.schemaVersion,1);
 // The old form historically initializes User IDs. The migration fixture starts
 // from an already saved explicit-false preference, which 3411 must preserve.
 const previous=config(f);previous.userSync=false;previous.testPrebidDraft.requestedBuildVersion='11.34.0';f.sqlite.prepare('UPDATE publisher_configs SET config_json=?').run(JSON.stringify(previous));
 const b=(await upload(new Uint8Array(readFileSync('vendor/prebid/tanjug-11.34.0/prebid.js')))).file.id;assert.notEqual(a,b);
 // Model an independently changed ambient current record; selecting a generator
 // must preserve the operator's historical choice, never infer replacement.
 f.sqlite.prepare("UPDATE prebid_builds SET status=CASE WHEN id=? THEN 'current' ELSE 'archived' END WHERE publisher_id='test-site'").run(b);
 const gets=f.log.gets.length;await sharedSetup(f,true);assert.equal(f.log.gets.length,gets);
 assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,a);assert.equal(config(f).builtinRuntimeSelection.prebid,null);assert.equal(config(f).testPrebidDraft.requestedBuildVersion,'11.34.0');
 await mode(f,true);await mode(f,false);await mode(f,true);assert.equal(f.log.gets.length,gets);assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,a);assert.equal(config(f).userSync,false);
 const refused=await call(f,'/test-api/generate',{method:'POST',body:{acknowledge:true}});assert.equal(refused.response.status,409);assert.equal(f.log.gets.length,gets);
 await mode(f,false,b);assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,b);assert.equal(config(f).builtinRuntimeSelection.prebid,null);assert.equal(f.log.gets.length,gets);assert.equal(config(f).userSync,false);gates.push('retained-historical-sdk-intent');
});

for(const userSync of [undefined,false])test(`shared authenticated TEST Script setup saves incomplete 3411 intent and preserves userSync ${String(userSync)}`,async()=>{
 const f=await fixture(userSync),before=(await state(f)).units;for(const enabled of [true,false,true]){await sharedSetup(f,enabled);const s=await json(f,'/test-api/site-runtime');assert.equal(s.enablePrebid,enabled);assert.equal(config(f).builtinRuntimeSelection.schemaVersion,2);assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,null);assert.deepEqual((await state(f)).units,before);assert.equal(Object.hasOwn(config(f),'userSync'),userSync!==undefined);if(userSync!==undefined)assert.equal(config(f).userSync,userSync);}
 for(const path of ['/test-api/site-runtime','/test-api/status','/test-api/runtime-selection','/test-api/site-settings','/test-api/prebid-settings','/test-api/site-packages','/test-api/config-controls/container-layout','/test-api/config-controls/publisher-compatibility','/test-api/config-controls/runtime-integrations','/test-api/config-controls/revenue-optimization'])await json(f,path);
 assert.equal(f.log.gets.length,0);assert.equal(f.log.puts.length,0);const p=await json(f,'/test-api/site-packages');assert.equal(p.ready,false);assert(p.generationIssue);assert.equal(config(f).builtinRuntimeSelection.prebid,null);const refused=await call(f,'/test-api/site-packages',{method:'POST',body:{action:'generate',revision:p.revision,notes:'Pending shared setup'}});assert([409,422].includes(refused.response.status));assert.equal(f.log.puts.length,0);gates.push('shared-setup-'+String(userSync));
});

test('exact 3411 cleanup handles 13 ON and 11 OFF files, retries only owned keys and keeps SDK/config/tombstones',async()=>{
 const f=await fixture(false);f.evidencePrefix='cleanup';await sharedSetup(f,false);
 const a=await json(f,'/test-api/prebid/upload',{method:'POST',raw:sdk,headers:{'content-type':'application/javascript','x-tessera-upload':'prebid-test-file'}});await mode(f,true,a.file.id);
 const on=await generate(f,'Cleanup ON',{shared:true});await mode(f,false);const off=await generate(f,'Cleanup OFF',{shared:true});
 const before=config(f),row=f.sqlite.prepare('SELECT descriptor_json FROM builtin_draft_uploads WHERE release_id=?').get(on.id),forged=JSON.parse(row.descriptor_json);
 forged.files[0].name='../prebid.js';f.sqlite.prepare('UPDATE builtin_draft_uploads SET descriptor_json=? WHERE release_id=?').run(JSON.stringify(forged),on.id);
 await json(f,'/test-api/package-cleanup',{},409);f.sqlite.prepare('UPDATE builtin_draft_uploads SET descriptor_json=? WHERE release_id=?').run(row.descriptor_json,on.id);
 const remove=[];f.env.BUILDS.head=async key=>f.objects.has(key)?{key}:null;f.env.BUILDS.delete=async()=>{throw Error('Local interrupted delete');};
 const clear=async()=>{const state=await json(f,'/test-api/package-cleanup');return json(f,'/test-api/package-cleanup',{method:'POST',body:{revision:state.revision,acknowledge:true}});};
 let cleared=await clear();assert.equal(cleared.pending,2);assert.equal(cleared.count,0);assert.deepEqual(config(f),before);
 f.env.BUILDS.delete=async keys=>{remove.push([...keys]);for(const key of keys)f.objects.delete(key);};cleared=await clear();assert.equal(cleared.pending,0);assert.equal(cleared.deleted,0);
 assert.deepEqual(remove.map(keys=>keys.length).sort((a,b)=>a-b),[11,13]);assert(remove.flat().every(key=>key.startsWith('publishers/test-site/releases/'+on.id+'/')||key.startsWith('publishers/test-site/releases/'+off.id+'/')));
 assert.deepEqual(config(f),before);assert.equal(f.sqlite.prepare("SELECT count(*) n FROM prebid_builds WHERE status='current'").get().n,1);assert([...f.objects.keys()].some(key=>key.includes('/prebid-builds/')));
 const writes=f.log.puts.length;await assert.rejects(saveDraftRelease({isolation:'explicit-test-store',db:f.env.DB,bucket:f.env.BUILDS},{siteId:'test-site',candidate:{manifest:on.manifest,files:on.files},actor:TEST_EMAIL}),/reservation/);assert.equal(f.log.puts.length,writes);gates.push('exact-cleanup-retry-tombstones');
});
