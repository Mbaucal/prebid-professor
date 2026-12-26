import assert from 'node:assert/strict';
import test from 'node:test';
import {csvRows,parseGamCsv} from '../../src/measurement/gam-csv.ts';
import {compareRevenue,readCensus,readDelivery,revenueTemplate,reviewEligible,reviewRuntimeVersion,validateGuardrails} from '../../src/measurement/revenue-review.ts';
import {siteCsv,siteRows} from '../support/gam-csv-fixture.mjs';
import {dimensionV2} from '../../worker/experiments/gam-report-v2-utils.mjs';

const day='2026-12-10';
const plan={id:'plan',site:'test-site',versionId:'dec10',zipSha256:'b'.repeat(64),recordSha256:'c'.repeat(64),
  experimentId:'experiment',identityKey:'VersionId',prebidSha256:null,arms:{A:{runtimeVersion:'3.40.0'},B:{runtimeVersion:'3.40.0'}},
  report:{startDate:day,endDate:day,timeZone:'Europe/Belgrade',networkCode:'999',inventoryPath:'/999/display/',currency:'EUR',
    revenueBasis:'net',purpose:'overall',metricFamily:'total',revenueMetric:'total',scope:{orderIds:[],lineItemIds:[]}}};
const rules={minPages:10000,minDays:1,maxVolumeLoss:5,minEffect:2,stopCondition:'Review delivery.'};
function receipts(planValue=plan){
  const plan=planValue;
  const arm={received:100000,executedA:99989,executedB:0,terminalFailure:10,excluded:1,loadError:10,fallback:0};
  return {supported:true,source:{site:plan.site,experimentId:plan.experimentId,versionId:plan.versionId,reportingKey:plan.identityKey,recordSha256:plan.recordSha256,zipSha256:plan.zipSha256},
    collection:{id:'collection',population:'all-assigned-v1',startsAt:'2026-12-09T23:00:00Z',endsAt:'2026-12-10T23:00:00Z',timeZone:plan.report.timeZone},
    asOf:'2026-12-12T23:00:00Z',limits:{saturatedDays:[]},status:'ended',days:[{date:day,A:arm,B:{...arm,executedA:0,executedB:99989}}]};
}
function matrix(kind,patch=()=>({}),planValue=plan){
  const seed=csvRows(revenueTemplate(planValue,kind));
  const [headers,...rows]=seed;
  return [headers,...rows.map((row,i)=>{
    const delivery={device:'mobile',refresh_bucket:'initial',requests:i?640000:800000,responses:i?576000:720000,unfilled:i?64000:80000,
      adxImpressions:i?576000:720000,adxRevenue:i?'190.08':'216',directImpressions:'0',directRevenue:'0',measurable:100000,viewable:i?75000:58000};
    const census={device:'mobile',pages:100000,withRequest:95000,withoutRequest:5000,loadErrors:10,terminalFailures:10,fallbacks:0,excluded:1,
      source:'site ledger',method:'daily control export',unresolvedLabels:0,unresolvedMidnight:0,
      checkRequests:delivery.requests,checkAdxRevenue:delivery.adxRevenue,checkAdxImpressions:delivery.adxImpressions,sessionStarts:80000,mixedSessions:0,
      siteSessionStarts:i?'':160000};
    const record={...(kind==='census'?census:delivery),...patch(i)};
    return headers.map((key,n)=>String(record[key]??row[n]));
  })];
}
function delivery(patch){return readDelivery(plan,matrix('delivery',patch));}
function census(patch){return readCensus(plan,matrix('census',patch));}
function review(d=delivery(),c=census(),r=receipts(),criteria=rules){
  return compareRevenue(plan,d,c,r,'collection',criteria);
}
test('3.40.0 scoped descriptive reconciliation reports -12% despite higher eCPM and Active View',()=>{
  const report=review(),{A,B,delta}=report.overall;
  assert.deepEqual(report.issues,[]);
  assert.equal(A.adxRevenue,216);assert.equal(B.adxRevenue,190.08);
  assert.equal(A.pageRpm,2.16);assert.equal(B.pageRpm,1.9008);
  assert.equal(A.viewability,58);assert.equal(B.viewability,75);
  assert.equal(A.responsePct,90);assert.equal(A.firstPerK,8000);
  assert.equal(A.refreshPerK,null);assert.equal(A.sessionRpm,2.7);
  assert.equal(A.adxEcpm,0.30);assert.equal(B.adxEcpm,0.33);
  assert.ok(Math.abs(delta.pageRpm+12)<1e-10);assert.equal(delta.requestsPerK,-20);
  assert.equal(report.winner,null);assert.equal(report.sourceAuthenticated,false);
  assert.deepEqual(report.groups.find(g=>g.dimension==='device').rows[0].volumeAlerts,['requestsPerK','impressionsPerK']);
});
test('homogeneous 3.40.1 retains the same descriptive calculations and all report prerequisites',()=>{
  const current={...plan,arms:{A:{runtimeVersion:'3.40.1'},B:{runtimeVersion:'3.40.1'}}};
  assert.equal(reviewRuntimeVersion(plan),'3.40.0');assert.equal(reviewRuntimeVersion(current),'3.40.1');
  assert.equal(reviewEligible(plan),true);assert.equal(reviewEligible(current),true);
  const report=compareRevenue(current,delivery(),census(),receipts(),'collection',rules);
  assert.deepEqual(report,review());
  for(const unsupported of [
    {...current,arms:{A:{runtimeVersion:'3.40.0'},B:{runtimeVersion:'3.40.1'}}},
    {...current,arms:{A:{runtimeVersion:'3.40.1'},B:{runtimeVersion:'3.40.0'}}},
    {...current,arms:{A:{runtimeVersion:'3.39.0'},B:{runtimeVersion:'3.39.0'}}},
    {...current,arms:{A:{runtimeVersion:'3.41.5'},B:{runtimeVersion:'3.41.5'}}},
    {...current,prebidSha256:'a'.repeat(64)},
    {...current,identityKey:'TestId'},
    ...[{purpose:'prebid'},{metricFamily:'ad-server'},{revenueMetric:'cpm-cpc'},{revenueBasis:'unknown'},
      {scope:{orderIds:['1'],lineItemIds:[]}},{scope:{orderIds:[],lineItemIds:['1']}}].map(patch=>({...current,report:{...current.report,...patch}})),
  ]){
    assert.equal(reviewEligible(unsupported),false);
    assert.throws(()=>compareRevenue(unsupported,delivery(),census(),receipts(),'collection',rules),/overall GAM plan/);
  }
});
for(const version of ['3.41.0','3.41.1','3.41.2','3.41.3','3.41.4'])test('same-version '+version+' OFF keeps the existing AdX review prerequisites while ON and mixed pairs stay unavailable',()=>{
  const current={...plan,arms:{A:{runtimeVersion:version},B:{runtimeVersion:version}}};
  assert.equal(reviewRuntimeVersion(current),version);assert.equal(reviewEligible(current),true);
  const report=compareRevenue(current,delivery(),census(),receipts(),'collection',rules);
  assert.deepEqual(report,review());assert.equal(report.winner,null);assert.equal(report.sourceAuthenticated,false);
  for(const changed of [{...current,prebidSha256:'a'.repeat(64)},
    {...current,arms:{A:{runtimeVersion:version},B:{runtimeVersion:'3.40.1'}}},
    {...current,arms:{A:{runtimeVersion:version},B:{runtimeVersion:version==='3.41.0'?'3.41.1':'3.41.0'}}},
    {...current,report:{...current.report,revenueBasis:'unknown'}},
    {...current,report:{...current.report,purpose:'prebid'}}]){
    assert.equal(reviewEligible(changed),false);
    assert.throws(()=>compareRevenue(changed,delivery(),census(),receipts(),'collection',rules),/overall GAM plan/);
  }
});
test('day, scope, package and inventory must match. Mixed grain, raw keys, invalid tuples or duplicate rows are rejected',()=>{
  for(const patch of [{VersionId:'wrong'},{Variant:'C'},{date:'2026-12-11'},{packageSha256:'other'},
    {currency:'USD'},{timeZone:'UTC'},{basis:'gross'},{inventoryPath:'/999/display2/'},{networkCode:'11'},{site:'other'}]){
    assert.throws(()=>census(()=>patch));assert.throws(()=>delivery(()=>patch));
  }
  assert.throws(()=>delivery(i=>({pageType:i?'article':''})),/mixed/);
  assert.throws(()=>delivery(()=>({device:'total'})),/mixed/);
  assert.throws(()=>delivery(()=>({creativeSize:'320x50'})),/Delivered sizes/);
  assert.throws(()=>delivery(()=>({adxRevenue:'12e2'})),/invalid/);
  assert.throws(()=>delivery(()=>({measurable:0,viewable:1})),/View/);
  assert.throws(()=>delivery(()=>({requests:2000})),/requests/);
  assert.throws(()=>census(()=>({withoutRequest:4999})),/reconcile/);
  for(const kind of ['delivery','census']){
    const read=kind==='delivery'?readDelivery:readCensus,m=matrix(kind);
    assert.throws(()=>read(plan,[...m,m[1]]),/Duplicate/);
    assert.throws(()=>read(plan,m.map((row,i)=>[...row,i?'k=v':'Key-values'])),/template/);
  }
  assert.equal(reviewEligible({...plan,report:{...plan.report,revenueBasis:'unknown'}}),false);
  assert.equal(reviewEligible({...plan,arms:{...plan.arms,B:{runtimeVersion:'3.39.0'}}}),false);
});
test('missing denominators, unconfirmed labels, assignment gaps and load failures retain raw outcomes only',()=>{
  for(const rows of [[],census().slice(0,1),census(()=>({pages:''})),census(()=>({unresolvedLabels:1})),census(()=>({unresolvedMidnight:1})),
    census(()=>({fallbacks:2})),census(()=>({checkAdxRevenue:'999.1'})),census(()=>({loadErrors:0})),census(()=>({device:'tablet'}))]){
    const r=review(delivery(),rows);
    assert.ok(r.issues.length>0);assert.equal(r.overall.B.pageRpm,null);assert.equal(r.overall.A.adxRevenue,216);
    assert.equal(r.overall.delta.pageRpm,null);assert.equal(r.combinedSessionRpm,null);
  }
  assert.equal(review(delivery(),census(),null).matching,false);
  for(const corrupt of [r=>r.collection.startsAt='2026-12-10T00:00:00Z',r=>r.collection.endsAt='2026-12-10T22:59:59Z',
    r=>r.asOf='2026-12-10T22:59:59Z',r=>r.stoppedAt='2026-12-10T22:59:59Z',r=>r.source.zipSha256='',r=>r.collection.timeZone='UTC',
    r=>r.limits.saturatedDays.push(day),r=>r.days[0].A.received++,r=>r.days[0].A.executedA--,r=>r.days.length=0]){
    const r=receipts();corrupt(r);assert.equal(review(delivery(),census(),r).matching,false);
  }
  assert.equal(review(delivery().slice(0,1)).matching,false);
});
test('mixed sessions suspend session cuts, missing site sessions stay missing, no uplift on zero control',()=>{
  const r=review(delivery(),census(()=>({mixedSessions:1})));
  assert.equal(r.sessionsReady,false);assert.equal(r.overall.A.sessionRpm,null);assert.equal(r.overall.A.pages,100000);
  assert.equal(r.combinedSessionRpm,2.538);
  assert.equal(review(delivery(),census(()=>({siteSessionStarts:''}))).combinedSessionRpm,null);
  const zero=review(delivery(()=>({adxRevenue:0})),census(()=>({checkAdxRevenue:0})));
  assert.equal(zero.overall.delta.pageRpm,null);
  assert.equal(review(delivery(),census(),receipts(),{...rules,minDays:3}).overall.enough,false);
  assert.throws(()=>validateGuardrails({...rules,maxVolumeLoss:-1}));
});
test('cycle contributions use all assigned pages including no-request documents, and rates use summed counts',()=>{
  const rows=delivery();
  const split=rows.flatMap(row=>[0.25,0.75].map((part,i)=>({
    ...row,refresh_bucket:i?'4_5':'initial',requests:row.requests*part,responses:row.responses*part,unfilled:row.unfilled*part,
    adxImpressions:row.adxImpressions*part,adxRevenue:row.adxRevenue*part,measurable:part*100000,viewable:i?60000:5000})));
  const r=review(split),g=r.groups.find(x=>x.dimension==='refresh_bucket').rows;
  assert.deepEqual(r.issues,[]);assert.equal(r.overall.A.viewability,65);
  assert.equal(g[0].A.pageRpm,0.54);assert.equal(g[1].A.pageRpm,1.62);
  assert.equal(r.overall.A.refresh,600000);assert.equal(r.overall.A.firstPerK,2000);
});
test('both publisher and grouped schemes import in raw GAM display, detailed and independent comparison flows',()=>{
  for(const bucket of ['initial','r1_3','r4_plus','1','2','3','4_5','6_10','11_20','21_plus']){
    const report=parseGamCsv(siteCsv('04',{rows:[{...siteRows('04')[0],'Key-values':'refresh_bucket='+bucket}]}));
    assert.equal(report.rows[0].value,bucket);
    assert.equal(dimensionV2('refresh_bucket',bucket),bucket);
    assert.equal(delivery(()=>({refresh_bucket:bucket}))[0].refresh_bucket,bucket);
  }
  assert.throws(()=>delivery(i=>({refresh_bucket:i?'1':'r1_3'})),/mix/);
});

test('real saved 3.40.1 plain and counted A/B records create and reopen eligible immutable GAM plans without fabricating coverage',async()=>{
  const {mainAbFixture}=await import('../support/ab-tests-main-fixture.mjs');
  const h=await mainAbFixture({seed:false,runtimeVersion:'3.40.1'}),site='review-site',base='/api/publishers/'+site;
  try{
    await h.addSite(site);const before=h.persistent();
    for(const counted of [false,true]){
      const now=Date.now(),input={a:h.versions[site][0],b:h.versions[site][1],name:'Revenue source '+(counted?'counted':'plain'),
        testId:counted?'revenue3401_counted':'revenue3401_plain',trafficBPercent:50,
        ...(counted?{pageCounting:{population:'all-assigned-v1',timeZone:'Europe/Belgrade',allowedOrigins:['https://'+site+'.example.invalid'],
          startsAt:new Date(now-60000).toISOString(),endsAt:new Date(now+3600000).toISOString()}}:{})};
      const saved=await h.json(base+'/ab-tests',{method:'POST',body:input},201),record=saved.record;
      assert.equal(record.loader.version,counted?'1.6.3':'1.6.2');
      assert.equal(record.arms.A.runtimeVersion,'3.40.1');assert.equal(record.arms.B.runtimeVersion,'3.40.1');
      const endpoint=base+'/ab-tests/'+record.id+'/measurement/v2/plans';
      const report={...plan.report,inventoryPath:'/999/'+site+'/',dimensions:['adUnit','deviceCategory'],metrics:['impressions','revenue'],sourceColumns:{},compatibilityMode:'off'};
      const created=await h.json(endpoint,{method:'POST',body:report},201),actual=created.plan;
      const reopened=await h.json(endpoint+'/'+actual.id);
      assert.deepEqual(reopened.plan,actual);assert.equal(reviewEligible(actual),true);assert.equal(reviewRuntimeVersion(actual),'3.40.1');
      assert.equal(actual.loader.version,record.loader.version);assert.equal(actual.zipSha256,record.bundle.zipSha256);
      assert.equal(actual.identityKey,'VersionId');assert.equal(actual.versionId,record.testId);assert.equal(actual.prebidSha256,null);
      for(const side of ['A','B']){
        assert.equal(actual.arms[side].runtimeVersion,'3.40.1');
        assert.equal(actual.arms[side].runtimeSha256,'8f09bd178f71217f9ed09b7a73350a6db03acea6355a719b17c7eff0f875a9d8');
        assert.equal(actual.arms[side].scriptSha256,record.arms[side].sha256);
      }
      assert.deepEqual(actual.measurement,{collection:'disabled',coverage:'unknown',revenueReady:false});
      assert.equal(actual.source.gamReportSourceVerified,false);
      const delivery=readDelivery(actual,matrix('delivery',()=>({}),actual));
      const census=readCensus(actual,matrix('census',()=>({}),actual));
      const unknown=compareRevenue(actual,delivery,census,null,record.pageCounting?.id,rules);
      assert.equal(unknown.matching,false);assert.equal(unknown.overall.A.pageRpm,null);assert.equal(unknown.winner,null);
      const unqualified=await h.json(endpoint,{method:'POST',body:{...report,revenueBasis:'unknown'}},201);
      assert.equal(reviewEligible(unqualified.plan),false);
    }
    assert.equal(h.persistent(),before,'Reporting must not change the publisher selection, saved settings, inventory or prior source packages');
  }finally{h.close();}
});
