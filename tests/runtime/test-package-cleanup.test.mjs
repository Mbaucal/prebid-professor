import test from 'node:test';
import assert from 'node:assert/strict';
import {unzipSync} from 'fflate';
import worker from '../../worker/test-workspace/index.mjs';
import {workspaceStore,ORIGIN,TEST_EMAIL,TEST_PASSWORD} from '../support/test-workspace-store.mjs';
import {initializeTestSchema,inspectTestSchema} from '../../worker/test-workspace/schema.mjs';
import {cleanupState,clearPackages} from '../../worker/test-workspace/package-cleanup.mjs';
import {saveDraftRelease} from '../../worker/runtime/draft-release-store.mjs';
import {buildArtifactCandidate} from '../../worker/runtime/artifact-candidate.mjs';
import {fixture,configure,pin,TS,takeOver} from './artifact-fixture.mjs';
import {sha256} from '../../worker/runtime/prebid-artifact-check.mjs';
import {runtimeCatalog,buildArtifactCandidate as buildSelectedArtifact} from '../../worker/test-workspace/runtime-catalog.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {siteRuntimeSettings,changeSiteRuntime} from '../../worker/site-runtime/service.mjs';
import {activeCompilerExecutor} from '../../scripts/active-compiler-executor.mjs';
const snapshot=configure(fixture(),c=>{c.enablePrebid=false;});
const base=await buildArtifactCandidate({snapshot,pin:pin(),prebid:null,takeOver:takeOver(),buildTimestamp:TS});
async function candidate(n){const c=structuredClone(base),encode=new TextEncoder();c.files['README.txt']=encode.encode('Synthetic cleanup package '+n);
 const m=JSON.parse(new TextDecoder().decode(c.files['manifest.json']));m.files['README.txt']={byteSize:c.files['README.txt'].length,sha256:await sha256(c.files['README.txt'])};c.files['manifest.json']=encode.encode(JSON.stringify(m));return c;}
async function setup(t){const f=workspaceStore();t.after(()=>f.close());await initializeTestSchema(f.env.DB,TEST_EMAIL);
 f.env.BUILDS.delete=async keys=>{for(const key of keys)f.objects.delete(key);};f.env.BUILDS.head=async key=>f.objects.has(key)?{key}:null;
 f.save=async(n)=>saveDraftRelease({isolation:'explicit-test-store',db:f.env.DB,bucket:f.env.BUILDS},{siteId:'test-site',candidate:await candidate(n),actor:TEST_EMAIL});
 f.clear=async()=>clearPackages(f.env,TEST_EMAIL,{revision:(await cleanupState(f.env)).revision,acknowledge:true});return f;}
test('20-package limit is freed and a new package saves; settings, Prebid and deployment copies survive',async t=>{
 const f=await setup(t);for(let n=0;n<20;n++)await f.save(n);
 await assert.rejects(f.save(20),/TEST_DRAFT_QUOTA/);
 const before=f.sqlite.prepare('SELECT * FROM publisher_configs').all();const publishers=f.sqlite.prepare('SELECT * FROM publishers').all();
 f.objects.set('test-deployments/v1/packages/preserved.zip',new Uint8Array([7]));f.objects.set('publishers/test-site/prebid-builds/preserved/prebid.js',new Uint8Array([8]));
 const r=await f.clear();assert.equal(r.deleted,20);assert.equal(r.count,0);assert.equal(r.pending,0);assert.equal(f.objects.size,2);
 assert.deepEqual(f.sqlite.prepare('SELECT * FROM publisher_configs').all(),before);assert.deepEqual(f.sqlite.prepare('SELECT * FROM publishers').all(),publishers);
 assert.equal((await inspectTestSchema(f.env.DB)).ready,true);await f.save(21);assert.equal((await cleanupState(f.env)).count,1);
});
test('TEST candidate ZIP downloads at 20 stored packages without changing history, quota or settings; stale and declined requests fail',async t=>{
 const f=await setup(t),settings=await siteRuntimeSettings(f.env,'test-site'),runtime=settings.runtimes.find(row=>row.version==='3.41.1');assert(runtime);
 await changeSiteRuntime(f.env,'test-site',TEST_EMAIL,{action:'setup',revision:settings.revision,runtime:runtime.pin,allowPreview:true,enablePrebid:false});
 for(let n=0;n<20;n++)await f.save(n);
 const login=await worker.fetch(new Request(ORIGIN+'/api/auth/login',{method:'POST',headers:{origin:ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env);
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const response=await worker.fetch(new Request(ORIGIN+'/test-api/site-packages',{headers:{cookie}}),f.env);assert.equal(response.status,200);
 const displayed=await response.json();assert.equal(displayed.releases.length,20);assert.equal(displayed.cleanup.count,20);assert.equal(displayed.ready,true);
 const tables=f.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name<>'audit_log' ORDER BY name").all().map(row=>row.name);
 const data=()=>tables.map(name=>[name,f.sqlite.prepare(`SELECT * FROM "${name}"`).all()]);
 const before=data(),objects=structuredClone(f.objects),puts=f.log.puts.length,audits=f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all();
 const send=body=>worker.fetch(new Request(ORIGIN+'/test-api/site-runtime',{method:'POST',headers:{cookie,origin:ORIGIN,'content-type':'application/json'},body:JSON.stringify(body)}),f.env);
 const declined=await send({action:'bundle',revision:displayed.revision,acknowledge:false});assert.equal(declined.status,422);assert.match((await declined.json()).error,/Review this candidate/);
 assert.deepEqual(data(),before);assert.deepEqual(f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all(),audits);
 const zipResponse=await send({action:'bundle',revision:displayed.revision,acknowledge:true});assert.equal(zipResponse.status,200,await zipResponse.clone().text());
 assert.equal(zipResponse.headers.get('content-type'),'application/zip');assert.equal(zipResponse.headers.get('content-disposition'),'attachment; filename="test-site-3.41.1-candidate.zip"');
 const raw=new Uint8Array(await zipResponse.clone().arrayBuffer()),blobBytes=new Uint8Array(await(await zipResponse.blob()).arrayBuffer());assert.deepEqual(blobBytes,raw);
 const files=unzipSync(raw),manifest=JSON.parse(new TextDecoder().decode(files['manifest.json']));assert.equal(manifest.runtime.runtimeVersion,'3.41.1');assert.equal(manifest.runtime.runtimeSha256,runtime.pin.runtimeSha256);
 for(const [name,pin] of Object.entries(manifest.files)){assert.equal(files[name].length,pin.byteSize);assert.equal(await sha256(files[name]),pin.sha256);}
 assert.deepEqual(data(),before);assert.deepEqual(f.objects,objects);assert.equal(f.log.puts.length,puts);assert.equal((await cleanupState(f.env)).count,20);
 const extra=f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all().filter(row=>!audits.some(old=>old.id===row.id));assert.equal(extra.length,activeCompilerExecutor()?1:0);
 for(const row of extra){assert.equal(row.action,'compiler.generation.receipt');assert.equal(JSON.parse(row.details_json).operation,'minify-builtin-candidate-download');}
 f.sqlite.prepare("UPDATE publishers SET name='Changed after review' WHERE id='test-site'").run();
 const changed=data(),acceptedAudits=f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all();
 const stale=await send({action:'bundle',revision:displayed.revision,acknowledge:true});assert.equal(stale.status,409);assert.match((await stale.json()).error,/Site settings changed/);
 assert.deepEqual(data(),changed);assert.deepEqual(f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all(),acceptedAudits);assert.deepEqual(f.objects,objects);assert.equal(f.log.puts.length,puts);
});
test('stale preview and missing acknowledgement cannot delete any packages',async t=>{
 const f=await setup(t);await f.save(1);const s=await cleanupState(f.env);await f.save(2);
 await assert.rejects(clearPackages(f.env,TEST_EMAIL,{revision:s.revision,acknowledge:true}),/list changed/);
 await assert.rejects(clearPackages(f.env,TEST_EMAIL,{revision:(await cleanupState(f.env)).revision}),/Confirm/);assert.equal((await cleanupState(f.env)).count,2);
});
test('storage failure frees quota with persistent retry, then exact file cleanup succeeds',async t=>{
 const f=await setup(t);await f.save(1);const remove=f.env.BUILDS.delete;f.env.BUILDS.delete=async()=>{throw Error('R2 unavailable');};
 let r=await f.clear();assert.equal(r.count,0);assert.equal(r.pending,1);assert(f.objects.size>0);
 f.env.BUILDS.delete=remove;r=await f.clear();assert.equal(r.deleted,0);assert.equal(r.pending,0);assert.equal(f.objects.size,0);
});
test('failed SQL transaction leaves both data and files intact',async t=>{
 const f=await setup(t);await f.save(1);const bytes=f.objects.size;f.faults.batchAt=3;
 await assert.rejects(f.clear(),/injected schema failure/);assert.equal(f.objects.size,bytes);assert.equal((await cleanupState(f.env)).count,1);assert.equal((await cleanupState(f.env)).pending,0);
});
test('old Save retries cannot recreate a deleted package or write its files',async t=>{
 const f=await setup(t);await f.save(1);await f.clear();const writes=f.log.puts.length;
 await assert.rejects(f.save(1),/reservation/);assert.equal(f.log.puts.length,writes);assert.equal((await cleanupState(f.env)).count,0);
});
test('a Save already waiting to register cannot resurrect a concurrently deleted package',async t=>{
 const f=await setup(t);await f.save(1);const batch=f.env.DB.batch;let race=true;
 f.env.DB.batch=async statements=>{if(race&&statements.some(s=>s.sql.startsWith('INSERT INTO releases'))){race=false;await f.clear();}return batch(statements);};
 await assert.rejects(f.save(1));assert.equal((await cleanupState(f.env)).count,0);assert.equal(f.objects.size,0);
});
test('a forged descriptor cannot expand deletion outside the saved package',async t=>{
 const f=await setup(t);await f.save(1);const row=f.sqlite.prepare('SELECT descriptor_json FROM builtin_draft_uploads').get();
 const d=JSON.parse(row.descriptor_json);d.files[0].name='../../prebid.js';f.sqlite.prepare('UPDATE builtin_draft_uploads SET descriptor_json=?').run(JSON.stringify(d));
 await assert.rejects(f.clear(),/file inventory/);assert(f.objects.size>0);
});
test('incomplete upload is retained while stored packages can be cleared',async t=>{
 const f=await setup(t);await f.save(1);f.faults.putName='ads.js';await assert.rejects(f.save(2));f.faults.putName='';
 const r=await f.clear();assert.equal(r.deleted,1);assert.equal(r.protectedCount,1);assert.equal(r.count,1);
});
test('an active release reference prevents deletion',async t=>{
 const f=await setup(t);const saved=await f.save(1);f.sqlite.prepare('UPDATE publishers SET current_release_id=?').run(saved.draft.id);
 await assert.rejects(f.clear(),/active package/);assert(f.objects.size>0);
});
test('cleanup endpoint requires existing TEST login, same origin and exact scope',async t=>{
 const f=await setup(t);await f.save(1);
 const post=(headers={},body={})=>new Request(ORIGIN+'/test-api/package-cleanup',{method:'POST',headers:{origin:ORIGIN,'content-type':'application/json',...headers},body:JSON.stringify(body)});
 assert.equal((await worker.fetch(post(),f.env)).status,401);
 const login=await worker.fetch(new Request(ORIGIN+'/api/auth/login',{method:'POST',headers:{origin:ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env);
 const cookie=login.headers.get('set-cookie').split(';')[0];
 assert.equal((await worker.fetch(post({cookie,origin:'https://foreign.invalid'}),f.env)).status,403);
 let response=await worker.fetch(new Request(ORIGIN+'/test-api/package-cleanup',{headers:{cookie}}),f.env);assert.equal(response.status,200);const s=await response.json();
 assert.equal((await worker.fetch(post({cookie},{revision:s.revision,acknowledge:true,siteId:'politika'}),f.env)).status,422);
 response=await worker.fetch(post({cookie},{revision:s.revision,acknowledge:true}),f.env);assert.equal(response.status,200);assert.equal((await response.json()).count,0);
});
test('registered combined publisher files remain readable and cleanup retries only their exact scoped keys',async t=>{
 const f=await setup(t),snapshot=await readPreviewSnapshot(f.env.DB.withSession('first-primary'),'test-site',{includePrebid:true});
 const runtime=runtimeCatalog.find(row=>row.version==='3.39.0');assert(runtime);
 const candidate=await buildSelectedArtifact({snapshot,pin:pinRuntime(runtime,{allowPreview:true}),prebid:null,buildTimestamp:TS});
 assert(candidate.files['publisher-integration.csv']);
 await saveDraftRelease({isolation:'explicit-test-store',db:f.env.DB,bucket:f.env.BUILDS},{siteId:'test-site',candidate,actor:TEST_EMAIL});
 assert.equal((await cleanupState(f.env)).deletable,1);
 const row=f.sqlite.prepare('SELECT descriptor_json FROM builtin_draft_uploads').get(),forged=JSON.parse(row.descriptor_json);
 forged.runtime.runtimeSha256='0'.repeat(64);f.sqlite.prepare('UPDATE builtin_draft_uploads SET descriptor_json=?').run(JSON.stringify(forged));
 await assert.rejects(cleanupState(f.env),/publisher package runtime differs/);
 f.sqlite.prepare('UPDATE builtin_draft_uploads SET descriptor_json=?').run(row.descriptor_json);
 const remove=f.env.BUILDS.delete;f.env.BUILDS.delete=async()=>{throw Error('Synthetic storage interruption');};
 assert.equal((await f.clear()).pending,1);assert(f.objects.size>0);
 f.env.BUILDS.delete=remove;assert.equal((await f.clear()).pending,0);assert.equal(f.objects.size,0);
});
