import assert from 'node:assert/strict';
import test from 'node:test';
import {TEST_EMAIL} from '../support/test-workspace-store.mjs';
import {revenueFixture} from '../support/revenue-controls340.mjs';

const site='/api/publishers/alpha-site',url=site+'/revenue-optimization',alias='/api/sites/alpha-site/revenue-optimization';
const empty={schemaVersion:1,scopes:{}};
const settings={schemaVersion:1,scopes:{
  __DEFAULT__:{refreshBatchWindowMs:250,advertiserIds:[987],all:{mode:'lazy',distancePx:400}},
  __BTF__:{mobile:{adaptive:true,maxPx:900,estimateMs:520}},
  Article:{refreshBatchWindowMs:0,lineItemIds:[123,456],mobile:{distancePx:0},desktop:{mode:'immediate'}},
  Disabled:{desktop:{adaptive:false}}
}};
const put=(expectedRevision,value=settings)=>({method:'PUT',body:{expectedRevision,settings:value}});
const remove=expectedRevision=>({method:'DELETE',body:{expectedRevision}});
const audit=h=>h.db.prepare("SELECT actor,action FROM audit_log WHERE entity_type='revenue_optimization' ORDER BY rowid").all();
let h;
test.beforeEach(async()=>{h=await revenueFixture();});
test.afterEach(()=>{
  try{assert.deepEqual(h.r2.log.puts,[]);assert.deepEqual(h.r2.log.gets,[]);}
  finally{h.close();}
});

test('MAIN revenue reads require a session, guard mutations, preserve live state and resolve saved unit rules',async()=>{
  const before=h.persistent();
  for(const path of [url,alias]){
    for(const method of ['GET','PUT','DELETE']){
      assert.equal((await h.request(path,{method,auth:false})).status,401);
      if(method!=='GET')assert.equal((await h.request(path,{method,origin:'https://other.invalid'})).status,403);
    }
    const res=await h.request(path);
    assert.equal(res.status,200);assert.match(res.headers.get('cache-control'),/no-store/);
    const first=await res.json();
    assert.equal(first.requiredScriptVersion,'3.40.0');assert.deepEqual(first.requiredScriptVersions,['3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4']);assert.equal(first.validationIssue,null);
    assert.deepEqual(first.settings,empty);
    const byCode=Object.fromEntries(first.adUnits.map(row=>[row.code,row]));
    assert.equal(byCode.Article.baseLazy,true);assert.equal(byCode.Article.baseDistance,350);
    assert.equal(byCode.Billboard.baseLazy,false);assert.equal(byCode.Footer.sticky,true);
    assert.equal(byCode.Disabled.enabled,false);
    assert.equal((await h.request(path,{method:'PATCH'})).status,405);
  }
  assert.equal((await h.request(url.replace('alpha-site','missing'))).status,404);
  assert.equal(h.persistent(),before);
});

test('MAIN PUT, reopen, no-op, stale reset and explicit removal preserve the selected script and other sites',async()=>{
  const config=h.stored(),other=h.stored('beta-site');
  const live=()=>h.db.prepare('SELECT * FROM publishers ORDER BY id').all(),before=live();
  const initial=await h.json(url);
  const input=structuredClone(settings);
  input.scopes.Article.lineItemIds=[456,123,123];
  const result=await h.json(alias,{...put(initial.revision,input),headers:{'x-user-email':'forged@example.invalid'}});
  assert.equal(result.changed,true);assert.notEqual(result.revision,initial.revision);
  const fresh=await h.json(url);
  assert.deepEqual(fresh.settings,settings);
  const applied=h.stored();assert.deepEqual(applied.runtimeControls.revenueOptimization,settings);
  delete applied.runtimeControls.revenueOptimization;assert.deepEqual(applied,config);
  assert.equal((await h.json(url,put(fresh.revision))).changed,false);
  assert.equal((await h.request(alias,remove(initial.revision))).status,409);
  assert.equal((await h.request(url.replace('alpha-site','beta-site'),put(fresh.revision))).status,409);
  assert.deepEqual(h.stored('beta-site'),other);
  const reset=await h.json(alias,remove(fresh.revision));
  assert.equal(reset.changed,true);assert.deepEqual(reset.settings,empty);
  assert.equal((await h.json(url,remove(reset.revision))).changed,false);assert.deepEqual(h.stored(),config);
  assert.deepEqual(audit(h).map(row=>[row.actor,row.action]),[[TEST_EMAIL,'revenue_optimization.updated'],[TEST_EMAIL,'revenue_optimization.removed']]);
  assert.deepEqual(live(),before);
});

test('an older MAIN runtime-controls save keeps independent 3.40.0 overrides and the existing version',async()=>{
  const old=await h.json(site+'/runtime-controls'),pin=h.stored().builtinRuntimeSelection;
  await h.json(url,put((await h.json(url)).revision));
  await h.json(site+'/runtime-controls',{method:'PUT',body:old.controls});
  assert.deepEqual((await h.json(alias)).settings,settings);assert.deepEqual(h.stored().builtinRuntimeSelection,pin);
});

test('MAIN rejects malformed, oversized and unsupported data before changing settings or audit rows',async()=>{
  const {revision}=await h.json(url),before=h.persistent();
  for(const [body,status,headers] of [
    ['{',400],['x'.repeat(1048577),413],['{}',415,{'content-type':'text/plain'}],
    [{expectedRevision:revision,settings,force:true},422],[{expectedRevision:revision},422],
  ])assert.equal((await h.request(url,{method:'PUT',body,headers})).status,status);
  for(const scopes of [
    {Missing:{}},{__ATF__:{refreshBatchWindowMs:1}},{Article:{lineItemIds:[0]}},{Article:{advertiserIds:Array(501).fill(1)}},
    {__DEFAULT__:{mobile:{distancePx:-1}}},{__BTF__:{desktop:{estimateMs:0}}},{Article:{all:{adaptive:'off'}}},
    {Article:{all:{mode:'eager'}}},{Article:{prebid:true}}
  ])assert.equal((await h.request(url,put(revision,{schemaVersion:1,scopes}))).status,422);
  assert.equal(h.persistent(),before);
});

test('a removed unit is visible as a configuration error until explicit reset',async()=>{
  await h.json(url,put((await h.json(url)).revision));
  h.db.prepare("DELETE FROM ad_units WHERE publisher_id='alpha-site' AND code='Article'").run();
  const before=h.persistent(),invalid=await h.json(alias);
  assert.match(invalid.validationIssue,/missing position/);assert.equal(h.persistent(),before);
  assert.deepEqual(h.stored().runtimeControls.revenueOptimization,settings);
  const reset=await h.json(url,put(invalid.revision,empty));
  assert.equal(reset.validationIssue,null);assert.equal(h.stored().runtimeControls.revenueOptimization,undefined);
});

for(const [key,sql] of Object.entries({
  config:"UPDATE publisher_configs SET config_json=json_set(config_json,'$.otherTab',1) WHERE publisher_id='alpha-site'",
  inventory:"UPDATE ad_units SET enabled=0 WHERE publisher_id='alpha-site' AND code='Article'",
  rules:"UPDATE unit_rules SET rule_json='{}' WHERE publisher_id='alpha-site' AND rule_key='Article'",
  path:"UPDATE publishers SET gam_path='/999/other/' WHERE id='alpha-site'"
}))test('MAIN detects a concurrent '+key+' change between revision check and commit',async()=>{
  const {revision}=await h.json(url),batch=h.f.env.DB.batch;
  h.f.env.DB.batch=async statements=>{h.db.exec(sql);return batch(statements);};
  assert.equal((await h.request(url,put(revision))).status,409);
  assert.equal(h.stored().runtimeControls.revenueOptimization,undefined);assert.deepEqual(audit(h),[]);
});

test('an audit write failure rolls back MAIN settings in the same batch',async()=>{
  const {revision}=await h.json(url),before=h.persistent();h.f.faults.batchAt=1;
  assert.equal((await h.request(url,put(revision))).status,500);
  assert.equal(h.persistent(),before);
});
