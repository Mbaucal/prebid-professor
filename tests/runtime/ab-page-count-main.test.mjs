import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mainAbFixture} from '../support/ab-tests-main-fixture.mjs';
import {PAGE_COUNT_ENDPOINT} from '../../worker/experiments/ab-page-count-contracts.mjs';
const hash=value=>createHash('sha256').update(value).digest('hex');
const path='/api/publishers/alpha-site/ab-tests',pageOrigin='https://alpha-site.example.invalid';
let h,saved,input,originalFetch;
test.before(async()=>{
 originalFetch=globalThis.fetch;globalThis.fetch=()=>assert.fail('No external publisher, GAM or collector traffic');
 h=await mainAbFixture();const now=Date.now();
 input={a:h.versions['alpha-site'][0],b:h.versions['alpha-site'][1],name:'Received page diagnostics',testId:'pagecount_ci',trafficBPercent:50,reportingKey:'VersionId',pageCounting:{population:'all-assigned-v1',timeZone:'Europe/Belgrade',allowedOrigins:[pageOrigin],startsAt:new Date(now-60000).toISOString(),endsAt:new Date(now+3600000).toISOString()}};
});
test.after(()=>{h?.close();globalThis.fetch=originalFetch;});
async function call(endpoint,options){const response=await h.request(endpoint,options);return {response,value:await response.json()};}

test('Configured MAIN Check is authenticated and never initializes counting tables',async()=>{
 assert.equal((await call(path+'/check',{method:'POST',auth:false,body:input})).response.status,401);
 const before=h.persistent(),puts=h.r2.log.puts.length;
 const checked=await call(path+'/check',{method:'POST',body:input});assert.equal(checked.response.status,200);assert.equal(checked.value.compatible,true);
 assert.equal(h.f.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name GLOB 'abpc_*'").get().n,0);
 assert.equal(h.persistent(),before);assert.equal(h.r2.log.puts.length,puts);
 const index=await call(path+'/page-counts');assert.equal(index.response.status,200);assert.deepEqual(index.value.collections,[]);
 assert.equal(h.f.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name GLOB 'abpc_*'").get().n,0,'Overview GET must not initialize counting tables');
});
test('Actual MAIN Save registers the exact pretty R2 record and retry keeps its ZIP and capability',async()=>{
 const first=await call(path,{method:'POST',body:input});assert.equal(first.response.status,201,JSON.stringify(first.value));saved=first.value;
 assert.equal(saved.record.loader.version,'1.4.0');assert.equal(hash(JSON.stringify(saved.record,null,2)+'\n'),saved.recordSha256);
 const registered=h.f.sqlite.prepare('SELECT record_id,record_sha256,zip_sha256 FROM abpc_collections WHERE id=?').get(saved.record.pageCounting.id);
 assert.equal(registered.record_id,saved.record.id);assert.equal(registered.record_sha256,saved.recordSha256);assert.equal(registered.zip_sha256,saved.record.bundle.zipSha256);
 const retry=await call(path,{method:'POST',body:input});assert.equal(retry.response.status,200);assert.deepEqual(retry.value.record,saved.record);assert.equal(retry.value.recordSha256,saved.recordSha256);
});
test('Private read/export contains auditable cross-site source pins without individual page IDs',async()=>{
 const endpoint=path+'/'+saved.record.id+'/measurement/page-counts';
 assert.equal((await call(endpoint,{auth:false})).response.status,401);
 const read=await call(endpoint);assert.equal(read.response.status,200);assert.equal(read.value.supported,true);assert.equal(read.value.status,'active');
 assert.deepEqual(read.value.source,{site:'alpha-site',experimentId:saved.record.id,versionId:input.testId,reportingKey:'VersionId',recordSha256:saved.recordSha256,zipSha256:saved.record.bundle.zipSha256,loader:saved.record.loader,trafficBPercent:50,arms:{A:{release:input.a,scriptSha256:saved.record.arms.A.sha256},B:{release:input.b,scriptSha256:saved.record.arms.B.sha256}}});
 assert.equal(read.value.coverage,'unknown');assert.equal(read.value.revenueReady,false);assert(!JSON.stringify(read.value).includes('pageId'));
 const exported=await call(endpoint+'/export.json');assert.equal(exported.response.status,200);
 const {asOf:readAt,...readPayload}=read.value,{asOf:exportAt,...exportPayload}=exported.value;assert(Number.isFinite(Date.parse(readAt)));assert(Number.isFinite(Date.parse(exportAt)));assert.deepEqual(exportPayload,readPayload);assert.match(exported.response.headers.get('content-disposition'),/attachment/);
 assert.equal((await call('/api/publishers/beta-site/ab-tests/'+saved.record.id+'/measurement/page-counts')).response.status,404);
});
test('Overview collections index is private, site-scoped, capability-free and has no source-manifest fanout',async()=>{
 const endpoint=path+'/page-counts';assert.equal((await call(endpoint,{auth:false})).response.status,401);
 const before=h.persistent(),puts=h.r2.log.puts.length,gets=h.r2.log.gets.length;
 const read=await call(endpoint);assert.equal(read.response.status,200);assert.equal(read.value.site,'alpha-site');assert(Number.isFinite(Date.parse(read.value.asOf)));
 assert.equal(read.value.collections.length,1);assert.equal(read.value.collections[0].id,saved.record.pageCounting.id);assert.equal(read.value.collections[0].experimentId,saved.record.id);assert.equal(read.value.collections[0].versionId,input.testId);
 assert(!JSON.stringify(read.value).includes('capability'));assert(!JSON.stringify(read.value).includes(saved.record.pageCounting.capability));assert(h.r2.log.gets.slice(gets).every(key=>!key.endsWith('manifest.json')&&!key.includes('/records/')));
 assert.equal(h.persistent(),before);assert.equal(h.r2.log.puts.length,puts);
 assert.deepEqual((await call('/api/publishers/beta-site/ab-tests/page-counts')).value.collections,[]);
 assert.equal((await call('/api/publishers/missing-site/ab-tests/page-counts')).response.status,404);
 assert.equal((await call(endpoint+'?period=7')).response.status,400);assert.equal((await call(endpoint,{method:'POST',body:{}})).response.status,405);
 const confirm={confirmId:saved.record.id,sha256:saved.record.bundle.zipSha256};
 assert.equal((await call(path+'/'+saved.record.id,{method:'DELETE',body:confirm})).response.status,200);assert.deepEqual((await call(endpoint)).value.collections,[]);
 assert.equal((await call(path+'/'+saved.record.id,{method:'PUT',body:confirm})).response.status,200);assert.equal((await call(endpoint)).value.collections[0].experimentId,saved.record.id);assert.equal((await call(path+'/'+saved.record.id)).value.recordSha256,saved.recordSha256);
});
test('Public intake precedes login while private and sibling routes keep their auth boundary',async()=>{
 const payload={schemaVersion:1,collectionId:saved.record.pageCounting.id,capability:saved.record.pageCounting.capability,pageId:'a'.repeat(32),assigned:'A',assignedAt:Date.now(),sequence:0,observations:{requestedA:false,requestedB:false,executed:null,fallback:false,loadError:false,excluded:false,terminalFailure:false}};
 const received=await call(PAGE_COUNT_ENDPOINT,{method:'POST',auth:false,origin:pageOrigin,body:payload});assert.equal(received.response.status,200);assert.deepEqual(received.value,{accepted:true,collectionId:payload.collectionId,pageId:payload.pageId,sequence:0});
 assert.equal(received.response.headers.get('access-control-allow-origin'),pageOrigin);assert.equal(received.response.headers.get('access-control-allow-credentials'),null);
 assert.equal((await call(path+'/'+saved.record.id+'/measurement/page-counts')).value.totals.A.received,1);
 assert.equal((await call(PAGE_COUNT_ENDPOINT+'/extra',{auth:false})).response.status,401);
});
test('Reloaded pending setup is completed explicitly without rebuilding or changing immutable R2 bytes',async()=>{
 const endpoint=path+'/'+saved.record.id+'/measurement/page-counts',before=h.r2.log.puts.length;
 h.f.sqlite.prepare('UPDATE abpc_collections SET record_id=NULL,record_sha256=NULL,zip_sha256=NULL WHERE id=?').run(saved.record.pageCounting.id);
 assert.equal((await call(endpoint)).value.status,'unregistered');
 assert.equal((await call(path+'/page-counts')).value.collections.some(row=>row.id===saved.record.pageCounting.id),false,'The Overview index lists registered packages only');
 for(const origin of [null,'https://foreign.example.invalid'])assert.equal((await call(endpoint+'/register',{method:'POST',origin,body:{confirmId:saved.record.pageCounting.id}})).response.status,403);
 const repaired=await call(endpoint+'/register',{method:'POST',body:{confirmId:saved.record.pageCounting.id}});assert.equal(repaired.response.status,200);assert.equal(repaired.value.status,'active');assert.equal(repaired.value.totals.A.received,1);assert.equal(h.r2.log.puts.length,before);
 assert.equal((await call(path+'/'+saved.record.id)).value.recordSha256,saved.recordSha256);
});
test('MAIN Stop persists an immutable scope-bound marker and registration repair never resurrects it',async()=>{
 const endpoint=path+'/'+saved.record.id+'/measurement/page-counts';
 const stopped=await call(endpoint+'/stop',{method:'POST',body:{confirmId:saved.record.pageCounting.id}});assert.equal(stopped.response.status,200);assert.equal(stopped.value.status,'stopped');
 assert(h.r2.log.puts.some(key=>key.startsWith('site-experiments/page-count-v1/')));
 h.f.sqlite.prepare('DELETE FROM abpc_pages WHERE collection_id=?').run(saved.record.pageCounting.id);h.f.sqlite.prepare('DELETE FROM abpc_daily WHERE collection_id=?').run(saved.record.pageCounting.id);h.f.sqlite.prepare('DELETE FROM abpc_collections WHERE id=?').run(saved.record.pageCounting.id);
 const lost=await call(endpoint);assert.equal(lost.value.status,'unregistered');assert.equal(lost.value.stopPending,true);
 const repaired=await call(endpoint+'/register',{method:'POST',body:{confirmId:saved.record.pageCounting.id}});assert.equal(repaired.response.status,200,JSON.stringify(repaired.value));assert.equal(repaired.value.status,'stopped');assert.deepEqual(repaired.value.collection,saved.record.pageCounting);
 const publicRetry={schemaVersion:1,collectionId:saved.record.pageCounting.id,capability:saved.record.pageCounting.capability,pageId:'b'.repeat(32),assigned:'B',assignedAt:Date.now(),sequence:0,observations:{requestedA:false,requestedB:false,executed:null,fallback:false,loadError:false,excluded:false,terminalFailure:false}};
 assert.equal((await call(PAGE_COUNT_ENDPOINT,{method:'POST',auth:false,origin:pageOrigin,body:publicRetry})).response.status,403);
});
test('Old uncounted ZIPs stay uncounted and their received-page view never enables collection',async()=>{
 const {pageCounting,...old}=input,create=await call(path,{method:'POST',body:{...old,testId:'uncounted_ci',name:'Existing mode'}});assert.equal(create.response.status,201);assert.equal(Object.hasOwn(create.value.record,'pageCounting'),false);
 const before=h.f.sqlite.prepare('SELECT COUNT(*) n FROM abpc_collections').get().n;
 const read=await call(path+'/'+create.value.record.id+'/measurement/page-counts');assert.equal(read.response.status,200);assert.equal(read.value.supported,false);assert.equal(read.value.source.versionId,'uncounted_ci');
 assert.equal(h.f.sqlite.prepare('SELECT COUNT(*) n FROM abpc_collections').get().n,before);
});
