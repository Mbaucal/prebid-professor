import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {getRuntimeIntegrations,updateRuntimeIntegrations} from '../../worker/runtime-integrations.ts';
import {workspaceStore} from '../support/test-workspace-store.mjs';
import {withAuthenticatedActor} from '../../worker/http.ts';
const fixtures=[];test.afterEach(()=>{while(fixtures.length)fixtures.pop().close();});
function setup(){
  const f=workspaceStore();fixtures.push(f);f.sqlite.exec(readFileSync(new URL('../../migrations/0001_initial.sql',import.meta.url),'utf8'));
  f.sqlite.prepare('INSERT INTO publishers(id,name,domain,gam_path) VALUES (?,?,?,?)').run('generic-site','Generic','any.example.invalid','/1234/site/');
  const config={siteId:'generic-site',enablePrebid:false,builtinRuntimeSelection:{runtime:{runtimeVersion:'3.37.4'}},runtimeControls:{sticky:{bottomAdUnitId:'Footer'},consent:{mode:'cmp'},unrelated:{nested:['keep']}}};
  f.sqlite.prepare('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES (?,?,?)').run('config-one','generic-site',JSON.stringify(config));return {...f,config};
}
const get=async f=>{const r=await getRuntimeIntegrations(f.env,'generic-site');assert.equal(r.status,200,await r.clone().text());return r.json();};
const stored=f=>JSON.parse(f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get('generic-site').config_json);
const body=()=>({schain:{enabled:false,version:'1.0',complete:1,nodes:[]},consent:{mode:'cmp'}});
const put=(f,input)=>updateRuntimeIntegrations(withAuthenticatedActor(new Request('https://fixture.invalid/api/settings',{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify(input)}),'verified@example.invalid'),f.env,'generic-site');
const audits=f=>f.sqlite.prepare('SELECT count(*) n FROM audit_log WHERE publisher_id=?').get('generic-site').n;

test('GET is read-only and gives an absent choice plus a revision for an existing older script',async()=>{
  const f=setup(),before=stored(f),result=await get(f);assert.equal(result.integrations.consentLifecycle,null);assert.equal(result.consentLifecycleRequiredScriptVersion,'3.39.0');assert.deepEqual(result.consentLifecycleRequiredScriptVersions,['3.41.4-preview.4','3.41.4-preview.3','3.41.4-preview.2','3.41.4', '3.41.3', '3.41.2', '3.41.1', '3.41.0', '3.40.1', '3.40.0', '3.39.0']);assert.match(result.revision,/^[a-f0-9]{64}$/);assert.equal(result.consentLifecycleValidationIssue,null);assert.deepEqual(stored(f),before);assert.equal(audits(f),0);assert.equal(f.log.puts.length,0);
});
test('save/reopen preserves chosen mode, unrelated settings and current script selection; default removes only its key',async()=>{
  const f=setup();let p=await get(f);
  for(const mode of ['observe','recover']){
    const r=await put(f,{...body(),expectedRevision:p.revision,consentLifecycle:{mode,stallAfterMs:30000}});assert.equal(r.status,200,await r.clone().text());p=await r.json();
    assert.deepEqual(p.integrations.consentLifecycle,{mode,stallAfterMs:30000});assert.deepEqual((await get(f)).integrations.consentLifecycle,p.integrations.consentLifecycle);
    assert.deepEqual(stored(f).builtinRuntimeSelection,f.config.builtinRuntimeSelection);assert.deepEqual(stored(f).runtimeControls.unrelated,f.config.runtimeControls.unrelated);
  }
  const r=await put(f,{...body(),expectedRevision:p.revision,consentLifecycle:null});assert.equal(r.status,200);assert.equal((await r.json()).integrations.consentLifecycle,null);assert.equal(Object.hasOwn(stored(f).runtimeControls,'consentLifecycle'),false);assert.deepEqual(stored(f).builtinRuntimeSelection,f.config.builtinRuntimeSelection);assert.equal(audits(f),3);assert.equal(f.log.puts.length,0);
});
test('older clients omit lifecycle and preserve a separately saved choice',async()=>{
  const f=setup(),p=await get(f);assert.equal((await put(f,{...body(),expectedRevision:p.revision,consentLifecycle:{mode:'observe',stallAfterMs:30000}})).status,200);
  const legacy=body();legacy.consent.mode='contextual-test';const r=await put(f,legacy);assert.equal(r.status,200);assert.equal((await r.json()).integrations.consentLifecycle.mode,'observe');assert.equal(stored(f).runtimeControls.consentLifecycle.mode,'observe');assert.equal(stored(f).runtimeControls.consent.mode,'contextual-test');
});
test('stale loaded forms cannot overwrite a completed save, while retry after reload works',async()=>{
  const f=setup(),stale=await get(f);let r=await put(f,{...body(),expectedRevision:stale.revision,consentLifecycle:{mode:'observe'}});assert.equal(r.status,200);const fresh=await r.json(),before=stored(f);
  r=await put(f,{...body(),expectedRevision:stale.revision,consentLifecycle:{mode:'recover'}});assert.equal(r.status,409);assert.match(await r.text(),/since this form was loaded/);assert.deepEqual(stored(f),before);assert.equal(audits(f),1);
  r=await put(f,{...body(),expectedRevision:fresh.revision,consentLifecycle:{mode:'recover'}});assert.equal(r.status,200);assert.equal(stored(f).runtimeControls.consentLifecycle.mode,'recover');assert.equal(audits(f),2);
});
test('validation and a missing revision never rewrite configuration or emit audit',async()=>{
  const f=setup(),p=await get(f),before=stored(f);
  for(const extra of [{consentLifecycle:{mode:'recover'}},{expectedRevision:p.revision,consentLifecycle:{mode:'bypass'}},{expectedRevision:p.revision,consentLifecycle:{mode:'recover',gdprApplies:false}},{expectedRevision:p.revision,consentLifecycle:{stallAfterMs:Infinity}}])assert.equal((await put(f,{...body(),...extra})).status,422);
  assert.deepEqual(stored(f),before);assert.equal(audits(f),0);
});
test('in-flight unrelated config change is a CAS conflict and does not produce a partial save',async()=>{
  const f=setup(),p=await get(f),batch=f.env.DB.batch;
  f.env.DB.batch=async items=>{f.sqlite.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').run(JSON.stringify({...f.config,otherTab:'retained'}),'generic-site');return batch(items);};
  const r=await put(f,{...body(),expectedRevision:p.revision,consentLifecycle:{mode:'observe'}});assert.equal(r.status,409);assert.equal(stored(f).otherTab,'retained');assert.equal(stored(f).runtimeControls.consentLifecycle,undefined);assert.equal(audits(f),0);
});
test('malformed saved settings are reported without rewrite and explicit default repairs them',async()=>{
  const f=setup(),config=stored(f);config.runtimeControls.consentLifecycle={mode:'fallback'};f.sqlite.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').run(JSON.stringify(config),'generic-site');
  const p=await get(f);assert.match(p.consentLifecycleValidationIssue,/mode/);assert.deepEqual(stored(f),config);
  assert.equal((await put(f,{...body(),expectedRevision:p.revision,consentLifecycle:null})).status,200);assert.equal((await get(f)).consentLifecycleValidationIssue,null);
});
