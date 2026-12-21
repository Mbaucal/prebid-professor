/** Ephemeral actual MAIN saved-source/report fixture. No ad script, collector or
 * publisher deployment is executed; browser CSV/receipt totals stay synthetic. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {mainAbFixture} from '../tests/support/ab-tests-main-fixture.mjs';

const out=resolve(process.argv[2]??'.generated/revenue-review340-ui'),site='revenue-review-fixture';
const h=await mainAbFixture({seed:false,runtimeVersion:'3.40.1'}),base='/api/publishers/'+site;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const current=Date.now(),midnight=Date.parse(new Date(current).toISOString().slice(0,10));
const day=new Date(midnight-2*86400000).toISOString().slice(0,10);
const originalFetch=globalThis.fetch;
globalThis.fetch=()=>{throw Error('External requests forbidden in the saved revenue-plan fixture');};
try{
  await h.addSite(site);const before=h.persistent(),cases=[];
  for(const counted of [false,true]){
    const saved=await h.json(base+'/ab-tests',{method:'POST',body:{a:h.versions[site][0],b:h.versions[site][1],
      name:'Saved revenue '+(counted?'counted':'plain'),testId:counted?'rr3401_counted':'rr3401_plain',trafficBPercent:50,
      ...(counted?{pageCounting:{population:'all-assigned-v1',timeZone:'UTC',allowedOrigins:['https://'+site+'.example.invalid'],
        startsAt:new Date(midnight-3*86400000).toISOString(),endsAt:new Date(midnight+2*86400000).toISOString()}}:{})}},201);
    const record=saved.record;assert.equal(record.loader.version,counted?'1.6.3':'1.6.2');
    const report={networkCode:'999',inventoryPath:'/999/'+site+'/',startDate:day,endDate:day,currency:'EUR',timeZone:'UTC',
      purpose:'overall',revenueMetric:'total',revenueBasis:'net',metricFamily:'total',scope:{lineItemIds:[],orderIds:[]},
      compatibilityMode:'off',dimensions:[],metrics:['impressions','revenue'],sourceColumns:{}};
    const endpoint=base+'/ab-tests/'+record.id+'/measurement/v2/plans';
    const created=await h.json(endpoint,{method:'POST',body:report},201),reopened=await h.json(endpoint+'/'+created.plan.id);
    assert.deepEqual(reopened.plan,created.plan);
    assert.equal(created.plan.loader.version,record.loader.version);assert.equal(created.plan.identityKey,'VersionId');
    assert.equal(created.plan.zipSha256,record.bundle.zipSha256);
    for(const side of ['A','B']){
      assert.equal(created.plan.arms[side].runtimeVersion,'3.40.1');
      assert.equal(created.plan.arms[side].runtimeSha256,'8f09bd178f71217f9ed09b7a73350a6db03acea6355a719b17c7eff0f875a9d8');
      assert.equal(created.plan.arms[side].scriptSha256,record.arms[side].sha256);
    }
    assert.deepEqual(created.plan.measurement,{collection:'disabled',coverage:'unknown',revenueReady:false});
    const response=await h.request(base+'/ab-tests/'+record.id+'/download');assert.equal(response.status,200);
    const zip=new Uint8Array(await response.arrayBuffer());assert.equal(hash(zip),record.bundle.zipSha256);
    const pageCounts=await h.json(base+'/ab-tests/'+record.id+'/measurement/page-counts');
    cases.push({name:counted?'3401-counted':'3401-plain',record,plan:created.plan,pageCounts,downloadedZipSha256:hash(zip)});
  }
  assert.equal(h.persistent(),before,'Fixture reporting must preserve all publisher business data and saved source selections');
  await mkdir(out,{recursive:true});await writeFile(resolve(out,'canonical-plans.json'),JSON.stringify({
    scope:'Actual MAIN saved 3.40.1 sources, A/B packages and reopened GAM plans. No native ads or received assignments. Browser measurement values are synthetic.',
    publisherStateUnchanged:true,cases},null,2)+'\n');
  console.log('Prepared two actual saved 3.40.1 revenue plans with immutable 1.6.2/1.6.3 source identity');
}finally{globalThis.fetch=originalFetch;h.close();}
