import assert from 'node:assert/strict';
import test from 'node:test';
import {csvRows,parseGamCsv} from '../../src/measurement/gam-csv.ts';
import {compareRevenue,readCensus,readDelivery,revenueTemplate,reviewEligible,validateGuardrails} from '../../src/measurement/revenue-review.ts';
import {siteCsv,siteRows} from '../support/gam-csv-fixture.mjs';
import {dimensionV2} from '../../worker/experiments/gam-report-v2-utils.mjs';

const day='2026-12-10';
const plan={id:'plan',site:'test-site',versionId:'dec10',zipSha256:'b'.repeat(64),recordSha256:'c'.repeat(64),
  experimentId:'experiment',identityKey:'VersionId',prebidSha256:null,arms:{A:{runtimeVersion:'3.40.0'},B:{runtimeVersion:'3.40.0'}},
  report:{startDate:day,endDate:day,timeZone:'Europe/Belgrade',networkCode:'999',inventoryPath:'/999/display/',currency:'EUR',
    revenueBasis:'net',purpose:'overall',metricFamily:'total',revenueMetric:'total',scope:{orderIds:[],lineItemIds:[]}}};
const rules={minPages:10000,minDays:1,maxVolumeLoss:5,minEffect:2,stopCondition:'Review delivery.'};
function receipts(){
  const arm={received:100000,executedA:99989,executedB:0,terminalFailure:10,excluded:1,loadError:10,fallback:0};
  return {supported:true,source:{site:plan.site,experimentId:plan.experimentId,versionId:plan.versionId,reportingKey:plan.identityKey,recordSha256:plan.recordSha256,zipSha256:plan.zipSha256},
    collection:{id:'collection',population:'all-assigned-v1',startsAt:'2026-12-09T23:00:00Z',endsAt:'2026-12-10T23:00:00Z',timeZone:plan.report.timeZone},
    asOf:'2026-12-12T23:00:00Z',limits:{saturatedDays:[]},status:'ended',days:[{date:day,A:arm,B:{...arm,executedA:0,executedB:99989}}]};
}
function matrix(kind,patch=()=>({})){
  const seed=csvRows(revenueTemplate(plan,kind));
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
