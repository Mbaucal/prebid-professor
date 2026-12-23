import test from 'node:test';
import assert from 'node:assert/strict';
import {createReadiness3412} from '../../worker/runtime-3412/browser-readiness.mjs';
import {createAuctionOperations3412} from '../../worker/runtime-3412/browser-operations.mjs';
import {createReadiness3411} from '../../worker/runtime-3411/browser-readiness.mjs';
import {createAuctionOperations3411} from '../../worker/runtime-3411/browser-operations.mjs';

// These are controlled CMP/library lifecycle hooks, not proof that an arbitrary
// SDK is qualified. The real readiness and operation factories own all state,
// request capture, response eligibility, targeting and staging under test.
function harness({legacy=false}={}) {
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
    for(const bidder of ['openx','pubmatic'])emit('bidRequested',{auctionId:input.auctionId,bidderCode:bidder,bids:(input.adUnits||[]).map(unit=>({adUnitCode:unit.code,bidId:input.auctionId+':'+unit.code+':'+bidder}))});
  }};
  const win={pbjs:pb,setTimeout(fn,delay){const id=++state.timer;timers.set(id,{fn,delay});return id;},clearTimeout:id=>timers.delete(id)};
  let ready,lifecycleHooks;
  const operations=(legacy?createAuctionOperations3411:createAuctionOperations3412)(win,{identity,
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
  ready=(legacy?createReadiness3411:createReadiness3412)(win,options);
  function makeUnit(row){return row&&{code:row.nativeId,mediaTypes:{banner:{sizes:[[300,250]]}},bids:['openx','pubmatic'].map(bidder=>({bidder,params:{sspUnit:row.logicalId+'-saved-'+bidder}}))};}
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
    const input=requests[index],row=rows.get(logical);return {auctionId:input.auctionId,requestId:input.auctionId+':'+row.nativeId+':'+(extra.bidderCode||'openx'),adUnitCode:row.nativeId,bidderCode:'openx',adId:input.auctionId+':ad:'+row.nativeId,cpm:1.5,ttl:120,responseTimestamp:Date.now(),status:'targetingSet',...extra};
  }
  function complete(index,bids){
    const input=requests[index],response={};
    for(const value of bids){(response[value.adUnitCode]||(response[value.adUnitCode]={bids:[]})).bids.push(value);targeting.set(value.adUnitCode,{hb_adid:[value.adId],hb_bidder:['example']});}
    input.bidsBackHandler(response,false,input.auctionId);
  }
  const row=logical=>rows.get(logical),units=logical=>(logical||['LA','LB']).map(code=>makeUnit(row(code)));
  return {ready,operations,identity,options,state,rows,row,units,pb,service,timers,events,requests,nativeGam,dispatches,applied,cleared,cacheApplied,discarded,finished,cancelled,committed,lookups,cacheRequests,targeting,decision,invalidate,flush,bid,complete};
}

// Controlled native targeting surfaces below deliberately reduce per bidder
// before bidTargetingExclusion, matching the pinned SDK ordering. These unit
// controls do not replace the separate original-SDK/browser qualification.
async function lateScenario({legacy=false,cache=false,sameBidder=false,lateBeforeEnd=false,readOnlyLate=false,injectDuringGetter=false}={}) {
 const h=harness({legacy}),pool=new Map([['native-N1',[]],['native-N2',[]]]),reads=[];
 const state={cache,cacheValid:true,throwNext:false,onGet:null};
 h.decision();
 h.options.bidCurrent=bid=>bid.width===300&&bid.height===250;
 h.pb.getBidResponsesForAdUnitCode=code=>({bids:pool.get(code)||[]});
 h.pb.getBidResponseByAdId=id=>[...pool.values()].flat().find(bid=>bid.adId===id);
 h.pb.getAdserverTargetingForAdUnitCode=code=>{
  state.onGet?.(code);
  reads.push({code,ttls:(pool.get(code)||[]).map(bid=>[bid.adId,bid.ttl])});
  if(state.throwNext){state.throwNext=false;throw Error('controlled native getter failure');}
  const candidates=(pool.get(code)||[]).filter(bid=>{
   if(!(bid.ttl>1)||bid.responseTimestamp+(bid.ttl-1)*1000<=Date.now())return false;
   return bid.auctionId===h.requests.at(-1).auctionId||(state.cache&&state.cacheValid);
  });
  const byBidder=new Map();
  for(const bid of candidates){const old=byBidder.get(bid.bidderCode);if(!old||bid.cpm>old.cpm)byBidder.set(bid.bidderCode,bid);}
  const filter=h.pb.getConfig('bidTargetingExclusion');
  const eligible=[...byBidder.values()].filter(bid=>typeof filter!=='function'||filter(bid,candidates));
  const winner=eligible.sort((a,b)=>b.cpm-a.cpm)[0];if(!winner)return {};
  const result={...winner.adserverTargeting};
  for(const bid of eligible)for(const key of ['hb_adid','hb_bidder','hb_pb','hb_size'])result[key+'_'+bid.bidderCode]=bid.adserverTargeting[key];
  return result;
 };
 h.ready.request(h.pb,{adUnits:h.units()});await h.flush();
 function make(logical,id,bidder,cpm,extra={}) {
  const bid=h.bid(0,logical,{adId:id,bidderCode:bidder,width:300,height:250,cpm,...extra});
  bid.adserverTargeting={hb_adid:[id],hb_bidder:[bidder],hb_pb:[cpm===1.5?'1.25':cpm===2.25?'2.00':'9.00'],hb_size:['300x250'],native_custom:['preserved-'+id]};
  return bid;
 }
 const timely=make('LA','timely-primary',sameBidder?'pubmatic':'openx',1.5),peer=make('LB','timely-peer','openx',1.5),late=make('LA','late-primary','pubmatic',9);
 let cached=null;
 if(cache){
  const oldId='previous-auction',native=h.row('LA').nativeId;
  h.operations.capture(oldId,h.units(['LA']),h.ready.snapshot().consent.epoch);
  h.operations.bidderRequest({auctionId:oldId,bidderCode:'pubmatic',bids:[{adUnitCode:native,bidId:'previous-native-request'}]});
  cached=make('LA','eligible-previous-bid','pubmatic',2.25,{auctionId:oldId,requestId:'previous-native-request'});
  pool.get(native).push(cached);
  h.options.cacheExtend=(pb,code,_candidate,allowed)=>{
   delete allowed[cached.adId];
   const candidate=pb.getAdserverTargetingForAdUnitCode(code)||{};
   const ids=Object.entries(candidate).filter(([key])=>key==='hb_adid'||key.startsWith('hb_adid_')).flatMap(([,values])=>values);
   if(state.cacheValid&&ids.includes(cached.adId))allowed[cached.adId]=cached.responseTimestamp+(cached.ttl-1)*1000;
   return candidate;
  };
 }
 pool.get('native-N1').push(timely);pool.get('native-N2').push(peer);
 if(lateBeforeEnd)pool.get('native-N1').push(late);
 h.complete(0,lateBeforeEnd?[timely,late,peer]:[timely,peer]);
 if(readOnlyLate)Object.defineProperty(late,'ttl',{value:late.ttl,writable:false,enumerable:true,configurable:false});
 if(!lateBeforeEnd&&!injectDuringGetter)pool.get('native-N1').push(late);
 const before=structuredClone(late);
 return {h,pool,reads,state,timely,peer,late,cached,before};
}
function selected(h,logical='LA') {return h.applied.find(row=>row.slot===h.row(logical).slot)?.value;}
function adIds(value){return Object.entries(value||{}).filter(([key])=>key==='hb_adid'||key.startsWith('hb_adid_')).flatMap(([,values])=>values);}

for(const [label,options] of [
 ['different current bidder',{cache:false,sameBidder:false}],
 ['same current bidder',{cache:false,sameBidder:true}],
 ['same-bidder eligible cached alternative',{cache:true,sameBidder:false}],
])test('late response preserves '+label+' without a repair auction (with old3411 negative control)',async()=>{
 const old=await lateScenario({...options,legacy:true});old.h.ready.dispatch(old.h.service,[old.h.row('LA').slot,old.h.row('LB').slot]);await old.h.flush();
 assert.equal(old.h.requests.length,2,'old3411 must reproduce the unwanted repair auction');assert.equal(old.h.nativeGam.length,0);
 const n=await lateScenario(options);n.h.ready.dispatch(n.h.service,[n.h.row('LA').slot,n.h.row('LB').slot]);await n.h.flush();
 assert.equal(n.h.requests.length,1);assert.equal(n.h.nativeGam.length,1);assert.deepEqual(n.h.nativeGam[0],[n.h.row('LA').slot,n.h.row('LB').slot]);
 const winner=n.cached||n.timely;
 assert.deepEqual(selected(n.h).hb_adid,[winner.adId]);assert.deepEqual(selected(n.h).hb_pb,winner.adserverTargeting.hb_pb);
 assert.deepEqual(selected(n.h).native_custom,winner.adserverTargeting.native_custom);
 assert(!adIds(selected(n.h)).includes(n.late.adId));assert.deepEqual(selected(n.h,'LB').hb_adid,[n.peer.adId]);
 assert.deepEqual(n.late,n.before,'temporary TTL masking leaves the native response unchanged');
 assert(n.h.ready.snapshot().events.some(row=>row.phase==='native-unadmitted-bid-masked'&&row.adId===n.late.adId));
});

test('a response included in the completed callback still wins using native values',async()=>{
 const n=await lateScenario({lateBeforeEnd:true});n.h.ready.dispatch(n.h.service,[n.h.row('LA').slot]);await n.h.flush();
 assert.equal(n.h.requests.length,1);assert.equal(n.h.nativeGam.length,1);assert.deepEqual(selected(n.h).hb_adid,[n.late.adId]);
 assert.deepEqual(selected(n.h).hb_pb,n.late.adserverTargeting.hb_pb);assert.deepEqual(n.late,n.before);
 assert(!n.h.ready.snapshot().events.some(row=>row.phase==='native-unadmitted-bid-masked'));
});

test('unadmitted late filtering does not grandfather an earlier cache permission',async()=>{
 const n=await lateScenario({cache:true});assert.equal(n.h.ready.targetingNative('native-N1').hb_adid[0],n.cached.adId);
 n.state.cacheValid=false;
 n.h.ready.dispatch(n.h.service,[n.h.row('LA').slot]);await n.h.flush();
 assert.equal(n.h.requests.length,1);assert.equal(n.h.nativeGam.length,1);assert.deepEqual(selected(n.h).hb_adid,[n.timely.adId]);
 assert(!adIds(selected(n.h)).includes(n.cached.adId));assert.deepEqual(n.late,n.before);
});

test('the scoped native predicate also excludes an owned read-only late response',async()=>{
 const n=await lateScenario({readOnlyLate:true});n.h.ready.dispatch(n.h.service,[n.h.row('LA').slot]);await n.h.flush();
 assert.equal(n.h.requests.length,1);assert.equal(n.h.nativeGam.length,1);assert.deepEqual(selected(n.h).hb_adid,[n.timely.adId]);
 assert.deepEqual(n.late,n.before);assert.equal(Object.getOwnPropertyDescriptor(n.late,'ttl').writable,false);
});

test('a synthetic read-only same-bidder response retains the safe repair limitation',async()=>{
 // Native reduction runs before its targeting predicate. An immutable highest
 // response cannot be masked to expose this bidder's lower candidate. The
 // supported pinned SDKs must separately prove writable own TTL descriptors;
 // this synthetic extension is deliberately not claimed as a solved case.
 const n=await lateScenario({readOnlyLate:true,sameBidder:true});
 n.h.ready.dispatch(n.h.service,[n.h.row('LA').slot]);await n.h.flush();
 assert.equal(n.h.requests.length,2,'retain safe repair instead of manufacturing a native winner');
 assert.equal(n.h.nativeGam.length,0,'no unadmitted immutable late winner is sent');
 assert.deepEqual(n.late,n.before);assert.equal(Object.getOwnPropertyDescriptor(n.late,'ttl').writable,false);
});

test('nested targeting restores the outer completed-auction scope',async()=>{
 const n=await lateScenario({injectDuringGetter:true});let nested=false;
 n.state.onGet=code=>{if(code==='native-N1'&&!nested){nested=true;assert.deepEqual(n.h.ready.targetingNative('native-N2').hb_adid,[n.peer.adId]);n.pool.get(code).push(n.late);}};
 n.h.ready.dispatch(n.h.service,[n.h.row('LA').slot,n.h.row('LB').slot]);await n.h.flush();
 assert(nested);assert.equal(n.h.requests.length,1);assert.equal(n.h.nativeGam.length,1);assert.deepEqual(selected(n.h).hb_adid,[n.timely.adId]);assert.deepEqual(n.late,n.before);
});

test('a throwing getter restores both TTL and temporary completed-auction scope',async()=>{
 const n=await lateScenario();n.state.throwNext=true;assert.deepEqual(n.h.ready.targetingNative('native-N1'),{});
 assert.deepEqual(n.late,n.before);const predicate=n.h.pb.getConfig('bidTargetingExclusion');
 assert.equal(predicate(n.late,[n.late]),true,'the completed-auction limit is scoped to the owned synchronous selection');
 assert.deepEqual(n.h.ready.targetingNative('native-N1').hb_adid,[n.timely.adId]);assert.deepEqual(n.late,n.before);
});
