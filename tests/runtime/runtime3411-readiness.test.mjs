import test from 'node:test';
import assert from 'node:assert/strict';
import {createReadiness3411} from '../../worker/runtime-3411/browser-readiness.mjs';
import {createAuctionOperations3411} from '../../worker/runtime-3411/browser-operations.mjs';

// These are controlled CMP/library lifecycle hooks, not proof that an arbitrary
// SDK is qualified. The real readiness and operation factories own all state,
// request capture, response eligibility, targeting and staging under test.
function harness() {
  const timers=new Map(),events=new Map(),requests=[],nativeGam=[],dispatches=[],applied=[],cleared=[],cacheApplied=[],discarded=[],finished=[],cancelled=[],committed=[],lookups=[],cacheRequests=[];
  const state={sequence:0,timer:0,ready:false,unitEligible:true,blocked:new Set(),blockReasons:new Map(),onApply:null,onDispatch:null,authorityOverride:undefined,policy:null};
  const rows=new Map(),bySlot=new Map(),byNative=new Map();
  for(const [logical,dom,native]of [['LA','authored-D1','native-N1'],['LB','authored-D2','native-N2']]){
    const host={id:native,isConnected:true},outer={id:dom,isConnected:true};host.parentNode=outer;
    const slot={getSlotElementId:()=>native,getAdUnitPath:()=>'/123/saved/'+logical};
    const row={logicalId:logical,domId:dom,nativeId:native,generation:1,slot,host,outer,retired:false};rows.set(logical,row);bySlot.set(slot,row);byNative.set(native,row);
  }
  const identity={forSlot:slot=>bySlot.get(slot)||null,forNative:code=>byNative.get(code)||null,current:row=>!!(row&&!row.retired&&rows.get(row.logicalId)===row&&bySlot.get(row.slot)===row&&byNative.get(row.nativeId)===row&&row.host.isConnected&&row.host.parentNode===row.outer&&row.slot.getSlotElementId()===row.nativeId)};
  const targeting=new Map(),nativeConfig={};
  const listen=(name,fn)=>{if(!events.has(name))events.set(name,new Set());events.get(name).add(fn);};
  const emit=(name,value)=>{for(const fn of [...(events.get(name)||[])])fn(value);};
  const pb={getConfig:key=>nativeConfig[key],setConfig:value=>Object.assign(nativeConfig,value),onEvent:listen,offEvent:(name,fn)=>events.get(name)?.delete(fn),getAdserverTargetingForAdUnitCode:code=>targeting.get(code)||{},requestBids(input){
    requests.push(input);emit('auctionInit',{auctionId:input.auctionId});
    emit('bidRequested',{auctionId:input.auctionId,bidderCode:'example',bids:(input.adUnits||[]).map(unit=>({adUnitCode:unit.code,bidId:input.auctionId+':'+unit.code}))});
  }};
  const win={pbjs:pb,setTimeout(fn,delay){const id=++state.timer;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id)};
  let ready,lifecycleHooks;
  const operations=createAuctionOperations3411(win,{identity,
    consent:()=>state.authorityOverride===undefined?ready?.snapshot().consent:state.authorityOverride,
    eligible:(slot,phase)=>{state.onEligible?.(slot,phase);return state.blockReasons.get(slot)||(state.blocked.has(slot)?'visibility':'');},
    context:(unit,row)=>state.policy?state.policy(unit,row):{logicalId:row.logicalId,sizes:unit.mediaTypes,bidders:unit.bids},
    cancel:(slot,reason)=>cancelled.push({slot,reason}),commit:(slot,value)=>committed.push({slot,value}),
  });
  const service={id:'synthetic-gpt-service'};
  const options={operations,auctionId:()=> 'auction-'+(++state.sequence),
    sdk:{owns:value=>value===pb,ensure:()=>Promise.resolve({status:'ready',pb}),snapshot:()=>({phase:'controlled-fixture'})},
    lifecycleFactory(_win,hooks){lifecycleHooks=hooks;return {start(){},validate:()=>state.ready,consume:()=>state.ready,snapshot:()=>({ready:state.ready,phase:state.ready?'decision-ready':'cmp-loading'})};},
    nativeCode:code=>rows.get(code)?.nativeId||code,code:slot=>slot.getSlotElementId(),nativeUnits:units=>units.filter(unit=>identity.current(byNative.get(unit.code))),
    auctionTimeout:{resolve:()=>({timeoutMs:350}),started:()=>({failsafeMs:800})},
    unitEligible:()=>state.unitEligible,rawRequest:(value,input)=>value.requestBids(input),
    discard:codes=>discarded.push(codes.slice()),contextFinished:(codes,id)=>finished.push({codes:codes.slice(),id}),
    cacheRequest:(units,id)=>cacheRequests.push({units,id}),
    unit:code=>{lookups.push({kind:'unit',code});return makeUnit(byNative.get(code));},timeout:code=>{lookups.push({kind:'timeout',code});return 350;},
    alive:slot=>identity.current(bySlot.get(slot)),clear:slot=>{cleared.push(slot);targeting.delete('slot:'+slot.getSlotElementId());},
    apply:(slot,value)=>{applied.push({slot,value});targeting.set('slot:'+slot.getSlotElementId(),value);state.onApply?.(slot,value);},
    cacheApplied:(code,value)=>cacheApplied.push({code,value}),
    rawDispatch(_service,slots,settings){
      dispatches.push(slots.slice());state.onDispatch?.(slots,settings);
      nativeGam.push(slots.slice());ready.commitCache(slots);
      if(settings?.operation3411)operations.commit(settings.operation3411,slots);
    },
  };
  ready=createReadiness3411(win,options);
  function makeUnit(row){return row&&{code:row.nativeId,mediaTypes:{banner:{sizes:[[300,250]]}},bids:[{bidder:'example',params:{sspUnit:row.logicalId+'-saved'}}]};}
  function decision(key='one'){
    state.ready=true;lifecycleHooks.accept({gdprApplies:true,cmpStatus:'loaded',eventStatus:'tcloaded',tcString:'synthetic-'+key},true);
  }
  function invalidate(){state.ready=false;lifecycleHooks.invalidate();}
  async function flush(){
    for(let turn=0;turn<12;turn++){
      await Promise.resolve();const jobs=[...timers].filter(([,job])=>job.delay===0);for(const [id,job]of jobs){timers.delete(id);job.fn();}
    }
  }
  function bid(index,logical,extra={}){
    const input=requests[index],row=rows.get(logical);return {auctionId:input.auctionId,requestId:input.auctionId+':'+row.nativeId,adUnitCode:row.nativeId,bidderCode:'example',adId:input.auctionId+':ad:'+row.nativeId,cpm:1.5,ttl:120,responseTimestamp:Date.now(),status:'targetingSet',...extra};
  }
  function complete(index,bids){
    const input=requests[index],response={};
    for(const value of bids){(response[value.adUnitCode]||(response[value.adUnitCode]={bids:[]})).bids.push(value);targeting.set(value.adUnitCode,{hb_adid:[value.adId],hb_bidder:['example']});}
    input.bidsBackHandler(response,false,input.auctionId);
  }
  const row=logical=>rows.get(logical),units=logical=>(logical||['LA','LB']).map(code=>makeUnit(row(code)));
  return {ready,operations,identity,options,state,rows,row,units,pb,service,timers,events,requests,nativeGam,dispatches,applied,cleared,cacheApplied,discarded,finished,cancelled,committed,lookups,cacheRequests,targeting,decision,invalidate,flush,bid,complete};
}

test('a real requestBids call requires the CMP decision and exact current native unit',async()=>{
  const h=harness(),unit=h.units(['LA'])[0],before=structuredClone(unit);let callbacks=0;
  h.ready.request(h.pb,{adUnits:[unit],bidsBackHandler(){callbacks++;}});await h.flush();assert.equal(h.requests.length,0);
  h.decision();await h.flush();assert.equal(h.requests.length,1);assert.equal(h.requests[0].adUnits[0].code,'native-N1');assert.deepEqual(unit,before);assert.equal(h.cacheRequests.length,1);
  const bid=h.bid(0,'LA'),nativeBefore=structuredClone(bid);h.complete(0,[bid]);await h.flush();
  assert.equal(callbacks,1);assert.equal(h.ready.targeting('LA').hb_adid[0],bid.adId);assert.equal(h.ready.targetingNative('native-N1').hb_adid[0],bid.adId);assert.deepEqual(bid,nativeBefore);
  assert.equal(h.events.get('auctionInit').size,0);assert.equal(h.timers.size,0);assert.equal(h.events.get('bidRequested').size,1,'only the lifetime native-request observer remains');
});

// The cache already preserves native fresh-deal priority at zero CPM. Readiness
// must admit that same current deal without widening ordinary zero-price bids.
for(const [name,extra,allowed]of [
 ['zero CPM native deal',{cpm:0,dealId:'native-deal'},true],
 ['zero CPM native deal with native bidder-only selectors',{cpm:0,dealId:'native-deal'},true],
 ['positive CPM native deal',{cpm:0.25,dealId:'native-deal'},true],
 ['plain zero CPM',{cpm:0},false],
 ['zero CPM with empty deal',{cpm:0,dealId:''},false],
 ['zero CPM with whitespace deal',{cpm:0,dealId:' \t '},false],
 ['zero CPM with numeric deal',{cpm:0,dealId:123},false],
 ['zero CPM with object deal',{cpm:0,dealId:{}},false],
 ['negative CPM native deal',{cpm:-0.25,dealId:'native-deal'},false],
 ['NaN CPM native deal',{cpm:NaN,dealId:'native-deal'},false],
 ['infinite CPM native deal',{cpm:Infinity,dealId:'native-deal'},false],
 ['negative infinite CPM native deal',{cpm:-Infinity,dealId:'native-deal'},false],
 ['string CPM native deal',{cpm:'0',dealId:'native-deal'},false],
 ['unbound zero CPM native deal',{cpm:0,dealId:'native-deal',requestId:'unbound'},false],
 ['zero CPM native deal without valid TTL',{cpm:0,dealId:'native-deal',ttl:0},false],
 ['zero CPM native deal outside current size policy',{cpm:0,dealId:'native-deal',width:1,height:1},false],
])test(name+' retains exact native targeting admission and its healthy peer',async()=>{
 const h=harness();h.decision();h.options.bidCurrent=bid=>bid.width!==1&&bid.height!==1;
 h.ready.request(h.pb,{adUnits:h.units()});await h.flush();
 const fresh=h.bid(0,'LA',extra),peer=h.bid(0,'LB'),before=structuredClone(fresh);
 h.complete(0,[fresh,peer]);
 const native=name.includes('bidder-only')?{hb_adid_example:[fresh.adId],hb_bidder_example:['example'],hb_pb_example:['0.00'],hb_deal_example:['native-deal']}:
  {hb_adid:[fresh.adId],hb_bidder:['example'],hb_pb:[extra.cpm===0?'0.00':'0.25'],hb_deal:['native-deal'],hb_deal_example:['native-deal']};
 const peerNative={hb_adid:[peer.adId],hb_bidder:['example'],hb_pb:['1.50']};
 h.targeting.set('native-N1',native);h.targeting.set('native-N2',peerNative);
 assert.deepEqual(h.ready.targetingNative('native-N1'),allowed?native:{});
 assert.deepEqual(h.ready.targetingNative('native-N2'),peerNative);
 h.ready.dispatch(h.service,[h.row('LA').slot,h.row('LB').slot]);await h.flush();
 assert.equal(h.requests.length,1,'native eligibility must not manufacture a replacement auction');
 assert.equal(h.nativeGam.length,1);assert.deepEqual(h.nativeGam[0],[h.row('LA').slot,h.row('LB').slot]);
 assert.deepEqual(h.applied.map(row=>row.value),[allowed?native:{},peerNative]);
 assert.deepEqual(h.cacheApplied.map(row=>row.value),[allowed?native:{},peerNative]);
 assert.deepEqual(fresh,before,'native CPM, deal, TTL and response identity remain untouched');
});

const lateZeroChanges=[
 ['removed deal',bid=>{delete bid.dealId;}],['empty deal',bid=>{bid.dealId='';}],
 ['whitespace deal',bid=>{bid.dealId=' \t ';}],['numeric deal',bid=>{bid.dealId=123;}],
 ['object deal',bid=>{bid.dealId={};}],['negative CPM',bid=>{bid.cpm=-1;}],
 ['NaN CPM',bid=>{bid.cpm=NaN;}],['infinite CPM',bid=>{bid.cpm=Infinity;}],
 ['negative infinite CPM',bid=>{bid.cpm=-Infinity;}],['string CPM',bid=>{bid.cpm='0';}],
 ['removed native adId',bid=>{delete bid.adId;}],
];
for(const [name,invalidate]of lateZeroChanges)for(const phase of ['before targeting','inside native getter'])test('late zero-deal '+name+' is rejected '+phase+' while native alternatives survive',async()=>{
 const h=harness();h.decision();h.options.bidCurrent=()=>true;
 h.ready.request(h.pb,{adUnits:h.units()});await h.flush();
 const fresh=h.bid(0,'LA',{cpm:0,dealId:'native-deal'}),alternative=h.bid(0,'LA',{adId:'positive-alternative'}),peer=h.bid(0,'LB');
 h.complete(0,[fresh,alternative,peer]);
 const nativeZero={hb_adid_example:[fresh.adId],hb_pb_example:['0.00'],hb_deal_example:['native-deal']};
 const nativeAlternative={hb_adid:[alternative.adId],hb_pb:['1.50'],hb_bidder:['example']};
 const nativePeer={hb_adid:[peer.adId],hb_pb:['1.50'],hb_bidder:['example']};
 const bids=[fresh,alternative,peer],observedTtls=[];let mutateInside=phase==='inside native getter';
 h.pb.getBidResponsesForAdUnitCode=code=>({bids:bids.filter(bid=>bid.adUnitCode===code)});
 h.pb.getBidResponseByAdId=id=>bids.find(bid=>bid.adId===id);
 h.pb.getAdserverTargetingForAdUnitCode=code=>{
  if(code==='native-N2')return nativePeer;
  observedTtls.push(fresh.ttl);const filter=h.pb.getConfig('bidTargetingExclusion');
  if(mutateInside){mutateInside=false;assert.equal(filter(fresh,bids),true);invalidate(fresh);return nativeZero;}
  return filter(fresh,bids)?nativeZero:nativeAlternative;
 };
 if(phase==='before targeting')invalidate(fresh);
 if(phase==='inside native getter')assert.deepEqual(h.ready.targetingNative('native-N1'),{},'a metadata change inside native targeting cannot leak its former allowed ID');
 const afterInvalidation=structuredClone(fresh);
 assert.deepEqual(h.ready.targetingNative('native-N1'),nativeAlternative);
 const filter=h.pb.getConfig('bidTargetingExclusion');assert.equal(filter(fresh,bids),false);assert.equal(filter(peer,bids),true);
 if(fresh.adId)assert.equal(observedTtls.at(-1),0,'owned invalid metadata is scoped out before native selection');
 assert.deepEqual(fresh,afterInvalidation,'temporary TTL filtering restores the native response exactly');
 h.ready.dispatch(h.service,[h.row('LA').slot,h.row('LB').slot]);await h.flush();
 assert.equal(h.requests.length,1);assert.equal(h.nativeGam.length,1);
 assert.deepEqual(h.applied.map(row=>row.value),[nativeAlternative,nativePeer]);
 assert.deepEqual(h.cacheApplied.map(row=>row.value),[nativeAlternative,nativePeer]);
 assert.deepEqual(fresh,afterInvalidation);
});

test('zero eligible or explicitly empty units never become an unscoped native auction',async()=>{
  for(const mode of ['operation','last-unit-filter','explicit-empty']){
    const h=harness();h.decision();let callbacks=0;const slot=h.row('LA').slot;
    const operation=mode==='operation'?h.operations.reserve([slot],'refresh',true):null;
    if(operation)h.state.blocked.add(slot);if(mode==='last-unit-filter')h.state.unitEligible=false;
    h.ready.request(h.pb,{adUnits:mode==='explicit-empty'?[]:h.units(['LA']),adUnitCodes:['LA'],bidsBackHandler(){callbacks++;}},operation);
    await h.flush();assert.equal(h.requests.length,0,mode);assert.equal(callbacks,1,mode);assert.equal(h.timers.size,0,mode);
  }
});
test('capture-time cancellation filters the exact final native subset, including the last peer',async()=>{
 for(const removeAll of [false,true]){
  const h=harness();h.decision();const a=h.row('LA'),b=h.row('LB'),op=h.operations.reserve([a.slot,b.slot],'refresh',true);
  h.state.policy=(unit,row)=>{h.state.blocked.add(a.slot);if(removeAll)h.state.blocked.add(b.slot);return {logicalId:row.logicalId,sizes:unit.mediaTypes,bidders:unit.bids};};
  h.ready.request(h.pb,{adUnits:h.units(),adUnitCodes:['LA','LB']},op);await h.flush();
  assert.equal(h.requests.length,removeAll?0:1);if(!removeAll){assert.deepEqual(h.requests[0].adUnits.map(unit=>unit.code),['native-N2']);assert.deepEqual(h.requests[0].adUnitCodes,['native-N2']);}
  h.operations.finish(op);assert.equal(h.operations.snapshot().operations.length,0);assert(h.operations.reserve([a.slot,b.slot],'refresh',true));
 }
});
test('consent invalidation inside the final eligibility hook never reaches native requestBids',async()=>{
 const h=harness();h.decision();const op=h.operations.reserve([h.row('LA').slot],'refresh',true);
 h.state.onEligible=(_slot,phase)=>{if(phase==='auction-captured')h.invalidate();};
 h.ready.request(h.pb,{adUnits:h.units(['LA'])},op);await h.flush();assert.equal(h.requests.length,0);assert.equal(h.operations.snapshot().counters.cancelled,1);assert.equal(h.operations.snapshot().counters.handed,0);h.operations.finish(op);assert.equal(h.operations.snapshot().operations.length,0);
});
test('all-peer cancellation after targeting releases terminal operation records over repeated cycles',async()=>{
 const h=harness();h.decision();const slots=[h.row('LA').slot,h.row('LB').slot];
 h.state.onApply=slot=>h.state.blocked.add(slot);
 for(let cycle=0;cycle<3;cycle++){h.state.blocked.clear();const op=h.operations.reserve(slots,'refresh',true);h.ready.dispatch(h.service,slots,{operation3411:op});await h.flush();assert.equal(h.operations.snapshot().operations.length,0);}
 assert.equal(h.nativeGam.length,0);assert.equal(h.cacheApplied.length,0);assert.equal(h.operations.snapshot().counters.cancelled,6);
});
test('same-N response policy invalidation cannot target a late bid or consume staged cache accounting',async()=>{
 const h=harness();h.decision();const a=h.row('LA'),b=h.row('LB');h.options.bidCurrent=bid=>!h.state.blocked.has(h.rows.get(bid.adUnitCode==='native-N1'?'LA':'LB').slot);
 h.ready.request(h.pb,{adUnits:h.units()});await h.flush();h.state.blocked.add(a.slot);const late=h.bid(0,'LA'),healthy=h.bid(0,'LB');h.complete(0,[late,healthy]);
 assert.deepEqual(h.ready.targeting('LA'),{});assert.equal(h.ready.targeting('LB').hb_adid[0],healthy.adId);assert.equal(h.operations.contextForBid(late).policy.bidders[0].params.sspUnit,'LA-saved');
 h.ready.dispatch(h.service,[a.slot,b.slot]);await h.flush();assert.deepEqual(h.cacheApplied.map(row=>row.value),[{}, {hb_adid:[healthy.adId],hb_bidder:['example']}]);
 const next=harness();next.decision();next.options.bidCurrent=bid=>!next.state.blocked.has(next.row(bid.adUnitCode==='native-N1'?'LA':'LB').slot);next.ready.request(next.pb,{adUnits:next.units(['LA'])});await next.flush();const fresh=next.bid(0,'LA');next.complete(0,[fresh]);next.state.onApply=slot=>next.state.blocked.add(slot);next.ready.dispatch(next.service,[next.row('LA').slot]);await next.flush();assert.deepEqual(next.cacheApplied[0].value,{});assert.deepEqual(next.targeting.get('slot:native-N1'),undefined);
});

test('L≠D≠N expired targeting auctions only the expired peer, then releases pending and deadline state',async()=>{
  const h=harness();h.decision();const a=h.row('LA'),b=h.row('LB'),op=h.operations.reserve([a.slot,b.slot],'refresh',true);
  h.ready.request(h.pb,{adUnits:h.units()},op);await h.flush();
  const old=h.bid(0,'LA',{ttl:2,responseTimestamp:Date.now()-5000}),healthy=h.bid(0,'LB');h.complete(0,[old,healthy]);
  assert.deepEqual(h.ready.targeting('LA'),{});assert.equal(h.ready.targeting('LB').hb_adid[0],healthy.adId);
  h.ready.dispatch(h.service,[a.slot,b.slot],{operation3411:op});await h.flush();
  assert.equal(h.requests.length,2);assert.deepEqual(h.requests[1].adUnits.map(unit=>unit.code),['native-N1']);assert.equal(h.nativeGam.length,0);
  assert.deepEqual(h.lookups,[{kind:'unit',code:'native-N1'},{kind:'timeout',code:'native-N1'}]);
  h.ready.dispatch(h.service,[a.slot,b.slot],{operation3411:op});await h.flush();assert.equal(h.requests.length,2,'pending delivery deduplicates replacement auctions');
  const fresh=h.bid(1,'LA');h.complete(1,[fresh]);await h.flush();
  assert.equal(h.nativeGam.length,1);assert.deepEqual(h.nativeGam[0],[a.slot,b.slot]);
  assert.deepEqual(h.cacheApplied.map(row=>row.code),['native-N1','native-N2']);assert.equal(h.operations.snapshot().counters.handed,2);
  assert.equal(h.events.get('auctionInit').size,0);assert.equal(h.timers.size,0);assert.equal(h.ready.reporting('LA'),null);
  const next=h.operations.reserve([a.slot],'refresh',true);assert(next);h.ready.dispatch(h.service,[a.slot],{operation3411:next});await h.flush();assert.equal(h.nativeGam.length,2,'the completed replacement released pending-slot state');
});

test('cacheApplied stays staged until commitCache at actual handoff and is consumed once',async()=>{
  const h=harness();h.decision();h.ready.request(h.pb,{adUnits:h.units(['LA'])});await h.flush();const value=h.bid(0,'LA');h.complete(0,[value]);
  h.state.onDispatch=slots=>{assert.equal(h.cacheApplied.length,0);h.ready.commitCache(slots);h.ready.commitCache(slots);assert.equal(h.cacheApplied.length,1);};
  h.ready.dispatch(h.service,[h.row('LA').slot]);await h.flush();assert.equal(h.cacheApplied.length,1);assert.equal(h.cacheApplied[0].value.hb_adid[0],value.adId);
  h.ready.commitCache([h.row('LA').slot]);assert.equal(h.cacheApplied.length,1);
  const failed=harness();failed.decision();failed.state.onDispatch=()=>{assert.equal(failed.cacheApplied.length,0);throw Error('native dispatch failed');};
  failed.ready.dispatch(failed.service,[failed.row('LA').slot]);await assert.rejects(failed.flush(),/native dispatch failed/);assert.equal(failed.cacheApplied.length,0);failed.ready.commitCache([failed.row('LA').slot]);assert.equal(failed.cacheApplied.length,0);
});

test('post-targeting reentrancy cancels one automatic peer and preserves the healthy handoff and accounting',async()=>{
  const h=harness();h.decision();const a=h.row('LA'),b=h.row('LB'),op=h.operations.reserve([a.slot,b.slot],'refresh',true);
  h.ready.request(h.pb,{adUnits:h.units()},op);await h.flush();const bids=[h.bid(0,'LA'),h.bid(0,'LB')],before=structuredClone(bids);h.complete(0,bids);
  h.state.onApply=slot=>{if(slot===a.slot)h.state.blocked.add(a.slot);};
  h.ready.dispatch(h.service,[a.slot,b.slot],{operation3411:op});await h.flush();
  assert.deepEqual(h.nativeGam,[[b.slot]]);assert.deepEqual(h.cacheApplied.map(row=>row.code),['native-N2']);assert.deepEqual(h.committed.map(row=>row.slot),[b.slot]);assert.deepEqual(bids,before);
  assert.equal(h.operations.snapshot().counters.cancelled,1);assert.equal(h.operations.snapshot().counters.handed,1);assert(h.cleared.includes(a.slot));
});

test('same-N old-consent late bids retain exact request binding and cannot acquire the new epoch',async()=>{
  const h=harness();h.decision('old');let oldCompleted=0;h.ready.request(h.pb,{adUnits:h.units(['LA']),bidsBackHandler(){oldCompleted++;}});await h.flush();
  const old=h.bid(0,'LA'),before=structuredClone(old);h.invalidate();assert.equal(oldCompleted,1);h.decision('new');
  h.ready.request(h.pb,{adUnits:h.units(['LA'])});await h.flush();assert.equal(h.requests.length,2);
  const oldContext=h.operations.contextForBid(old);assert.equal(oldContext.current,false);assert.equal(oldContext.epoch,1);
  const diagnostics=h.operations.snapshot();assert.equal(diagnostics.requests.find(row=>row.requestId===old.requestId).consentEpoch,1);assert.equal(diagnostics.responses.at(-1).consentEpoch,1);assert.equal(diagnostics.responses.at(-1).reason,'consent');assert(!JSON.stringify(diagnostics).includes('synthetic-one'));
  h.complete(1,[old]);assert.equal(h.ready.reporting('LA').hadBids,false);assert.deepEqual(h.ready.targeting('LA'),{});
  h.complete(0,[old]);assert.equal(oldCompleted,1,'settled old native callbacks cannot complete twice');assert.deepEqual(old,before);
  const forged={...old,auctionId:h.requests[1].auctionId};assert.equal(h.operations.contextForBid(forged),null,'same N and newer auction label do not replace request provenance');
  h.ready.request(h.pb,{adUnits:h.units(['LA'])});await h.flush();const fresh=h.bid(2,'LA');h.complete(2,[fresh]);assert.equal(h.ready.targeting('LA').hb_adid[0],fresh.adId);assert.equal(h.operations.contextForBid(fresh).current,true);
});

test('consent reentry during targeting discards staged accounting and releases both peers for a fresh operation',async()=>{
  const h=harness();h.decision('before-target');const a=h.row('LA'),b=h.row('LB'),slots=[a.slot,b.slot],old=h.operations.reserve(slots,'refresh',true);
  h.ready.request(h.pb,{adUnits:h.units()},old);await h.flush();h.complete(0,[h.bid(0,'LA'),h.bid(0,'LB')]);
  h.state.onApply=slot=>{if(slot===a.slot){h.invalidate();h.decision('after-target');}};
  h.ready.dispatch(h.service,slots,{operation3411:old});await h.flush();
  assert.equal(h.nativeGam.length,0);assert.equal(h.cacheApplied.length,0);assert.equal(h.committed.length,0);assert.equal(h.operations.snapshot().counters.cancelled,2);
  h.state.onApply=null;const fresh=h.operations.reserve(slots,'refresh',true);assert(fresh,'old consent operations released their native locks');
  h.ready.request(h.pb,{adUnits:h.units()},fresh);await h.flush();assert.equal(h.requests.length,2);h.complete(1,[h.bid(1,'LA'),h.bid(1,'LB')]);
  h.ready.dispatch(h.service,slots,{operation3411:fresh});await h.flush();assert.deepEqual(h.nativeGam,[slots]);assert.equal(h.cacheApplied.length,2);assert.equal(h.operations.snapshot().counters.handed,2);
});

test('missing or invalid consent epochs never reserve or validate auction authority',()=>{
  for(const consent of [null,{}, {ready:true},{ready:true,epoch:-1},{ready:true,epoch:NaN},{ready:true,epoch:Infinity},{ready:true,epoch:1.5},{ready:true,epoch:'1'},{ready:false,epoch:1}]){
    const h=harness();h.state.authorityOverride=consent;assert.equal(h.operations.reserve([h.row('LA').slot],'refresh',true),null);
    h.operations.capture('untrusted',h.units(['LA']),1);h.operations.bidderRequest({auctionId:'untrusted',bidderCode:'example',bids:[{adUnitCode:'native-N1',bidId:'invalid-request'}]});
    assert.equal(h.operations.contextForBid({auctionId:'untrusted',requestId:'invalid-request',adUnitCode:'native-N1',bidderCode:'example'}).current,false);
  }
});

test('auction policy facts are deeply copied and frozen without reading accessors or mutating native bids',async()=>{
  const h=harness();h.decision();const unit=h.units(['LA'])[0];h.ready.request(h.pb,{adUnits:[unit]});await h.flush();const value=h.bid(0,'LA');
  const context=h.operations.contextForBid(value);assert.equal(context.policy.bidders[0].params.sspUnit,'LA-saved');
  unit.bids[0].params.sspUnit='later';unit.mediaTypes.banner.sizes[0][0]=999;
  assert.equal(context.policy.bidders[0].params.sspUnit,'LA-saved');assert.equal(context.policy.sizes.banner.sizes[0][0],300);assert(Object.isFrozen(context.policy.bidders[0].params));assert(Object.isFrozen(context.policy.sizes.banner.sizes[0]));
  const dangerous=harness();dangerous.decision();let reads=0;dangerous.state.policy=()=>Object.defineProperty({},'value',{enumerable:true,get(){reads++;return 'untrusted';}});
  let done=0;dangerous.ready.request(dangerous.pb,{adUnits:dangerous.units(['LA']),bidsBackHandler(){done++;}});await dangerous.flush();
  assert.equal(reads,0);assert.equal(dangerous.requests.length,0);assert.equal(done,1);assert.equal(dangerous.ready.reporting('LA').completed,false);
});

for(const reason of ['inactive','visibility','sticky-closed'])test('a '+reason+' position after the auction does not consume a refresh or cancel its healthy peer',async()=>{
 const h=harness();h.decision();const a=h.row('LA'),b=h.row('LB'),operation=h.operations.reserve([a.slot,b.slot],'refresh',true);
 h.ready.request(h.pb,{adUnits:h.units()},operation);await h.flush();h.complete(0,[h.bid(0,'LA'),h.bid(0,'LB')]);
 h.state.blockReasons.set(a.slot,reason);h.ready.dispatch(h.service,[a.slot,b.slot],{operation3411:operation});await h.flush();
 assert.deepEqual(h.nativeGam,[[b.slot]]);assert.deepEqual(h.committed.map(r=>r.slot),[b.slot]);assert.deepEqual(h.cacheApplied.map(r=>r.code),['native-N2']);assert.equal(h.operations.snapshot().counters.cancelled,1);assert.equal(h.operations.snapshot().counters.handed,1);assert.equal(h.requests.length,1);
});

test('native targeting predicate rejects one invalid bid and preserves the valid native winner without another auction',async()=>{
 const h=harness();h.decision();let publisherChecks=0;const original=bid=>{publisherChecks++;return bid.dealId!=='publisher-block';};h.pb.setConfig({bidTargetingExclusion:original});
 h.options.bidCurrent=bid=>bid.width===300&&bid.height===250;
 h.ready.request(h.pb,{adUnits:h.units(['LA'])});await h.flush();
 const valid=h.bid(0,'LA',{adId:'valid-openx',width:300,height:250}),wrongSize=h.bid(0,'LA',{adId:'invalid-pubmatic',width:728,height:90,cpm:9});
 h.complete(0,[wrongSize,valid]);
 const nativeFilter=h.pb.getConfig('bidTargetingExclusion');assert.notEqual(nativeFilter,original);assert.equal(nativeFilter(wrongSize,[wrongSize,valid]),false);assert.equal(nativeFilter(valid,[wrongSize,valid]),true);assert(publisherChecks>0);
 // The native getter owns winner selection and exact price/deal/custom values.
 // Real-SDK QA separately verifies the native filtering/selection contract.
 const nativeWinner={hb_adid:['valid-openx'],hb_bidder:['openx'],hb_pb:['1.20'],hb_size:['300x250'],hb_adid_openx:['valid-openx'],hb_pb_openx:['1.20'],hb_deal:['native-deal'],custom:['native-value']};
 h.pb.getAdserverTargetingForAdUnitCode=()=>nativeFilter(wrongSize,[wrongSize,valid])?{hb_adid:['invalid-pubmatic']}:nativeWinner;
 h.ready.dispatch(h.service,[h.row('LA').slot]);await h.flush();assert.equal(h.requests.length,1);assert.deepEqual(h.applied.at(-1).value,nativeWinner);assert.equal(h.nativeGam.length,1);
 assert.equal(nativeFilter({...valid,dealId:'publisher-block'},[valid]),false);h.invalidate();assert.equal(nativeFilter(valid,[valid]),false);
});

test('replaced native targeting predicates are composed once and expired bids cannot retain bidder keys',async()=>{
 const h=harness();h.decision();h.options.bidCurrent=()=>true;h.ready.request(h.pb,{adUnits:h.units(['LA'])});await h.flush();
 const valid=h.bid(0,'LA'),expired=h.bid(0,'LA',{adId:'expired',ttl:1});h.complete(0,[valid,expired]);
 let checks=0;const replacement=()=>{checks++;return true;};h.pb.setConfig({bidTargetingExclusion:replacement});h.ready.targeting('LA');const composed=h.pb.getConfig('bidTargetingExclusion');
 assert.notEqual(composed,replacement);assert.equal(composed(valid,[valid]),true);assert.equal(composed(expired,[expired]),false);const count=checks;h.ready.targeting('LA');assert.equal(h.pb.getConfig('bidTargetingExclusion'),composed);assert.equal(composed(valid,[valid]),true);assert.equal(checks,count+1);
 h.row('LA').retired=true;assert.equal(composed(valid,[valid]),false);
});
