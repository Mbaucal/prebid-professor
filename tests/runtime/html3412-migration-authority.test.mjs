import '../../worker/runtime-canonical/install-test-workspace.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {changeSiteRuntime} from '../../worker/site-runtime/service.mjs';
import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {runtimeReleaseHistory} from '../../worker/runtime/runtime-release-history.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';

const site='audit-site',actor='migration-authority@fixture.invalid';
const pin=version=>pinRuntime(runtimeCatalog.find(row=>row.version===version)??runtimeReleaseHistory.find(row=>row.version===version),{allowPreview:true});
const target=pin('3.41.2');
const snapshot=f=>readPreviewSnapshot(f.env.DB.withSession('first-primary'),site,{includePrebid:true});
function selection(version){return version==='3.41.1'
 ?{schemaVersion:2,runtime:pin(version),prebid:null,requestedPrebidBuildId:null}
 :{schemaVersion:1,runtime:pin(version),prebid:null};}
function fixture(prior,legacy){
 const f=adminAuditStore({config:{enablePrebid:false,userSync:false,generatorProfileId:legacy}}),config=f.readConfig();
 config.runtimeControls.floors={enabled:false,currency:'EUR',hardFloor:0.04};
 config.keep={branding:{center:false},articleTags:['news','culture']};
 if(prior!==undefined)config.builtinRuntimeSelection=prior;f.writeConfig(config);return f;
}
async function choose(f,enabled){return changeSiteRuntime(f.env,site,actor,{action:'setup',revision:await digest(await snapshot(f)),runtime:target,allowPreview:true,enablePrebid:enabled});}
async function refuseWithoutWrites(f){
 const before=await snapshot(f),configRows=f.sqlite.prepare('SELECT * FROM publisher_configs').all(),audits=f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all();
 await assert.rejects(choose(f,false),/separate integration migration.*React or managed/);
 assert.deepEqual(await snapshot(f),before);assert.deepEqual(f.sqlite.prepare('SELECT * FROM publisher_configs').all(),configRows);assert.deepEqual(f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all(),audits);assert.deepEqual(f.log.puts,[]);
}
for(const version of ['3.40.1','3.41.1','3.21.2'])for(const legacy of ['ad-runtime-3.30.4','ad-runtime-3.35.4'])for(const enabled of [false,true])test(`recognized HTML ${version} overrides dormant ${legacy} for explicit 3412 ${enabled?'ON':'OFF'}`,async()=>{
 const f=fixture(selection(version),legacy);try{
  const before=await snapshot(f),config=f.readConfig();await choose(f,enabled);const after=await snapshot(f);
  assert.deepEqual(f.readConfig(),{...config,enablePrebid:enabled,builtinRuntimeSelection:{schemaVersion:2,runtime:target,prebid:null,requestedPrebidBuildId:null}});
  for(const key of ['site','units','maps','rules','bidders','overrides','prebidBuilds'])assert.deepEqual(after[key],before[key],key);
  assert.deepEqual(f.log.puts,[]);
 }finally{f.close();}
});
for(const version of ['3.30.4','3.35.4'])for(const forged of [false,true])test(`known ${version} prior still refuses migration with ${forged?'forged':'registered'} source pin`,async()=>{
 const prior=selection(version);if(forged)prior.runtime={...prior.runtime,runtimeSha256:'0'.repeat(64)};
 const f=fixture(prior,'ad-runtime-3.40.1');try{await refuseWithoutWrites(f);}finally{f.close();}
});
for(const legacy of ['ad-runtime-3.30.4','ad-runtime-3.35.4'])for(const kind of ['absent','unknown','wrong-hash','wrong-capabilities'])test(`${kind} prior cannot hide known legacy ${legacy}`,async()=>{
 let prior=kind==='absent'?undefined:selection('3.40.1');
 if(kind==='unknown')prior.runtime={...prior.runtime,runtimeId:'unregistered-html',runtimeVersion:'99.0.0'};
 if(kind==='wrong-hash')prior.runtime={...prior.runtime,runtimeSha256:'0'.repeat(64)};
 if(kind==='wrong-capabilities')prior.runtime={...prior.runtime,capabilities:[]};
 const f=fixture(prior,legacy);try{await refuseWithoutWrites(f);}finally{f.close();}
});
