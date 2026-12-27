/** Ephemeral actual MAIN saved-source/report fixture. No ad script, collector or
 * publisher deployment is executed; browser CSV/receipt totals stay synthetic. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {mainAbFixture} from '../tests/support/ab-tests-main-fixture.mjs';

const out=resolve(process.argv[2]??'.generated/revenue-review340-ui'),site='revenue-review-fixture';
const version=process.argv[3]??'3.40.1';
const profiles={'3.40.1':{family:'3401',loaders:['1.6.2','1.6.3'],sha:'8f09bd178f71217f9ed09b7a73350a6db03acea6355a719b17c7eff0f875a9d8'},'3.41.2':{family:'3412',loaders:['1.7.4','1.7.5'],sha:'a37c7575f64472ab5ad9bc1cf8efd5b3610415ce42a0ade68b704024d78155ef'}};
assert(Object.hasOwn(profiles,version),'Use an explicitly supported revenue-review fixture version.');
const profile=profiles[version];
const h=await mainAbFixture({seed:false,runtimeVersion:version}),base='/api/publishers/'+site;
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const current=Date.now(),midnight=Date.parse(new Date(current).toISOString().slice(0,10));
const day=new Date(midnight-2*86400000).toISOString().slice(0,10);
const originalFetch=globalThis.fetch;
globalThis.fetch=()=>{throw Error('External requests forbidden in the saved revenue-plan fixture');};
try{
  await h.addSite(site);const before=h.persistent(),cases=[];
  for(const counted of [false,true]){
    const saved=await h.json(base+'/ab-tests',{method:'POST',body:{a:h.versions[site][0],b:h.versions[site][1],
      name:'Saved revenue '+(counted?'counted':'plain'),testId:'rr'+profile.family+(counted?'_counted':'_plain'),trafficBPercent:50,
      ...(counted?{pageCounting:{population:'all-assigned-v1',timeZone:'UTC',allowedOrigins:['https://'+site+'.example.invalid'],
        startsAt:new Date(midnight-3*86400000).toISOString(),endsAt:new Date(midnight+2*86400000).toISOString()}}:{})}},201);
    const record=saved.record;assert.equal(record.loader.version,profile.loaders[counted?1:0]);
    const report={networkCode:'999',inventoryPath:'/999/'+site+'/',startDate:day,endDate:day,currency:'EUR',timeZone:'UTC',
      purpose:'overall',revenueMetric:'total',revenueBasis:'net',metricFamily:'total',scope:{lineItemIds:[],orderIds:[]},
      compatibilityMode:'off',dimensions:[],metrics:['impressions','revenue'],sourceColumns:{}};
    const endpoint=base+'/ab-tests/'+record.id+'/measurement/v2/plans';
    const created=await h.json(endpoint,{method:'POST',body:report},201),reopened=await h.json(endpoint+'/'+created.plan.id);
    assert.deepEqual(reopened.plan,created.plan);
    assert.equal(created.plan.loader.version,record.loader.version);assert.equal(created.plan.identityKey,'VersionId');
    assert.equal(created.plan.zipSha256,record.bundle.zipSha256);
    for(const side of ['A','B']){
      assert.equal(created.plan.arms[side].runtimeVersion,version);
      assert.equal(created.plan.arms[side].runtimeSha256,profile.sha);
      assert.equal(created.plan.arms[side].scriptSha256,record.arms[side].sha256);
    }
    assert.deepEqual(created.plan.measurement,{collection:'disabled',coverage:'unknown',revenueReady:false});
    const response=await h.request(base+'/ab-tests/'+record.id+'/download');assert.equal(response.status,200);
    const zip=new Uint8Array(await response.arrayBuffer());assert.equal(hash(zip),record.bundle.zipSha256);
    const pageCounts=await h.json(base+'/ab-tests/'+record.id+'/measurement/page-counts');
    cases.push({name:profile.family+(counted?'-counted':'-plain'),record,plan:created.plan,pageCounts,downloadedZipSha256:hash(zip)});
  }
  assert.equal(h.persistent(),before,'Fixture reporting must preserve all publisher business data and saved source selections');
  await mkdir(out,{recursive:true});await writeFile(resolve(out,'canonical-plans.json'),JSON.stringify({
    scope:'Actual MAIN saved '+version+' sources, A/B packages and reopened GAM plans. No native ads or received assignments. Browser measurement values are synthetic.',
    runtimeVersion:version,loaderVersions:profile.loaders,
    publisherStateUnchanged:true,cases},null,2)+'\n');
  console.log('Prepared two actual saved '+version+' revenue plans with immutable '+profile.loaders.join('/')+' source identity');
}finally{globalThis.fetch=originalFetch;h.close();}
