/** Functional contracts against the readiness functions in actual generated output. */
import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {parse} from 'acorn';
const fixtureDirectory=new URL('../../.generated/runtime338-cmp/',import.meta.url);
const manifest=JSON.parse(readFileSync(new URL('manifest.json',fixtureDirectory),'utf8'));
function sourceFunction(source,name){const found=[];(function walk(node){if(!node||typeof node!=='object')return;if(node.type==='FunctionDeclaration'&&node.id?.name===name)found.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);})(parse(source,{ecmaVersion:2015}));assert.equal(found.length,1,name);return source.slice(found[0].start,found[0].end);}
function harness(profile){
 const source=readFileSync(new URL(profile.files.js.file,fixtureDirectory),'utf8');
 let now=100000,serial=0,uuid=0;const timers=new Map(),sent=[],auctions=[],callbacks=[],events=new Map(),removed=[],discarded=[],applied=[];
 const win={crypto:{randomUUID:()=>`00000000-0000-4000-8000-${String(++uuid).padStart(12,'0')}`},setTimeout:(fn,delay=0)=>{const id=++serial;timers.set(id,{fn,at:now+delay});return id;},clearTimeout:id=>timers.delete(id),addEventListener(){},removeEventListener(){}};
 const lifecycle={capture:()=>({valid:true}),valid:lease=>lease.valid,alive:()=>true};
 function api(data=null){let current=data,count=0;const listeners=new Map(),history=[];const fn=(command,version,callback,id)=>{if(command==='addEventListener'){listeners.set(++count,callback);history.push(callback);if(current)callback({...current,listenerId:count},true);}else if(command==='removeEventListener'){removed.push(id);callback(listeners.delete(id));}};return {fn,emit(value,stale=false){current=value;for(const[id,callback]of listeners)callback({...value,listenerId:id},true);if(stale)for(const callback of history)callback({...value,listenerId:1},true);},listeners};}
 const first=api();win.__tcfapi=first.fn;
 const pb={setConfig(){},getConfig(){return null;},onEvent:(type,fn)=>events.set(type,fn),offEvent:(type,fn)=>{if(events.get(type)===fn)events.delete(type);},getAdserverTargetingForAdUnitCode:()=>pb.targeting||{},requestBids(input){auctions.push(input);events.get('auctionInit')?.({auctionId:input.auctionId});callbacks.push(input.bidsBackHandler);}};
 const DateClock=class extends Date{static now(){return now;}};
 const code=['createAdAuctionId','createConsentLifecycle','createAdReadiness'].filter(name=>source.includes('function '+name+'(')).map(name=>sourceFunction(source,name)).join('\n')+'\ncreateAdReadiness';
 const create=vm.runInNewContext(code,{Date:DateClock,Set,Map,WeakMap,WeakSet,Object,Array,Number,String,JSON,Math,Error,Uint8Array,isFinite,_adLifecycle:lifecycle});
 const options={rawRequest:(value,input)=>value.requestBids(input),rawDispatch:(service,slots)=>sent.push(...slots),discard:codes=>discarded.push(...codes),clear(){},apply:(slot,values)=>applied.push({...values}),code:slot=>slot.id,alive:()=>true,auctionTimeout:{resolve:input=>({timeoutMs:input.timeout||800}),started:()=>({failsafeMs:1300})}};
 const ready=create(win,options);
 function advance(ms=0){const end=now+ms;let count=0;while(true){const row=[...timers].filter(([,r])=>r.at<=end).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!row)break;assert(++count<10000,'Unbounded timers');now=row[1].at;timers.delete(row[0]);row[1].fn();}now=end;}
 const decision=kind=>({gdprApplies:kind==='outside'?false:true,cmpStatus:'loaded',eventStatus:'useractioncomplete',tcString:kind==='reject'?'reject-fixture':'accept-fixture',purpose:{consents:{1:kind!=='reject'}}});
 return {profile,source,win,pb,ready,api,first,advance,decision,sent,auctions,callbacks,removed,discarded,applied,now:()=>now};
}
for(const profile of manifest.profiles){
 test(profile.name+': actual generated pending gate has no timeout permission; late actual decision dispatches once',()=>{
  const h=harness(profile),slot={id:profile.code};h.ready.dispatch({},[slot]);for(let i=0;i<7;i++){h.first.emit({gdprApplies:true,cmpStatus:'loading'});h.advance(5000);}assert.equal(h.sent.length,0);assert.equal(h.auctions.length,0);assert.equal(h.ready.snapshot().consentLifecycle.stalled,true);h.first.emit(h.decision('reject'));h.advance();assert.equal(h.sent.length,1);h.advance(5000);assert.equal(h.sent.length,1);
 });
 test(profile.name+': user choosing beyond threshold remains user-decision and resumes real false scope',()=>{
  const h=harness(profile);h.first.emit({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown'});h.ready.dispatch({},[{id:profile.code}]);h.advance(35000);const health=h.ready.snapshot().consentLifecycle;assert.equal(health.phase,'user-decision');assert.equal(health.stalled,false);assert.equal(h.sent.length,0);h.first.emit(h.decision('outside'));h.advance();assert.equal(h.sent.length,1);
 });
 test(profile.name+': replacement before any native consumer follows explicit operator mode',()=>{
  const h=harness(profile),next=h.api(h.decision('outside'));h.ready.dispatch({},[{id:profile.code}]);h.win.__tcfapi=next.fn;h.advance(500);assert.equal(h.sent.length,profile.mode==='recover'?1:0);h.first.emit(h.decision('outside'),true);h.advance();assert.equal(h.sent.length,profile.mode==='recover'?1:0);
 });
 test(profile.name+': immediate replacement after scheduling readiness cannot reach native dispatch',()=>{
  const h=harness(profile);h.first.emit(h.decision('outside'));h.ready.dispatch({},[{id:profile.code}]);h.win.googletag={apiReady:true};h.win.__tcfapi=h.api(h.decision('reject')).fn;h.advance();assert.equal(h.sent.length,0);assert.equal(h.ready.snapshot().consentLifecycle.reloadRequired,true);h.first.emit(h.decision('outside'),true);h.advance(1000);assert.equal(h.sent.length,0);
 });
 test(profile.name+': post-native replacement locks old callbacks and queued targeting',()=>{
  const h=harness(profile);h.first.emit(h.decision('outside'));h.ready.dispatch({},[{id:profile.code}]);h.advance();assert.equal(h.sent.length,1);h.win.__tcfapi=h.api(h.decision('reject')).fn;h.ready.dispatch({},[{id:'next'}]);h.first.emit(h.decision('outside'),true);h.advance(1000);assert.equal(h.sent.length,1);if(profile.prebid)assert.deepEqual({...h.ready.targeting(profile.code)},{});assert.equal(h.ready.snapshot().consentLifecycle.reloadRequired,true);
 });
 test(profile.name+': passive snapshots block an API identity change without CMP side effects',()=>{
  const h=harness(profile);h.first.emit(h.decision('accept'));h.ready.whenConsent(()=>{});h.advance();const epoch=h.ready.snapshot().consent.epoch,next=h.api(h.decision('reject'));h.win.__tcfapi=next.fn;const snapshot=h.ready.snapshot();assert.equal(snapshot.consentLifecycle.apiChanged,true);assert.equal(snapshot.consentLifecycle.ready,false);assert.equal(snapshot.consent.ready,false);assert.equal(snapshot.consent.epoch,epoch);assert.equal(next.listeners.size,0,'Debug snapshot must not rebind CMP');
 });
 test(profile.name+': completed genuine Reject is not inferred Accept',()=>{
  const h=harness(profile);h.first.emit(h.decision('reject'));let state;h.ready.whenConsent(value=>{state=value;});h.advance();assert.equal(state.ready,true);assert.equal(h.ready.snapshot().consentLifecycle.ready,true);assert.equal(h.auctions.length,0);
 });
 if(profile.prebid)test(profile.name+': generated Outstream guard blocks direct and deferred video rendering before the CMP poll',()=>{
  for(const path of ['direct','deferred']){
   const h=harness(profile);h.first.emit(h.decision('accept'));h.ready.whenConsent(()=>{});h.advance();let originalCalls=0,bootstraps=0,capture;const queued=[];
   const bid={adId:'video-fixture',adUnitCode:profile.code,mediaType:'video',responseTimestamp:h.now(),ttl:120,width:640,height:360,renderer:{push:callback=>queued.push(callback)}};
   const pb={renderAd(){originalCalls++;bid.renderer.push(()=>bootstraps++);},onEvent:(type,callback)=>{if(type==='bidResponse')capture=callback;},getBidResponses:()=>({[profile.code]:{bids:[bid]}})};
   const Clock=class extends Date{static now(){return h.now();}},install=vm.runInNewContext('('+sourceFunction(h.source,'installOutstreamRenderGuard')+')',{Date:Clock,Object,Array,Number,String});
   install(pb,{codes:[profile.code],consent:()=>h.ready.snapshot().consent,authorized:(code,id)=>code===profile.code&&id==='video-fixture'});capture(bid);
   if(path==='deferred'){pb.renderAd({},bid.adId);assert.equal(originalCalls,1);assert.equal(queued.length,1);}
   h.win.__tcfapi=h.api(h.decision('reject')).fn;
   if(path==='direct'){pb.renderAd({},bid.adId);assert.equal(originalCalls,0);}else{queued[0]();assert.equal(bootstraps,0);}
  }
 });
 if(profile.managed)test(profile.name+': disposed managed consent work is neither queued nor requeued',()=>{
  for(const phase of ['already-invalid','invalidated-scheduled']){
   const h=harness(profile);let calls=0;const callback=()=>calls++;callback.managedLease={valid:phase!=='already-invalid'};
   if(phase==='invalidated-scheduled')h.first.emit(h.decision('outside'));
   h.ready.whenConsent(callback);callback.managedLease.valid=false;
   if(phase==='invalidated-scheduled')h.first.emit({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown'});
   h.advance();assert.equal(calls,0);assert.equal(h.ready.snapshot().resources.pendingConsentCallbacks,0);
  }
 });
 if(profile.prebid)test(profile.name+': native auction callback canceled by same-API pending decision cannot target dispatch',()=>{
  const h=harness(profile),slot={id:profile.code};h.first.emit(h.decision('accept'));h.win.pbjs=h.pb;h.ready.request(h.pb,{adUnits:[{code:profile.code,bids:[]}],timeout:800,bidsBackHandler:()=>h.ready.dispatch({},[slot])});h.advance();assert.equal(h.auctions.length,1);const auction=h.auctions[0];h.first.emit({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown'});assert.equal(h.sent.length,0);h.pb.targeting={hb_adid:'old-ad'};h.callbacks[0]({[profile.code]:{bids:[{auctionId:auction.auctionId,adUnitCode:profile.code,cpm:2,adId:'old-ad',ttl:120,responseTimestamp:h.now()}]}},false,auction.auctionId);h.advance(35000);assert.equal(h.sent.length,0);h.first.emit(h.decision('reject'));h.advance();assert.equal(h.sent.length,1);assert(h.applied.every(row=>!row.hb_adid));
 });
}
