/** Authenticated-service/CAS regressions. SDK bytes are verified, never executed.
 * TEST retains its existing catalog: 3.24.0 is its available Prebid-capable
 * legacy profile; the MAIN counterpart exercises 3.35.4. No catalog is widened. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {workspaceStore,ORIGIN,TEST_EMAIL,TEST_PASSWORD} from '../support/test-workspace-store.mjs';
import testWorker from '../../worker/test-workspace/index.mjs';
import {initializeTestSchema} from '../../worker/test-workspace/schema.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {readRuntimeSelectionSettings,saveRuntimeSelectionSettings,selectedWorkspaceRuntime} from '../../worker/test-workspace/runtime-selection.mjs';
import {getPrebidSettings,savePrebidSettings,saveBuildPlan,prebidStore} from '../../worker/test-workspace/prebid-settings.mjs';
import {storePrebidFile} from '../../worker/test-workspace/prebid-files.mjs';
import {buildArtifactCandidate,runtimeCatalog,readPinnedSiteRuntime,prepareSiteRuntimeSelection} from '../../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {changeSiteRuntime} from '../../worker/site-runtime/service.mjs';
import {updatePrebidMode} from '../../worker/prebid-mode.ts';
import {activatePrebidBuild} from '../../worker/prebid-builds.ts';
import {storedPrebidBuildIntent,captureSelectionData} from '../../worker/site-runtime/prebid-build-intent.mjs';

const actor='transition-fixture@example.invalid';
const bytes=new Uint8Array(readFileSync('vendor/prebid/tanjug-11.34.0/prebid.js'));
const active=[];
test.before(()=>{globalThis.fetch=()=>assert.fail('No external requests in selection regression');});
test.afterEach(()=>{while(active.length)active.pop().close();});
const snapshot=f=>readPreviewSnapshot(f.env.DB.withSession('first-primary'),'test-site',{includePrebid:true});
const config=f=>JSON.parse(f.sqlite.prepare("SELECT config_json FROM publisher_configs WHERE publisher_id='test-site'").get().config_json);
const write=(f,c)=>f.sqlite.prepare("UPDATE publisher_configs SET config_json=? WHERE publisher_id='test-site'").run(JSON.stringify(c));
const pin=version=>pinRuntime(runtimeCatalog.find(r=>r.version===version),{allowPreview:true});
async function select(f,version){const s=await readRuntimeSelectionSettings(f.env);return saveRuntimeSelectionSettings(f.env,actor,{expectedRevision:s.revision,selection:{runtime:pin(version),allowPreview:true,enablePrebid:s.enablePrebid,prebidBuildId:s.prebidBuildId}});}
async function mode(f,enabled){const s=await getPrebidSettings(f.env);return savePrebidSettings(f.env,actor,{expectedRevision:s.revision,acknowledge:true,...(s.plan?{version:s.version,options:s.options}:{}),draft:{...s.draft,enablePrebid:enabled}});}
async function ready(version='3.41.0'){
 const f=workspaceStore({prebidFiles:true});active.push(f);await initializeTestSchema(f.env.DB,actor);await select(f,version);
 const uploaded=await storePrebidFile(prebidStore(f.env),bytes,actor),s=await getPrebidSettings(f.env);
 await savePrebidSettings(f.env,actor,{expectedRevision:s.revision,acknowledge:true,draft:{...s.draft,enablePrebid:true,buildId:uploaded.file.id,bidders:[{bidder:'pubmatic',params:{publisherId:'fixture',adSlot:'slot'},enabled:true}]}});
 assert.equal(config(f).builtinRuntimeSelection.prebid.id,uploaded.file.id);
 return {f,id:uploaded.file.id};
}
function inventory(s){const {config,...rest}=s;return rest;}

test('TEST saved SDK survives ON→OFF→3.40.1→3.41 ON and legacy OFF generation consumes no SDK',async()=>{
 const {f,id}=await ready();await mode(f,false);const before=await snapshot(f),beforeConfig=config(f),reads=f.log.gets.length;
 const result=await select(f,'3.40.1');assert(result.persisted&&result.changed);
 const legacy=await snapshot(f);assert.deepEqual(inventory(legacy),inventory(before));assert.equal(config(f).enablePrebid,false);
 assert.equal(config(f).builtinRuntimeSelection.schemaVersion,1);assert.equal(config(f).builtinRuntimeSelection.prebid,null);
 const state=await readRuntimeSelectionSettings(f.env);assert.equal(state.prebidBuildId,id);assert.equal(state.validationIssue,null);
 const resolved=await selectedWorkspaceRuntime(legacy,f.env.BUILDS);assert.equal(resolved.prebid,null);
 const {prebidBuilds,...saved}=legacy,candidate=await buildArtifactCandidate({snapshot:saved,pin:resolved.pin,buildTimestamp:'20261221_120000',takeOver:{enabled:false},prebid:resolved.prebid});
 assert(!candidate.files['prebid.js']);assert.equal(f.log.gets.length,reads);
 await select(f,'3.41.0');assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,id);await mode(f,true);
 const restored=await snapshot(f);assert.deepEqual(inventory(restored),inventory(before));assert.equal(config(f).builtinRuntimeSelection.prebid.id,id);
 assert.deepEqual(config(f).runtimeControls,beforeConfig.runtimeControls);assert.deepEqual(config(f).userSync,beforeConfig.userSync);
});

test('TEST submitted mode/build identity is checked before legacy OFF normalization and stale saves write nothing',async()=>{
 const {f,id}=await ready();await mode(f,false);const state=await readRuntimeSelectionSettings(f.env),before=await snapshot(f),audits=f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n;
 const body={expectedRevision:state.revision,selection:{runtime:pin('3.40.1'),allowPreview:true,enablePrebid:false,prebidBuildId:id}};
 for(const mutate of [v=>delete v.selection.prebidBuildId,v=>v.selection.prebidBuildId=null,v=>v.selection.prebidBuildId='foreign-build',v=>v.selection.enablePrebid=true]){
  const changed=structuredClone(body);mutate(changed);await assert.rejects(saveRuntimeSelectionSettings(f.env,actor,changed),e=>e.status===422);assert.deepEqual(await snapshot(f),before);
 }
 const c=config(f);c.concurrent='retained';write(f,c);
 await assert.rejects(saveRuntimeSelectionSettings(f.env,actor,body),e=>e.status===409);
 assert.equal(config(f).concurrent,'retained');assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n,audits);
});

async function secondBuild(f,label=''){
 const sdk=new TextEncoder().encode('/* prebid.js v11.11.0\nModules: consentManagementTcf, tcfControl, currency, pubmaticBidAdapter */\nwindow.fixtureNotExecuted=true;'+label);
 return (await storePrebidFile(prebidStore(f.env),sdk,actor)).file.id;
}
function makeCurrent(f,id){f.sqlite.prepare("UPDATE prebid_builds SET status=CASE WHEN id=? THEN 'current' ELSE 'archived' END WHERE publisher_id='test-site'").run(id);}
async function mainSelect(f,version){return changeSiteRuntime(f.env,'test-site',actor,{action:'version',revision:await digest(await snapshot(f)),runtime:pin(version),allowPreview:true},{testOnly:true});}
async function mainMode(f,enabled){
 const r=await updatePrebidMode(new Request('https://fixture.invalid/mode',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({enabled})}),f.env,'test-site');
 assert.equal(r.status,200,await r.clone().text());return r;
}
async function strict(f){return readPinnedSiteRuntime({siteId:'test-site',snapshot:await snapshot(f),catalog:runtimeCatalog},f.env.BUILDS);}
async function authoredPlan(f){
 const s=await getPrebidSettings(f.env);
 await saveBuildPlan(f.env,actor,{expectedRevision:s.revision,acknowledge:true,version:'11.34.0',options:s.options,draft:s.draft});
 await mode(f,false);return config(f).testPrebidPlan;
}

test('unavailable remembered SDK and authored 341 plan survive legacy OFF save without adopting current B',async()=>{
 const {f,id:a}=await ready(),plan=await authoredPlan(f);await select(f,'3.40.1');
 const b=await secondBuild(f);makeCurrent(f,b);
 const before=await snapshot(f),reads=f.log.gets.length,settings=await getPrebidSettings(f.env);
 assert.equal(settings.draft.buildId,a);assert.equal(settings.version,'11.34.0');assert.deepEqual(settings.plan,plan);
 await mode(f,false);
 assert.deepEqual(config(f).testPrebidPlan,plan);assert.equal(config(f).testPrebidDraft.requestedBuildVersion,'11.34.0');
 assert.equal(f.sqlite.prepare("SELECT id FROM prebid_builds WHERE status='current'").get().id,b);
 assert.deepEqual(inventory(await snapshot(f)),inventory(before));assert.equal(f.log.gets.length,reads);
 await select(f,'3.41.0');assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,a);
 assert.equal(config(f).builtinRuntimeSelection.prebid,null);assert.equal((await strict(f)).prebid,null);
 await mode(f,true);
 assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,a);assert.equal(config(f).builtinRuntimeSelection.prebid,null);
 await assert.rejects(strict(f),e=>e.code==='prebid_selection_required');
 assert.equal(f.log.gets.length,reads,'neither pending restoration nor refused ON generation reads ambient B');
});

test('explicit saved null stays null across legacy and 341 despite a current SDK',async()=>{
 const {f}=await ready();await mode(f,false);const c=config(f);
 c.builtinRuntimeSelection.requestedPrebidBuildId=null;c.builtinRuntimeSelection.prebid=null;write(f,c);
 const reads=f.log.gets.length;await select(f,'3.40.1');
 assert.deepEqual(config(f).builtinRuntimePrebidIntent,{schemaVersion:1,requestedPrebidBuildId:null});
 assert.equal((await getPrebidSettings(f.env)).draft.buildId,null);
 await mode(f,false);await select(f,'3.41.0');
 assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,null);assert.equal(f.log.gets.length,reads);
 await mode(f,true);await assert.rejects(strict(f),e=>e.code==='prebid_selection_required');assert.equal(f.log.gets.length,reads);
});

test('MAIN version and mode services retain SDK through OFF legacy roundtrip',async()=>{
 const {f,id}=await ready();await mainMode(f,false);const before=await snapshot(f),reads=f.log.gets.length;
 await mainSelect(f,'3.40.1');assert.equal(config(f).builtinRuntimeSelection.prebid,null);
 assert.equal((await strict(f)).prebid,null);assert.equal(f.log.gets.length,reads);
 await mainSelect(f,'3.41.0');await mainMode(f,true);
 assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,id);
 assert.equal(config(f).builtinRuntimeSelection.prebid.id,id);assert.deepEqual(inventory(await snapshot(f)),inventory(before));
});

test('checked legacy B remains effective across saves and mode changes while version return restores dormant A',async()=>{
 const {f,id:a}=await ready();await mode(f,false);await select(f,'3.24.0');
 const b=await secondBuild(f);makeCurrent(f,b);
 const c=config(f);c.enablePrebid=true;delete c.testPrebidPlan;
 const s=await snapshot(f);s.config.config_json=JSON.stringify(c);
 const plan=await prepareSiteRuntimeSelection({siteId:'test-site',snapshot:s,catalog:runtimeCatalog,expectedRevision:await digest(s),
  selection:{runtime:pin('3.24.0'),allowPreview:true,enablePrebid:true,prebidBuildId:b}},f.env.BUILDS);
 write(f,JSON.parse(plan.configJson));
 assert.equal(config(f).builtinRuntimePrebidIntent.requestedPrebidBuildId,a);
 assert.equal((await getPrebidSettings(f.env)).draft.buildId,b);assert.equal((await strict(f)).prebid.report.build.id,b);
 await mode(f,false);
 assert.equal(config(f).builtinRuntimePrebidIntent.requestedPrebidBuildId,a);assert.equal(config(f).builtinRuntimePrebidIntent.legacyPrebidBuildId,b);
 assert.equal((await getPrebidSettings(f.env)).draft.buildId,b);
 await mode(f,true);assert.equal(config(f).builtinRuntimeSelection.prebid.id,b);
 await mainMode(f,false);await mainMode(f,true);assert.equal(config(f).builtinRuntimeSelection.prebid.id,b);
 await select(f,'3.41.0');assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,a);
 assert.equal(config(f).builtinRuntimeSelection.prebid,null);await assert.rejects(strict(f),e=>e.code==='prebid_selection_required');
});

for(const enabled of [false,true])test(`explicit MAIN Set-current replaces dormant SDK intent while legacy ${enabled?'ON':'OFF'}`,async()=>{
 const {f,id:a}=await ready();await mode(f,false);await select(f,'3.24.0');
 const b=await secondBuild(f);makeCurrent(f,b);
 if(enabled){const c=config(f);c.builtinRuntimePrebidIntent={schemaVersion:1,requestedPrebidBuildId:a,legacyPrebidBuildId:b};write(f,c);await mainMode(f,true);}
 f.env.BUILDS.head=async key=>f.objects.has(key)?{key}:null;
 const r=await activatePrebidBuild(new Request('https://fixture.invalid/set-current'),f.env,'test-site',b);
 assert.equal(r.status,200,await r.clone().text());
 assert.deepEqual(config(f).builtinRuntimePrebidIntent,{schemaVersion:1,requestedPrebidBuildId:b});
 assert.equal(config(f).enablePrebid,enabled);await mainSelect(f,'3.41.0');
 assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,b);
});

test('explicit TEST SDK change while legacy OFF replaces remembered SDK and verifies the chosen file',async()=>{
 const {f,id:a}=await ready();await mode(f,false);await select(f,'3.40.1');const b=await secondBuild(f),s=await getPrebidSettings(f.env),reads=f.log.gets.length;
 await savePrebidSettings(f.env,actor,{expectedRevision:s.revision,acknowledge:true,draft:{...s.draft,buildId:b}});
 assert.notEqual(a,b);assert(f.log.gets.length>reads);assert.equal(config(f).builtinRuntimePrebidIntent.requestedPrebidBuildId,b);
 await select(f,'3.41.0');assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,b);
});

test('explicit MAIN legacy enable keeps its existing activated-current repair without changing dormant 341 intent',async()=>{
 const {f,id:a}=await ready();await mode(f,false);await select(f,'3.24.0');const b=await secondBuild(f),c=await secondBuild(f,'/* distinct current C */');
 makeCurrent(f,c);const saved=config(f);saved.builtinRuntimePrebidIntent={schemaVersion:1,requestedPrebidBuildId:a,legacyPrebidBuildId:b};write(f,saved);
 assert.equal((await getPrebidSettings(f.env)).draft.buildId,b);await mainMode(f,true);
 assert.equal(config(f).builtinRuntimeSelection.prebid.id,c);assert.equal(config(f).builtinRuntimePrebidIntent.requestedPrebidBuildId,a);
 await mainMode(f,false);assert.equal(config(f).builtinRuntimePrebidIntent.legacyPrebidBuildId,c);
 await mainSelect(f,'3.41.0');assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,a);
});

test('platform memo rejects unknown fields and distinguishes absent, null, and separate legacy null',()=>{
 assert.deepEqual(storedPrebidBuildIntent({}),{present:false,id:null});
 assert.deepEqual(storedPrebidBuildIntent({builtinRuntimePrebidIntent:{schemaVersion:1,requestedPrebidBuildId:null}}),{present:true,id:null,legacyId:null});
 assert.deepEqual(storedPrebidBuildIntent({builtinRuntimePrebidIntent:{schemaVersion:1,requestedPrebidBuildId:'A',legacyPrebidBuildId:null}}),{present:true,id:'A',legacyId:null});
 for(const memo of [{schemaVersion:2,requestedPrebidBuildId:'A'},{schemaVersion:1,requestedPrebidBuildId:'A',extra:true},{schemaVersion:1},{schemaVersion:1,requestedPrebidBuildId:'A',legacyPrebidBuildId:undefined},{schemaVersion:1,requestedPrebidBuildId:'../foreign'}])
  assert.throws(()=>storedPrebidBuildIntent({builtinRuntimePrebidIntent:memo}),e=>e.code==='invalid_selection');
 const getter={};Object.defineProperty(getter,'runtime',{enumerable:true,get(){assert.fail('must not invoke a caller accessor');}});
 assert.throws(()=>captureSelectionData(getter),e=>e.code==='invalid_input');
});

test('pending restoration catches only unavailable remembered identity and preserves original revision checks',async()=>{
 const {f,id:a}=await ready();await mode(f,false);await select(f,'3.40.1');const b=await secondBuild(f);makeCurrent(f,b);
 const s=await snapshot(f),reads=f.log.gets.length;
 const base={siteId:'test-site',snapshot:s,catalog:runtimeCatalog,expectedRevision:await digest(s),selection:{runtime:pin('3.41.0'),allowPreview:true,enablePrebid:true,prebidBuildId:a}};
 const pending=await prepareSiteRuntimeSelection(base,f.env.BUILDS);
 assert.equal(pending.selection.requestedPrebidBuildId,a);assert.equal(pending.selection.prebid,null);
 assert.equal(pending.readiness.status,'setup-required');assert.equal(pending.readiness.artifactReady,false);
 assert.equal(pending.readiness.issues[0].code,'prebid_selection_required');assert.equal(f.log.gets.length,reads);
 for(const [mutate,code] of [[v=>v.expectedRevision='0'.repeat(64),'configuration_changed'],[v=>v.selection.runtime.runtimeSha256='0'.repeat(64),'runtime_changed'],[v=>v.selection.allowPreview=false,'preview_opt_in_required'],[v=>v.selection.prebidBuildId='foreign-build','prebid_selection_required']]){
  const changed=structuredClone(base);mutate(changed);await assert.rejects(prepareSiteRuntimeSelection(changed,f.env.BUILDS),e=>e.code===code);
 }
 const foreign=structuredClone(base);foreign.snapshot.prebidBuilds=[{...s.prebidBuilds[0],id:a,publisher_id:'foreign-site'}];foreign.expectedRevision=await digest(foreign.snapshot);
 await assert.rejects(prepareSiteRuntimeSelection(foreign,f.env.BUILDS),e=>e.code==='prebid_verification_failed');
 const mismatch=structuredClone(base),authored=config(f);authored.testPrebidDraft={schemaVersion:1,candidateOnly:true,requestedBuildVersion:'11.11.0'};
 mismatch.snapshot.config.config_json=JSON.stringify(authored);mismatch.snapshot.prebidBuilds=[{...f.sqlite.prepare('SELECT * FROM prebid_builds WHERE id=?').get(a),status:'current'}];mismatch.expectedRevision=await digest(mismatch.snapshot);
 const invalid=await prepareSiteRuntimeSelection(mismatch,f.env.BUILDS);
 assert.equal(invalid.selection.requestedPrebidBuildId,a);assert.equal(invalid.selection.prebid,null);assert.equal(invalid.readiness.issues[0].code,'prebid_version_mismatch');
 assert.equal(f.log.gets.length,reads);assert.deepEqual(await snapshot(f),s);
});

test('metadata-only preference change is persisted once and concurrent CAS mutation is not overwritten',async()=>{
 const {f,id}=await ready();await mode(f,false);await select(f,'3.40.1');const c=config(f);delete c.builtinRuntimePrebidIntent;write(f,c);
 const s=await snapshot(f),args={siteId:'test-site',snapshot:s,catalog:runtimeCatalog,expectedRevision:await digest(s),replacePrebidBuildIntent:true,
  selection:{runtime:pin('3.40.1'),allowPreview:true,enablePrebid:false,prebidBuildId:id}};
 const p=await prepareSiteRuntimeSelection(args,f.env.BUILDS);assert.equal(p.changed,true);assert.deepEqual(JSON.parse(p.configJson).builtinRuntimeSelection,c.builtinRuntimeSelection);
 const clear=await prepareSiteRuntimeSelection({...args,selection:{...args.selection,prebidBuildId:null}},f.env.BUILDS);
 assert.deepEqual(JSON.parse(clear.configJson).builtinRuntimePrebidIntent,{schemaVersion:1,requestedPrebidBuildId:null});
 write(f,JSON.parse(p.configJson));const audits=f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n;
 const repeat=await select(f,'3.40.1');assert.equal(repeat.changed,false);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n,audits);
 const originalBatch=f.env.DB.batch.bind(f.env.DB);
 f.env.DB.batch=async statements=>{if(statements.some(row=>row.sql.startsWith('UPDATE publisher_configs SET config_json='))){const concurrent=config(f);concurrent.concurrent='preserved';write(f,concurrent);}return originalBatch(statements);};
 await assert.rejects(select(f,'3.41.0'),e=>e.status===409);assert.equal(config(f).concurrent,'preserved');assert.equal(config(f).builtinRuntimeSelection.runtime.runtimeVersion,'3.40.1');
 assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n,audits);
});

async function legacyOnWithNullIntent(){
 const {f,id}=await ready();await mode(f,false);
 // A valid saved 341 pending choice can coexist with an available current SDK.
 const c=config(f);c.builtinRuntimeSelection.requestedPrebidBuildId=null;c.builtinRuntimeSelection.prebid=null;
 c.builtinRuntimePrebidIntent={schemaVersion:1,requestedPrebidBuildId:null};write(f,c);
 await select(f,'3.24.0');await mainMode(f,true);
 assert.equal(config(f).builtinRuntimeSelection.prebid.id,id);
 assert.equal(config(f).builtinRuntimePrebidIntent.requestedPrebidBuildId,null);
 return {f,id};
}

test('combined MAIN setup legacy ON→341 OFF preserves authoritative null without reading or adopting its SDK',async()=>{
 const {f}=await legacyOnWithNullIntent(),before=await snapshot(f),reads=f.log.gets.length;
 const body={action:'setup',revision:await digest(before),runtime:pin('3.41.0'),allowPreview:true,enablePrebid:false};
 for(const mutate of [v=>v.revision='0'.repeat(64),v=>v.runtime.runtimeSha256='0'.repeat(64),v=>v.allowPreview=false]){
  const invalid=structuredClone(body);mutate(invalid);await assert.rejects(changeSiteRuntime(f.env,'test-site',actor,invalid,{testOnly:true}));assert.deepEqual(await snapshot(f),before);
 }
 const prepared=await prepareSiteRuntimeSelection({siteId:'test-site',snapshot:before,catalog:runtimeCatalog,expectedRevision:body.revision,
  selection:{runtime:body.runtime,allowPreview:true,enablePrebid:false,prebidBuildId:null}},f.env.BUILDS);
 assert.equal(prepared.basedOnRevision,body.revision);assert.deepEqual(prepared.selection.runtime,body.runtime);
 assert.equal(prepared.selection.requestedPrebidBuildId,null);assert.equal(prepared.selection.prebid,null);
 assert.equal(prepared.readiness.mode,'gam-adx-only');assert.equal(prepared.readiness.status,'off');assert.deepEqual(prepared.readiness.issues,[]);
 assert.equal(prepared.readiness.artifactReady,false);assert.equal(prepared.persisted,false);assert.equal(prepared.publishable,false);
 await changeSiteRuntime(f.env,'test-site',actor,body,{testOnly:true});
 assert.equal(config(f).enablePrebid,false);assert.deepEqual(config(f).builtinRuntimeSelection.runtime,pin('3.41.0'));
 assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,null);assert.equal(config(f).builtinRuntimeSelection.prebid,null);
 assert.equal(config(f).builtinRuntimePrebidIntent.requestedPrebidBuildId,null);assert.deepEqual(inventory(await snapshot(f)),inventory(before));
 assert.equal((await strict(f)).prebid,null);assert.equal(f.log.gets.length,reads);
 await mainMode(f,true);assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,null);
 await assert.rejects(strict(f),e=>e.code==='prebid_selection_required');assert.equal(f.log.gets.length,reads);
});

test('null reconciliation leaves current341 retain semantics and historical migration without a memo intact',async()=>{
 const {f,id}=await ready();await mode(f,false);const original=config(f);original.builtinRuntimePrebidIntent={schemaVersion:1,requestedPrebidBuildId:null};write(f,original);
 const s=await snapshot(f),args={siteId:'test-site',snapshot:s,catalog:runtimeCatalog,expectedRevision:await digest(s),
  selection:{runtime:pin('3.41.0'),allowPreview:true,enablePrebid:false,prebidBuildId:null}};
 const retained=await prepareSiteRuntimeSelection(args,f.env.BUILDS);assert.equal(retained.selection.requestedPrebidBuildId,id);
 await select(f,'3.24.0');await mainMode(f,true);const legacy=config(f);delete legacy.builtinRuntimePrebidIntent;write(f,legacy);
 await changeSiteRuntime(f.env,'test-site',actor,{action:'setup',revision:await digest(await snapshot(f)),runtime:pin('3.41.0'),allowPreview:true,enablePrebid:false},{testOnly:true});
 assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,id);assert.equal(config(f).builtinRuntimeSelection.prebid,null);
});

test('legacy OFF transition keeps its effective SDK and a non-null341 choice still wins combined setup',async()=>{
 const {f,id:a}=await legacyOnWithNullIntent();const b=await secondBuild(f);makeCurrent(f,b);
 // Explicit legacy enable retains its existing current-file repair behavior.
 await mainMode(f,false);await mainMode(f,true);const c=config(f);c.builtinRuntimePrebidIntent={schemaVersion:1,requestedPrebidBuildId:a,legacyPrebidBuildId:b};write(f,c);
 await changeSiteRuntime(f.env,'test-site',actor,{action:'setup',revision:await digest(await snapshot(f)),runtime:pin('3.24.0'),allowPreview:true,enablePrebid:false},{testOnly:true});
 assert.equal(config(f).builtinRuntimeSelection.prebid,null);assert.equal(config(f).builtinRuntimePrebidIntent.requestedPrebidBuildId,a);assert.equal(config(f).builtinRuntimePrebidIntent.legacyPrebidBuildId,b);
 await mainMode(f,true);const reads=f.log.gets.length;
 await changeSiteRuntime(f.env,'test-site',actor,{action:'setup',revision:await digest(await snapshot(f)),runtime:pin('3.41.0'),allowPreview:true,enablePrebid:false},{testOnly:true});
 assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,a);assert.equal(config(f).builtinRuntimeSelection.prebid,null);assert.equal(f.log.gets.length,reads);
});


for(const surface of ['TEST','MAIN'])test(`${surface} archived 3411 SDK intent survives explicit 3410 OFF selection without reading or adopting current SDK`,async()=>{
 const {f,id:a}=await ready('3.41.1');await mode(f,false);const b=await secondBuild(f);makeCurrent(f,b);
 const before=await snapshot(f),original=config(f),reads=f.log.gets.length,objects=new Map([...f.objects].map(([key,value])=>[key,value.slice()]));
 if(surface==='TEST')await select(f,'3.41.0');else await mainSelect(f,'3.41.0');
 const next=config(f);assert.equal(next.builtinRuntimeSelection.runtime.runtimeVersion,'3.41.0');assert.equal(next.enablePrebid,false);
 assert.equal(next.builtinRuntimeSelection.requestedPrebidBuildId,a);assert.equal(next.builtinRuntimeSelection.prebid,null);
 assert.equal((await strict(f)).prebid,null);assert.equal((await readRuntimeSelectionSettings(f.env)).prebidBuildId,a);
 const {builtinRuntimeSelection:oldSelection,...oldConfig}=original,{builtinRuntimeSelection:newSelection,...newConfig}=next;
 assert.deepEqual(newConfig,oldConfig);assert.deepEqual(inventory(await snapshot(f)),inventory(before));assert.equal(f.log.gets.length,reads);
 assert.deepEqual(f.objects,objects,'archived original SDK/package bytes remain unchanged');
 await mainMode(f,true);assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,a);assert.equal(config(f).builtinRuntimeSelection.prebid,null);
 await assert.rejects(strict(f),e=>e.code==='prebid_selection_required');assert.equal(f.log.gets.length,reads,'ON pending never inspects ambient current B');
});
for(const surface of ['TEST','MAIN'])test(`${surface} archived 3411 SDK remains pending when explicitly returning to 3410 ON`,async()=>{
 const {f,id:a}=await ready('3.41.1'),b=await secondBuild(f);makeCurrent(f,b);const reads=f.log.gets.length,before=await snapshot(f);
 if(surface==='TEST')await select(f,'3.41.0');else await mainSelect(f,'3.41.0');
 assert.equal(config(f).enablePrebid,true);assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,a);assert.equal(config(f).builtinRuntimeSelection.prebid,null);
 await assert.rejects(strict(f),e=>e.code==='prebid_selection_required');assert.equal(f.log.gets.length,reads);assert.deepEqual(inventory(await snapshot(f)),inventory(before));
});
test('MAIN legacy ON explicitly uses current SDK while retaining the separate archived 3411 preference',async()=>{
 const {f,id:a}=await ready('3.41.1'),b=await secondBuild(f);makeCurrent(f,b);const before=await snapshot(f);
 await mainSelect(f,'3.24.0');assert.equal(config(f).enablePrebid,true);assert.equal(config(f).builtinRuntimeSelection.prebid.id,b);
 assert.equal(config(f).builtinRuntimePrebidIntent.requestedPrebidBuildId,a);assert.deepEqual(inventory(await snapshot(f)),inventory(before));
 await mainSelect(f,'3.41.1');assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,a);assert.equal(config(f).builtinRuntimeSelection.prebid,null);
 await assert.rejects(strict(f),e=>e.code==='prebid_selection_required');
});


test('authenticated TEST HTTP keeps archived 3411 intent through 3410 OFF and rejects stale or foreign writes',async()=>{
 const {f,id:a}=await ready('3.41.1');await mode(f,false);const b=await secondBuild(f);makeCurrent(f,b);
 const login=await testWorker.fetch(new Request(ORIGIN+'/api/auth/login',{method:'POST',headers:{origin:ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env);
 assert.equal(login.status,303);const cookie=login.headers.get('set-cookie').split(';')[0];
 const call=(body,origin=ORIGIN)=>testWorker.fetch(new Request(ORIGIN+'/test-api/runtime-selection',{method:body?'POST':'GET',headers:{cookie,...(body?{origin,'content-type':'application/json'}:{})},body:body?JSON.stringify(body):undefined}),f.env);
 const before=await snapshot(f),state=await (await call()).json(),reads=f.log.gets.length;
 const body={expectedRevision:state.revision,selection:{runtime:pin('3.41.0'),allowPreview:true,enablePrebid:false,prebidBuildId:a}};
 assert.equal((await call({...body,expectedRevision:'0'.repeat(64)})).status,409);
 assert.equal((await call(body,'https://foreign.invalid')).status,403);assert.deepEqual(await snapshot(f),before);
 const saved=await call(body);assert.equal(saved.status,200,await saved.clone().text());
 const reopened=await (await call()).json();assert.equal(reopened.selected.runtime.runtimeVersion,'3.41.0');assert.equal(reopened.prebidBuildId,a);assert.equal(reopened.enablePrebid,false);assert.equal(reopened.validationIssue,null);
 assert.equal(config(f).builtinRuntimeSelection.prebid,null);assert.equal((await strict(f)).prebid,null);assert.equal(f.log.gets.length,reads);
});
test('successor-to-3410 pending reconciliation retains original revision, runtime and SDK ownership guards',async()=>{
 const {f,id:a}=await ready('3.41.1');await mode(f,false);const b=await secondBuild(f);makeCurrent(f,b);
 const before=await snapshot(f),reads=f.log.gets.length,base={siteId:'test-site',snapshot:before,catalog:runtimeCatalog,expectedRevision:await digest(before),selection:{runtime:pin('3.41.0'),allowPreview:true,enablePrebid:false,prebidBuildId:a}};
 for(const [mutate,code] of [[v=>v.expectedRevision='0'.repeat(64),'configuration_changed'],[v=>v.selection.runtime.runtimeSha256='0'.repeat(64),'runtime_changed'],[v=>v.selection.allowPreview=false,'preview_opt_in_required'],[v=>v.selection.prebidBuildId='foreign-build','prebid_selection_required']]){
  const changed=structuredClone(base);mutate(changed);await assert.rejects(prepareSiteRuntimeSelection(changed,f.env.BUILDS),e=>e.code===code);
 }
 const foreign=structuredClone(base);foreign.snapshot.prebidBuilds=[{...before.prebidBuilds[0],id:a,publisher_id:'foreign-site'}];foreign.expectedRevision=await digest(foreign.snapshot);
 await assert.rejects(prepareSiteRuntimeSelection(foreign,f.env.BUILDS),e=>e.code==='prebid_verification_failed');
 assert.deepEqual(await snapshot(f),before);assert.equal(f.log.gets.length,reads);
});
