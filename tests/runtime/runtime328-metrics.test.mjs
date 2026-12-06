import test from 'node:test';
import assert from 'node:assert/strict';
import {createTesseraRequestMetrics} from '../../worker/runtime-328/browser-request-metrics.mjs';

function harness({prebid=true,deadline=10000,configured=true}={}) {
  let time=0;
  const page={}, records=Object.create(null), slots=[];
  const service={getTargeting(key){const value=page[key];return value===undefined?[]:Array.isArray(value)?value:[value];}};
  const merge=(target,values)=>{for(const[key,value]of Object.entries(values))if(value===null)delete target[key];else target[key]=value;};
  const win={performance:{now:()=>time},googletag:{setConfig:({targeting})=>merge(page,targeting)}};
  const metrics=createTesseraRequestMetrics(win,{prebid:()=>prebid,reportingPrebid:()=>configured,code:slot=>slot.code,readiness:code=>records[code],consentDeadline:()=>deadline});
  function slot(code='P1',targeting={}) {
    const value={code,values:{...targeting},getTargeting(key){const v=this.values[key];return v===undefined?[]:Array.isArray(v)?v:[v];},setConfig({targeting:next}){merge(this.values,next);}};
    slots.push(value);return value;
  }
  function bid(id,alias='pm_ag',code='P1',auctionId='a1') {return{adId:id,bidderCode:alias,adUnitCode:code,auctionId,cpm:2,ttl:60,responseTimestamp:Date.now()};}
  function complete(auctionId,bids,allowed=bids.map(value=>value.adId),code='P1') {
    metrics.auction([code],{[code]:{bids}},auctionId,1,true);
    records[code]={epoch:1,completed:true,auctionId,allowed:Object.fromEntries(allowed.map(id=>[id,Date.now()+59000]))};
  }
  const send=list=>{const token=metrics.before(service,list);metrics.commit(token);return token;};
  return{metrics,page,service,records,slots,slot,bid,complete,send,time:value=>time=value};
}

test('actual primary identity follows fresh → admitted cached → confirmed none and clears stale values',()=>{
  const h=harness(),s=h.slot('P1',{Variant:'B',hb_adid:'winner',hb_bidder:'pm_ag',hb_adid_openx:'unused'});
  h.metrics.consent(true,1);h.metrics.enter(true,1);
  h.complete('a1',[h.bid('winner'),h.bid('unused','openx')]);h.send([s]);
  assert.equal(s.values.aq_bid_origin,'fresh');
  h.complete('a2',[],['unused']);s.values.hb_adid='unused';s.values.hb_bidder='openx';h.send([s]);
  assert.equal(s.values.aq_bid_origin,'cached');
  h.complete('a3',[]);delete s.values.hb_adid;delete s.values.hb_bidder;h.send([s]);
  assert.equal(s.values.aq_bid_origin,'none');assert.equal(s.values.Variant,'B');
});
test('a cached secondary never overrides a fresh primary',()=>{
  const h=harness(),s=h.slot('P1',{hb_adid:'fresh',hb_bidder:'pm_ag',hb_adid_openx:'cache'});
  h.metrics.consent(true,1);h.metrics.enter(true,1);
  h.complete('a1',[h.bid('cache','openx')]);h.complete('a2',[h.bid('fresh','pm_ag','P1','a2')],['fresh','cache']);h.send([s]);
  assert.equal(s.values.aq_bid_origin,'fresh');
});
test('unknown, wrong alias/code, duplicate and unadmitted historic identities omit origin',()=>{
  for(const kind of ['unknown','alias','code','duplicate','unadmitted','multi-primary']) {
    const h=harness(),s=h.slot('P1',{hb_adid:'id',hb_bidder:'pm_ag',aq_bid_origin:'cached'});
    h.metrics.consent(true,1);h.metrics.enter(true,1);
    if(kind==='unknown')h.complete('a1',[],['id']);
    else if(kind==='code'){h.complete('a1',[h.bid('id','pm_ag','Other')],['id']);}
    else if(kind==='duplicate'){h.complete('a1',[h.bid('id'),h.bid('id','openx')]);}
    else if(kind==='unadmitted'){h.complete('a1',[h.bid('id')]);h.complete('a2',[]);}
    else {h.complete('a1',[h.bid('id')]);if(kind==='alias')s.values.hb_bidder='openx';else s.values.hb_adid=['id','other'];}
    h.send([s]);assert.equal(s.values.aq_bid_origin,undefined,kind);
  }
});
test('confirmed empty fallback reports none for configured Prebid while inactive Prebid omits',()=>{
  for(const prebid of [true,false]) {
    const h=harness({prebid}),s=h.slot('P1',{aq_bid_origin:'fresh'});h.metrics.consent(true,1);h.metrics.enter(true,1);
    h.records.P1={epoch:1,completed:false,auctionId:null,allowed:{}};h.send([s]);assert.equal(s.values.aq_bid_origin,prebid?'none':undefined);
  }
});
test('a missing or unfinished auction cannot identify nonempty targeting but valid empty targeting still proves none',()=>{
  for(const incomplete of [true,false]){
    const h=harness(),s=h.slot('P1',{hb_adid:'unproven',hb_bidder:'pm_ag',aq_bid_origin:'cached'});
    h.metrics.consent(true,1);
    if(incomplete)h.records.P1={epoch:1,completed:false,auctionId:null,allowed:{}};
    h.send([s]);assert.equal(s.values.aq_bid_origin,undefined);
    delete s.values.hb_adid;delete s.values.hb_bidder;h.send([s]);assert.equal(s.values.aq_bid_origin,'none');
  }
});
test('slots with no configured Prebid demand omit origin even when the global Prebid switch is on',()=>{
  const h=harness({prebid:true,configured:false}),s=h.slot('P1',{aq_bid_origin:'cached'});h.metrics.consent(true,1);
  h.send([s]);assert.equal(s.values.aq_bid_origin,undefined);
});
test('only the documented empty targeting array confirms none; malformed getters omit',()=>{
  for(const value of [undefined,null,'',0]) {
    const h=harness(),s=h.slot('P1',{aq_bid_origin:'cached'});h.metrics.consent(true,1);h.complete('a1',[]);
    s.getTargeting=()=>value;h.send([s]);assert.equal(s.values.aq_bid_origin,undefined,String(value));
  }
  const h=harness(),s=h.slot('P1',{aq_bid_origin:'cached'});h.metrics.consent(true,1);h.complete('a1',[]);
  s.getTargeting=()=>{throw Error('unknown targeting');};h.send([s]);assert.equal(s.values.aq_bid_origin,undefined);
});
test('an empty slot primary which inherits publisher page targeting remains unknown and preserves that targeting',()=>{
  const h=harness(),s=h.slot('P1',{aq_bid_origin:'cached'});h.metrics.consent(true,1);h.page.hb_adid='foreign-page-primary';
  h.send([s]);assert.equal(s.values.aq_bid_origin,undefined);assert.equal(h.page.hb_adid,'foreign-page-primary');
  h.complete('a1',[h.bid('owned')]);s.values.hb_adid='owned';s.values.hb_bidder='pm_ag';h.send([s]);
  assert.equal(s.values.aq_bid_origin,'fresh','A proven nonempty slot primary overrides the page value');
  assert.equal(h.page.hb_adid,'foreign-page-primary');
});
test('missing, malformed or throwing page-primary getters cannot fabricate none',()=>{
  for(const value of [undefined,null,'',0]){
    const h=harness(),s=h.slot('P1',{aq_bid_origin:'fresh'});h.metrics.consent(true,1);h.service.getTargeting=()=>value;
    h.send([s]);assert.equal(s.values.aq_bid_origin,undefined,String(value));
  }
  for(const missing of [true,false]){
    const h=harness(),s=h.slot('P1',{aq_bid_origin:'fresh'});h.metrics.consent(true,1);
    if(missing)delete h.service.getTargeting;else h.service.getTargeting=()=>{throw Error('page targeting unavailable');};
    h.send([s]);assert.equal(s.values.aq_bid_origin,undefined,String(missing));
  }
});
test('page buckets are set before first dispatch and remain fixed for batch, refresh and late lazy slots',()=>{
  const h=harness({prebid:false}),a=h.slot('A',{aq_first_request:'bad',aq_consent_wait:'bad'}),b=h.slot('B');
  h.time(100);h.metrics.enter(false,0);h.time(1100);h.metrics.consent(true,1);h.time(2250);
  h.page.aq_bid_origin='forged';h.send([a,b]);
  assert.deepEqual(h.page,{aq_first_request:'2000_2999',aq_consent_wait:'1000_1499'});
  assert.equal(a.values.aq_first_request,undefined);assert.equal(a.values.aq_consent_wait,undefined);
  h.time(20000);h.send([h.slot('Late')]);assert.equal(h.page.aq_first_request,'2000_2999');assert.equal(h.page.aq_consent_wait,'1000_1499');
});
test('first-request measurement includes reporting work immediately before the native boundary',()=>{
  const h=harness(),s=h.slot();h.metrics.consent(true,1);h.metrics.enter(true,1);h.time(490);
  s.getTargeting=()=>{h.time(510);return[];};
  h.send([s]);assert.equal(h.page.aq_first_request,'500_999');assert.equal(h.page.aq_consent_wait,'lt_500');
});
test('already-ready gate measures from gate entry rather than earlier listener installation',()=>{
  const h=harness();h.time(2000);h.metrics.consent(true,1);h.time(5000);h.metrics.enter(true,1);h.time(5500);h.send([h.slot()]);
  assert.equal(h.page.aq_consent_wait,'lt_500');assert.equal(h.page.aq_first_request,'3000_plus');
});
test('decision revocation is remeasured while duplicate ready callbacks do not inflate waiting',()=>{
  for(const revoke of [true,false]) {
    const h=harness();h.metrics.enter(false,0);h.time(100);h.metrics.consent(true,1);
    if(revoke){h.time(200);h.metrics.consent(false,2);h.metrics.enter(false,2);}
    h.time(1800);h.metrics.consent(true,revoke?3:1);h.time(2500);h.send([h.slot()]);
    assert.equal(h.page.aq_consent_wait,revoke?'1500_1999':'lt_500');
  }
});
test('a new pending gate after revocation excludes the already-resolved SSP interval',()=>{
  const h=harness({deadline:1000});h.metrics.consent(true,1);h.metrics.enter(true,1);
  h.time(2000);h.metrics.consent(false,2);h.metrics.enter(false,2);
  h.time(2100);h.metrics.consent(true,3);h.time(2200);h.send([h.slot()]);
  assert.equal(h.page.aq_consent_wait,'lt_500');
});
test('a revoked gate starts at its new actual entry, or measures immediately if ready before that entry',()=>{
  for(const alreadyReady of [true,false]){
    const h=harness({deadline:1000});h.metrics.consent(true,1);h.metrics.enter(true,1);
    h.time(2000);h.metrics.consent(false,2);
    if(alreadyReady){h.time(3000);h.metrics.consent(true,3);h.time(5000);h.metrics.enter(true,3);}
    else {h.time(2450);h.metrics.enter(false,2);h.time(2600);h.metrics.consent(true,3);}
    h.send([h.slot()]);assert.equal(h.page.aq_consent_wait,'lt_500',String(alreadyReady));
  }
});
test('ready-to-ready consent epochs do not inflate resolved waiting and continuous pending entries do not restart it',()=>{
  const ready=harness({deadline:2500});ready.metrics.enter(false,0);ready.time(800);ready.metrics.consent(true,1);
  ready.time(6000);ready.metrics.consent(true,2);ready.time(6200);ready.send([ready.slot()]);assert.equal(ready.page.aq_consent_wait,'500_999');
  const pending=harness({deadline:1000});pending.metrics.enter(false,0);pending.time(600);pending.metrics.consent(false,1);pending.metrics.enter(false,1);
  pending.time(1500);pending.metrics.consent(true,2);pending.send([pending.slot()]);assert.equal(pending.page.aq_consent_wait,'timeout');
});
test('a later blocking episode replaces an earlier resolved wait rather than adding intervening time',()=>{
  const h=harness({deadline:2500});h.metrics.enter(false,0);h.time(800);h.metrics.consent(true,1);
  h.time(1600);h.metrics.consent(false,2);h.time(1800);h.metrics.enter(false,2);h.time(2000);h.metrics.consent(true,3);
  h.send([h.slot()]);assert.equal(h.page.aq_consent_wait,'lt_500');
});
test('a committed first-request value remains immutable through later revocation and ready epochs',()=>{
  const h=harness({deadline:1000}),s=h.slot();h.metrics.enter(false,0);h.time(600);h.metrics.consent(true,1);h.send([s]);
  assert.equal(h.page.aq_consent_wait,'500_999');h.time(2000);h.metrics.consent(false,2);h.metrics.enter(false,2);
  h.time(6000);h.metrics.consent(true,3);h.send([s]);assert.equal(h.page.aq_consent_wait,'500_999');
});
test('timeout observes actual CMP waiting at the configured boundary, never SSP delay after ready',()=>{
  for(const [decision,expected]of [[1499.99,'1000_1499'],[1500,'timeout'],[4500,'timeout']]){
    const h=harness({deadline:1500});h.metrics.enter(false,0);h.time(decision);h.metrics.consent(true,1);h.time(10000);h.send([h.slot()]);
    assert.equal(h.page.aq_consent_wait,expected,String(decision));
  }
  const h=harness({deadline:1500});h.metrics.enter(false,0);h.time(100);h.metrics.consent(true,1);h.time(10000);h.send([h.slot()]);
  assert.equal(h.page.aq_consent_wait,'lt_500');assert.equal(h.page.aq_first_request,'3000_plus');
});
test('a larger first-batch budget preserves elapsed buckets and an already-ready late script never times out',()=>{
  const h=harness({deadline:5000});h.metrics.enter(false,0);h.time(3000);h.metrics.consent(true,1);h.time(8000);h.send([h.slot('P1'),h.slot('P2')]);
  assert.equal(h.page.aq_consent_wait,'3000_plus');
  const ready=harness({deadline:1500});ready.time(7000);ready.metrics.consent(true,1);ready.time(10000);ready.metrics.enter(true,1);ready.send([ready.slot()]);
  assert.equal(ready.page.aq_consent_wait,'lt_500');
});
test('all millisecond bucket boundaries are exact and a new document starts over',()=>{
  for(const [ms,value]of [[0,'lt_500'],[499.99,'lt_500'],[500,'500_999'],[999.99,'500_999'],[1000,'1000_1499'],[1499.99,'1000_1499'],[1500,'1500_1999'],[1999.99,'1500_1999'],[2000,'2000_2999'],[2999.99,'2000_2999'],[3000,'3000_plus']]){
    const h=harness();h.metrics.enter(false,0);h.time(ms);h.metrics.consent(true,1);h.send([h.slot()]);
    assert.equal(h.page.aq_first_request,value,String(ms));assert.equal(h.page.aq_consent_wait,value,String(ms));
  }
});
test('a synchronous GPT failure rolls back provisional page timing for a later retry',()=>{
  const h=harness(),s=h.slot();h.metrics.enter(true,1);h.time(750);const token=h.metrics.before({},[s]);
  assert.equal(h.page.aq_first_request,'500_999');h.metrics.rollback({},token);assert.equal(h.page.aq_first_request,undefined);
  h.time(1700);h.send([s]);assert.equal(h.page.aq_first_request,'1500_1999');
});
test('empty dispatch does not freeze page values; a genuinely ungated dispatch reports na',()=>{
  const h=harness({prebid:false});h.time(500);assert.equal(h.metrics.before({},[]),null);assert.deepEqual(h.page,{});
  h.time(1500);h.send([h.slot()]);assert.equal(h.page.aq_first_request,'1500_1999');assert.equal(h.page.aq_consent_wait,'na');
});
test('consent epoch change discards earlier bid identities',()=>{
  const h=harness(),s=h.slot('P1',{hb_adid:'id',hb_bidder:'pm_ag'});h.metrics.consent(true,1);h.complete('a1',[h.bid('id')]);
  h.metrics.consent(false,2);h.metrics.consent(true,3);h.records.P1={epoch:3,completed:true,auctionId:'a3',allowed:{id:Date.now()+59000}};
  h.send([s]);assert.equal(s.values.aq_bid_origin,undefined);
});
test('long-page identity history is bounded and refuses evicted or expired identities',()=>{
  const h=harness(),s=h.slot('P1',{hb_adid:'old',hb_bidder:'pm_ag'});h.metrics.consent(true,1);h.complete('a0',[h.bid('old')]);
  for(let index=1;index<=64;index++)h.complete('a'+index,[]);
  h.records.P1.allowed.old=Date.now()+59000;h.send([s]);assert.equal(s.values.aq_bid_origin,undefined);
  const expired=h.bid('expired','pm_ag','P1','last');expired.ttl=1;
  h.complete('last',[expired]);s.values.hb_adid='expired';h.records.P1.allowed.expired=Date.now()+59000;h.send([s]);
  assert.equal(s.values.aq_bid_origin,undefined);
});
test('a malformed response getter cannot leave partially retained auction identities',()=>{
  const h=harness(),s=h.slot('P1',{hb_adid:'good',hb_bidder:'pm_ag'});h.metrics.consent(true,1);
  let getterCalls=0;const bad=h.bid('bad');Object.defineProperty(bad,'bidderCode',{get(){getterCalls++;throw Error('malformed bidder metadata');}});
  assert.doesNotThrow(()=>h.metrics.auction(['P1'],{P1:{bids:[h.bid('good'),bad]}},'a1',1,true));
  assert.equal(getterCalls,0,'Reporting does not invoke an untrusted identity accessor');
  h.records.P1={epoch:1,completed:true,auctionId:'a1',allowed:{good:Date.now()+59000}};
  h.send([s]);assert.equal(s.values.aq_bid_origin,undefined);
});


for(const size of [4095,4096,4097])test('one owned fresh auction with'+size+' actual identities keeps exact primary proof',()=>{
  const h=harness(),pool=Array.from({length:size},(_,i)=>h.bid('large-'+i)),s=h.slot('P1',{hb_adid:pool[0].adId,hb_bidder:'pm_ag'});
  h.metrics.consent(true,1);h.complete('a1',pool);h.send([s]);assert.equal(s.values.aq_bid_origin,'fresh');
  const snapshot=h.metrics.snapshot();assert.equal(snapshot.strongIdentities,Math.min(4096,size));assert.equal(snapshot.weakHandles,size);
  assert.equal(snapshot.partialAuctions,Number(size>4096));assert.equal(snapshot.limited,false);
});

test('an evicted strong identity still reports the actually admitted cached primary',()=>{
  const h=harness(),old=Array.from({length:4000},(_,i)=>h.bid('old-'+i));h.metrics.consent(true,1);h.complete('a1',old);
  const current=Array.from({length:200},(_,i)=>h.bid('new-'+i,'pm_ag','P1','a2'));h.complete('a2',current,[old[0].adId,...current.map(b=>b.adId)]);
  const s=h.slot('P1',{hb_adid:old[0].adId,hb_bidder:'pm_ag'});h.send([s]);assert.equal(s.values.aq_bid_origin,'cached');
});

test('a partial strong index cannot hide an old colliding identity, including cross-code IDs',()=>{
  const h=harness(),pool=Array.from({length:4097},(_,i)=>h.bid(i===0?'collision':'bulk-'+i));
  const collision=h.bid('collision','openx','Other','a1');h.metrics.consent(true,1);
  h.metrics.auction(['P1','Other'],{P1:{bids:pool},Other:{bids:[collision]}},'a1',1,true);
  h.records.P1={epoch:1,completed:true,auctionId:'a1',allowed:{collision:Date.now()+59000}};
  const s=h.slot('P1',{hb_adid:'collision',hb_bidder:'pm_ag'});h.send([s]);assert.equal(s.values.aq_bid_origin,undefined);
});

for(const field of ['adId','adUnitCode','bidderCode','auctionId','cpm','ttl','responseTimestamp'])test('post-completion mutation of'+field+' cannot relabel a native object',()=>{
  const h=harness(),bid=h.bid('changed'),s=h.slot('P1',{hb_adid:'changed',hb_bidder:'pm_ag'});h.metrics.consent(true,1);h.complete('a1',[bid]);
  bid[field]=typeof bid[field]==='number'?bid[field]+1:'mutated';h.send([s]);assert.equal(s.values.aq_bid_origin,undefined);
  assert.equal(h.metrics.snapshot().mutated,true);
});

test('an unrelated owned adId mutated into the selected ID is not hidden by a strong-index hit',()=>{
  const h=harness(),first=h.bid('selected'),second=h.bid('other'),s=h.slot('P1',{hb_adid:'selected',hb_bidder:'pm_ag'});
  h.metrics.consent(true,1);h.complete('a1',[first,second]);second.adId='selected';h.send([s]);assert.equal(s.values.aq_bid_origin,undefined);
});

test('an accessor replacing native identity fields is never invoked or trusted',()=>{
  const h=harness(),bid=h.bid('getter'),s=h.slot('P1',{hb_adid:'getter',hb_bidder:'pm_ag'});h.metrics.consent(true,1);h.complete('a1',[bid]);
  let calls=0;Object.defineProperty(bid,'adId',{get(){calls++;return 'getter';}});h.send([s]);
  assert.equal(calls,0);assert.equal(s.values.aq_bid_origin,undefined);assert.equal(h.metrics.snapshot().mutated,true);
});

test('reuse of one mutable native object in another owned completion poisons both lifetimes',()=>{
  const h=harness(),bid=h.bid('reused'),s=h.slot('P1',{hb_adid:'reused',hb_bidder:'pm_ag'});h.metrics.consent(true,1);h.complete('a1',[bid]);
  bid.auctionId='a2';h.complete('a2',[bid]);h.send([s]);assert.equal(s.values.aq_bid_origin,undefined);
  assert.equal(h.metrics.snapshot().taintedAuctions,2);
});

test('three primaries share exactly one owned-handle scan in a dispatch',()=>{
  const h=harness(),pool=Array.from({length:4097},(_,i)=>h.bid('coalesced-'+i));h.metrics.consent(true,1);h.complete('a1',pool);
  const slots=pool.slice(0,3).map(bid=>h.slot('P1',{hb_adid:bid.adId,hb_bidder:'pm_ag'}));
  const before=h.metrics.snapshot();h.send(slots);const after=h.metrics.snapshot();
  assert(slots.every(slot=>slot.values.aq_bid_origin==='fresh'));assert.equal(after.resolutions-before.resolutions,1);
  assert.equal(after.scannedHandles-before.scannedHandles,pool.length);
  assert(!JSON.stringify(after).includes('coalesced-'),'Snapshot exposes counts/status only');
});

test('missing weak features omit nonempty origin but preserve confirmed none and request timing',()=>{
  const original=globalThis.WeakRef;let h;
  try{globalThis.WeakRef=undefined;h=harness();}finally{globalThis.WeakRef=original;}
  const bid=h.bid('unsupported'),s=h.slot('P1',{hb_adid:'unsupported',hb_bidder:'pm_ag'});h.metrics.consent(true,1);h.metrics.enter(true,1);h.complete('a1',[bid]);h.send([s]);
  assert.equal(s.values.aq_bid_origin,undefined);assert.equal(h.metrics.snapshot().weakFeaturesAvailable,false);
  delete s.values.hb_adid;delete s.values.hb_bidder;h.send([s]);assert.equal(s.values.aq_bid_origin,'none');assert.equal(h.page.aq_consent_wait,'lt_500');
});

test('weak-handle budget is explicit and never fabricates proof for an omitted native instance',()=>{
  const h=harness(),pool=Array.from({length:32769},(_,i)=>h.bid('budget-'+i)),s=h.slot('P1',{hb_adid:pool[0].adId,hb_bidder:'pm_ag'});
  h.metrics.consent(true,1);h.complete('a1',pool);h.send([s]);const snapshot=h.metrics.snapshot();
  assert.equal(snapshot.weakHandles,32768);assert.equal(snapshot.strongIdentities,4096);assert.equal(snapshot.limited,true);
  assert.equal(snapshot.incompleteAuctions,1);assert.equal(s.values.aq_bid_origin,undefined);
  assert.equal(pool.length,32769,'Only reporting is limited; the original bid pool is unchanged');
});

test('the32768-proof boundary remains accurate and does not reduce the native bid pool',()=>{
  const h=harness(),pool=Array.from({length:32768},(_,i)=>h.bid('exact-'+i)),s=h.slot('P1',{hb_adid:pool[0].adId,hb_bidder:'pm_ag'});
  h.metrics.consent(true,1);h.complete('a1',pool);h.send([s]);
  assert.equal(s.values.aq_bid_origin,'fresh');assert.equal(h.metrics.snapshot().weakHandles,32768);assert.equal(h.metrics.snapshot().limited,false);assert.equal(pool.length,32768);
});

test('an incomplete pressure token recovers after expiry or64-auction retirement without changing retained native data',()=>{
  for(const mode of ['expiry','retirement']){
    const realNow=Date.now;let clock=realNow();Date.now=()=>clock;
    try{
      const h=harness(),nativePool=Array.from({length:32769},(_,i)=>({...h.bid('pressure-'+i),ttl:mode==='expiry'?2:300})),s=h.slot('P1',{hb_adid:'pressure-0',hb_bidder:'pm_ag'});
      h.metrics.consent(true,1);h.complete('a1',nativePool);h.send([s]);assert.equal(s.values.aq_bid_origin,undefined);
      if(mode==='expiry')clock+=2000;
      const count=mode==='expiry'?1:64;
      for(let i=0;i<count;i++){const id='recover-'+i,auction='recovery-'+i;if(i<count-1){h.complete(auction,[]);continue;}const bid=h.bid(id,'pm_ag','P1',auction);nativePool.push(bid);h.complete(auction,[bid]);s.values.hb_adid=id;}
      h.send([s]);assert.equal(s.values.aq_bid_origin,'fresh',mode);assert.equal(h.metrics.snapshot().incompleteAuctions,0);
      assert.equal(nativePool.length,32770);assert.equal(nativePool[0].adId,'pressure-0');assert.equal(nativePool[32768].adId,'pressure-32768');
    }finally{Date.now=realNow;}
  }
});

test('the inherited3.27 page marker override is cleared before dispatch and after provisional rollback',()=>{
  const h=harness(),s=h.slot();h.page.aq_page_request='forged_page';
  const token=h.metrics.before(h.service,[s]);assert.equal(h.page.aq_page_request,undefined);
  h.page.aq_page_request='forged_again';h.metrics.rollback(h.service,token);assert.equal(h.page.aq_page_request,undefined);
});

test('numeric object coercion is never executed while capturing or rechecking reporting proof',()=>{
  for(const field of ['ttl','responseTimestamp'])for(const phase of ['completion','dispatch']){
    const h=harness(),bid=h.bid('coercion'),s=h.slot('P1',{hb_adid:'coercion',hb_bidder:'pm_ag'});let calls=0;
    const poison={valueOf(){calls++;return 60;},toString(){calls++;return '60';}};
    h.metrics.consent(true,1);if(phase==='completion')bid[field]=poison;
    h.complete('a1',[bid]);if(phase==='dispatch')bid[field]=poison;
    h.send([s]);assert.equal(calls,0,field+' '+phase);assert.equal(s.values.aq_bid_origin,undefined);
  }
});

test('all callback-capable targeting reads finish before the coalesced proof snapshot',()=>{
  for(const kind of ['expiry','primary-mutation','other-id-collision','later-slot-collision']){
    const realNow=Date.now;let clock=realNow();Date.now=()=>clock;
    try{
      const h=harness(),primary=h.bid('chosen'),other=h.bid('different'),s=h.slot('P1',{hb_adid:'chosen',hb_bidder:'pm_ag'});
      h.metrics.consent(true,1);h.complete('a1',[primary,other]);
      const late=kind==='later-slot-collision'?h.slot('P1',{hb_adid:'chosen',hb_bidder:'pm_ag'}):s;
      const base=late.getTargeting.bind(late);let reads=0;
      late.getTargeting=key=>{if(key==='hb_adid'&&++reads===2){
        if(kind==='expiry')clock+=60000;
        else if(kind==='primary-mutation')primary.auctionId='foreign';
        else other.adId='chosen';
      }return base(key);};
      h.send(late===s?[s]:[s,late]);assert.equal(s.values.aq_bid_origin,undefined,kind);
      if(late!==s)assert.equal(late.values.aq_bid_origin,undefined,kind);
    }finally{Date.now=realNow;}
  }
});
