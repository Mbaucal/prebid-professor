import test from 'node:test';
import assert from 'node:assert/strict';
import {unzipSync} from 'fflate';
import worker from '../../worker/test-workspace/index.mjs';
import {workspaceStore,ORIGIN,TEST_EMAIL,TEST_PASSWORD} from '../support/test-workspace-store.mjs';
const stores=[];test.afterEach(()=>{while(stores.length)stores.pop().close();});
const paths=['container-layout','publisher-compatibility','runtime-integrations','revenue-optimization'];
const api=name=>'/test-api/config-controls/'+name;
async function call(f,path,cookie,body,method=body===undefined?'GET':'POST',origin=ORIGIN){
  return worker.fetch(new Request(ORIGIN+path,{method,headers:{...(cookie?{cookie}:{}),...(method==='GET'?{}:{origin,'content-type':'application/json'}),'x-user-email':'forged@example.invalid'},body:body===undefined?undefined:JSON.stringify(body)}),f.env);
}
async function ready(setup=true){
  const f=workspaceStore();stores.push(f);
  const login=await worker.fetch(new Request(ORIGIN+'/api/auth/login',{method:'POST',headers:{origin:ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env);
  assert.equal(login.status,303);const cookie=login.headers.get('set-cookie').split(';')[0];
  if(setup)assert.equal((await call(f,'/test-api/setup',cookie,{confirm:'prepare-empty-test-database'})).status,200);
  return {f,cookie};
}
async function read(f,cookie,name){const r=await call(f,api(name),cookie);assert.equal(r.status,200,await r.clone().text());return r.json();}
const config=f=>JSON.parse(f.sqlite.prepare("SELECT config_json FROM publisher_configs WHERE publisher_id='test-site'").get().config_json);
test('TEST controls keep host, isolated bindings, session and origin boundaries before storage',async()=>{
  const {f,cookie}=await ready();Object.defineProperty(f.env,'DB',{get(){assert.fail('Guard rejection must precede database access');}});
  for(const name of paths){
    assert.equal((await call(f,api(name),null)).status,401);
    assert.equal((await call(f,api(name),cookie,{},'PUT','https://foreign.invalid')).status,403);
  }
  f.env.TEST_DATABASE_ID='7ef68f78-0fd8-4937-a774-d2fd1d5353e6';assert.equal((await call(f,api(paths[0]),cookie)).status,503);
  assert.equal((await worker.fetch(new Request('https://prebid-professor.mbaucal.workers.dev'+api(paths[0]),{headers:{cookie}}),f.env)).status,404);
});
test('GET on empty TEST storage does not initialize schema or copy publisher data',async()=>{
  const {f,cookie}=await ready(false),changes=f.sqlite.prepare('SELECT total_changes() n').get().n;
  for(const name of paths)assert.equal((await call(f,api(name),cookie)).status,409);
  assert.equal(f.sqlite.prepare('SELECT total_changes() n').get().n,changes);assert.equal(f.objects.size,0);
});
test('three real configuration handlers save/reopen independently and reject stale or injected fields',async()=>{
  const {f,cookie}=await ready();const before=config(f);
  let layout=await read(f,cookie,'container-layout');
  const layoutBody={expectedRevision:layout.revision,settings:{...layout.settings,containerRecovery:{enabled:false}}};
  let r=await call(f,api('container-layout'),cookie,layoutBody,'PUT');assert.equal(r.status,200,await r.clone().text());
  assert.equal((await read(f,cookie,'container-layout')).settings.containerRecovery.enabled,false);
  assert.equal((await call(f,api('container-layout'),cookie,layoutBody,'PUT')).status,409);
  const publisher=await read(f,cookie,'publisher-compatibility');
  r=await call(f,api('publisher-compatibility'),cookie,{expectedRevision:publisher.revision,settings:{...publisher.settings,enabled:true,sendPosition:true}},'PUT');assert.equal(r.status,200,await r.clone().text());
  const consent=await read(f,cookie,'runtime-integrations');
  r=await call(f,api('runtime-integrations'),cookie,{expectedRevision:consent.revision,schain:consent.integrations.schain,consent:consent.integrations.consent,consentLifecycle:{mode:'observe',stallAfterMs:30000}},'PUT');assert.equal(r.status,200,await r.clone().text());
  assert.deepEqual((await read(f,cookie,'runtime-integrations')).integrations.consentLifecycle,{mode:'observe',stallAfterMs:30000});
  assert.equal(config(f).runtimeControls.containerRecovery.enabled,false);assert.equal(config(f).runtimeControls.publisherCompatibility.sendPosition,true);
  assert.deepEqual(config(f).builtinRuntimeSelection,before.builtinRuntimeSelection);
  const audit=f.sqlite.prepare('SELECT actor FROM audit_log ORDER BY created_at DESC').all();assert(audit.every(row=>row.actor===TEST_EMAIL),'Only the authenticated server actor is recorded');
  const saved=config(f),changes=f.sqlite.prepare('SELECT total_changes() n').get().n;
  for(const name of paths){
    assert.equal((await call(f,api(name)+'?site=another',cookie)).status,400);
    assert.equal((await call(f,api(name),cookie,{siteId:'another'},'PUT')).status,422);
  }
  assert.deepEqual(config(f),saved);assert.equal(f.sqlite.prepare('SELECT total_changes() n').get().n,changes);assert.equal(f.objects.size,0);
  layout=await read(f,cookie,'container-layout');r=await call(f,api('container-layout'),cookie,{expectedRevision:layout.revision},'DELETE');assert.equal(r.status,200);assert.equal(Object.hasOwn(config(f).runtimeControls,'containerRecovery'),false);
});
test('layout and publisher control guidance includes exact 3413 and 3414 without selecting or rewriting a saved profile',async()=>{
  const {f,cookie}=await ready();
  const expected={
    'container-layout':{basic:['3.37.4','3.38.0','3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4'],advanced:['3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4']},
    'publisher-compatibility':{basic:['3.37.0','3.37.1','3.37.2','3.37.3','3.37.4','3.38.0','3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4'],advanced:['3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4']},
  };
  for(const advanced of [false,true]){
    if(advanced){
      let state=await read(f,cookie,'container-layout');
      const layout={...state.settings,layoutPolicies:{...state.settings.layoutPolicies,Billboard:{centering:'publisher-css',recoverEmptyFixedParent:true}}};
      assert.equal((await call(f,api('container-layout'),cookie,{expectedRevision:state.revision,settings:layout},'PUT')).status,200);
      state=await read(f,cookie,'publisher-compatibility');
      const publisher={...state.settings,enabled:true,articleTagsMode:'multiple',fallbackToTags:true};
      assert.equal((await call(f,api('publisher-compatibility'),cookie,{expectedRevision:state.revision,settings:publisher},'PUT')).status,200);
      assert.equal((await read(f,cookie,'container-layout')).settings.layoutPolicies.Billboard.centering,'publisher-css');
      assert.equal((await read(f,cookie,'publisher-compatibility')).settings.articleTagsMode,'multiple');
    }
    const before=config(f),changes=f.sqlite.prepare('SELECT total_changes() n').get().n;
    for(const [name,lists]of Object.entries(expected))assert.deepEqual((await read(f,cookie,name)).requiredScriptVersions,lists[advanced?'advanced':'basic']);
    assert.deepEqual(config(f),before);assert.equal(f.sqlite.prepare('SELECT total_changes() n').get().n,changes);
    assert.deepEqual(config(f).builtinRuntimeSelection,undefined);assert.equal(f.objects.size,0);
  }
});
test('3.40 inherited preview follows advanced site, group and unit lazy rules including zero and explicit clear',async()=>{
  const {f,cookie}=await ready(),site=config(f);
  const unit=()=>read(f,cookie,'revenue-optimization').then(value=>value.adUnits.find(u=>u.code==='Billboard'));
  const save=()=>f.sqlite.prepare("UPDATE publisher_configs SET config_json=? WHERE publisher_id='test-site'").run(JSON.stringify(site));
  const group=(await unit()).type==='ATF'?'__ATF__':'__BTF__';
  f.sqlite.prepare("INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES('lazy-test','test-site','Billboard',?) ON CONFLICT(publisher_id,rule_key) DO UPDATE SET rule_json=excluded.rule_json")
    .run(JSON.stringify({lazy:{enabled:false,renderMarginPx:450}}));
  site.advancedUnitRules={__DEFAULT__:{lazy:{enabled:false}},[group]:{lazy:{enabled:true,renderMarginPx:750}},Billboard:{lazy:{enabled:true}}};save();
  const merged=await unit();
  assert.equal(merged.baseLazy,true);assert.equal(merged.baseDistance,450);
  site.advancedUnitRules.Billboard.lazy.renderMarginPx=0;save();assert.equal((await unit()).baseDistance,0);
  site.advancedUnitRules.Billboard.lazy=null;save();const cleared=await unit();
  assert.equal(cleared.baseLazy,true);assert.equal(cleared.baseDistance,750);
  site.advancedUnitRules[group].lazy=null;save();const inherited=await unit();
  assert.equal(inherited.baseLazy,false);assert.equal(inherited.baseDistance,200);
  assert.deepEqual(config(f),site);
});
test('3.40 revenue controls use authenticated TEST storage, stale revision checks and explicit reset',async()=>{
  const {f,cookie}=await ready(),name='revenue-optimization',path=api(name),before=config(f);
  const initial=await read(f,cookie,name);
  assert.deepEqual(initial.settings,{schemaVersion:1,scopes:{}});
  assert.equal(initial.requiredScriptVersion,'3.40.0');
  assert.deepEqual(initial.requiredScriptVersions,['3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4']);
  const settings={schemaVersion:1,scopes:{
    __DEFAULT__:{refreshBatchWindowMs:250,lineItemIds:[123456789]},
    __BTF__:{mobile:{mode:'lazy',distancePx:500,maxPx:900,adaptive:true}},
    Billboard:{refreshBatchWindowMs:0,desktop:{mode:'immediate',adaptive:false}},
  }};
  const body={expectedRevision:initial.revision,settings};
  for(const invalid of [{...body,site:'another'},{...body,settings:{schemaVersion:1,scopes:{__DEFAULT__:{refreshBatchWindowMs:-1}}}},
    {...body,settings:{schemaVersion:1,scopes:{MissingSlot:{advertiserIds:[8]}}}}]){
    assert.equal((await call(f,path,cookie,invalid,'PUT')).status,422);
  }
  assert.deepEqual(config(f),before);
  const applied=await call(f,path,cookie,body,'PUT');
  assert.equal(applied.status,200,await applied.clone().text());
  const saved=await read(f,cookie,name);
  assert.deepEqual(saved.settings,settings);
  assert.notEqual(saved.revision,initial.revision);
  assert.equal((await call(f,path,cookie,body,'PUT')).status,409);
  const other=await read(f,cookie,'container-layout');
  assert.equal((await call(f,api('container-layout'),cookie,{expectedRevision:other.revision,
    settings:{...other.settings,containerRecovery:{enabled:false}}},'PUT')).status,200);
  assert.deepEqual((await read(f,cookie,name)).settings,settings);
  assert.equal((await call(f,path,cookie,{expectedRevision:saved.revision},'DELETE')).status,409);
  assert.equal((await call(f,path,cookie,{expectedRevision:(await read(f,cookie,name)).revision},'DELETE')).status,200);
  const after=config(f);
  assert.equal(Object.hasOwn(after.runtimeControls,'revenueOptimization'),false);
  assert.equal(after.runtimeControls.containerRecovery.enabled,false);
  assert.deepEqual(after.builtinRuntimeSelection,before.builtinRuntimeSelection);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM audit_log WHERE actor=? AND entity_type='revenue_optimization'").get(TEST_EMAIL).n,2);
  assert.equal(f.objects.size,0);
});
test('the TEST bridge cannot open arbitrary sites, publish or delegate production APIs',async()=>{
  const {f,cookie}=await ready();const changes=f.sqlite.prepare('SELECT total_changes() n').get().n;
  for(const path of ['/test-api/config-controls/another/container-layout','/api/publishers/test-site/revenue-optimization','/test-api/config-controls/revenue-optimization/publish','/api/publishers/test-site/container-layout','/test-api/config-controls/publish','/test-api/config-controls/container-layout/publish'])assert.equal((await call(f,path,cookie)).status,404);
  assert.equal((await call(f,api('publisher-compatibility'),cookie,{},'DELETE')).status,405);
  assert.equal(f.sqlite.prepare('SELECT total_changes() n').get().n,changes);assert.equal(f.objects.size,0);
});
test('settings survive an unrelated save and the original TEST Generate/save/reopen/ZIP path',async()=>{
  const {f,cookie}=await ready();let state=await (await call(f,'/test-api/runtime-selection',cookie)).json();
  const selected=state.runtimes.find(row=>row.version==='3.39.0');assert(selected);
  let r=await call(f,'/test-api/runtime-selection',cookie,{expectedRevision:state.revision,selection:{runtime:selected.pin,allowPreview:true,enablePrebid:false,prebidBuildId:null}});assert.equal(r.status,200,await r.clone().text());
  const publisher=await read(f,cookie,'publisher-compatibility');
  r=await call(f,api('publisher-compatibility'),cookie,{expectedRevision:publisher.revision,settings:{...publisher.settings,enabled:true,sendPosition:true}},'PUT');assert.equal(r.status,200);
  const consent=await read(f,cookie,'runtime-integrations');
  r=await call(f,api('runtime-integrations'),cookie,{expectedRevision:consent.revision,schain:consent.integrations.schain,consent:consent.integrations.consent,consentLifecycle:{mode:'observe',stallAfterMs:30000}},'PUT');assert.equal(r.status,200);
  for(const note of ['Original settings','Unrelated change retained']){
    if(note.startsWith('Unrelated')){const p=await read(f,cookie,'container-layout');r=await call(f,api('container-layout'),cookie,{expectedRevision:p.revision,settings:{...p.settings,containerRecovery:{enabled:false}}},'PUT');assert.equal(r.status,200);}
    r=await call(f,'/test-api/generate',cookie,{acknowledge:true,takeOverEnabled:false});assert.equal(r.status,200,await r.clone().text());const generated=await r.json();
    r=await call(f,'/test-api/save',cookie,{receipt:generated.receipt,acknowledge:true,note});assert.equal(r.status,200,await r.clone().text());const saved=await r.json();
    r=await call(f,'/test-api/releases/'+saved.draft.id,cookie);assert.equal(r.status,200);assert.equal((await r.json()).verified,true);
    r=await call(f,'/test-api/releases/'+saved.draft.id+'/download',cookie);assert.equal(r.status,200);
    const bytes=new Uint8Array(await r.arrayBuffer()),files=unzipSync(bytes),out=JSON.parse(new TextDecoder().decode(files['config.json']));
    assert.equal(out.publisherCompatibility.sendPosition,true);assert.equal(out.consentLifecycle.mode,'observe');assert.equal(out.runtime.runtimeVersion,'3.39.0');
  }
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM releases WHERE status<>'draft'").get().n,0);
});

test('TEST opts in to the Sticky correction without losing revenue settings or changing an earlier revenue ZIP',async()=>{
  const {f,cookie}=await ready();
  const selectionPath='/test-api/runtime-selection';
  const settings={schemaVersion:1,scopes:{__DEFAULT__:{refreshBatchWindowMs:250,lineItemIds:[12345]},
    Billboard:{desktop:{mode:'immediate',adaptive:false}}}};
  const initial=await read(f,cookie,'revenue-optimization');
  const put=await call(f,api('revenue-optimization'),cookie,{expectedRevision:initial.revision,settings},'PUT');
  assert.equal(put.status,200,await put.clone().text());
  const drafts=[];
  const download=async path=>{
    const response=await call(f,path,cookie);
    assert.equal(response.status,200,response.status===200?undefined:await response.text());
    return new Uint8Array(await response.arrayBuffer());
  };
  for(const version of ['3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4']){
    const state=await (await call(f,selectionPath,cookie)).json();
    const selected=state.runtimes.find(row=>row.version===version);
    assert.equal(selected.pin.runtimeId,'ad-runtime-'+version);
    const select=await call(f,selectionPath,cookie,{expectedRevision:state.revision,
      selection:{runtime:selected.pin,allowPreview:true,enablePrebid:false,prebidBuildId:null}});
    assert.equal(select.status,200,await select.clone().text());
    const generated=await call(f,'/test-api/generate',cookie,{acknowledge:true,takeOverEnabled:false});
    assert.equal(generated.status,200,await generated.clone().text());
    const saved=await call(f,'/test-api/save',cookie,{receipt:(await generated.json()).receipt,acknowledge:true,note:'Revenue '+version});
    assert.equal(saved.status,200,await saved.clone().text());
    const path='/test-api/releases/'+(await saved.json()).draft.id;
    const reopened=await call(f,path,cookie);
    assert.equal(reopened.status,200,await reopened.clone().text());
    assert.equal((await reopened.json()).verified,true);
    const bytes=await download(path+'/download');
    const files=unzipSync(bytes);
    const parse=name=>JSON.parse(new TextDecoder().decode(files[name]));
    const out=parse('config.json');
    assert.deepEqual(out.runtime,selected.pin);
    assert.deepEqual(parse('manifest.json').runtime,selected.pin);
    assert.equal(out.core.generatorProfileId,selected.pin.runtimeId);
    assert.deepEqual(out.revenueOptimization.scopes,settings.scopes);
    assert.deepEqual((await read(f,cookie,'revenue-optimization')).settings,settings);
    drafts.push({path,bytes});
  }
  assert.notEqual(drafts[0].path,drafts[1].path);
  assert.deepEqual(await download(drafts[0].path+'/download'),drafts[0].bytes);
  assert.equal(f.sqlite.prepare("SELECT count(*) n FROM releases WHERE status<>'draft'").get().n,0);
});
