import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import {memoryR2} from '../support/memory-r2.mjs';
import {syntheticDraft,versionReader} from '../support/ab-synthetic-drafts.mjs';
import {pageCountingConfig} from '../support/ab-page-count-page.mjs';
import {describeCandidate} from '../../worker/runtime/draft-release-store.mjs';
import {abGamIdentity,abTestIdentity,composeAbBundle,checkAbCompatibility} from '../../worker/experiments/ab-bundle.mjs';
import {createAbTest,readAbTest,readAbZip} from '../../worker/experiments/ab-store.mjs';
import {abTestsResponse} from '../../worker/experiments/ab-tests-api.mjs';
import {createMeasurementPlan,listMeasurementPlans,readMeasurementPlan} from '../../worker/experiments/ab-report-plan.mjs';
import {abGamReportTemplate,previewAbGamReport} from '../../worker/experiments/ab-gam-report.mjs';
import {normalizePageCountingOptions} from '../../worker/experiments/ab-page-count-contracts.mjs';
import {saveOriginalSources,readOriginalSource} from '../../worker/site-runtime/original-sources.mjs';
import {ORIGINAL_SOURCES,originalId} from '../../worker/experiments/original-source-catalog.mjs';
const site='count-site',actor={email:'qa@example.invalid'},base='/api/publishers/count-site/ab-tests',stamp=new Date('2026-11-29T10:00:00.000Z');
const hash=b=>createHash('sha256').update(b).digest('hex'),enc=new TextEncoder(),text=b=>new TextDecoder().decode(b);
let A,B;
async function source(side){
  const pkg=await syntheticDraft({siteId:site,prebid:false,runtimeVersion:'3.25.1',script:`window.execution='${side}';`});
  const config=JSON.parse(text(pkg.files['config.json']));config.core={gamPath:'/999/count-site/'};pkg.files['config.json']=enc.encode(JSON.stringify(config));
  const manifest=JSON.parse(text(pkg.files['manifest.json']));manifest.configHash=hash(pkg.files['config.json']);manifest.files['config.json']={byteSize:pkg.files['config.json'].length,sha256:hash(pkg.files['config.json'])};
  pkg.files['manifest.json']=enc.encode(JSON.stringify(manifest));pkg.release.id=(await describeCandidate(site,{files:pkg.files})).descriptor.releaseId;return pkg;
}
test.before(async()=>{A=await source('A');B=await source('B');});
const input=(over={})=>({site,actor,a:A,b:B,name:'Counted package',testId:'count_1',trafficBPercent:50,now:stamp,...over});
const options=()=>({population:'all-assigned-v1',timeZone:'Europe/Belgrade',allowedOrigins:['https://publisher.example'],startsAt:'2026-11-29T00:00:00.000Z',endsAt:'2026-11-30T00:00:00.000Z'});
const snapshot=r2=>[...r2.objects].map(([key,row])=>[key,hash(row.bytes),row.etag]);

test('explicit counting creates one new immutable VersionId ZIP with exact saved arm bytes',async()=>{
  const legacy=await composeAbBundle(input()),counted=await composeAbBundle(input({pageCounting:pageCountingConfig()}));
  assert.equal(legacy.record.loader.version,'1.1.1');assert.equal('pageCounting' in legacy.record,false);assert.equal(counted.record.loader.version,'1.4.1');
  assert.deepEqual(counted.record.pageCounting,pageCountingConfig());assert.notEqual(counted.id,legacy.id);assert.equal(abGamIdentity(counted.record).key,'VersionId');
  for(const side of ['A','B'])assert.deepEqual(counted.files[counted.record.arms[side].path],legacy.files[legacy.record.arms[side].path]);
  const zip=unzipSync(counted.zip);for(const file of counted.record.bundle.files)assert.equal(hash(zip[file.path]),file.sha256);
  assert.match(text(zip['README.txt']),/not guaranteed complete site pageviews/);assert.match(text(zip['ads.js']),/tessera-ab-loader 1\.4\.1/);
});

test('counting options are hashed independently of loader identity and render deterministically',async()=>{
  const c=pageCountingConfig(),reordered=Object.fromEntries(Object.entries(c).reverse());reordered.retention={dailyDays:90,pageHours:24};
  const a=await composeAbBundle(input({pageCounting:c})),b=await composeAbBundle(input({pageCounting:reordered}));
  assert.equal(a.id,b.id);assert.deepEqual(a.zip,b.zip);
  const identity=JSON.parse(abTestIdentity(a.record));assert.deepEqual(identity.pageCounting,c);
  const changed=await composeAbBundle(input({pageCounting:pageCountingConfig({endsAt:'2026-12-01T00:00:00.000Z'})}));assert.notEqual(a.id,changed.id);
});

test('old unmeasured save and checksum are not upgraded or returned as a counted test',async()=>{
  const r=memoryR2(),old=await createAbTest(r.bucket,input({reportingKey:'VersionId'})),before=snapshot(r),puts=r.log.puts.length;
  await assert.rejects(createAbTest(r.bucket,input({pageCounting:pageCountingConfig()})),e=>e.status===409&&e.code==='testid-taken');
  assert.equal(r.log.puts.length,puts);assert.deepEqual(snapshot(r),before);assert.equal((await readAbTest(r.bucket,site,old.record.id)).record.loader.version,'1.2.0');
  const zip=await readAbZip(r.bucket,site,old.record.id);assert.equal(hash(zip.bytes),old.record.bundle.zipSha256);
});

test('counted retry returns original bytes and cannot silently alter origins, period or capability',async()=>{
  const r=memoryR2(),first=await createAbTest(r.bucket,input({pageCounting:pageCountingConfig()})),puts=r.log.puts.length;
  const retry=await createAbTest(r.bucket,input({pageCounting:pageCountingConfig(),now:new Date('2026-11-29T12:00:00.000Z')}));assert.equal(retry.created,false);assert.deepEqual(retry.record,first.record);assert.equal(r.log.puts.length,puts);
  for(const change of [{capability:'f'.repeat(64)},{origins:['https://other.example']},{endsAt:'2026-12-01T00:00:00.000Z'}])await assert.rejects(createAbTest(r.bucket,input({pageCounting:pageCountingConfig(change)})),e=>e.code==='testid-taken');
  assert.equal(r.log.puts.length,puts);
});

test('counted saved test still creates, lists and reopens an offline GAM plan without enabling page RPM',async()=>{
  const r=memoryR2({prefix:'site-experiments/'}),saved=await createAbTest(r.bucket,input({pageCounting:pageCountingConfig()})),reader=versionReader([A,B]);
  const report={networkCode:'999',inventoryPath:'/999/count-site/',startDate:'2026-11-29',endDate:'2026-11-29',currency:'EUR',timeZone:'Europe/Belgrade',revenueBasis:'net',revenueMetric:'total'};
  const created=await createMeasurementPlan(r.bucket,{site,id:saved.record.id,actor,report,readVersion:reader.readVersion,now:stamp});
  assert.equal(created.created,true);assert.deepEqual(created.plan.measurement,{collection:'disabled',coverage:'unknown',revenueReady:false});
  assert.equal(created.plan.loader.version,'1.4.1');assert.equal((await listMeasurementPlans(r.bucket,{site,id:saved.record.id,readVersion:reader.readVersion})).plans.length,1);
  assert.deepEqual((await readMeasurementPlan(r.bucket,{site,id:saved.record.id,planId:created.plan.id})).plan,created.plan);
  const template=abGamReportTemplate(created.plan);assert.match(template,/date,TestId,Variant/);
  assert.equal(abGamIdentity(saved.record).key,'VersionId');
  const csv='date,TestId,Variant,impressions,revenue,adRequests,responsesServed,measurableImpressions,viewableImpressions\n2026-11-29,count_1,A,10,1,20,10,8,6\n2026-11-29,count_1,B,10,1,20,10,8,6\n';const preview=await previewAbGamReport(created.plan,{csv});assert.equal(preview.revenueReady,false);assert.equal(preview.winner,null);assert.equal(preview.totals.A.pageRpm,null);
});

test('original sources remain unmodified and refuse counting before any counted bundle save',async()=>{
  const r=memoryR2({prefix:'original-script-sources/'});await saveOriginalSources(r.bucket,'politika',actor.email);const [a,b]=await Promise.all(ORIGINAL_SOURCES.map(s=>readOriginalSource(r.bucket,'politika',originalId(s))));
  const opts={site:'politika',a,b,name:'Originals',testId:'originals',trafficBPercent:50,pageCounting:pageCountingConfig()};
  const result=await checkAbCompatibility(opts);assert.equal(result.compatible,false);assert.equal(result.refusal.code,'page-counting-unavailable');
  await assert.rejects(composeAbBundle(opts),e=>e.code==='page-counting-unavailable');
});

function api({testOnly=false,provider=true,failRegistration=false,invalidPrepared=false}={}){
  const r=memoryR2(),reader=versionReader([A,B]),calls={prepared:[],registered:[]};let failed=false;
  const count={capabilities:{supported:true,population:'all-assigned-v1'},async prepare(value){normalizePageCountingOptions(value.options);assert(value.testId);assert.deepEqual(value.a.files,A.files);assert.deepEqual(value.b.files,B.files);calls.prepared.push(value);return invalidPrepared?null:pageCountingConfig();},async register(value){calls.registered.push(value);if(failRegistration&&!failed){failed=true;throw Error('lost durable registration acknowledgement');}}};
  const config={bucket:r.bucket,site,actor,base,headers:{},testOnly,readVersion:reader.readVersion,listVersions:async()=>[],...(provider?{pageCounting:count}:{})};
  return {r,calls,async call(method,path='',body){const response=await abTestsResponse(new Request('https://tessera.example'+base+path,{method,headers:body?{'content-type':'application/json'}:{},...(body?{body:JSON.stringify(body)}:{})}),config);return {status:response.status,value:await response.json()};}};
}
const body=over=>({a:A.release.id,b:B.release.id,name:'Counted package',testId:'api_count',trafficBPercent:50,reportingKey:'VersionId',pageCounting:options(),...over});

test('counted API check is read-only, exposes capability support and passes exact saved packages',async()=>{
  const a=api(),listing=await a.call('GET');assert.equal(listing.value.pageCounting.supported,true);
  const checked=await a.call('POST','/check',body());assert.equal(checked.status,200);assert.equal(checked.value.compatible,true);assert.equal(a.calls.prepared.length,1);assert.equal(a.calls.registered.length,0);assert.equal(a.r.log.puts.length,0);
});

test('registration failure after saved ZIP can be repaired by same-value retry without new R2 writes',async()=>{
  const a=api({failRegistration:true}),first=await a.call('POST','',body());assert.equal(first.status,503);assert.match(first.value.error,/ZIP was saved/);assert.equal(first.value.code,'page-count-registration-unconfirmed');
  const puts=a.r.log.puts.length,retry=await a.call('POST','',body());assert.equal(retry.status,200);assert.equal(retry.value.created,false);assert.equal(retry.value.record.loader.version,'1.4.1');assert.equal(a.r.log.puts.length,puts);assert.equal(a.calls.registered.length,2);
  assert.deepEqual(a.calls.registered[0],a.calls.registered[1]);assert.equal(a.calls.registered[0].recordSha256,retry.value.recordSha256);
  const detail=await a.call('GET','/'+retry.value.record.id);assert.deepEqual(detail.value.record.pageCounting,pageCountingConfig());
});

test('old API request remains uncounted and missing provider or TEST request fails closed',async()=>{
  const a=api(),old=body();delete old.pageCounting;const saved=await a.call('POST','',old);assert.equal(saved.status,201);assert.equal(saved.value.record.loader.version,'1.2.0');assert.equal(a.calls.prepared.length,0);assert.equal(a.calls.registered.length,0);
  for(const limits of [{provider:false},{testOnly:true}]){const limited=api(limits),rejected=await limited.call('POST','',body());assert.equal(rejected.status,422);assert.equal(limited.calls.prepared.length,0);assert.equal(limited.r.log.puts.length,0);}
  const bad=api();assert.equal((await bad.call('POST','',body({reportingKey:'TestId'}))).status,422);assert.equal(bad.r.log.puts.length,0);
});

test('a malformed provider reply cannot silently save an uncounted ZIP after explicit opt-in',async()=>{
  const a=api({invalidPrepared:true}),refused=await a.call('POST','',body());assert.equal(refused.status,422);assert.equal(a.r.log.puts.length,0);assert.equal(a.calls.registered.length,0);
  const b=api(),missing=body();delete missing.testId;assert.equal((await b.call('POST','/check',missing)).status,400);assert.equal(b.calls.prepared.length,0);assert.equal(b.r.log.puts.length,0);
});
