import test from 'node:test';
import assert from 'node:assert/strict';
import {unzipSync} from 'fflate';
import worker from '../../worker/test-workspace/index.mjs';
import {workspaceStore,ORIGIN,TEST_EMAIL,TEST_PASSWORD} from '../support/test-workspace-store.mjs';
import {readPreviewSnapshot} from '../../worker/runtime/builtin-preview-service.mjs';
import {saveDraftRelease,readDraftRelease} from '../../worker/runtime/draft-release-store.mjs';
import {runtimeCatalog,buildArtifactCandidate} from '../../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {sha256} from '../../worker/runtime/prebid-artifact-check.mjs';
import {inspectTestSchema} from '../../worker/test-workspace/schema.mjs';

const BASE='/test-api/ab-packages',SITE='test-site',fixtures=[],generated=new Map();
const sourceStore=f=>({isolation:'explicit-test-store',db:f.env.DB,bucket:f.env.BUILDS});
const jsonRequest=(path,{method='GET',body,cookie,origin=ORIGIN,extra={}}={})=>new Request(ORIGIN+path,{method,
  headers:{...(cookie?{cookie}:{}),...(method==='POST'?{origin,'content-type':'application/json'}:{}),...extra},
  body:body===undefined?undefined:JSON.stringify(body)});
async function call(f,path,options={}){
  const response=await worker.fetch(jsonRequest(path,options),f.env);let data=null;
  if(response.headers.get('content-type')?.includes('application/json'))data=await response.clone().json();
  return {response,data};
}
async function fixture(){
  const f=workspaceStore();fixtures.push(f);
  const login=await worker.fetch(new Request(ORIGIN+'/api/auth/login',{method:'POST',headers:{origin:ORIGIN,'content-type':'application/x-www-form-urlencoded'},
    body:new URLSearchParams({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env);
  assert.equal(login.status,303,await login.clone().text());
  f.cookie=login.headers.get('set-cookie').split(';')[0];
  const setup=await call(f,'/test-api/setup',{method:'POST',cookie:f.cookie,body:{confirm:'prepare-empty-test-database'}});
  assert.equal(setup.response.status,200,JSON.stringify(setup.data));return f;
}
async function candidate(f,version,displayRefresh){
  const key=version+':'+displayRefresh;
  if(!generated.has(key)){
    const snapshot=await readPreviewSnapshot(f.env.DB.withSession('first-primary'),SITE,{includePrebid:true});
    const defaults=snapshot.rules.find(row=>row.rule_key==='__DEFAULT__');
    const rule=JSON.parse(defaults.rule_json);
    rule.refresh={enabled:displayRefresh,minSeconds:30,minViewPct:50,checkEveryMs:1000,requirePreviousViewable:false};
    defaults.rule_json=JSON.stringify(rule);
    snapshot.rules.push({rule_key:'Sticky',rule_json:JSON.stringify({refresh:{...rule.refresh,enabled:true}})});
    const descriptor=runtimeCatalog.find(row=>row.version===version);assert(descriptor,version);
    generated.set(key,await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),
      buildTimestamp:displayRefresh?'20261221_120001':'20261221_120000',countryTarget:'test',takeOver:{enabled:false}}));
  }
  return generated.get(key);
}
async function savedSources(f,version='3.40.1'){
  const a=await saveDraftRelease(sourceStore(f),{siteId:SITE,candidate:await candidate(f,version,false),actor:TEST_EMAIL,note:'Sticky only'});
  const b=await saveDraftRelease(sourceStore(f),{siteId:SITE,candidate:await candidate(f,version,true),actor:TEST_EMAIL,note:'Mixed display and Sticky'});
  return {a:a.draft,b:b.draft};
}
const input=(saved,overrides={})=>({name:'Isolated A/B QA',testId:'test_3401',releaseA:saved.a.id,releaseB:saved.b.id,
  trafficBPercent:50,pageCounting:false,...overrides});
function databaseState(f){
  return JSON.stringify(['publishers','publisher_configs','ad_units','size_maps','unit_rules','bidders','bidder_overrides','prebid_builds','releases','builtin_draft_uploads','tessera_test_environment']
    .map(name=>[name,f.sqlite.prepare('SELECT * FROM '+name+' ORDER BY rowid').all()]));
}
test.afterEach(()=>{while(fixtures.length)fixtures.pop().close();});
const nativeFetch=globalThis.fetch;
test.before(()=>{globalThis.fetch=()=>assert.fail('No outbound request is allowed in TEST A/B qualification');});
test.after(()=>{globalThis.fetch=nativeFetch;});

test('TEST A/B authorization and host/binding boundaries precede data access',async()=>{
  for(const change of ['unauthenticated','production-host','wrong-binding']){
    const f=workspaceStore();fixtures.push(f);let accessed=false;
    Object.defineProperty(f.env,'DB',{get(){accessed=true;throw Error('Data access before boundary');}});
    if(change==='wrong-binding')f.env.TEST_BUCKET_NAME='production-bucket';
    const url=(change==='production-host'?'https://prebid-professor.mbaucal.workers.dev':ORIGIN)+BASE;
    const response=await worker.fetch(new Request(url),f.env);
    assert.equal(response.status,change==='unauthenticated'?401:change==='production-host'?404:503);
    assert.equal(accessed,false);
  }
});

test('empty A/B list is read-only and does not initialize another schema or collector',async()=>{
  const f=await fixture(),before=databaseState(f),puts=f.log.puts.length,batches=f.log.batches;
  const result=await call(f,BASE,{cookie:f.cookie});
  assert.equal(result.response.status,200,JSON.stringify(result.data));
  assert.deepEqual(result.data.arms,[]);assert.deepEqual(result.data.tests,[]);assert.equal(result.data.siteId,SITE);
  assert.match(result.data.proposedTestId,/^test_site_\d+$/);
  assert.equal(databaseState(f),before);assert.equal(f.log.puts.length,puts);assert.equal(f.log.batches,batches);
  assert(f.log.lists.every(prefix=>prefix.startsWith('site-experiments/v1/test-site/')));
  assert.deepEqual(f.sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name LIKE '%ab_%'").all(),[]);
});

test('only exact owned 3.40.1 stored drafts are offered without changing source bytes',async()=>{
  const f=await fixture(),saved=await savedSources(f),state=databaseState(f),puts=f.log.puts.length;
  const result=await call(f,BASE,{cookie:f.cookie});assert.equal(result.response.status,200,JSON.stringify(result.data));
  assert.deepEqual(new Set(result.data.arms.map(row=>row.id)),new Set([saved.a.id,saved.b.id]));
  assert(result.data.arms.every(row=>row.runtimeVersion==='3.40.1'));
  assert.equal(databaseState(f),state);assert.equal(f.log.puts.length,puts);
  assert((await inspectTestSchema(f.env.DB)).ready);
});

test('plain TEST create, retry, reopen and exact ZIP keep saved arm programs and configuration unchanged',async()=>{
  const f=await fixture(),saved=await savedSources(f),state=databaseState(f);
  const original=new Map([...f.objects].map(([key,value])=>[key,value.slice()]));
  const body=input(saved);
  const first=await call(f,BASE,{method:'POST',cookie:f.cookie,body});
  assert.equal(first.response.status,201,JSON.stringify(first.data));assert.equal(first.data.created,true);
  assert.equal(first.data.test.loaderVersion,'1.6.2');assert.equal(first.data.test.pageCounting,false);
  const id=first.data.test.id,puts=f.log.puts.length;
  const retry=await call(f,BASE,{method:'POST',cookie:f.cookie,body});
  assert.equal(retry.response.status,200,JSON.stringify(retry.data));assert.equal(retry.data.created,false);
  assert.equal(retry.data.test.id,id);assert.equal(f.log.puts.length,puts);
  const list=await call(f,BASE,{cookie:f.cookie});assert.equal(list.response.status,200,JSON.stringify(list.data));
  assert.equal(list.data.tests.length,1);assert.equal(list.data.tests[0].id,id);
  const record=await call(f,BASE+'/'+id+'/record',{cookie:f.cookie});assert.equal(record.response.status,200,JSON.stringify(record.data));
  assert.equal(record.data.loader.version,'1.6.2');assert.equal(record.data.site,SITE);
  assert.equal(record.data.arms.A.release,saved.a.id);assert.equal(record.data.arms.B.release,saved.b.id);
  assert(!record.data.pageCounting);
  const download=await call(f,BASE+'/'+id+'/download',{cookie:f.cookie});assert.equal(download.response.status,200);
  const bytes=new Uint8Array(await download.response.arrayBuffer());
  assert.equal(await sha256(bytes),record.data.bundle.zipSha256);assert.equal(download.response.headers.get('x-content-sha256'),record.data.bundle.zipSha256);
  const files=unzipSync(bytes),a=await readDraftRelease(sourceStore(f),{siteId:SITE,releaseId:saved.a.id}),b=await readDraftRelease(sourceStore(f),{siteId:SITE,releaseId:saved.b.id});
  assert.deepEqual(files['r/'+saved.a.id+'/ads.js'],a.files['ads.min.js']);assert.deepEqual(files['r/'+saved.b.id+'/ads.js'],b.files['ads.min.js']);
  for(const[key,value]of original)assert.deepEqual(f.objects.get(key),value,key);
  assert.equal(databaseState(f),state);
  assert(f.log.puts.filter(key=>!original.has(key)).every(key=>key.startsWith('site-experiments/v1/test-site/')));
});

test('counted TEST ZIP composes original arms with unregistered synthetic origins and no collector activation',async()=>{
  const f=await fixture(),saved=await savedSources(f),state=databaseState(f);
  const result=await call(f,BASE,{method:'POST',cookie:f.cookie,body:input(saved,{testId:'test_counted_3401',pageCounting:true})});
  assert.equal(result.response.status,201,JSON.stringify(result.data));assert.equal(result.data.test.loaderVersion,'1.6.3');assert.equal(result.data.test.pageCounting,true);
  const id=result.data.test.id,record=await call(f,BASE+'/'+id+'/record',{cookie:f.cookie});
  assert.equal(record.response.status,200);const counting=record.data.pageCounting;
  assert.equal(counting.endpoint,'https://collector.example.invalid/api/ab-page-counts/collect');
  assert.deepEqual(counting.origins,['https://publisher.example.invalid']);assert.equal(counting.population,'all-assigned-v1');
  assert.equal(Date.parse(counting.endsAt)-Date.parse(counting.startsAt),30*86400000);
  const countRoute=await call(f,'/api/ab-page-counts/collect',{method:'POST',cookie:f.cookie,body:{}});assert.equal(countRoute.response.status,404);
  assert.equal(databaseState(f),state);assert((await inspectTestSchema(f.env.DB)).ready);
  const retry=await call(f,BASE,{method:'POST',cookie:f.cookie,body:input(saved,{testId:'test_counted_3401',pageCounting:true})});
  assert.equal(retry.response.status,200,JSON.stringify(retry.data));assert.equal(retry.data.test.id,id);
});

test('foreign fields, source IDs and CSRF are rejected without creating any A/B object',async()=>{
  const f=await fixture(),saved=await savedSources(f),state=databaseState(f),puts=f.log.puts.length;
  for(const extra of [{site:'politika'},{siteId:'foreign-site'},{files:{'ads.js':'untrusted'}},{loaderVersion:'1.6.0'},{collector:'https://other.invalid'}]){
    const result=await call(f,BASE,{method:'POST',cookie:f.cookie,body:input(saved,extra)});assert.equal(result.response.status,422,JSON.stringify(result.data));
  }
  const missing=await call(f,BASE,{method:'POST',cookie:f.cookie,body:input(saved,{releaseB:'builtin-draft-'+'0'.repeat(64)})});assert.equal(missing.response.status,404);
  for(const origin of ['', 'https://foreign.invalid']){
    const result=await call(f,BASE,{method:'POST',cookie:f.cookie,origin,body:input(saved)});assert.equal(result.response.status,403);
  }
  assert.equal((await call(f,BASE+'?site=foreign',{cookie:f.cookie})).response.status,400);
  assert.equal(databaseState(f),state);assert.equal(f.log.puts.length,puts);
});

test('a foreign-owned draft row is refused before source reads after a local ownership fault',async()=>{
  const f=await fixture(),saved=await savedSources(f),foreignId=saved.a.id;
  f.sqlite.prepare("INSERT INTO publishers(id,name,domain,gam_path) VALUES('foreign-site','Other isolated fixture','foreign.example.invalid','/999/foreign/')").run();
  // The normal insert trigger forbids foreign drafts. Inject an ownership fault
  // locally without changing that trigger or any source bytes.
  f.sqlite.prepare("UPDATE builtin_draft_uploads SET publisher_id='foreign-site' WHERE release_id=?").run(foreignId);
  const state=databaseState(f),puts=f.log.puts.length,gets=f.log.gets.length;
  const result=await call(f,BASE,{method:'POST',cookie:f.cookie,body:input(saved,{releaseA:foreignId})});
  assert.equal(result.response.status,404,JSON.stringify(result.data));
  assert.equal(f.log.gets.length,gets);assert.equal(f.log.puts.length,puts);assert.equal(databaseState(f),state);
  const list=await call(f,BASE,{cookie:f.cookie});assert.equal(list.response.status,200,JSON.stringify(list.data));
  assert(!list.data.arms.some(row=>row.id===foreignId));
});

test('old-runtime or corrupt saved sources refuse before an A/B claim or upload',async()=>{
  const f=await fixture(),old=await savedSources(f,'3.40.0'),puts=f.log.puts.length;
  const unsupported=await call(f,BASE,{method:'POST',cookie:f.cookie,body:input(old)});
  assert.equal(unsupported.response.status,422,JSON.stringify(unsupported.data));assert.match(unsupported.data.error,/3\.40\.1/);assert.equal(f.log.puts.length,puts);
  const saved=await savedSources(f),before=f.log.puts.length,key=[...f.objects.keys()].find(key=>key.includes(saved.a.id)&&key.endsWith('/ads.min.js'));
  assert(key);f.objects.get(key)[0]^=1;
  const corrupt=await call(f,BASE,{method:'POST',cookie:f.cookie,body:input(saved)});assert.equal(corrupt.response.status,503);assert.equal(f.log.puts.length,before);
});

test('no publish, mark-live, deletion, arbitrary-file or public execution route is exposed',async()=>{
  const f=await fixture(),saved=await savedSources(f),created=await call(f,BASE,{method:'POST',cookie:f.cookie,body:input(saved)});
  assert.equal(created.response.status,201,JSON.stringify(created.data));const id=created.data.test.id,puts=f.log.puts.length,state=databaseState(f);
  for(const path of [BASE+'/'+id+'/mark-live',BASE+'/'+id+'/events',BASE+'/'+id+'/publish',BASE+'/'+id+'/files/ads.js','/cdn/test-site/'+id+'/ads.js']){
    assert.equal((await call(f,path,{method:'POST',cookie:f.cookie,body:{}})).response.status,404,path);
  }
  assert.equal((await call(f,BASE+'/'+id+'/download',{cookie:undefined})).response.status,401);
  assert.equal((await call(f,BASE+'/'+id+'/download',{method:'POST',cookie:f.cookie,body:{}})).response.status,405);
  assert.equal((await worker.fetch(jsonRequest(BASE+'/'+id,{method:'DELETE',cookie:f.cookie}),f.env)).status,405);
  assert.equal(f.log.puts.length,puts);assert.equal(databaseState(f),state);
});
