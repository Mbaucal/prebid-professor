import {descriptor as runtime3414Descriptor} from '../../.generated/runtime-3414-preview2-manifest.mjs';
/** Mutable reporting only. HTTP collector envelopes are synthetic; no saved ad program is executed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {mainAbFixture} from '../support/ab-tests-main-fixture.mjs';
import {abGamIdentity} from '../../worker/experiments/ab-bundle.mjs';
import {readPageCounts} from '../../worker/experiments/ab-page-count-store.mjs';
import {PAGE_COUNT_ENDPOINT} from '../../worker/experiments/ab-page-count-contracts.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const registry=JSON.parse(readFileSync('worker/experiments/ab-loader-registry.json','utf8'));
const testIdLoaders=['1.0.0','1.0.1','1.0.2','1.1.0','1.1.1'];
const versionIdLoaders=['1.2.0','1.3.0','1.4.0','1.4.1','1.5.0','1.6.0','1.6.1','1.6.2','1.6.3','1.7.0','1.7.1','1.7.2','1.7.3','1.7.4','1.7.5','1.7.6','1.7.7','1.7.8','1.7.9','1.7.10','1.7.11'];
const record=version=>({id:'abx-'+'a'.repeat(64),site:'identity-site',testId:'identity_case',trafficBPercent:50,
  loader:{version,sha256:registry[version]?.sha256??'f'.repeat(64)},
  arms:{A:{release:'a',sha256:'b'.repeat(64)},B:{release:'b',sha256:'c'.repeat(64)}},bundle:{zipSha256:'d'.repeat(64)}});

test('counting source projections retain the verified identity of every registered immutable loader',async()=>{
  assert.deepEqual(Object.keys(registry),[...testIdLoaders,...versionIdLoaders],'Classify each new saved-loader identity explicitly');
  const env={get DB(){assert.fail('An uninstrumented projection must not open or initialize counting storage');}};
  for(const version of Object.keys(registry)){
    const saved=record(version),before=structuredClone(saved),expected=testIdLoaders.includes(version)?'TestId':'VersionId';
    const detail=await readPageCounts(env,{site:saved.site,record:saved,recordSha256:'e'.repeat(64)});
    assert.equal(detail.status,'unsupported');assert.equal(detail.supported,false);
    assert.equal(detail.source.reportingKey,expected,version);
    assert.deepEqual(abGamIdentity(saved),{key:expected,value:saved.testId,label:'Version ID'},version);
    assert.deepEqual(saved,before);
  }
  const unknown=record('1.7.12');
  assert.throws(()=>abGamIdentity(unknown),/no verified GAM identity/);
  assert.equal((await readPageCounts(env,{site:unknown.site,record:unknown,recordSha256:'e'.repeat(64)})).source.reportingKey,'TestId','Unknown future loaders do not acquire VersionId by a broad version comparison');
});

test('actual counted HTML 3.41.4 keeps one VersionId across original ZIP, GAM plan, collector and private export',async()=>{
  const originalFetch=globalThis.fetch;
  globalThis.fetch=()=>assert.fail('No external publisher, GAM, SSP or collector traffic');
  let h;
  try{
    h=await mainAbFixture({seed:false,runtimeVersion:'3.41.4-preview.2'});
    const site='counted-html-fixture',origin='https://'+site+'.example.invalid',base='/api/publishers/'+site+'/ab-tests';
    await h.addSite(site);const businessBefore=h.persistent(),now=Date.now();
    const saved=await h.json(base,{method:'POST',body:{a:h.versions[site][0],b:h.versions[site][1],name:'Counted HTML identity',
      testId:'html3414_counted',trafficBPercent:50,reportingKey:'VersionId',pageCounting:{population:'all-assigned-v1',timeZone:'UTC',
        allowedOrigins:[origin],startsAt:new Date(now-60000).toISOString(),endsAt:new Date(now+3600000).toISOString()}}},201);
    const {record:immutable}=saved,endpoint=base+'/'+immutable.id;
    assert.equal(immutable.loader.version,'1.7.11');assert.equal(abGamIdentity(immutable).key,'VersionId');
    assert.equal(hash(JSON.stringify(immutable,null,2)+'\n'),saved.recordSha256);
    const originalResponse=await h.request(endpoint+'/download');assert.equal(originalResponse.status,200);
    const zip=new Uint8Array(await originalResponse.arrayBuffer());assert.equal(hash(zip),immutable.bundle.zipSha256);
    const day=new Date(now).toISOString().slice(0,10),plans=endpoint+'/measurement/v2/plans';
    const basic=await h.json(endpoint+'/measurement/plans',{method:'POST',body:{networkCode:'999',inventoryPath:'/999/'+site+'/',startDate:day,endDate:day,currency:'EUR',timeZone:'UTC',revenueBasis:'net',revenueMetric:'total'}},201);
    assert.deepEqual((await h.json(endpoint+'/measurement/plans/'+basic.plan.id)).plan,basic.plan);
    assert.equal(basic.plan.arms.A.runtimeVersion,'3.41.4-preview.2');assert.equal(basic.plan.source.savedPackageScopeVerified,true);assert.equal(basic.plan.measurement.revenueReady,false);
    const created=await h.json(plans,{method:'POST',body:{networkCode:'999',inventoryPath:'/999/'+site+'/',startDate:day,endDate:day,
      currency:'EUR',timeZone:'UTC',purpose:'overall',revenueMetric:'total',revenueBasis:'net',metricFamily:'total',
      scope:{lineItemIds:[],orderIds:[]},compatibilityMode:'off',dimensions:[],metrics:['impressions','revenue'],sourceColumns:{}}},201);
    assert.deepEqual((await h.json(plans+'/'+created.plan.id)).plan,created.plan);
    assert.equal(created.plan.identityKey,'VersionId');assert.equal(created.plan.prebidSha256,null);
    for(const arm of Object.values(created.plan.arms)){
      assert.equal(arm.runtimeVersion,'3.41.4-preview.2');assert.equal(arm.runtimeSha256,runtime3414Descriptor.codeSha256);
    }
    const counts=endpoint+'/measurement/page-counts',before=await h.json(counts);
    for(const [key,value]of Object.entries({reportingKey:created.plan.identityKey,site,experimentId:immutable.id,versionId:immutable.testId,
      recordSha256:saved.recordSha256,zipSha256:immutable.bundle.zipSha256}))assert.equal(before.source[key],value,key);
    assert.equal(before.collection.id,immutable.pageCounting.id);assert.equal(before.totals.A.received,0);
    assert.equal((await h.request(counts,{auth:false})).status,401);
    const puts=h.r2.log.puts.length,payload={schemaVersion:1,collectionId:immutable.pageCounting.id,capability:immutable.pageCounting.capability,
      pageId:'a'.repeat(32),assigned:'A',assignedAt:now,sequence:0,observations:{requestedA:true,requestedB:false,executed:'A',
        fallback:false,loadError:false,excluded:false,terminalFailure:false}};
    const accepted=await h.json(PAGE_COUNT_ENDPOINT,{method:'POST',auth:false,origin,body:payload});
    assert.deepEqual(accepted,{accepted:true,collectionId:payload.collectionId,pageId:payload.pageId,sequence:0});
    const after=await h.json(counts),exported=await h.json(counts+'/export.json');
    assert.deepEqual(after.source,before.source);assert.deepEqual(exported.source,before.source);
    for(const totals of [after.totals.A,exported.totals.A]){
      assert.equal(totals.received,1);assert.equal(totals.requestedA,1);assert.equal(totals.executedA,1);
    }
    assert.equal(after.totals.B.received,0);assert.equal(after.coverage,'unknown');assert.equal(after.revenueReady,false);
    assert.equal(h.r2.log.puts.length,puts,'Counting reads/intake must not rewrite immutable packages or plans');
    assert.deepEqual((await h.json(endpoint)).record,immutable);
    assert.deepEqual(new Uint8Array(await (await h.request(endpoint+'/download')).arrayBuffer()),zip);
    assert.equal(h.persistent(),businessBefore,'Counting/reporting must preserve publisher configuration and source packages');
  }finally{h?.close();globalThis.fetch=originalFetch;}
});
