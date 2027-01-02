import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {defaultPublisherCompatibility,normalizePublisherCompatibility,hasPublisherCompatibility} from '../../shared/publisher-compatibility/settings.mjs';
import {defaultPublisherCompatibility as apiDefaults,normalizePublisherCompatibility as normalizeApiSettings} from '../../shared/publisher-compatibility/settings-v2.mjs';
import {getPublisherCompatibility,updatePublisherCompatibility} from '../../worker/publisher-compatibility.ts';
import {withAuthenticatedActor} from '../../worker/http.ts';
import {workspaceStore} from '../support/test-workspace-store.mjs';
import baseWorker from '../../worker/index.ts';

const inventory=[{code:'Billboard'},{code:'P1'},{code:'Draft'}];
const settings=()=>({...defaultPublisherCompatibility(),enabled:true,keywordSource:'global-binding',duplicateDomIds:'visible-only',sendPosition:true,legacyRefreshBucket:true,
  units:{Billboard:{domId:'legacy-top',gamPath:'/1234/legacy/display',position:'top'},Draft:{gamCode:'legacy-draft'}}});
const apiSettings=()=>normalizeApiSettings(settings(),inventory);
const fixtures=[];test.afterEach(()=>{while(fixtures.length)fixtures.pop().close();});
function setup(){
  const f=workspaceStore();fixtures.push(f);
  f.sqlite.exec(readFileSync(new URL('../../migrations/0001_initial.sql',import.meta.url),'utf8'));
  f.sqlite.prepare('INSERT INTO publishers(id,name,domain,gam_path) VALUES (?,?,?,?)').run('site-one','One','one.example.invalid','/1234/site/');
  const config={siteId:'site-one',enablePrebid:true,unrelated:{nested:['keep']},builtinRuntimeSelection:{runtime:{runtimeVersion:'3.33.0'}},runtimeControls:{sticky:{bottomAdUnitId:'Billboard'},keywordGate:{enabled:false}}};
  f.sqlite.prepare('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES (?,?,?)').run('config-one','site-one',JSON.stringify(config));
  for(const row of inventory)f.sqlite.prepare('INSERT INTO ad_units(id,publisher_id,code,type) VALUES (?,?,?,?)').run(row.code,'site-one',row.code,row.code==='Draft'?'DRAFT':'ATF');
  return {...f,config};
}
const get=async f=>{
  const response=await getPublisherCompatibility(f.env,'site-one');assert.equal(response.status,200);return response.json();
};
const put=async(f,expectedRevision,value=settings(),extra={})=>updatePublisherCompatibility(withAuthenticatedActor(new Request('https://example.invalid/api/publishers/site-one/publisher-compatibility',{
  method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({expectedRevision,settings:value,...extra}),
}),'verified@example.invalid'),f.env,'site-one');
const stored=f=>JSON.parse(f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get('site-one').config_json);

test('defaults are dormant, fresh and preserve the caller configuration',()=>{
  const one=defaultPublisherCompatibility(),two=normalizePublisherCompatibility(undefined,inventory);
  assert.deepEqual(one,two);assert.equal(one.enabled,false);one.units.Billboard={domId:'changed'};assert.deepEqual(two.units,{});
  const value=settings(),before=structuredClone(value);assert.deepEqual(normalizePublisherCompatibility(value,inventory),value);assert.deepEqual(value,before);
  assert.equal(hasPublisherCompatibility({runtimeControls:{publisherCompatibility:value}}),true);
  assert.equal(hasPublisherCompatibility({runtimeControls:{publisherCompatibility:{enabled:'true'}}}),false);
  assert.equal(hasPublisherCompatibility({}),false);
});
test('known Draft mappings work; unknown inventory and effective duplicate DOM identities fail',()=>{
  assert.equal(normalizePublisherCompatibility(settings(),inventory).units.Draft.gamCode,'legacy-draft');
  for(const units of[{Missing:{domId:'missing'}},{Billboard:{domId:'P1'}},{Billboard:{domId:'same'},P1:{domId:'same'}}])assert.throws(()=>normalizePublisherCompatibility({...defaultPublisherCompatibility(),units},inventory),/not saved|more than one/);
  assert.throws(()=>normalizePublisherCompatibility(settings()),/not saved/);
});
test('unknown fields, unsafe properties and accessors are rejected without reading their values',()=>{
  for(const patch of[{extra:true},{units:{Billboard:{extra:'x'}}},JSON.parse('{"__proto__":{}}'),JSON.parse('{"units":{"constructor":{}}}')])assert.throws(()=>normalizePublisherCompatibility({...defaultPublisherCompatibility(),...patch},inventory),/unsupported/);
  const getter={};Object.defineProperty(getter,'enabled',{enumerable:true,get(){assert.fail('Accessor ran');}});assert.throws(()=>normalizePublisherCompatibility(getter,inventory),/unsupported/);
  assert.throws(()=>normalizePublisherCompatibility(Object.create({enabled:true}),inventory),/plain object/);
});
test('schema, booleans, enum values, GAM destinations and DOM identifiers are strictly validated',()=>{
  for(const patch of[{schemaVersion:2},{enabled:'true'},{sendPosition:1},{legacyRefreshBucket:null},{keywordSource:'eval'},{duplicateDomIds:'all'}])assert.throws(()=>normalizePublisherCompatibility({...defaultPublisherCompatibility(),...patch},inventory));
  for(const mapping of[{gamCode:'leaf',gamPath:'/1234/root/leaf'},{gamPath:'https://bad.invalid'},{gamPath:'/1234//leaf'},{gamCode:'/leaf'},{domId:'two ids'},{domId:''},{position:'value\nmore'},{position:null}])assert.throws(()=>normalizePublisherCompatibility({...defaultPublisherCompatibility(),units:{Billboard:mapping}},inventory));
  assert.equal(normalizePublisherCompatibility({...defaultPublisherCompatibility(),units:{Billboard:{gamCode:'folder/leaf'}}},inventory).units.Billboard.gamCode,'folder/leaf');
});
test('GET/PUT/reopen roundtrip keeps unrelated fields and exact old script selection',async()=>{
  const f=setup(),initial=await get(f);assert.equal(initial.saved,null);assert.deepEqual(initial.settings,apiDefaults());assert.equal(initial.siteGamPath,'/1234/site/');assert.equal(initial.adUnits.find(unit=>unit.code==='Draft').type,'DRAFT');assert.equal(initial.requiredScriptVersion,'3.37.3');assert.deepEqual(initial.requiredScriptVersions,['3.37.0','3.37.1','3.37.2','3.37.3','3.37.4','3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4']);
  const response=await put(f,initial.revision);assert.equal(response.status,200);const result=await response.json();assert.equal(result.changed,true);assert.notEqual(result.revision,initial.revision);
  const after=stored(f);assert.deepEqual(after.runtimeControls.publisherCompatibility,apiSettings());delete after.runtimeControls.publisherCompatibility;assert.deepEqual(after,f.config);
  const reopened=await get(f);assert.deepEqual(reopened.settings,apiSettings());assert.deepEqual(reopened.saved,apiSettings());assert.equal(reopened.validationIssue,null);
  const audit=f.sqlite.prepare('SELECT actor,action FROM audit_log WHERE publisher_id=?').get('site-one');assert.equal(audit.actor,'verified@example.invalid');assert.equal(audit.action,'publisher_compatibility.updated');
  const count=f.sqlite.prepare('SELECT count(*) n FROM audit_log WHERE publisher_id=?').get('site-one').n;
  const repeated=await put(f,result.revision);assert.equal(repeated.status,200);assert.equal((await repeated.json()).changed,false);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log WHERE publisher_id=?').get('site-one').n,count);assert.equal(f.log.puts.length,0);
});
test('stale revision and invalid mapping retain saved settings without audit writes',async()=>{
  const f=setup(),initial=await get(f);assert.equal((await put(f,initial.revision)).status,200);const saved=stored(f);
  assert.equal((await put(f,initial.revision,{...settings(),enabled:false})).status,409);
  const now=await get(f);assert.equal((await put(f,now.revision,{...settings(),units:{Unknown:{domId:'bad'}}})).status,422);
  assert.equal((await put(f,now.revision,settings(),{source:'unsupported'})).status,422);assert.deepEqual(stored(f),saved);
  assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log WHERE publisher_id=?').get('site-one').n,1);
});
for(const race of['config','inventory','gamPath'])test(`concurrent ${race} change rejects the transaction without partial mapping or audit`,async()=>{
  const f=setup(),initial=await get(f),batch=f.env.DB.batch;
  f.env.DB.batch=async statements=>{
    if(race==='config')f.sqlite.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').run(JSON.stringify({...f.config,otherTab:true}),'site-one');
    if(race==='inventory')f.sqlite.prepare('INSERT INTO ad_units(id,publisher_id,code) VALUES (?,?,?)').run('new-one','site-one','legacy-top');
    if(race==='gamPath')f.sqlite.prepare('UPDATE publishers SET gam_path=? WHERE id=?').run('/5678/changed/','site-one');
    return batch(statements);
  };
  const response=await put(f,initial.revision);assert.equal(response.status,409);assert.equal(stored(f).runtimeControls.publisherCompatibility,undefined);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log WHERE publisher_id=?').get('site-one').n,0);
});
test('malformed saved values remain visible for explicit recovery, not normalized into storage on GET',async()=>{
  const f=setup(),value={schemaVersion:1,enabled:true,units:{Deleted:{domId:'old'}}},config={...f.config,runtimeControls:{...f.config.runtimeControls,publisherCompatibility:value}};
  const raw=JSON.stringify(config);f.sqlite.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').run(raw,'site-one');
  const current=await get(f);assert.match(current.validationIssue,/not saved/);assert.deepEqual(current.saved,value);assert.equal(f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get('site-one').config_json,raw);
  assert.equal((await put(f,current.revision,apiDefaults())).status,200);assert.deepEqual((await get(f)).settings,apiDefaults());
});
test('missing binding/site and malformed/oversized HTTP bodies are bounded errors',async()=>{
  assert.equal((await getPublisherCompatibility({},'site-one')).status,503);
  const f=setup();assert.equal((await getPublisherCompatibility(f.env,'missing')).status,404);
  for(const [body,status]of[['{',400],['x'.repeat(65537),413]])assert.equal((await updatePublisherCompatibility(new Request('https://example.invalid',{method:'PUT',headers:{'content-type':'application/json'},body}),f.env,'site-one')).status,status);
  assert.equal((await updatePublisherCompatibility(new Request('https://example.invalid',{method:'PUT',body:'{}'}),f.env,'site-one')).status,415);
});
test('both inventory route aliases reach the settings handlers and reject unsupported methods',async()=>{
  const f=setup();
  for(const group of['sites','publishers']){
    const url=`https://example.invalid/api/${group}/site-one/publisher-compatibility`;
    const response=await baseWorker.fetch(new Request(url),f.env);assert.equal(response.status,200);const current=await response.json();
    assert.deepEqual(current.settings,apiDefaults());
    assert.equal((await baseWorker.fetch(new Request(url,{method:'DELETE'}),f.env)).status,405);
    const write=await baseWorker.fetch(new Request(url,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({expectedRevision:current.revision,settings:defaultPublisherCompatibility()})}),f.env);
    assert.equal(write.status,200);
  }
});

test('3.39 article tag options persist independently, preserve legacy callers and explicitly reset',async()=>{
  const f=setup(),p=await get(f),value={...apiSettings(),enabled:false,articleTagsMode:'multiple',fallbackToTags:true};
  const r=await put(f,p.revision,value);assert.equal(r.status,200);const saved=await r.json();
  assert.equal(saved.requiredScriptVersion,'3.39.0');assert.deepEqual(saved.requiredScriptVersions,['3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4']);assert.deepEqual((await get(f)).settings,value);
  const older=settings();older.sendPosition=false;assert.equal((await put(f,saved.revision,older)).status,200);
  const fresh=await get(f);assert.equal(fresh.settings.articleTagsMode,'multiple');assert.equal(fresh.settings.fallbackToTags,true);assert.equal(fresh.settings.sendPosition,false);
  assert.equal((await put(f,saved.revision,value)).status,409);
  const reset={...fresh.settings,articleTagsMode:'legacy',fallbackToTags:false};assert.equal((await put(f,fresh.revision,reset)).status,200);
  const reopened=await get(f);assert.deepEqual(reopened.settings,reset);assert.equal(reopened.requiredScriptVersion,'3.37.3');
  assert.deepEqual(stored(f).builtinRuntimeSelection,f.config.builtinRuntimeSelection);assert.deepEqual(stored(f).unrelated,f.config.unrelated);
});

test('invalid article tag options are bounded and do not alter saved compatibility',async()=>{
  const f=setup(),p=await get(f),before=stored(f);
  for(const patch of [{articleTagsMode:'csv'},{articleTagsMode:null},{fallbackToTags:'true'},{fallbackToTags:null},{unknownTagsMode:true}])assert.equal((await put(f,p.revision,{...apiSettings(),...patch})).status,422);
  assert.deepEqual(stored(f),before);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n,0);
});
