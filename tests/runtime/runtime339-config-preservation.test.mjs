/** Real authenticated MAIN routes; isolated SQLite/R2 doubles, never hosted data. */
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../../worker/app-builtin-runtime-preview.ts';
import {adminAuditStore} from '../support/admin-audit-store.mjs';
import {TEST_EMAIL,TEST_PASSWORD,TEST_SECRET} from '../support/test-workspace-store.mjs';
import {normalizeContainerLayoutSettings} from '../../shared/container-layout/settings-v2.mjs';
import {defaultPublisherCompatibility} from '../../shared/publisher-compatibility/settings-v2.mjs';

const origin='https://config-preservation.invalid',site='audit-site',base='/api/publishers/'+site;
const fixtures=[];test.afterEach(()=>{while(fixtures.length)fixtures.pop().close();});
// An opaque already-saved selection: these tests never qualify or generate its bytes.
const selection={runtime:{runtimeId:'ad-runtime-3.39.0',runtimeVersion:'3.39.0',codeSha256:'a'.repeat(64),configSchemaVersion:1,channel:'preview',capabilities:['gpt-only','container-layout','publisher-compatibility','consent-lifecycle']},allowPreview:true,selectedAt:'2026-12-19T12:00:00.000Z'};
const mapping=()=>({conditionalMappings:[{id:'home',name:'Homepage',enabled:true,priority:100,match:'all',conditions:[{key:'category',operator:'equals',value:'Home'}],sizeMapKey:'display',slotAction:'inherit'}]});
async function setup(){
  const f=adminAuditStore({config:{enablePrebid:false,builtinRuntimeSelection:structuredClone(selection),unrelated:{keep:['all','values']}}});fixtures.push(f);
  f.sqlite.prepare("INSERT INTO publisher_accounts(id,name) VALUES('fixture-owner','Fixture owner')").run();
  f.sqlite.prepare("UPDATE publishers SET publisher_account_id='fixture-owner' WHERE id=?").run(site);
  Object.assign(f.env,{ADMIN_EMAIL:TEST_EMAIL,ADMIN_PASSWORD:TEST_PASSWORD,SESSION_SECRET:TEST_SECRET,ASSETS:{fetch(){assert.fail('No remote assets');}}});
  const ctx={waitUntil(){},passThroughOnException(){}};
  const login=await worker.fetch(new Request(origin+'/api/auth/login',{method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env,ctx);
  assert.equal(login.status,303);const cookie=login.headers.get('set-cookie').split(';')[0];
  f.http=(path,method='GET',body)=>worker.fetch(new Request(origin+(path.startsWith('/api/')?path:base+path),{method,headers:{origin,cookie,...(body===undefined?{}:{'content-type':'application/json'})},body:body===undefined?undefined:JSON.stringify(body)}),f.env,ctx);
  f.json=async(path,method='GET',body,status=200)=>{const response=await f.http(path,method,body);assert.equal(response.status,status,`${method} ${path}: ${await response.clone().text()}`);return response.json();};
  const layout=normalizeContainerLayoutSettings({containerRecovery:{enabled:false},layoutPolicies:{P1:{centering:'publisher-css',recoverEmptyFixedParent:true,availableSpace:{enabled:true,intrinsicCapSelector:'.content'}}}},['P1']);
  const integration={...defaultPublisherCompatibility(),enabled:false,keywordSource:'global-binding',articleTagsMode:'multiple',fallbackToTags:true,units:{P1:{domId:'existing-ad',position:'side'}}};
  for(const [path,settings]of[['/container-layout',layout],['/publisher-compatibility',integration]]){
    const current=await f.json(path);await f.json(path,'PUT',{expectedRevision:current.revision,settings});
  }
  const consent=await f.json('/runtime-integrations');
  await f.json('/runtime-integrations','PUT',{expectedRevision:consent.revision,schain:{enabled:false,version:'1.0',complete:1,nodes:[]},consent:{mode:'cmp'},consentLifecycle:{mode:'observe',stallAfterMs:30000}});
  f.expected={layout,integration,lifecycle:{mode:'observe',stallAfterMs:30000},selection:structuredClone(selection),unrelated:f.readConfig().unrelated};
  f.provePreserved=async()=>{
    const layout=await f.json('/container-layout'),integration=await f.json('/publisher-compatibility'),consent=await f.json('/runtime-integrations'),config=f.readConfig();
    assert.equal(layout.validationIssue,null);assert.deepEqual(layout.settings,f.expected.layout);assert.deepEqual(layout.saved,f.expected.layout);
    assert.equal(integration.validationIssue,null);assert.deepEqual(integration.settings,f.expected.integration);assert.deepEqual(integration.saved,f.expected.integration);
    assert.deepEqual(consent.integrations.consentLifecycle,f.expected.lifecycle);assert.equal(consent.consentLifecycleValidationIssue,null);
    assert.deepEqual(config.builtinRuntimeSelection,f.expected.selection);assert.deepEqual(config.unrelated,f.expected.unrelated);
    assert.deepEqual({containerRecovery:config.runtimeControls.containerRecovery,layoutPolicies:config.runtimeControls.layoutPolicies},f.expected.layout);
    assert.deepEqual(config.runtimeControls.publisherCompatibility,f.expected.integration);assert.equal(f.log.puts.length,0);
  };
  await f.provePreserved();return f;
}

test('MAIN site metadata save carries advanced layout, articleTags and CMP settings into the reopened controls',async()=>{
  const f=await setup();await f.json('/api/sites/'+site,'PATCH',{name:'Renamed site',domain:'changed.example.invalid',gamPath:'/5678/new/'});
  assert.equal(f.readConfig().gamPath,'/5678/new/');assert.equal((await f.json('/publisher-compatibility')).siteGamPath,'/5678/new/');
  await f.provePreserved();
});

test('MAIN legacy-shaped sticky/floors/output save preserves advanced fields owned by newer panels',async()=>{
  const f=await setup(),current=await f.json('/runtime-controls');
  const legacy={sticky:current.controls.sticky,floors:{...current.controls.floors,hardFloor:0.08},output:{cleanComments:false}};
  await f.json('/runtime-controls','PUT',legacy);
  assert.equal(f.readConfig().runtimeControls.floors.hardFloor,0.08);assert.equal(f.readConfig().runtimeControls.output.cleanComments,false);
  await f.provePreserved();
});

test('MAIN legacy-shaped Refresh schedules save rewrites rule mirrors without rewriting advanced controls',async()=>{
  const f=await setup();await f.json('/unit-rules-advanced/P1','PUT',{timeout:1500,cmpTimeout:8000,refresh:{enabled:true,minViewPct:70,maxRefreshes:20,schedule:{mode:'firstThenFixed',firstSeconds:30,nextSeconds:45}}});
  assert.equal(f.readConfig().advancedUnitRules.P1.refresh.schedule.nextSeconds,45);
  assert.equal(f.readConfig().unitRules.P1.timeout,1500);await f.provePreserved();
});

test('MAIN Unit rules create/update/delete each preserve independently saved 3.39 controls',async()=>{
  const f=await setup(),created=await f.json('/unit-rules','POST',{ruleKey:'P1',rule:{timeout:1500,...mapping()}},201);
  await f.provePreserved();
  const updated=await f.json('/unit-rules/'+created.unitRule.id,'PATCH',{expectedUpdatedAt:created.unitRule.updatedAt,rule:{timeout:2200,...mapping()}});
  assert.equal(updated.unitRule.rule.timeout,2200);assert.equal(f.readConfig().unitRules.P1.timeout,2200);await f.provePreserved();
  await f.json('/unit-rules/'+created.unitRule.id,'DELETE');assert.equal(f.readConfig().unitRules.P1,undefined);await f.provePreserved();
});

test('MAIN size map rename cascades through rule/config owners while leaving 3.39 controls and the exact pin intact',async()=>{
  const f=await setup();await f.json('/unit-rules','POST',{ruleKey:'P1',rule:mapping()},201);
  await f.json('/size-maps/audit-map','PATCH',{name:'renamed-display',map:[{minViewPort:[0,0],sizes:[[300,250],[300,600]]}]});
  assert.equal(f.readConfig().unitRules.P1.conditionalMappings[0].sizeMapKey,'renamed-display');
  assert.equal(f.sqlite.prepare("SELECT size_map_key FROM ad_units WHERE id='audit-unit'").get().size_map_key,'renamed-display');
  await f.provePreserved();
});

test('MAIN ad-unit metadata/group/map edits carry rules without dropping logical-unit 3.39 choices',async()=>{
  const f=await setup();await f.json('/unit-rules','POST',{ruleKey:'P1',rule:mapping()},201);
  await f.json('/ad-units/audit-unit','PATCH',{notes:'Unrelated inventory edit',sortOrder:12});await f.provePreserved();
  await f.json('/ad-units/audit-unit','PATCH',{type:'ATF'});assert.equal((await f.json('/ad-units')).adUnits[0].type,'ATF');await f.provePreserved();
  await f.json('/size-maps','POST',{name:'alternate',map:[{minViewPort:[0,0],sizes:[[320,50]]}]},201);
  await f.json('/ad-units/audit-unit','PATCH',{sizeMapKey:'alternate'});assert.equal((await f.json('/ad-units')).adUnits[0].sizeMapKey,'alternate');await f.provePreserved();
});

test('MAIN older full-shape integration/layout clients omit new options without clearing them',async()=>{
  const f=await setup(),layout=await f.json('/container-layout'),oldLayout=structuredClone(layout.settings);
  for(const policy of Object.values(oldLayout.layoutPolicies)){delete policy.centering;delete policy.recoverEmptyFixedParent;}
  oldLayout.containerRecovery.enabled=true;f.expected.layout.containerRecovery.enabled=true;
  await f.json('/container-layout','PUT',{expectedRevision:layout.revision,settings:oldLayout});
  const current=await f.json('/publisher-compatibility'),oldIntegration=structuredClone(current.settings);delete oldIntegration.articleTagsMode;delete oldIntegration.fallbackToTags;
  oldIntegration.sendPosition=true;f.expected.integration.sendPosition=true;
  await f.json('/publisher-compatibility','PUT',{expectedRevision:current.revision,settings:oldIntegration});
  const controls=await f.json('/runtime-integrations');
  await f.json('/runtime-integrations','PUT',{schain:{enabled:false,version:'1.0',complete:1,nodes:[]},consent:{mode:'cmp'}});
  assert(controls.revision);await f.provePreserved();
});

const mutationState=f=>({
  sites:f.sqlite.prepare('SELECT * FROM publishers ORDER BY id').all(),
  configs:f.sqlite.prepare('SELECT * FROM publisher_configs ORDER BY id').all(),
  accounts:f.sqlite.prepare('SELECT * FROM publisher_accounts ORDER BY id').all(),
  audit:f.sqlite.prepare('SELECT * FROM audit_log ORDER BY id').all(),
});
const siteBatch=items=>items.some(item=>item.sql.includes("'site.updated'"));
for(const race of ['advanced settings','config revision','config replacement','site identity','site GAM path','site revision'])test(`MAIN site metadata CAS refuses concurrent ${race} without partial metadata or audit writes`,async()=>{
  const f=await setup(),batch=f.env.DB.batch;let concurrent;
  f.env.DB.batch=async items=>{
    if(siteBatch(items)){
      f.env.DB.batch=batch;
      if(race==='advanced settings'){
        const newer=f.readConfig();newer.runtimeControls.layoutPolicies.P1.centering='center';newer.runtimeControls.publisherCompatibility.articleTagsMode='legacy';newer.runtimeControls.consentLifecycle.mode='recover';f.writeConfig(newer);
        f.expected.layout.layoutPolicies.P1.centering='center';f.expected.integration.articleTagsMode='legacy';f.expected.lifecycle.mode='recover';
      }
      if(race==='config revision')f.sqlite.prepare('UPDATE publisher_configs SET updated_at=? WHERE publisher_id=?').run('2026-12-19T20:00:00.000Z',site);
      if(race==='config replacement'){
        const row=f.sqlite.prepare('SELECT * FROM publisher_configs WHERE publisher_id=?').get(site);
        f.sqlite.prepare('DELETE FROM publisher_configs WHERE publisher_id=?').run(site);
        f.sqlite.prepare('INSERT INTO publisher_configs(id,publisher_id,config_json,updated_at) VALUES(?,?,?,?)').run('replacement-config',site,row.config_json,row.updated_at);
      }
      if(race==='site identity')f.sqlite.prepare('UPDATE publishers SET name=? WHERE id=?').run('Newer name',site);
      if(race==='site GAM path')f.sqlite.prepare('UPDATE publishers SET gam_path=? WHERE id=?').run('/999/newer/',site);
      if(race==='site revision')f.sqlite.prepare('UPDATE publishers SET updated_at=? WHERE id=?').run('2026-12-19T20:00:00.000Z',site);
      concurrent=mutationState(f);
    }
    return batch(items);
  };
  const response=await f.http('/api/sites/'+site,'PATCH',{name:'Stale metadata title'});
  assert.equal(response.status,409,await response.clone().text());assert.match((await response.json()).error,/Reload before saving/);
  assert(concurrent);assert.deepEqual(mutationState(f),concurrent);await f.provePreserved();
});

for(const race of ['created after absent read','removed after present read'])test(`MAIN site metadata CAS protects a config row ${race}`,async()=>{
  const f=await setup(),savedConfig=JSON.stringify(f.readConfig()),batch=f.env.DB.batch;let concurrent;
  if(race==='created after absent read')f.sqlite.prepare('DELETE FROM publisher_configs WHERE publisher_id=?').run(site);
  f.env.DB.batch=async items=>{
    if(siteBatch(items)){
      f.env.DB.batch=batch;
      if(race==='created after absent read')f.sqlite.prepare('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES(?,?,?)').run('new-config',site,savedConfig);
      else f.sqlite.prepare('DELETE FROM publisher_configs WHERE publisher_id=?').run(site);
      concurrent=mutationState(f);
    }
    return batch(items);
  };
  assert.equal((await f.http('/api/sites/'+site,'PATCH',{name:'Do not partially save'})).status,409);
  assert.deepEqual(mutationState(f),concurrent);
});

test('MAIN site metadata retains its existing no-config-row behavior when no race occurs',async()=>{
  const f=await setup();f.sqlite.prepare('DELETE FROM publisher_configs WHERE publisher_id=?').run(site);
  const count=f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n;
  const result=await f.json('/api/sites/'+site,'PATCH',{name:'Metadata only'});assert.equal(result.site.name,'Metadata only');
  assert.equal(f.sqlite.prepare('SELECT count(*) n FROM publisher_configs WHERE publisher_id=?').get(site).n,0);
  assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n,count+1);
});

test('MAIN site move keeps its account scope, actor, advanced controls and selected pin',async()=>{
  const f=await setup();f.sqlite.prepare("INSERT INTO publisher_accounts(id,name) VALUES('new-owner','New owner')").run();
  const result=await f.json('/api/sites/'+site+'/move','POST',{publisherAccountId:'new-owner'});assert.equal(result.site.publisherAccountId,'new-owner');
  assert.equal(f.readConfig().publisherAccountId,'new-owner');
  assert.equal(f.sqlite.prepare("SELECT actor FROM audit_log WHERE action='site.updated'").get().actor,TEST_EMAIL);
  await f.provePreserved();
});

for(const failAt of [1,2,3])test(`MAIN metadata transaction failure at statement ${failAt} rolls back audit, site, config and accounts`,async()=>{
  const f=await setup(),batch=f.env.DB.batch,before=mutationState(f);
  f.env.DB.batch=async items=>siteBatch(items)?batch(items.map((item,index)=>index===failAt?{...item,sql:'UPDATE missing_test_table SET invalid=1'}:item)):batch(items);
  assert.equal((await f.http('/api/sites/'+site,'PATCH',{name:'Must roll back'})).status,500);
  assert.deepEqual(mutationState(f),before);await f.provePreserved();
});

test('MAIN metadata unique-domain conflict keeps previous status semantics and rolls back its gated audit',async()=>{
  const f=await setup();f.sqlite.prepare("INSERT INTO publishers(id,name,domain,gam_path) VALUES('other-site','Other','taken.example.invalid','/123/other/')").run();
  const before=mutationState(f),response=await f.http('/api/sites/'+site,'PATCH',{domain:'taken.example.invalid'});
  assert.equal(response.status,409);assert.match((await response.json()).error,/Another site already uses this domain/);
  assert.deepEqual(mutationState(f),before);await f.provePreserved();
});

test('reachable MAIN legacy profile clear refuses to overwrite real control saves completed after its config read',async()=>{
  const f=await setup(),prepare=f.env.DB.prepare;let concurrent;
  function wrap(statement){return {...statement,bind(...args){return wrap(statement.bind(...args));},async first(...args){
    const row=await statement.first(...args);f.env.DB.prepare=prepare;
    f.expected.layout.layoutPolicies.P1.centering='center';f.expected.integration.articleTagsMode='legacy';f.expected.lifecycle.mode='recover';
    for(const [path,settings]of[['/container-layout',f.expected.layout],['/publisher-compatibility',f.expected.integration]]){
      const current=await f.json(path);await f.json(path,'PUT',{expectedRevision:current.revision,settings});
    }
    const current=await f.json('/runtime-integrations');await f.json('/runtime-integrations','PUT',{expectedRevision:current.revision,schain:{enabled:false,version:'1.0',complete:1,nodes:[]},consent:{mode:'cmp'},consentLifecycle:f.expected.lifecycle});
    concurrent=mutationState(f);return row;
  }};}
  f.env.DB.prepare=sql=>sql.includes('FROM publisher_configs WHERE publisher_id = ? LIMIT 1')?wrap(prepare(sql)):prepare(sql);
  const response=await f.http('/generator-selection','PUT',{profileId:null});
  assert.equal(response.status,409,await response.clone().text());assert.match((await response.json()).error,/Reload before saving/);
  assert(concurrent);assert.deepEqual(mutationState(f),concurrent);await f.provePreserved();
});

test('MAIN legacy profile select/clear retains advanced controls, immutable built-in pin and authenticated selection audit',async()=>{
  const f=await setup();assert.equal((await f.json('/generator-selection')).profileId,'audit-profile');
  await f.json('/generator-selection','PUT',{profileId:null});assert.equal((await f.json('/generator-selection')).profileId,null);
  assert.equal(f.readConfig().generatorProfileId,undefined);await f.provePreserved();
  await f.json('/generator-selection','PUT',{profileId:'audit-profile'});assert.equal((await f.json('/generator-selection')).profileId,'audit-profile');
  await f.provePreserved();
  const rows=f.sqlite.prepare("SELECT actor,entity_id,details_json FROM audit_log WHERE action='generator_profile.selected' ORDER BY rowid").all();
  assert.deepEqual(rows.map(row=>({actor:row.actor,id:row.entity_id,details:JSON.parse(row.details_json)})),[{actor:TEST_EMAIL,id:'none',details:{profileId:null}},{actor:TEST_EMAIL,id:'audit-profile',details:{profileId:'audit-profile'}}]);
});

const profileBatch=items=>items.some(item=>item.sql.includes("'generator_profile.selected'"));
for(const race of ['built-in pin','config revision','config replacement','config removed'])test(`MAIN legacy profile CAS refuses concurrent ${race} without a false selection audit`,async()=>{
  const f=await setup(),batch=f.env.DB.batch;let concurrent;
  f.env.DB.batch=async items=>{
    if(profileBatch(items)){
      f.env.DB.batch=batch;
      if(race==='built-in pin'){
        const newer=f.readConfig();newer.builtinRuntimeSelection.runtime.codeSha256='b'.repeat(64);newer.builtinRuntimeSelection.selectedAt='2026-12-19T20:00:00.000Z';f.writeConfig(newer);f.expected.selection=structuredClone(newer.builtinRuntimeSelection);
      }
      if(race==='config revision')f.sqlite.prepare('UPDATE publisher_configs SET updated_at=? WHERE publisher_id=?').run('2026-12-19T20:00:00.000Z',site);
      if(race==='config replacement'){
        const row=f.sqlite.prepare('SELECT * FROM publisher_configs WHERE publisher_id=?').get(site);
        f.sqlite.prepare('DELETE FROM publisher_configs WHERE publisher_id=?').run(site);
        f.sqlite.prepare('INSERT INTO publisher_configs(id,publisher_id,config_json,updated_at) VALUES(?,?,?,?)').run('replacement-config',site,row.config_json,row.updated_at);
      }
      if(race==='config removed')f.sqlite.prepare('DELETE FROM publisher_configs WHERE publisher_id=?').run(site);
      concurrent=mutationState(f);
    }
    return batch(items);
  };
  assert.equal((await f.http('/generator-selection','PUT',{profileId:null})).status,409);
  assert(concurrent);assert.deepEqual(mutationState(f),concurrent);if(race!=='config removed')await f.provePreserved();
});

for(const failAt of [0,1])test(`MAIN legacy selection failure at statement ${failAt} rolls back configuration and audit together`,async()=>{
  const f=await setup(),batch=f.env.DB.batch,before=mutationState(f);
  f.env.DB.batch=async items=>profileBatch(items)?batch(items.map((item,index)=>index===failAt?{...item,sql:'UPDATE missing_test_table SET invalid=1'}:item)):batch(items);
  assert.equal((await f.http('/generator-selection','PUT',{profileId:null})).status,500);
  assert.deepEqual(mutationState(f),before);await f.provePreserved();
});

test('MAIN legacy selection retains authentication, missing-profile and storage errors without writes',async()=>{
  const f=await setup(),before=mutationState(f),ctx={waitUntil(){},passThroughOnException(){}};
  const unauthorized=await worker.fetch(new Request(origin+base+'/generator-selection',{method:'PUT',headers:{origin,'content-type':'application/json'},body:JSON.stringify({profileId:null})}),f.env,ctx);
  assert.equal(unauthorized.status,401);
  assert.equal((await f.http('/generator-selection','PUT',{profileId:'missing-profile'})).status,404);
  const builds=f.env.BUILDS;delete f.env.BUILDS;assert.equal((await f.http('/generator-selection','PUT',{profileId:null})).status,503);f.env.BUILDS=builds;
  assert.deepEqual(mutationState(f),before);await f.provePreserved();
});
