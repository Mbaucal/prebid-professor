import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
// Regression cases from the independent placement cache review; synthetic
// admission isolates immutable evidence from actual adapter-wire coverage.
const source=readFileSync(new URL('../../worker/runtime-329/browser-bid-cache.mjs',import.meta.url),'utf8');
function make(){
 const clock={now:1700000000000};
 const config={},events=Object.create(null),requests=Object.create(null),slots=Object.create(null),owned=Object.create(null);
 for(const code of ['P1','P2']){
  slots[code]={id:code};
  owned[code]={pos:1,slot:slots[code],path:'/123/site/'+code,id:code,mode:'auto',custom:null,gpid:null,mcm:false};
 }
 const sandbox=vm.createContext({Date:{now:()=>clock.now}});
 vm.runInContext(source.replace('export function createTesseraBidCache(','function createTesseraBidCache('),sandbox);
 const options={sizes:()=>[[300,250]],currentAllows:()=>true,floorsRequired:false,floorOwnedBidders:[],placementContext:code=>owned[code]&&{...owned[code]}};
 const cache=sandbox.createTesseraBidCache({}, {version:'3.29.0',defaultEnabled:true,maxAgeSeconds:60,positions:[['P1',true],['P2',true]]},options);
 let nativeTarget=()=>({});
 const pb={version:'v11.34.0',bidderSettings:{},setConfig:v=>Object.assign(config,v),getConfig:k=>config[k],onEvent:(name,fn)=>events[name]=fn,getAdserverTargetingForAdUnitCode:code=>nativeTarget(code)};
 cache.install(pb);cache.consent(true,1);
 const response=(id,code='P1',bidder='openx',auctionId='a1')=>({adId:id,adUnitCode:code,auctionId,bidderCode:bidder,cpm:4,originalCpm:4,currency:'EUR',originalCurrency:'EUR',width:300,height:250,mediaType:'banner',ttl:300,responseTimestamp:clock.now});
 const native=(id,code,bidder)=>({adUnitCode:code,auctionId:id,mediaTypes:{banner:{sizes:[[300,250]],pos:owned[code]?.pos??1}},ortb2:{source:{tid:'source-'+id}},ortb2Imp:{ext:{tid:'imp-'+id,gpid:'/123/site/'+code,data:{adserver:{name:'gam',adslot:'/123/site/'+code}}}},getFloor:()=>({floor:0,currency:'EUR'})});
 function complete(id,bids=[],modify=()=>{},extra=()=>{}){
  const codes=['P1','P2'];
  cache.request(codes.map(code=>({code,bids:['openx','openx_alias'].map(bidder=>({bidder}))})),id);
  events.auctionInit({auctionId:id,adUnitCodes:codes});
  requests[id]=Object.create(null);
  for(const bidder of ['openx','openx_alias']){
   const reqs=codes.map(code=>{const bid=native(id,code,bidder);modify(bid,bidder,code);requests[id][code+':'+bidder]=bid;return bid;});
   const request={auctionId:id,bidderCode:bidder,bids:reqs,gdprConsent:{gdprApplies:true,consentString:'synthetic-stable-consent'}};
   events.bidRequested(request);extra(request);
  }
  cache.auction(codes,Object.fromEntries(codes.map(code=>[code,{bids:bids.filter(b=>b.adUnitCode===code)}])),id,1);
 }
 const target=bid=>({hb_adid:bid.adId,hb_bidder:bid.bidderCode,hb_pb:'4.00'});
 const active=()=>{assert.equal(cache.snapshot().status,'active');assert.equal(config.useBidCache,true);};
 return {clock,cache,pb,config,events,requests,slots,owned,response,complete,target,active,setNative:fn=>nativeTarget=fn};
}
test('TID-only changes preserve cache admission and original request identity',()=>{
 const h=make(),old=h.response('old');h.complete('a1',[old]);h.complete('a2');
 const native=h.requests.a1['P1:openx'];const before=JSON.stringify(native);
 assert.equal(h.cache.filter(old),true);
 h.requests.a2['P1:openx'].ortb2.source.tid='changed-source-only';h.requests.a2['P1:openx'].ortb2Imp.ext.tid='changed-imp-only';
 assert.equal(h.cache.filter(old),true);assert.equal(JSON.stringify(native),before);h.active();
 return {oldSourceTid:native.ortb2.source.tid,oldImpTid:native.ortb2Imp.ext.tid};
});
test('changed native placement rejects only affected alias and slot',()=>{
 const h=make(),base=h.response('base'),alias=h.response('alias','P1','openx_alias'),other=h.response('other','P2');h.complete('a1',[base,alias,other]);
 h.complete('a2',[],(bid,bidder,code)=>{if(code==='P1'&&bidder==='openx_alias')bid.ortb2Imp.ext.gpid='new-alias-placement';});
 assert.equal(h.cache.filter(base),true);assert.equal(h.cache.filter(alias),false);assert.equal(h.cache.filter(other),true);h.active();
 return h.cache.snapshot().counters.filterRejections;
});
test('mutating old admitted object cannot rewrite immutable placement evidence',()=>{
 const h=make(),old=h.response('old');h.complete('a1',[old]);h.complete('a2',[],(bid,bidder,code)=>{if(code==='P1'&&bidder==='openx')bid.ortb2Imp.ext.gpid='changed';});
 h.requests.a1['P1:openx'].ortb2Imp.ext.gpid='changed';
 assert.equal(h.cache.filter(old),false);h.active();return h.cache.snapshot().counters.filterRejections;
});
test('mutating current admitted object cannot forge a matching earlier placement',()=>{
 const h=make(),old=h.response('old');h.complete('a1',[old]);h.complete('a2',[],(bid,bidder,code)=>{if(code==='P1'&&bidder==='openx')bid.mediaTypes.banner.pos=3;});
 h.requests.a2['P1:openx'].mediaTypes.banner.pos=1;
 assert.equal(h.cache.filter(old),false);h.active();return h.cache.snapshot().counters.filterRejections;
});
test('conflicting repeated evidence is unknown only for the exact bidder',()=>{
 const h=make(),base=h.response('base'),alias=h.response('alias','P1','openx_alias');h.complete('a1',[base,alias]);
 h.complete('a2',[],()=>{},request=>{if(request.bidderCode==='openx'){const repeated=structuredClone({...request,bids:request.bids.map(b=>({...b,getFloor:undefined}))});repeated.bids[0].ortb2Imp.ext.gpid='conflicting';h.events.bidRequested(repeated);}});
 assert.equal(h.cache.filter(base),false);assert.equal(h.cache.filter(alias),true);h.active();return h.cache.snapshot().counters.filterRejections;
});
test('live pos-only resize after native selection refreshes targeting without disabling cache',()=>{
 const h=make(),old=h.response('old'),other=h.response('other','P2'),fresh=h.response('fresh','P1','openx','a2');h.complete('a1',[old,other]);h.complete('a2',[fresh]);
 assert.equal(h.cache.filter(old),true);const selected=h.target(old);h.owned.P1.pos=3;
 h.setNative(code=>code==='P1'?h.target(fresh):h.target(other));
 const allowed={fresh:h.clock.now+59000};const map=h.cache.extend(h.pb,'P1',selected,allowed);
 assert.equal(map.hb_adid,'fresh');assert.equal(allowed.old,undefined);assert.equal(h.cache.filter(other),true);h.active();
 return {selectedBeforeResize:selected.hb_adid,selectedAfterResize:map.hb_adid,allowed:Object.keys(allowed),rejections:h.cache.snapshot().counters.filterRejections};
});
test('same-size resize between auctions invalidates old cached bids for changed position only',()=>{
 const h=make(),old=h.response('old'),other=h.response('other','P2');h.complete('a1',[old,other]);h.owned.P1.pos=3;h.complete('a2');
 assert.equal(h.cache.filter(old),false);assert.equal(h.cache.filter(other),true);h.active();return h.cache.snapshot().counters.filterRejections;
});
test('missing owned context and hostile scalar accessor fail closed without invoking getter',()=>{
 const h=make(),old=h.response('old'),other=h.response('other','P2');h.complete('a1',[old,other]);let calls=0;
 h.complete('a2',[],(bid,bidder,code)=>{if(code==='P1'&&bidder==='openx')Object.defineProperty(bid.ortb2Imp.ext,'gpid',{get(){calls++;return 'secret';},enumerable:true});});
 assert.equal(h.cache.filter(old),false);assert.equal(calls,0);assert.equal(h.cache.filter(other),true);h.active();
 const missing=make(),a=missing.response('missing');missing.owned.P1=null;missing.complete('a1',[a]);missing.complete('a2');assert.equal(missing.cache.filter(a),false);missing.active();
 return {getterCalls:calls,rejections:h.cache.snapshot().counters.filterRejections,missing:missing.cache.snapshot().counters.filterRejections};
});
test('adserver tuple mutation is detected at target time without erasing other admissions',()=>{
 const h=make(),old=h.response('old'),other=h.response('other','P2');h.complete('a1',[old,other]);h.complete('a2');
 assert.equal(h.cache.filter(old),true);h.requests.a2['P1:openx'].ortb2Imp.ext.data.adserver.adslot='/123/other';
 assert.equal(h.cache.filter(old),false);assert.equal(h.cache.filter(other),true);h.active();return h.cache.snapshot().counters.filterRejections;
});
test('physical slot replacement after fresh request invalidates stale live context',()=>{
 const h=make(),old=h.response('old'),other=h.response('other','P2');h.complete('a1',[old,other]);h.complete('a2');
 h.owned.P1.slot={id:'P1'};assert.equal(h.cache.filter(old),false);assert.equal(h.cache.filter(other),true);h.active();return h.cache.snapshot().counters.filterRejections;
});

test('native default-GPID policy changes invalidate older bids even if a publisher keeps the same scalar FPD',()=>{
  const h=make(),old=h.response('old'),other=h.response('other','P2');h.complete('a1',[old,other]);
  h.owned.P1.mode='no-default';h.complete('a2');
  assert.equal(h.cache.filter(old),false);assert.equal(h.cache.filter(other),true);h.active();
});
