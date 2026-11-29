import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {setup,fixtures,store,stopBucket,S,C} from '../support/ab-page-count-fixture.mjs';
import {readPageCountStop,savePageCountStop} from '../../worker/experiments/ab-page-count-stop.mjs';
import {runPageCountCleanup,pageCountScheduled,PAGE_COUNT_CLEANUP_CRON} from '../../worker/experiments/ab-page-count-cleanup.mjs';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const actor='qa@example.invalid',recordBytes=record=>JSON.stringify(record,null,2)+'\n';
const reject=(promise,status)=>assert.rejects(promise,error=>error.status===status);
const context=f=>({site:f.site,record:f.record,recordSha256:f.digest,confirmId:f.config.id,actor,readVersion:f.readVersion,now:f.now});
test.after(()=>{for(const f of fixtures)f.close();});

test('Private Check validates counting without initializing D1 or issuing a stored capability',async()=>{
 const f=await setup('checksource'),empty=store();fixtures.push(empty);
 const provider=S.createPageCountingProvider({env:empty.env,site:f.site,endpoint:f.config.endpoint,actor,dryRun:true,now:()=>f.now});
 const config=await provider.prepare({site:f.site,testId:f.record.testId,a:f.a,b:f.b,options:f.options});
 assert.equal(config.id,f.config.id);assert.equal(config.capability,'0'.repeat(64));
 assert.equal(empty.sqlite.prepare("SELECT COUNT(*) n FROM sqlite_master WHERE name GLOB 'abpc_*'").get().n,0);
});
test('Concurrent private preparation keeps one exact source identity and stable capability',async()=>{
 const f=await setup('stable');
 const results=await Promise.all(Array.from({length:12},()=>f.provider.prepare({site:f.site,testId:f.record.testId,a:f.a,b:f.b,options:f.options})));
 for(const result of results)assert.deepEqual(result,f.config);
 assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM abpc_collections').get().n,1);
});
test('Registration accepts only the exact pretty archive serialization, never compact or a forged hash',async()=>{
 const f=await setup('pretty');
 assert.equal(f.digest,hash(recordBytes(f.record)));
 await reject(f.provider.register({record:f.record,recordSha256:hash(JSON.stringify(f.record))}),409);
 await reject(S.registerSavedPageCounts(f.env,{...context(f),recordSha256:hash(JSON.stringify(f.record))}),409);
 await f.provider.register({record:f.record,recordSha256:f.digest});
});
test('Pending registration is visible and explicit repair reuses capability without reading removed sources',async()=>{
 const f=await setup('pending');
 f.sqlite.prepare('UPDATE abpc_collections SET record_id=NULL,record_sha256=NULL,zip_sha256=NULL').run();
 assert.equal((await f.detail()).status,'unregistered');
 const repaired=await S.registerSavedPageCounts(f.env,{...context(f),readVersion:()=>assert.fail('Pending registration retains verified source metadata')});
 assert.equal(repaired.status,'active');assert.deepEqual(repaired.collection,f.config);assert.equal(repaired.totals.A.received,0);
});
test('Missing D1 config is recovered from exact saved sources with the original token and no changed record',async()=>{
 const f=await setup('missingcfg'),before=recordBytes(f.record);
 f.sqlite.prepare('DELETE FROM abpc_collections').run();
 const repaired=await S.registerSavedPageCounts(f.env,context(f));
 assert.deepEqual(repaired.collection,f.config);assert.equal(recordBytes(f.record),before);assert.equal(repaired.status,'active');
 assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM abpc_collections').get().n,1);
});
test('Missing or modified recovery sources fail closed before restoring D1 config',async()=>{
 const f=await setup('missingsources');f.sqlite.prepare('DELETE FROM abpc_collections').run();
 await reject(S.registerSavedPageCounts(f.env,{...context(f),readVersion:async()=>null}),422);
 const changed={...f.a,files:{...f.a.files,'manifest.json':new TextEncoder().encode(JSON.stringify({siteId:f.site,unreviewed:true}))}};
 await reject(S.registerSavedPageCounts(f.env,{...context(f),readVersion:async id=>id===f.a.release.id?changed:f.b}),409);
 assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM abpc_collections').get().n,0);
});
test('Corrupt collection scope cannot change receipt timezone or be overwritten by repair',async()=>{
 const f=await setup('corrupt');const config={...f.config,timeZone:'America/New_York'};
 f.sqlite.prepare('UPDATE abpc_collections SET config_json=?').run(JSON.stringify(config));
 await reject(f.receive(f.payload()),409);await reject(S.registerSavedPageCounts(f.env,context(f)),409);
 assert.equal(f.sqlite.prepare('SELECT config_json FROM abpc_collections').get().config_json,JSON.stringify(config));
});
test('Original assignment must lie inside the explicit window even during reception grace',async()=>{
 const f=await setup('window',{options:{startsAt:'2026-11-29T09:59:59.000Z',endsAt:'2026-11-29T10:00:01.000Z'}});
 await reject(f.receive(f.payload(undefined,{assignedAt:f.now-2000})),410);
 await reject(f.receive(f.payload(undefined,{assignedAt:f.now+2000})),410);
 await reject(f.receive(f.payload(undefined,{assignedAt:Date.parse(f.config.endsAt)})),410);
 await f.receive(f.payload(undefined,{assignedAt:f.now}));
 f.now+=2000;await f.receive(f.payload(undefined,{assignedAt:f.now-2000,sequence:1}));
 assert.equal((await f.detail()).totals.A.received,1);
});
test('A durable Stop marker survives lost R2 acknowledgement and idempotent retries',async()=>{
 const f=await setup('marker'),r2=stopBucket(),scope={site:f.site,record:f.record,recordSha256:f.digest};
 r2.faults.afterPut=()=>{r2.faults.afterPut=null;throw Error('QA R2 acknowledgement lost after write');};
 await assert.rejects(savePageCountStop(r2.bucket,scope,f.now),/acknowledgement lost/);
 const first=await readPageCountStop(r2.bucket,scope),retry=await savePageCountStop(r2.bucket,scope,f.now+1000);
 assert.deepEqual(first,retry);assert.equal(r2.objects.size,1);assert.equal(retry.requestedAt,new Date(f.now).toISOString());
 assert([...r2.objects.keys()].every(key=>key.startsWith('site-experiments/page-count-v1/')));
});
test('Stop marker read faults, checksum corruption and contradictory scope fail closed',async()=>{
 const f=await setup('badmarker'),r2=stopBucket(),scope={site:f.site,record:f.record,recordSha256:f.digest};
 await savePageCountStop(r2.bucket,scope,f.now);r2.faults.read=true;
 await assert.rejects(readPageCountStop(r2.bucket,scope),/unavailable/);r2.faults.read=false;
 const row=[...r2.objects.values()][0],original=row.bytes.slice();row.bytes=new TextEncoder().encode('{}');
 await reject(readPageCountStop(r2.bucket,scope),409);row.bytes=original;
 const marker=JSON.parse(new TextDecoder().decode(original));marker.recordId='abx-'+'e'.repeat(64);row.bytes=new TextEncoder().encode(JSON.stringify(marker));row.meta.sha256=hash(row.bytes);
 await reject(readPageCountStop(r2.bucket,scope),409);
});
test('Explicit recovery from a saved Stop cannot reactivate a token after D1 metadata loss',async()=>{
 const f=await setup('stoprestore'),r2=stopBucket(),scope={site:f.site,record:f.record,recordSha256:f.digest};
 const marker=await savePageCountStop(r2.bucket,scope,f.now);await f.stop();
 f.sqlite.prepare('DELETE FROM abpc_collections').run();
 const restored=await S.registerSavedPageCounts(f.env,{...context(f),stoppedAt:Date.parse(marker.requestedAt)});
 assert.equal(restored.status,'stopped');assert.equal(restored.stoppedAt,marker.requestedAt);
 await reject(f.receive(f.payload()),403);
});
test('A pending Stop is applied before registration exposes a new counted record',async()=>{
 const f=await setup('stopbeforebind');f.sqlite.prepare('UPDATE abpc_collections SET record_id=NULL,record_sha256=NULL,zip_sha256=NULL').run();
 f.faults.beforeBatch=queries=>{if(queries.some(q=>q.sql.startsWith('UPDATE abpc_collections SET record_id='))){const row=f.sqlite.prepare('SELECT stopped_at FROM abpc_collections').get();assert.equal(row.stopped_at,f.now);}};
 const repaired=await S.registerSavedPageCounts(f.env,{...context(f),stoppedAt:f.now});
 assert.equal(repaired.status,'stopped');await reject(f.receive(f.payload()),403);
});
test('Collector-only cron clears an idle expired backlog larger than request batches without running monitoring',async()=>{
 const f=await setup('backlog');await f.receive(f.payload());
 const original=f.sqlite.prepare('SELECT * FROM abpc_pages').get(),columns=Object.keys(original),insert=f.sqlite.prepare(`INSERT INTO abpc_pages (${columns.join(',')}) VALUES (${columns.map(()=>'?').join(',')})`);
 for(let n=2;n<=1401;n++){const row={...original,page_id:n.toString(16).padStart(32,'0')};insert.run(...columns.map(key=>row[key]));}
 f.now+=24*3600000+1;const partial=await f.detail();assert.equal(partial.limits.cleanupBacklog.pages,true);assert(partial.notes.some(note=>/physical cleanup.*backlog/.test(note)));assert.equal(partial.totals.A.received,1401);
 let monitoring=0;const result=await pageCountScheduled({cron:PAGE_COUNT_CLEANUP_CRON},f.env,async()=>{monitoring++;},{now:f.now});
 assert.equal(monitoring,0);assert.equal(result.pages,901);assert.equal(result.backlog.pages,false);assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM abpc_pages').get().n,0);
 assert.equal((await f.detail()).totals.A.received,1401);
});
test('Cron wall budget is bounded, and daily monitoring still runs if counting cleanup is unavailable',async()=>{
 const f=await setup('cronbudget');let wall=0;
 const result=await runPageCountCleanup(f.env,{now:f.now,wallNow:()=>{wall+=C.PAGE_COUNT_LIMITS.cronBudgetMs+1;return wall;}});
 assert.equal(result.batches,0);
 f.sqlite.exec('DROP INDEX abpc_daily_expiry');let monitored=0;
 await pageCountScheduled({cron:'0 6 * * *'},f.env,async()=>{monitored++;},{now:f.now});assert.equal(monitored,1);
 await assert.rejects(pageCountScheduled({cron:PAGE_COUNT_CLEANUP_CRON},f.env,async()=>{monitored++;},{now:f.now}));assert.equal(monitored,1);
});
test('Deployment preserves the existing daily cron and adds exactly the collector-only schedule',()=>{
 const config=JSON.parse(readFileSync(new URL('../../wrangler.jsonc',import.meta.url),'utf8'));
 assert.deepEqual(config.triggers.crons,['0 6 * * *',PAGE_COUNT_CLEANUP_CRON]);
 assert.equal(C.PAGE_COUNT_LIMITS.cronMaxBatches,60);assert.equal(C.PAGE_COUNT_LIMITS.cronBatchRows,5000);assert.equal(C.PAGE_COUNT_LIMITS.cronBudgetMs,20000);
});
