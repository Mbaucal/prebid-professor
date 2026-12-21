/** Genuine authenticated TEST requests. Original owned SDK bytes are checked,
 * never executed; no publisher storage, external requests or deployment. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import worker from '../../worker/test-workspace/index.mjs';
import {workspaceStore,ORIGIN,TEST_EMAIL,TEST_PASSWORD} from '../support/test-workspace-store.mjs';

const sdkA=new Uint8Array(readFileSync('vendor/prebid/ad-viewability-11.34.0-1/prebid.js'));
const sdkB=new Uint8Array(readFileSync('vendor/prebid/tanjug-11.34.0/prebid.js'));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
test.before(()=>{globalThis.fetch=()=>assert.fail('No external fetches');});
async function request(f,path,body,raw){
 const response=await worker.fetch(new Request(ORIGIN+path,{method:body||raw?'POST':'GET',headers:{cookie:f.cookie,origin:ORIGIN,...(body?{'content-type':'application/json'}:raw?{'content-type':'application/javascript','x-tessera-upload':'prebid-test-file'}:{})},body:raw??(body?JSON.stringify(body):undefined)}),f.env);
 const data=await response.json();assert.equal(response.status,200,JSON.stringify(data));return data;
}
const config=f=>JSON.parse(f.sqlite.prepare('SELECT config_json FROM publisher_configs').get().config_json);
const read=f=>request(f,'/test-api/prebid-settings');
const upload=(f,bytes)=>request(f,'/test-api/prebid/upload',undefined,bytes);
const save=(f,s,draft,options=s.options)=>request(f,'/test-api/prebid-settings',{expectedRevision:s.revision,acknowledge:true,version:'11.34.0',options,draft});

for(const sync of [undefined,false])test(`341 saved SDK supersedes retained preparation after null→A→B, preserving plan and User Sync ${String(sync)}`,async t=>{
 const f=workspaceStore({prebidFiles:true});t.after(()=>f.close());
 const login=await worker.fetch(new Request(ORIGIN+'/api/auth/login',{method:'POST',headers:{origin:ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env);assert.equal(login.status,303);f.cookie=login.headers.get('set-cookie').split(';')[0];
 await request(f,'/test-api/setup',{confirm:'prepare-empty-test-database'});
 if(sync!==undefined){const c=config(f);c.userSync=sync;f.sqlite.prepare('UPDATE publisher_configs SET config_json=?').run(JSON.stringify(c));}
 const selection=await request(f,'/test-api/runtime-selection'),runtime=selection.runtimes.find(row=>row.version==='3.41.0');assert(runtime);
 await request(f,'/test-api/runtime-selection',{expectedRevision:selection.revision,selection:{runtime:runtime.pin,allowPreview:true,enablePrebid:false,prebidBuildId:null}});
 let s=await read(f);assert.equal(s.dualModeHtml,true);
 const bidders=[{bidder:'pubmatic',params:{publisherId:'synthetic',adSlot:'planned-slot'},enabled:true}];
 const overrides=[{bidder:'pubmatic',scopeType:'device',scopeKey:'mobile',params:{adSlot:'mobile-planned-slot'},enabled:true}];
 const options={...s.options,floorsEnabled:true,hardFloor:0.37,currency:'EUR'};
 const draft={...s.draft,enablePrebid:true,bidders,overrides};
 const plan=(await request(f,'/test-api/prebid/plan/save',{expectedRevision:s.revision,acknowledge:true,version:'11.34.0',options,draft})).plan;
 assert.equal(plan.draft.buildId,null);assert.equal(config(f).enablePrebid,false);
 s=await read(f);assert.deepEqual(s.plan.options,{...options,userIds:[...options.userIds].sort((a,b)=>a.name.localeCompare(b.name))});assert.deepEqual(s.plan.draft.bidders,bidders);assert.deepEqual(s.plan.draft.overrides,overrides);
 const a=(await upload(f,sdkA)).file.id;s=await read(f);await save(f,s,{...s.plan.draft,buildId:a},options);
 s=await read(f);assert.equal(s.validationIssue,null);assert.equal(s.draft.buildId,a);assert.equal(s.plan.draft.buildId,a);assert.equal(s.plan.hash,plan.hash);
 // A saved non-null plan must not roll an explicitly selected same-version B
 // back to A on reopen, an unrelated Save or an OFF/ON transition.
 await request(f,'/test-api/prebid/plan/save',{expectedRevision:s.revision,acknowledge:true,version:'11.34.0',options,draft:{...s.plan.draft,buildId:a}});
 const b=(await upload(f,sdkB)).file.id;assert.notEqual(a,b);s=await read(f);await save(f,s,{...s.plan.draft,buildId:b},options);
 s=await read(f);assert.equal(s.validationIssue,null);assert.equal(s.draft.buildId,b);assert.equal(s.plan.draft.buildId,b);assert.equal(config(f).builtinRuntimeSelection.prebid.sha256,hash(sdkB));
 // Read-only recovery for an existing pre-fix record with the old planned A.
 const stale=config(f);stale.testPrebidPlan.draft.buildId=a;f.sqlite.prepare('UPDATE publisher_configs SET config_json=?').run(JSON.stringify(stale));
 s=await read(f);assert.equal(s.plan.draft.buildId,b);assert.equal(config(f).testPrebidPlan.draft.buildId,a);
 const savedPlanFields=({draft,hash,...rest})=>({...rest,draft:{...draft,buildId:null}});
 for(const enabled of [true,false,true]){
  s=await read(f);await save(f,s,{...s.plan.draft,enablePrebid:enabled},s.plan.options);s=await read(f);
  assert.equal(s.draft.enablePrebid,enabled);assert.equal(s.draft.buildId,b);assert.equal(s.plan.draft.buildId,b);assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,b);assert.equal(s.plan.hash,plan.hash);
  assert.deepEqual(savedPlanFields(s.plan),savedPlanFields(plan));assert.deepEqual(s.draft.bidders,bidders);assert.deepEqual(s.draft.overrides,overrides);assert.deepEqual(s.options,options);assert.equal(s.version,'11.34.0');
  assert.equal(Object.hasOwn(config(f),'userSync'),sync!==undefined);if(sync!==undefined)assert.equal(config(f).userSync,sync);
 }
 // The pre-fix null-plan OFF payload already preserved requested B through
 // the selector. Keep that safe behavior; do not normalize explicit ON/null.
 s=await read(f);await save(f,s,{...s.plan.draft,enablePrebid:false,buildId:null},s.plan.options);s=await read(f);
 assert.equal(s.draft.buildId,b);assert.equal(s.plan.draft.buildId,b);assert.equal(config(f).builtinRuntimeSelection.requestedPrebidBuildId,b);assert.equal(s.plan.hash,plan.hash);
 assert.equal(f.sqlite.prepare("SELECT id FROM prebid_builds WHERE status='current'").get().id,b);assert.equal(f.sqlite.prepare("SELECT status FROM prebid_builds WHERE id=?").get(a).status,'archived');
 assert.equal(f.log.puts.length,2); // SDK uploads only: Save and reopen generated no package.
});
