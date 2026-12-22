import test from 'node:test';
import assert from 'node:assert/strict';
import {createReadiness3411} from '../../worker/runtime-3411/browser-readiness.mjs';

// These controlled public SDK/CMP surfaces test refusal boundaries. The native
// cache driver separately executes unchanged actual SDKs and generated ZIPs.
async function exercise({kind='invalid',sameReference=true,throwDuringTargeting=false}={}){
 let consentHooks;const policy={allowed:true};
 const tasks=new Map(),listeners=new Map(),native=new Map(),contexts=new Map(),config={};let timer=0,callbacks=0;const observedTtls=[];
 const win={setTimeout(fn,delay){const id=++timer;tasks.set(id,{fn,delay});return id;},clearTimeout:id=>tasks.delete(id)};
 const bid={adId:'actual-bid',requestId:'actual-request',auctionId:'actual-auction',adUnitCode:'native-owner',bidderCode:'pubmatic',cpm:9,width:kind==='valid'?300:1,height:250,ttl:120,responseTimestamp:Date.now(),status:undefined};
 native.set(bid.adId,sameReference?bid:{...bid});
 if(kind!=='unbound')contexts.set(bid,{current:true,epoch:1,auctionId:'actual-auction',nativeId:kind==='wrong-slot'?'other-native':'native-owner'});
 if(kind==='accessor')Object.defineProperty(bid,'ttl',{get:()=>120,enumerable:true});
 if(kind==='readonly')Object.defineProperty(bid,'ttl',{value:120,writable:false,enumerable:true});
 const pb={getConfig:key=>config[key],setConfig:fields=>Object.assign(config,fields),onEvent(name,fn){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},offEvent(name,fn){listeners.get(name)?.delete(fn);},
  getBidResponseByAdId:id=>native.get(id),getBidResponsesForAdUnitCode:()=>({bids:kind==='malformed'?{}:[bid]}),getAdserverTargetingForAdUnitCode:()=>{observedTtls.push(bid.ttl);if(throwDuringTargeting)throw Error('controlled native getter error');return {};},
  requestBids(input){for(const fn of listeners.get('auctionInit')||[])fn({auctionId:input.auctionId});input.bidsBackHandler({'native-owner':{bids:kind==='malformed'?{}:[bid]}},false,input.auctionId);}};
 win.pbjs=pb;
 const ready=createReadiness3411(win,{sdk:{owns:value=>value===pb,ensure:()=>Promise.resolve({status:'ready',pb}),snapshot:()=>({})},
  auctionId:()=> 'actual-auction',nativeUnits:units=>units,rawRequest:(value,input)=>value.requestBids(input),
  operations:{capture(){},bidderRequest(){},contextForBid:value=>contexts.get(value),snapshot:()=>({})},
  auctionTimeout:{resolve:()=>({timeoutMs:500}),started:()=>({failsafeMs:1000})},
  lifecycleFactory(_win,hooks){consentHooks=hooks;return{start(){hooks.accept({gdprApplies:false},true);},validate:()=>true,consume:()=>true,snapshot:()=>({ready:true})};},
  cacheExtend:(_pb,_code,candidate)=>candidate,
  bidCurrent:value=>policy.allowed&&value.width===300&&value.height===250});
 const before={...bid};ready.request(pb,{adUnits:[{code:'native-owner',mediaTypes:{banner:{sizes:[[300,250]]}},bids:[]}],bidsBackHandler(){callbacks++;}});
 for(let round=0;round<16;round++){await Promise.resolve();for(const[id,task]of [...tasks])if(task.delay===0){tasks.delete(id);task.fn();}}
 return{bid,before,callbacks,snapshot:ready.snapshot(),observedTtls,ready,pb,policy,invalidate:()=>consentHooks.invalidate()};
}

test('owned invalid native responses are masked only during synchronous native targeting',async()=>{
 const h=await exercise();assert.equal(h.callbacks,1);assert.equal(h.bid.ttl,h.before.ttl);assert.deepEqual(h.observedTtls,[0]);
 const{ttl,...after}=h.bid,{ttl:original,...before}=h.before;assert.deepEqual(after,before);
 const events=h.snapshot.events.filter(row=>row.phase==='native-invalid-bid-masked');assert.equal(events.length,1);assert.equal(events[0].originalTtl,original);
 assert(!h.snapshot.events.some(row=>/render|handoff/.test(row.phase)));
});
for(const kind of ['valid','unbound','wrong-slot','readonly','accessor','malformed'])test('native TTL is preserved for '+kind+' responses',async()=>{
 const h=await exercise({kind});assert.equal(h.callbacks,1);assert.deepEqual(h.bid,h.before);assert(!h.snapshot.events.some(row=>row.phase==='native-invalid-bid-masked'));
});
test('an SDK response clone cannot authorize changing a different native object',async()=>{
 const h=await exercise({sameReference:false});assert.equal(h.callbacks,1);assert.deepEqual(h.bid,h.before);assert(!h.snapshot.events.some(row=>row.phase==='native-invalid-bid-masked'));
});

test('a throwing native targeting getter cannot leave the bid TTL masked',async()=>{
 const h=await exercise({throwDuringTargeting:true});assert.equal(h.callbacks,1);assert.deepEqual(h.observedTtls,[0]);assert.deepEqual(h.bid,h.before);
});

test('nested targeting restores TTL in LIFO order without releasing the outer mask',async()=>{
 const h=await exercise({kind:'valid'});h.policy.allowed=false;let nested=false;const observations=[];
 h.pb.getAdserverTargetingForAdUnitCode=()=>{observations.push(h.bid.ttl);if(!nested){nested=true;h.ready.targetingNative('native-owner');assert.equal(h.bid.ttl,0,'inner return must keep the outer mask');}return {};};
 h.ready.targetingNative('native-owner');assert.deepEqual(observations,[0,0]);assert.equal(h.bid.ttl,h.before.ttl);assert.equal(h.bid.status,h.before.status);
});
test('consent invalidation during native targeting restores TTL and keeps the old context unusable',async()=>{
 const h=await exercise({kind:'valid'});h.policy.allowed=false;
 h.pb.getAdserverTargetingForAdUnitCode=()=>{assert.equal(h.bid.ttl,0);h.invalidate();return {};};
 assert.deepEqual(h.ready.targetingNative('native-owner'),{});assert.equal(h.bid.ttl,h.before.ttl);assert.equal(h.ready.snapshot().consent.ready,false);assert.deepEqual(h.ready.targetingNative('native-owner'),{});
});
