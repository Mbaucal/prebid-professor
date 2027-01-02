import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {defaultContainerLayoutSettings,normalizeContainerLayoutSettings} from '../../shared/container-layout/settings-v2.mjs';
import {getContainerLayout,updateContainerLayout,deleteContainerLayout} from '../../worker/container-layout.ts';
import {getRuntimeControls,updateRuntimeControls} from '../../worker/runtime-controls.ts';
import {withAuthenticatedActor} from '../../worker/http.ts';
import {workspaceStore} from '../support/test-workspace-store.mjs';
import baseWorker from '../../worker/index.ts';
const fixtures=[];test.afterEach(()=>{while(fixtures.length)fixtures.pop().close();});
function setup(){
  const f=workspaceStore();fixtures.push(f);f.sqlite.exec(readFileSync(new URL('../../migrations/0001_initial.sql',import.meta.url),'utf8'));
  f.sqlite.prepare('INSERT INTO publishers(id,name,domain,gam_path) VALUES (?,?,?,?)').run('generic-site','Generic','any.example.invalid','/1234/site/');
  const config={siteId:'generic-site',enablePrebid:false,unrelated:{nested:['keep']},builtinRuntimeSelection:{runtime:{runtimeVersion:'3.37.3'}},runtimeControls:{sticky:{bottomAdUnitId:'Footer'},publisherCompatibility:{enabled:false},keywordGate:{enabled:false}}};
  f.sqlite.prepare('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES (?,?,?)').run('config-one','generic-site',JSON.stringify(config));
  for(const code of ['Article','Footer','Disabled'])f.sqlite.prepare('INSERT INTO ad_units(id,publisher_id,code,type,enabled) VALUES (?,?,?,?,?)').run(code,'generic-site',code,'ATF',code==='Disabled'?0:1);
  return {...f,config};
}
const get=async f=>{const r=await getContainerLayout(f.env,'generic-site');assert.equal(r.status,200);return r.json();};
const settings=()=>normalizeContainerLayoutSettings({containerRecovery:{enabled:false},layoutPolicies:{Article:{availableSpace:{enabled:true,intrinsicCapSelector:'.column'}},Disabled:{contentAlignment:{enabled:true,side:'right',containerSelector:'.skin',referenceOuterWidth:486,minViewportWidth:1600,gapPx:0}}}},['Article','Footer','Disabled']);
const put=(f,revision,value=settings(),extra={})=>updateContainerLayout(withAuthenticatedActor(new Request('https://example.invalid/api/publishers/generic-site/container-layout',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({expectedRevision:revision,settings:value,...extra})}),'verified@example.invalid'),f.env,'generic-site');
const stored=f=>JSON.parse(f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get('generic-site').config_json);

test('default GET is read-only and names the explicitly selected new version requirement',async()=>{
 const f=setup(),raw=JSON.stringify(stored(f)),p=await get(f);assert.deepEqual(p.settings,defaultContainerLayoutSettings());assert.equal(p.saved,null);assert.equal(p.requiredScriptVersion,'3.37.4');assert.deepEqual(p.requiredScriptVersions,['3.37.4','3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4']);assert.equal(p.validationIssue,null);assert.equal(p.adUnits.find(u=>u.code==='Disabled').enabled,false);assert.equal(JSON.stringify(stored(f)),raw);assert.equal(f.log.puts.length,0);
});
test('GET/PUT/reopen preserves the exact selected pin, compatibility and unrelated controls',async()=>{
 const f=setup(),p=await get(f),r=await put(f,p.revision);assert.equal(r.status,200);const result=await r.json();assert.equal(result.changed,true);
 const after=stored(f);assert.deepEqual(after.runtimeControls.containerRecovery,settings().containerRecovery);assert.deepEqual(after.runtimeControls.layoutPolicies,settings().layoutPolicies);
 delete after.runtimeControls.containerRecovery;delete after.runtimeControls.layoutPolicies;assert.deepEqual(after,f.config);
 const reopened=await get(f);assert.deepEqual(reopened.settings,settings());assert.deepEqual(reopened.saved,settings());assert.equal(reopened.validationIssue,null);
 const audit=f.sqlite.prepare('SELECT actor,action FROM audit_log WHERE publisher_id=?').get('generic-site');assert.equal(audit.actor,'verified@example.invalid');assert.equal(audit.action,'container_layout.updated');
 const repeat=await put(f,result.revision);assert.equal((await repeat.json()).changed,false);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log WHERE publisher_id=?').get('generic-site').n,1);assert.equal(f.log.puts.length,0);
});
test('older runtime-controls caller cannot erase independently saved layout settings',async()=>{
 const f=setup(),p=await get(f);assert.equal((await put(f,p.revision)).status,200);
 const controls=await (await getRuntimeControls(f.env,'generic-site')).json();const response=await updateRuntimeControls(withAuthenticatedActor(new Request('https://example.invalid',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(controls.controls)}),'verified@example.invalid'),f.env,'generic-site');
 assert.equal(response.status,200,await response.clone().text());const reopened=await get(f);assert.deepEqual(reopened.settings,settings());assert.deepEqual(stored(f).builtinRuntimeSelection,f.config.builtinRuntimeSelection);
});
test('stale and invalid requests preserve settings and audit boundaries',async()=>{
 const f=setup(),p=await get(f);assert.equal((await put(f,p.revision)).status,200);const before=stored(f),fresh=await get(f);
 assert.equal((await put(f,p.revision,defaultContainerLayoutSettings())).status,409);
 for(const value of [{...settings(),unexpected:true},{containerRecovery:{enabled:true}},{...settings(),layoutPolicies:{Missing:{}}},{containerRecovery:null,layoutPolicies:{}}])assert.equal((await put(f,fresh.revision,value)).status,422);
 assert.equal((await put(f,fresh.revision,settings(),{force:true})).status,422);assert.deepEqual(stored(f),before);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log WHERE publisher_id=?').get('generic-site').n,1);
});
for(const race of ['config','inventory','gamPath'])test(`concurrent ${race} change prevents a partial policy save or audit`,async()=>{
 const f=setup(),p=await get(f),batch=f.env.DB.batch;
 f.env.DB.batch=async statements=>{
  if(race==='config')f.sqlite.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').run(JSON.stringify({...f.config,otherTab:true}),'generic-site');
  if(race==='inventory')f.sqlite.prepare('UPDATE ad_units SET enabled=0 WHERE publisher_id=? AND code=?').run('generic-site','Article');
  if(race==='gamPath')f.sqlite.prepare('UPDATE publishers SET gam_path=? WHERE id=?').run('/5678/new/','generic-site');
  return batch(statements);
 };
 assert.equal((await put(f,p.revision)).status,409);assert.equal(stored(f).runtimeControls.layoutPolicies,undefined);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log WHERE publisher_id=?').get('generic-site').n,0);
});
test('malformed saved policies are reported without a read-time rewrite and can be explicitly reset',async()=>{
 const f=setup(),raw=JSON.stringify({...f.config,runtimeControls:{...f.config.runtimeControls,layoutPolicies:{Deleted:{}}}});f.sqlite.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').run(raw,'generic-site');
 const p=await get(f);assert.match(p.validationIssue,/does not exist/);assert.deepEqual(p.saved,{layoutPolicies:{Deleted:{}}});assert.equal(f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get('generic-site').config_json,raw);
 assert.equal((await put(f,p.revision,defaultContainerLayoutSettings())).status,200);assert.equal((await get(f)).validationIssue,null);
});
test('both route aliases expose the same bounded settings contract',async()=>{
 const f=setup();for(const group of ['sites','publishers']){
  const url=`https://example.invalid/api/${group}/generic-site/container-layout`,p=await (await baseWorker.fetch(new Request(url),f.env)).json();assert.equal(p.requiredScriptVersion,'3.37.4');
  assert.equal((await baseWorker.fetch(new Request(url,{method:'PATCH'}),f.env)).status,405);
  assert.equal((await baseWorker.fetch(new Request(url,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({expectedRevision:p.revision,settings:defaultContainerLayoutSettings()})}),f.env)).status,200);
 }
 assert.equal((await getContainerLayout({},'generic-site')).status,503);assert.equal((await getContainerLayout(f.env,'missing')).status,404);
 for(const [body,status] of [['{',400],['x'.repeat(1048577),413]])assert.equal((await updateContainerLayout(new Request('https://example.invalid',{method:'PUT',headers:{'content-type':'application/json'},body}),f.env,'generic-site')).status,status);
});

test('explicit removal deletes only layout keys and retains the selected older script',async()=>{
 const f=setup(),p=await get(f);assert.equal((await put(f,p.revision)).status,200);const fresh=await get(f);
 const request=revision=>withAuthenticatedActor(new Request('https://example.invalid',{method:'DELETE',headers:{'content-type':'application/json'},body:JSON.stringify({expectedRevision:revision})}),'verified@example.invalid');
 assert.equal((await deleteContainerLayout(request(p.revision),f.env,'generic-site')).status,409);
 const removed=await deleteContainerLayout(request(fresh.revision),f.env,'generic-site');assert.equal(removed.status,200);const result=await removed.json();assert.equal(result.changed,true);assert.equal(result.saved,null);assert.deepEqual(stored(f),f.config);
 assert.equal((await deleteContainerLayout(request(result.revision),f.env,'generic-site')).status,200);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log WHERE publisher_id=?').get('generic-site').n,2);
 assert.equal(f.sqlite.prepare("SELECT action FROM audit_log WHERE action='container_layout.removed'").get().action,'container_layout.removed');assert.equal(f.log.puts.length,0);
});

test('3.39 per-unit settings survive save/reopen, disabled master and older clients; explicit reset clears them',async()=>{
 const f=setup(),initial=await get(f),value=settings();
 Object.assign(value.layoutPolicies.Article,{centering:'publisher-css',recoverEmptyFixedParent:true});
 Object.assign(value.layoutPolicies.Disabled,{centering:'center'});
 assert.equal(value.containerRecovery.enabled,false);
 const response=await put(f,initial.revision,value);assert.equal(response.status,200);const saved=await response.json();
 assert.equal(saved.requiredScriptVersion,'3.39.0');assert.deepEqual(saved.requiredScriptVersions,['3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4']);
 assert.deepEqual((await get(f)).settings,value);assert.deepEqual(stored(f).builtinRuntimeSelection,f.config.builtinRuntimeSelection);
 const older=structuredClone(value);for(const policy of Object.values(older.layoutPolicies)){delete policy.centering;delete policy.recoverEmptyFixedParent;}
 older.containerRecovery.enabled=true;
 assert.equal((await put(f,saved.revision,older)).status,200);let fresh=await get(f);
 assert.equal(fresh.settings.layoutPolicies.Article.centering,'publisher-css');assert.equal(fresh.settings.layoutPolicies.Article.recoverEmptyFixedParent,true);
 assert.equal((await put(f,saved.revision,value)).status,409);
 const reset=structuredClone(fresh.settings);Object.assign(reset.layoutPolicies.Article,{centering:'inherit',recoverEmptyFixedParent:false});reset.layoutPolicies.Disabled.centering='inherit';
 assert.equal((await put(f,fresh.revision,reset)).status,200);fresh=await get(f);assert.equal(fresh.requiredScriptVersion,'3.37.4');assert.deepEqual(fresh.settings,reset);
 delete reset.layoutPolicies.Article;assert.equal((await put(f,fresh.revision,reset)).status,200);assert.equal((await get(f)).settings.layoutPolicies.Article,undefined);
});

test('invalid 3.39 policy choices and unknown fields never write or create audit entries',async()=>{
 const f=setup(),p=await get(f),before=stored(f);
 for(const patch of [{centering:'all'},{centering:null},{recoverEmptyFixedParent:'true'},{unknownMode:true}]){
  const value=settings();Object.assign(value.layoutPolicies.Article,patch);
  assert.equal((await put(f,p.revision,value)).status,422);
 }
 assert.deepEqual(stored(f),before);assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n,0);
});
