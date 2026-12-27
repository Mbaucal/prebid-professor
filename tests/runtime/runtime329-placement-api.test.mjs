import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {unzipSync} from 'fflate';
import worker from '../../worker/test-workspace/index.mjs';
import {workspaceStore,ORIGIN,TEST_EMAIL,TEST_PASSWORD} from '../support/test-workspace-store.mjs';
import {siteRuntimeSettings,changeSiteRuntime,siteRuntimeBundle,siteRuntimeResponse} from '../../worker/site-runtime/service.mjs';

const fixtures=[];
test.afterEach(()=>{while(fixtures.length)fixtures.pop().close();});
async function setup(code='Billboard'){
 const f=workspaceStore();fixtures.push(f);
 const login=await worker.fetch(new Request(ORIGIN+'/api/auth/login',{method:'POST',headers:{origin:ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env);
 const cookie=login.headers.get('set-cookie').split(';')[0];
 const initialized=await worker.fetch(new Request(ORIGIN+'/test-api/setup',{method:'POST',headers:{cookie,origin:ORIGIN,'content-type':'application/json'},body:JSON.stringify({confirm:'prepare-empty-test-database'})}),f.env);
 assert.equal(initialized.status,200);
 if(code!=='Billboard')f.sqlite.prepare("UPDATE ad_units SET code=? WHERE code='Billboard'").run(code);
 return f;
}
const config=f=>JSON.parse(f.sqlite.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').get('test-site').config_json);
const saveConfig=(f,value)=>f.sqlite.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').run(JSON.stringify(value),'test-site');
async function select(f,version='3.28.0'){
 const state=await siteRuntimeSettings(f.env,'test-site'),runtime=state.runtimes.find(row=>row.version===version);assert(runtime,version+' must be registered');
 await changeSiteRuntime(f.env,'test-site',TEST_EMAIL,{action:'version',revision:state.revision,runtime:runtime.pin,allowPreview:true});
 return siteRuntimeSettings(f.env,'test-site');
}
async function position(f,signals,{code='Billboard',revision,omit=false}={}){
 const state=await siteRuntimeSettings(f.env,'test-site');
 return changeSiteRuntime(f.env,'test-site',TEST_EMAIL,{action:'position',revision:revision??state.revision,position:{code,display:'standard',overlay:null,lazy:null,...(omit?{}:{signals})}});
}
async function post(f,body){return siteRuntimeResponse(new Request(ORIGIN+'/api/publishers/test-site/builtin-site-settings',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),f.env,'test-site',TEST_EMAIL);}

test('placement save/reload preserves mobile zero, partner settings and old editor POST; clearing restores automatic GPID',async()=>{
 const f=await setup();let state=await select(f);
 const original=config(f);original.partnerMetadata={exact:'unchanged'};original.runtimeControls.schain={enabled:true,nodes:[{asi:'example.invalid',sid:'exact-id',hp:1}]};saveConfig(f,original);
 const signal={pos:1,devices:{mobile:0,tablet:3},gpid:'/123/site/Exact'};
 await position(f,signal);state=await siteRuntimeSettings(f.env,'test-site');
 assert.equal(state.placementSignals.supported,false,'older version retains inactive metadata without switching');
 assert.deepEqual(state.positions.find(row=>row.code==='Billboard').signals,signal);
 assert.deepEqual(config(f).partnerMetadata,original.partnerMetadata);assert.deepEqual(config(f).runtimeControls.schain,original.runtimeControls.schain);
 assert.equal(state.selected.runtimeVersion,'3.28.0');
 await position(f,undefined,{omit:true});assert.deepEqual(config(f).runtimeControls.placementSignals.units.Billboard,signal);
 await position(f,{pos:1,devices:{mobile:0}});assert(!Object.hasOwn(config(f).runtimeControls.placementSignals.units.Billboard,'gpid'));
 await position(f,{pos:0,devices:{}});assert(!Object.hasOwn(config(f).runtimeControls,'placementSignals'));
});

test('invalid explicit signals and stale revisions preserve the whole saved configuration and audit',async()=>{
 const f=await setup();await select(f);await position(f,{pos:1,devices:{mobile:0},gpid:'publisher-exact'});
 const before=f.sqlite.prepare('SELECT config_json FROM publisher_configs').get().config_json,audits=f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n;
 for(const signals of [null,{pos:'1'},{pos:2},{devices:{phone:1}},{devices:{mobile:null}},{gpid:''},{gpid:'x\ny'},{unknown:true}]){
  const state=await siteRuntimeSettings(f.env,'test-site');
  const response=await post(f,{action:'position',revision:state.revision,position:{code:'Billboard',display:'standard',overlay:null,lazy:null,signals}});
  assert.equal(response.status,422,await response.text());
  assert.equal(f.sqlite.prepare('SELECT config_json FROM publisher_configs').get().config_json,before);
  assert.equal(f.sqlite.prepare('SELECT count(*) n FROM audit_log').get().n,audits);
 }
 const state=await siteRuntimeSettings(f.env,'test-site');
 await assert.rejects(position(f,{pos:3},{code:'Missing'}),error=>error.status===422);
 const concurrent=config(f);concurrent.otherTab={kept:true};saveConfig(f,concurrent);
 await assert.rejects(position(f,{pos:3},{revision:state.revision}),error=>error.status===409);
 assert.deepEqual(config(f).otherTab,{kept:true});assert.equal(config(f).runtimeControls.placementSignals.units.Billboard.pos,1);
 await position(f,{pos:3,devices:{mobile:0}});assert.equal(config(f).runtimeControls.placementSignals.units.Billboard.pos,3);
});

test('concurrent position transaction is refused and unknown save result can be recovered by read without a retry',async()=>{
 const f=await setup();await select(f);const batch=f.env.DB.batch.bind(f.env.DB);
 f.env.DB.batch=async rows=>{if(rows.some(row=>row.sql.startsWith('UPDATE publisher_configs SET config_json='))){const newer=config(f);newer.concurrent='preserved';saveConfig(f,newer);}return batch(rows);};
 await assert.rejects(position(f,{pos:1}),error=>error.status===409);
 assert.equal(config(f).concurrent,'preserved');assert(!config(f).runtimeControls.placementSignals);
 f.env.DB.batch=async rows=>{const result=await batch(rows);if(rows.some(row=>row.sql.startsWith('UPDATE publisher_configs SET config_json=')))throw Error('Synthetic reply lost after commit');return result;};
 await assert.rejects(position(f,{pos:1,devices:{mobile:0},gpid:'saved-before-lost-reply'}),error=>error.status===503);
 f.env.DB.batch=batch;
 const recovered=await siteRuntimeSettings(f.env,'test-site');
 assert.deepEqual(recovered.positions.find(row=>row.code==='Billboard').signals,{pos:1,devices:{mobile:0},gpid:'saved-before-lost-reply'});
 assert.equal(config(f).concurrent,'preserved');
});

test('placement identity blocks rename/delete until cleared but allows disabling and Draft',async()=>{
 const built=await build({entryPoints:['worker/ad-units.ts'],bundle:true,write:false,platform:'node',format:'esm'});
 const {updateAdUnit,deleteAdUnit}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
 const f=await setup();await select(f);await position(f,{pos:1,devices:{mobile:0},gpid:'exact-position'});
 const unit=f.sqlite.prepare("SELECT * FROM ad_units WHERE code='Billboard'").get();
 const update=body=>updateAdUnit(new Request(ORIGIN+'/unit',{method:'PATCH',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),f.env,'test-site',unit.id);
 assert.equal((await update({code:'Renamed'})).status,409);
 assert.equal((await deleteAdUnit(new Request(ORIGIN+'/unit',{method:'DELETE'}),f.env,'test-site',unit.id)).status,409);
 assert.equal((await update({enabled:false})).status,200);assert.equal((await update({type:'DRAFT'})).status,200);
 assert.equal(config(f).runtimeControls.placementSignals.units.Billboard.gpid,'exact-position');
 assert.equal((await update({enabled:true,type:'ATF'})).status,200);
 await position(f,{pos:0,devices:{}});
 assert.equal((await update({code:'Renamed'})).status,200);
 assert.equal(f.sqlite.prepare('SELECT code FROM ad_units WHERE id=?').get(unit.id).code,'Renamed');
});

test('clearing loading retains real unit override semantics while metadata defaults create no lazy entry',async()=>{
 for(const branch of ['basic','advanced']){
  const f=await setup();await select(f);
  const lazy={enabled:true,fetchMarginPx:500,renderMarginPx:100};
  if(branch==='basic')f.sqlite.prepare('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)').run('billboard-lazy','test-site','Billboard',JSON.stringify({lazy}));
  else{const saved=config(f);saved.advancedUnitRules={Billboard:{lazy,timeout:1200}};saveConfig(f,saved);}
  assert.deepEqual((await siteRuntimeSettings(f.env,'test-site')).positions.find(row=>row.code==='Billboard').lazy,lazy);
  await position(f,{pos:1,devices:{mobile:0}});
  const state=await siteRuntimeSettings(f.env,'test-site');
  assert.equal(state.positions.find(row=>row.code==='Billboard').lazy,null);
  assert.equal(config(f).advancedUnitRules.Billboard.lazy,null);
  if(branch==='advanced')assert.equal(config(f).advancedUnitRules.Billboard.timeout,1200);
 }
});

test('prototype-shaped GAM codes survive metadata save, selection and both old and current generation',async()=>{
 const before=Object.getOwnPropertyDescriptors(Object.prototype);
 for(const version of ['3.28.0','3.29.0'])for(const code of ['__proto__','constructor','prototype']){
  const f=await setup(code);await select(f,version);
  const signals={pos:1,devices:{mobile:0},gpid:'/123/site/'+code};
  await position(f,signals,{code});
  assert(!Object.hasOwn(config(f).advancedUnitRules??{},code),'metadata-only save does not create an unused lazy override');
  await select(f,version);
  const state=await siteRuntimeSettings(f.env,'test-site');
  assert.deepEqual(state.positions.find(row=>row.code===code).signals,signals);
  const response=await siteRuntimeBundle(f.env,'test-site',{action:'bundle',revision:state.revision,acknowledge:true});
  const files=unzipSync(new Uint8Array(await response.arrayBuffer()));
  assert.equal(JSON.parse(new TextDecoder().decode(files['manifest.json'])).runtime.runtimeVersion,version);
  assert.equal(state.placementSignals.supported,version==='3.29.0');
  if(version==='3.29.0')assert(new TextDecoder().decode(files['ads.js']).includes(signals.gpid),'new runtime emits the explicit GPID');
  assert.equal(config(f).runtimeControls.placementSignals.units[code].gpid,signals.gpid);
 }
 assert.deepEqual(Object.getOwnPropertyDescriptors(Object.prototype),before);
});

test('generic blocked-key protection rejects nested, spoofed-path and invalid placement dictionaries',async()=>{
 for(const extra of [
  JSON.parse('{"other":{"__proto__":{"bad":true}}}'),
  JSON.parse('{"runtimeControls.placementSignals":{"units":{"constructor":{"pos":1}}}}'),
  JSON.parse('{"runtimeControls":{"placementSignals":{"schemaVersion":1,"units":{"Billboard":{"constructor":1}}}}}'),
  JSON.parse('{"runtimeControls":{"placementSignals":{"schemaVersion":1,"units":{"Missing":{"pos":1}}}}}')
 ]){
  const f=await setup();await select(f);const original=config(f);saveConfig(f,{...original,...extra});
  const saved=f.sqlite.prepare('SELECT config_json FROM publisher_configs').get().config_json;
  // The settings reader can report invalid metadata; an explicit selection must refuse the saved structure.
  await assert.rejects(select(f));
  assert.equal(f.sqlite.prepare('SELECT config_json FROM publisher_configs').get().config_json,saved);
 }
});
