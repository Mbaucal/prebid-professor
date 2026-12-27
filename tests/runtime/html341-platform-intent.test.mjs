import test from 'node:test';
import assert from 'node:assert/strict';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {workspaceStore} from '../support/test-workspace-store.mjs';
import {initializeTestSchema} from '../../worker/test-workspace/schema.mjs';
import {changeSiteRuntime} from '../../worker/site-runtime/service.mjs';
import {updatePrebidMode} from '../../worker/prebid-mode.ts';
import {activatePrebidBuild} from '../../worker/prebid-builds.ts';
import {runtimeCatalog,readPinnedSiteRuntime} from '../../worker/test-workspace/runtime-catalog.mjs';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {getPrebidSettings,savePrebidSettings,prepareBuildPlan} from '../../worker/test-workspace/prebid-settings.mjs';
import {planOptions,makePrebidPlan,publicPlan} from '../../worker/test-workspace/prebid-plan.mjs';
import {storePrebidFile} from '../../worker/test-workspace/prebid-files.mjs';
import {prebidStore} from '../../worker/test-workspace/prebid-settings.mjs';
import {assertSnapshotCompilerCompatibility} from '../../worker/compiler-input-compatibility.mjs';

// Controlled caller/CAS contract only. This DEV source is never registered or
// compiled into a native artifact and cannot qualify a Preview release.
const descriptor={id:'ad-runtime-3.41.0',version:'3.41.0',codeSha256:'d'.repeat(64),configSchemaVersion:1,channel:'preview',capabilities:['config-preview']};
const pin=pinRuntime(descriptor,{allowPreview:true}),actor='fixture@example.invalid';
const fixtures=[];
async function withCatalog(run){
 const catalog=runtimeCatalog.slice(),history=runtimeReleaseHistory.slice();
 try{runtimeCatalog.splice(0,runtimeCatalog.length,...catalog.filter(row=>row.id!==descriptor.id),descriptor);runtimeReleaseHistory.splice(0,runtimeReleaseHistory.length,...history.filter(row=>row.id!==descriptor.id),{...descriptor,notes:[]});await run();}
 finally{runtimeCatalog.splice(0,runtimeCatalog.length,...catalog);runtimeReleaseHistory.splice(0,runtimeReleaseHistory.length,...history);}
}
test.afterEach(()=>{while(fixtures.length)fixtures.pop().close();});
const snapshot=(f,site='audit-site')=>readPreviewSnapshot(f.env.DB.withSession('first-primary'),site,{includePrebid:true});
async function setup({legacyPin=true,userSync}={}){
 const f=adminAuditStore({config:{enablePrebid:true}});fixtures.push(f);f.gets=[];f.bodies=0;
 const original=f.env.BUILDS.get;
 f.env.BUILDS.get=async key=>{f.gets.push(key);const object=await original(key);if(!object)return null;const body=object.arrayBuffer.bind(object);object.arrayBuffer=async()=>{f.bodies++;return body();};return object;};
 f.env.BUILDS.head=async key=>f.objects.has(key)?{size:f.objects.get(key).byteLength}:null;
 const c=f.readConfig();
 if(userSync!==undefined)c.userSync=userSync;
 c.builtinRuntimeSelection={schemaVersion:1,runtime:pinRuntime(runtimeCatalog.find(r=>r.version==='3.33.0'),{allowPreview:true}),prebid:legacyPin?{id:'saved-A',version:'11.34.0',sha256:'a'.repeat(64),byteSize:100,modules:[]}:null};
 c.keep={arrays:[false,null,'requested'],branding:{center:false}};f.writeConfig(c);
 const key='publishers/audit-site/prebid-builds/current-B/prebid.js';
 f.sqlite.prepare("UPDATE prebid_builds SET id='current-B',file_key=?").run(key);f.objects.set(key,f.objects.get('audit/prebid.js'));f.metadata.set(key,f.metadata.get('audit/prebid.js'));
 return f;
}
const mode=(f,enabled)=>updatePrebidMode(new Request('https://fixture.invalid/prebid-mode',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({enabled})}),f.env,'audit-site');
async function migrate(f,enablePrebid=true){return changeSiteRuntime(f.env,'audit-site',actor,{action:'setup',revision:await digest(await snapshot(f)),runtime:pin,allowPreview:true,enablePrebid},{testOnly:true});}
for(const userSync of [undefined,false])test(`actual service migration retains historical A while current B exists; userSync ${userSync}`,()=>withCatalog(async()=>{
 const f=await setup({userSync}),before=f.readConfig(),rows=f.sqlite.prepare('SELECT * FROM prebid_builds').all();
 await migrate(f);let c=f.readConfig();
 assert.equal(c.builtinRuntimeSelection.requestedPrebidBuildId,'saved-A');assert.equal(c.builtinRuntimeSelection.prebid,null);assert.equal(c.enablePrebid,true);
 assert.deepEqual(c.keep,before.keep);assert.equal(Object.hasOwn(c,'userSync'),Object.hasOwn(before,'userSync'));assert.deepEqual(f.gets,[]);
 for(const enabled of [false,true]){const r=await mode(f,enabled);assert.equal(r.status,200,await r.text());c=f.readConfig();assert.equal(c.builtinRuntimeSelection.requestedPrebidBuildId,'saved-A');assert.equal(c.enablePrebid,enabled);}
 assert.deepEqual(f.sqlite.prepare('SELECT * FROM prebid_builds').all(),rows);assert.deepEqual(f.gets,[]);
 await assert.rejects(readPinnedSiteRuntime({siteId:'audit-site',snapshot:await snapshot(f),catalog:runtimeCatalog},f.env.BUILDS),e=>e.code==='prebid_selection_required');
 assert.deepEqual(f.gets,[]);
 // Only this explicit operator action replaces A, including while OFF.
 assert.equal((await mode(f,false)).status,200);
 const activated=await activatePrebidBuild(new Request('https://fixture.invalid/build',{method:'POST'}),f.env,'audit-site','current-B');
 assert.equal(activated.status,200,await activated.text());c=f.readConfig();assert.equal(c.enablePrebid,false);assert.equal(c.builtinRuntimeSelection.requestedPrebidBuildId,'current-B');assert.equal(c.builtinRuntimeSelection.prebid,null);assert.deepEqual(f.gets,[]);
}));
test('actual service old profile without a pin stays pending and never adopts ambient current',()=>withCatalog(async()=>{
 const f=await setup({legacyPin:false});await migrate(f);assert.equal(f.readConfig().builtinRuntimeSelection.requestedPrebidBuildId,null);assert.equal(Object.hasOwn(f.readConfig(),'userSync'),false);assert.deepEqual(f.gets,[]);
}));
test('actual migration CAS retains concurrent data and writes no selection or audit',()=>withCatalog(async()=>{
 const f=await setup(),batch=f.env.DB.batch.bind(f.env.DB),beforeAudits=f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n;
 f.env.DB.batch=async statements=>{if(statements.some(row=>row.sql.startsWith('UPDATE publisher_configs SET config_json='))){const c=f.readConfig();c.concurrent={retained:true};f.writeConfig(c);}return batch(statements);};
 await assert.rejects(migrate(f),e=>e.status===409);assert.deepEqual(f.readConfig().concurrent,{retained:true});assert.equal(f.readConfig().builtinRuntimeSelection.schemaVersion,1);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n,beforeAudits);assert.deepEqual(f.gets,[]);
}));
test('TEST form saves and reopens incomplete ON intent without materializing untouched preferences',()=>withCatalog(async()=>{
 const f=workspaceStore({prebidFiles:true});fixtures.push(f);await initializeTestSchema(f.env.DB,actor);
 const c=JSON.parse((await snapshot(f,'test-site')).config.config_json);c.builtinRuntimeSelection={schemaVersion:2,runtime:pin,prebid:null,requestedPrebidBuildId:null};c.userSync=false;c.keep={saved:true};
 f.sqlite.prepare('UPDATE publisher_configs SET config_json=?').run(JSON.stringify(c));
 const body={expectedRevision:await digest(await snapshot(f,'test-site')),acknowledge:true,draft:{enablePrebid:true,buildId:null,bidders:[],overrides:[]},version:'11.34.0',options:planOptions(c)};
 await savePrebidSettings(f.env,actor,body);
 const saved=JSON.parse((await snapshot(f,'test-site')).config.config_json);
 assert.equal(saved.enablePrebid,true);assert.equal(saved.userSync,false);assert.equal(Object.hasOwn(saved,'testPrebidOptions'),false);assert.deepEqual(saved.runtimeControls,c.runtimeControls);assert.equal(saved.testPrebidDraft.requestedBuildVersion,'11.34.0');assert.equal(saved.testPrebidPlan,undefined);assert.deepEqual(f.log.gets,[]);
 const reopened=await getPrebidSettings(f.env);assert.equal(reopened.draft.enablePrebid,true);assert.equal(reopened.draft.buildId,null);assert.equal(reopened.version,'11.34.0');assert.match(reopened.validationIssue,/build|setup|Prebid/i);
 await assert.rejects(prepareBuildPlan(f.env,{expectedRevision:reopened.revision,draft:reopened.draft,version:reopened.version,options:reopened.options}),e=>e.status===422);
 const audits=f.sqlite.prepare("SELECT count(*) n FROM audit_log WHERE action='test_workspace.prebid_settings_saved'").get().n;
 await savePrebidSettings(f.env,actor,{...body,expectedRevision:reopened.revision});assert.equal(f.sqlite.prepare("SELECT count(*) n FROM audit_log WHERE action='test_workspace.prebid_settings_saved'").get().n,audits);
}));
test('TEST reopen and unrelated Save retain requested A and its version while B is current',()=>withCatalog(async()=>{
 const f=workspaceStore({prebidFiles:true});fixtures.push(f);await initializeTestSchema(f.env.DB,actor);
 const bytes=version=>new TextEncoder().encode(`/* prebid.js v${version}\nModules: consentManagementTcf, tcfControl, currency, pubmaticBidAdapter */\nvoid 0;`);
 const a=await storePrebidFile(prebidStore(f.env),bytes('11.11.0'),actor),b=await storePrebidFile(prebidStore(f.env),bytes('11.34.0'),actor);
 f.sqlite.prepare("UPDATE prebid_builds SET status='current' WHERE id=?").run(b.file.id);
 const c=JSON.parse((await snapshot(f,'test-site')).config.config_json);c.builtinRuntimeSelection={schemaVersion:2,runtime:pin,prebid:null,requestedPrebidBuildId:a.file.id};c.testPrebidDraft={schemaVersion:1,candidateOnly:true};
 f.sqlite.prepare('UPDATE publisher_configs SET config_json=?').run(JSON.stringify(c));
 f.log.gets.length=0;const reopened=await getPrebidSettings(f.env);
 assert.equal(reopened.draft.buildId,a.file.id);assert.equal(reopened.version,'11.11.0');assert.deepEqual(f.log.gets,[]);
 await savePrebidSettings(f.env,actor,{expectedRevision:reopened.revision,acknowledge:true,draft:{...reopened.draft,enablePrebid:true},version:reopened.version,options:reopened.options});
 const after=JSON.parse((await snapshot(f,'test-site')).config.config_json);
 assert.equal(after.builtinRuntimeSelection.requestedPrebidBuildId,a.file.id);assert.equal(after.builtinRuntimeSelection.prebid,null);assert.equal(after.enablePrebid,true);assert.equal(Object.hasOwn(after,'userSync'),false);assert.equal(Object.hasOwn(after,'testPrebidOptions'),false);assert.deepEqual(f.log.gets,[]);
 assert.deepEqual(f.sqlite.prepare("SELECT id FROM prebid_builds WHERE status='current'").all().map(row=>row.id),[b.file.id]);
}));
test('a different explicit SDK cannot fulfill or silently rewrite the requested TEST plan version',()=>withCatalog(async()=>{
 const f=workspaceStore({prebidFiles:true});fixtures.push(f);await initializeTestSchema(f.env.DB,actor);
 const bytes=new TextEncoder().encode('/* prebid.js v11.34.0\nModules: consentManagementTcf, tcfControl, currency, pubmaticBidAdapter */\nvoid 0;');
 const b=await storePrebidFile(prebidStore(f.env),bytes,actor);
 const c=JSON.parse((await snapshot(f,'test-site')).config.config_json);c.builtinRuntimeSelection={schemaVersion:2,runtime:pin,prebid:null,requestedPrebidBuildId:null};c.testPrebidDraft={schemaVersion:1,candidateOnly:true};
 const draft={enablePrebid:true,buildId:null,bidders:[{bidder:'pubmatic',params:{publisherId:'1',adSlot:'slot'},enabled:true}],overrides:[]},options=planOptions(c);
 const seed=await snapshot(f,'test-site');seed.config.config_json=JSON.stringify(c);
 const plan=await makePrebidPlan(seed,c,{draft,version:'11.11.0',options});c.testPrebidPlan=publicPlan(plan);
 f.sqlite.prepare('UPDATE publisher_configs SET config_json=?').run(JSON.stringify(c));
 await savePrebidSettings(f.env,actor,{expectedRevision:await digest(await snapshot(f,'test-site')),acknowledge:true,draft:{...draft,buildId:b.file.id},version:'11.11.0',options});
 const after=JSON.parse((await snapshot(f,'test-site')).config.config_json);
 assert.equal(after.testPrebidPlan.version,'11.11.0');assert.equal(after.testPrebidDraft.requestedBuildVersion,'11.11.0');assert.equal(after.builtinRuntimeSelection.requestedPrebidBuildId,b.file.id);assert.equal(after.builtinRuntimeSelection.prebid,null);
 const reads=f.log.gets.length;
 await assert.rejects(readPinnedSiteRuntime({siteId:'test-site',snapshot:await snapshot(f,'test-site'),catalog:runtimeCatalog},f.env.BUILDS),e=>e.code==='prebid_version_mismatch');
 assert.equal(f.log.gets.length,reads);const reopened=await getPrebidSettings(f.env);assert.equal(reopened.version,'11.11.0');assert.match(reopened.validationIssue,/requested build version/);
}));
test('341 OFF preflight validates effective GAM data without requiring dormant SSP setup',()=>withCatalog(async()=>{
 const f=await setup(),c=f.readConfig();c.enablePrebid=false;c.userSync={userIds:[{name:'id5Id',params:{partner:0}}]};c.runtimeControls.schain={enabled:true,nodes:[{sid:'saved-$&',asi:'ssp.example',hp:1}]};
 c.builtinRuntimeSelection={schemaVersion:2,runtime:pin,prebid:null,requestedPrebidBuildId:'saved-A'};f.writeConfig(c);
 f.sqlite.prepare("UPDATE bidders SET params_json='not completed JSON',account_json='not completed JSON'").run();
 const before=await snapshot(f);assert.doesNotThrow(()=>assertSnapshotCompilerCompatibility(before,descriptor));assert.deepEqual(await snapshot(f),before);assert.deepEqual(f.gets,[]);
 const invalid=structuredClone(before);invalid.rules=[{rule_key:'P1',rule_json:'{"timeout":-1}'}];assert.throws(()=>assertSnapshotCompilerCompatibility(invalid,descriptor),/timeout/);
 const on=structuredClone(before),onConfig=JSON.parse(on.config.config_json);onConfig.enablePrebid=true;on.config.config_json=JSON.stringify(onConfig);assert.throws(()=>assertSnapshotCompilerCompatibility(on,descriptor));
}));
