// Isolated reporting admission: controlled records/loader pins and synthetic
// complete packages, real hash/length/SRI/lineage validators and SQLite store.
import assert from 'node:assert/strict';
import test from 'node:test';
import {memoryR2} from '../support/memory-r2.mjs';
import {store} from '../support/ab-page-count-fixture.mjs';
import {createPageCountingProvider,readPageCounts} from '../../worker/experiments/ab-page-count-store.mjs';
import {hash,reporting,reportingPackages,reportingRecord,reportInput,detailedReportInput} from '../support/html341-reporting-fixture.mjs';

const actor={email:'controlled-reporter@fixture.invalid'},now=new Date('2026-12-20T12:00:00.000Z');
for(const main of [false,true])for(const prebidEnabled of [false,true])test(`${main?'release':'candidate'} ${prebidEnabled?'ON':'OFF'} keeps snapshot and effective config hashes distinct in v1/v2 plans`,async()=>{
 const packages=await reportingPackages({main,prebidEnabled}),record=reportingRecord(packages),r2=memoryR2({prefix:'site-experiments/'});reporting.setFixtureRecord(record);
 const options={site:record.site,id:record.id,actor,now,readVersion:async id=>packages.find(pkg=>pkg.id===id)};
 for(const [create,read,input] of [[reporting.createMeasurementPlan,reporting.readMeasurementPlan,reportInput],[reporting.createGamReportV2Plan,reporting.readGamReportV2Plan,detailedReportInput]]){
  const saved=await create(r2.bucket,{...options,report:input});assert.equal(saved.created,true);assert.equal(saved.plan.prebidSha256,record.prebid?.sha256??null);
  assert.deepEqual((await read(r2.bucket,{...options,planId:saved.plan.id})).plan,saved.plan);
  assert.equal(saved.plan.source.savedPackageScopeVerified,true);assert.equal(saved.plan.measurement.revenueReady,false);
  const retry=await create(r2.bucket,{...options,readVersion:()=>{throw Error('Should recover without rereading removed source');},report:input});assert.equal(retry.created,false);
 }
 assert.notEqual(packages[0].lineage.requestedSnapshotSha256,packages[0].lineage.effectiveConfigSha256);
});

test('341 source mismatches refuse new plans before writing and never substitute the other hash meaning',async()=>{
 for(const mutate of [
  (p,r)=>{r.sources.A.requestedSnapshotSha256=p[0].lineage.effectiveConfigSha256;},
  (_p,r)=>{r.sources.A.sourceKind='release';},
  (p,r)=>{r.sources.B.effectiveConfigSha256=r.sources.A.requestedSnapshotSha256;},
  (_p,r)=>{r.nativeBootstrap={unknown:true};},
  (p)=>{p[0].files['ads.js'][0]^=1;},
  (p)=>{p[0].files['prebid.js'][0]^=1;},
 ]){
  const packages=await reportingPackages({prebidEnabled:true}),record=structuredClone(reportingRecord(packages));mutate(packages,record);
  const r2=memoryR2({prefix:'site-experiments/'});reporting.setFixtureRecord(record);
  const options={site:record.site,id:record.id,actor,now,readVersion:async id=>packages.find(pkg=>pkg.id===id)};
  await assert.rejects(reporting.createMeasurementPlan(r2.bucket,{...options,report:reportInput}),e=>e.status===422);
  await assert.rejects(reporting.createGamReportV2Plan(r2.bucket,{...options,report:detailedReportInput}),e=>e.status===422);
  assert.equal(r2.log.puts.length,0);
 }
});

test('341 OFF requires the explicit null native descriptor instead of treating an absent field as null',async()=>{
 const packages=await reportingPackages(),record=reportingRecord(packages),r2=memoryR2({prefix:'site-experiments/'});
 delete record.nativeBootstrap;reporting.setFixtureRecord(record);
 const options={site:record.site,id:record.id,actor,now,readVersion:async id=>packages.find(pkg=>pkg.id===id)};
 await assert.rejects(reporting.createMeasurementPlan(r2.bucket,{...options,report:reportInput}),e=>e.status===422);
 await assert.rejects(reporting.createGamReportV2Plan(r2.bucket,{...options,report:detailedReportInput}),e=>e.status===422);
 assert.equal(r2.log.puts.length,0);
});

for(const counted of [false,true])test(`loader ${counted?'1.7.1':'1.7.0'} reporting refuses a renamed runtime instead of using legacy hash lineage`,async()=>{
 for(const main of [false,true]){
  const packages=await reportingPackages({main,prebidEnabled:true}),record=reportingRecord(packages,{counted});
  for(const pkg of packages){
   pkg.config.runtime.runtimeId=pkg.manifest.runtime.runtimeId='ad-runtime-3.41-renamed';
   pkg.files['config.json']=new TextEncoder().encode(JSON.stringify(pkg.config));
   pkg.manifest.files['config.json']={...pkg.manifest.files['config.json'],sha256:hash(pkg.files['config.json']),byteSize:pkg.files['config.json'].length};
   pkg.manifest.configHash=hash(pkg.files['config.json']);
   pkg.files['manifest.json']=new TextEncoder().encode(JSON.stringify(pkg.manifest));
  }
  const r2=memoryR2({prefix:'site-experiments/'});reporting.setFixtureRecord(record);
  const options={site:record.site,id:record.id,actor,now,readVersion:async id=>packages.find(pkg=>pkg.id===id)};
  await assert.rejects(reporting.createMeasurementPlan(r2.bucket,{...options,report:reportInput}),e=>e.status===422);
  await assert.rejects(reporting.createGamReportV2Plan(r2.bucket,{...options,report:detailedReportInput}),e=>e.status===422);
  assert.equal(r2.log.puts.length,0);
 }
});

for(const counted of [false,true])test(`controlled ${counted?'1.7.1':'1.7.0'} memory schema keeps coverage and revenue unknown`,async()=>{
 const packages=await reportingPackages(),record=reportingRecord(packages,{counted}),r2=memoryR2({prefix:'site-experiments/'});reporting.setFixtureRecord(record);
 const {plan}=await reporting.createMeasurementPlan(r2.bucket,{site:record.site,id:record.id,actor,now,report:reportInput,readVersion:async id=>packages.find(pkg=>pkg.id===id)});
 const at=now.toISOString(),value={schemaVersion:2,kind:'ad-ab-memory-measurement',site:record.site,experimentId:record.id,testId:record.testId,trafficBPercent:50,
  loader:record.loader,arms:Object.fromEntries(['A','B'].map(side=>[side,{release:plan.arms[side].release,scriptSha256:plan.arms[side].scriptSha256}])),
  collection:'memory-only',coverage:'unknown',consentPolicy:'native-runtime-unchanged',pageId:'1'.repeat(32),createdAt:at,droppedEvents:0,
  assignment:{variant:'B',at},events:[{seq:1,at,type:'assignment',variant:'B'},{seq:2,at,type:'script-requested',arm:'B'},{seq:3,at,type:'runtime-started',arm:'B'}]};
 assert.equal(reporting.validateAbMemoryMeasurement(plan,value),value);
 const preview=reporting.previewAbMemoryMeasurements(plan,[value]);assert.equal(preview.coverage,'unknown');assert.equal(preview.revenueReady,false);assert.equal(preview.winner,null);
 assert.deepEqual(preview.assignments,{A:0,B:1});assert.deepEqual(preview.pageRpm,{A:null,B:null});
 const wrong=structuredClone(value);wrong.schemaVersion=1;assert.throws(()=>reporting.validateAbMemoryMeasurement(plan,wrong),/schema/);
});

for(const prebidEnabled of [false,true])test(`counted 1.7.1 ${prebidEnabled?'ON':'OFF'} binds lineage/native descriptor; plain/newer loaders cannot register`,async()=>{
 const packages=await reportingPackages({prebidEnabled}),f=store();
 try{
  const record=reportingRecord(packages,{counted:true});
  const provider=createPageCountingProvider({env:f.env,site:record.site,endpoint:'https://control.fixture.invalid/api/ab-page-counts/collect',actor,domain:'publisher.fixture.invalid',now:()=>now.valueOf()});
  const config=await provider.prepare({site:record.site,testId:record.testId,a:packages[0],b:packages[1],options:{population:'all-assigned-v1',timeZone:'Europe/Belgrade',allowedOrigins:['https://publisher.fixture.invalid'],startsAt:'2026-12-18T00:00:00.000Z',endsAt:'2026-12-22T00:00:00.000Z'}});
  record.pageCounting=config;
  for(const version of ['1.7.0','1.7.2','1.6.3']){const wrong=structuredClone(record);wrong.loader.version=version;await assert.rejects(provider.register({record:wrong,recordSha256:hash(JSON.stringify(wrong,null,2)+'\n')}),e=>e.status===409);}
  for(const mutate of [r=>{r.sources.A.requestedSnapshotSha256='e'.repeat(64);},r=>{r.nativeBootstrap={...r.nativeBootstrap,byteSize:99};},r=>{delete r.nativeBootstrap;}]){
   const wrong=structuredClone(record);mutate(wrong);await assert.rejects(provider.register({record:wrong,recordSha256:hash(JSON.stringify(wrong,null,2)+'\n')}),e=>e.status===409);
  }
  const recordSha256=hash(JSON.stringify(record,null,2)+'\n');await provider.register({record,recordSha256});
  const detail=await readPageCounts(f.env,{site:record.site,record,recordSha256,now:now.valueOf()});assert.equal(detail.source.reportingKey,'VersionId');assert.equal(detail.source.loader.version,'1.7.1');
  assert.equal(detail.days.length,0);
 }finally{f.close();}
});
