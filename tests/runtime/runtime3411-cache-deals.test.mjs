import test from 'node:test';
import assert from 'node:assert/strict';
import {createAdBidCache3411} from '../../worker/runtime-3411/browser-bid-cache.mjs';

// Isolated cache admission checks. Native SDK precedence is separately exercised
// by unchanged original ZIPs and synthetic SSP transport in the browser matrix.
function fixture(){
 const code='native-owner',logical='Logical',handlers={},config={},contexts=new WeakMap(),slot={};
 const state={freshAllowed:true,freshCurrent:true};
 const options={logicalCode:value=>value===code?logical:null,sizes:()=>[[300,250]],currentAllows:()=>true,
  placementContext:()=>({pos:0,slot,path:'/123/logical',id:code,mode:'disabled',custom:null,gpid:null,mcm:false}),
  bidContext:bid=>contexts.get(bid),bidCurrent:bid=>bid.width===300&&bid.height===250&&(bid.auctionId!=='a2'||state.freshAllowed)};
 const cache=createAdBidCache3411({}, {version:'3.41.1',defaultEnabled:true,maxAgeSeconds:180,positions:[[logical,true]]},options);
 const pb={version:'v11.34.0',bidderSettings:{},setConfig:value=>Object.assign(config,value),getConfig:key=>config[key],onEvent:(name,fn)=>{handlers[name]=fn;},getAdserverTargetingForAdUnitCode:()=>({})};
 cache.install(pb);cache.consent(true,1);
 const bid=(id,auctionId,extra={})=>({adId:id,auctionId,requestId:id,adUnitCode:code,bidderCode:'pubmatic',mediaType:'banner',cpm:1,originalCpm:1,currency:'EUR',originalCurrency:'EUR',width:300,height:250,ttl:300,responseTimestamp:Date.now(),...extra});
 function complete(id,bids){
  cache.request([{code,mediaTypes:{banner:{sizes:[[300,250]]}},bids:[{bidder:'pubmatic'}]}],id);
  handlers.auctionInit({auctionId:id,adUnitCodes:[code]});handlers.bidRequested({auctionId:id,bidderCode:'pubmatic',bids:[{adUnitCode:code,auctionId:id,bidId:id,getFloor:()=>({floor:0,currency:'EUR'})}],gdprConsent:{gdprApplies:false}});
  for(const b of bids)contexts.set(b,{get current(){return b.auctionId!=='a2'||state.freshCurrent;},epoch:1,auctionId:id,nativeId:code,logicalId:logical});
  cache.auction([code],{[code]:{bids}},id,1);
 }
 const reserve=bid('unused-reserve','a1');complete('a1',[reserve]);
 return{cache,config,state,bid,reserve,complete,filter:()=>config.bidCacheFilterFunction(reserve)};
}
for(const cpm of [0,0.25])test('valid fresh deal at CPM '+cpm+' keeps priority over a higher cached reserve',()=>{
 const h=fixture(),fresh=h.bid('current-deal','a2',{cpm,dealId:'valid-deal'});h.complete('a2',[fresh]);assert.equal(h.cache.snapshot().status,'active');assert.equal(h.filter(),false);assert.equal(h.cache.snapshot().counters.filterRejections.deal,1);assert.equal(h.reserve.ttl,300);
});
test('an invalid-size fresh deal cannot veto an otherwise eligible cached reserve',()=>{
 const h=fixture();h.complete('a2',[h.bid('invalid-deal','a2',{dealId:'invalid-size',width:1,height:1,cpm:9})]);assert.equal(h.filter(),true);assert.equal(h.cache.snapshot().counters.filterRejections.deal,undefined);
});
for(const change of ['rule','owner','ttl'])test('fresh deal eligibility is rechecked after completion: '+change,()=>{
 const h=fixture(),fresh=h.bid('current-deal','a2',{dealId:'deal'});h.complete('a2',[fresh]);assert.equal(h.filter(),false);
 if(change==='rule')h.state.freshAllowed=false;
 if(change==='owner')h.state.freshCurrent=false;
 if(change==='ttl'){fresh.responseTimestamp=Date.now()-5000;fresh.ttl=2;}
 assert.equal(h.filter(),true,'stale completion flag must not veto the current cached candidate');assert.equal(h.reserve.ttl,300);
 if(change==='rule'){h.state.freshAllowed=true;assert.equal(h.filter(),false,'a current valid fresh deal regains its intentional priority');}
});

const invalidDeals=[
 ['whitespace deal',bid=>{bid.dealId=' \t ';}],
 ['numeric deal',bid=>{bid.dealId=123;}],
 ['object deal',bid=>{bid.dealId={};}],
 ['empty deal',bid=>{bid.dealId='';}],
 ['removed deal',bid=>{delete bid.dealId;}],
 ['null deal',bid=>{bid.dealId=null;}],
 ['negative CPM',bid=>{bid.cpm=-0.25;}],
 ['NaN CPM',bid=>{bid.cpm=NaN;}],
 ['infinite CPM',bid=>{bid.cpm=Infinity;}],
 ['negative infinite CPM',bid=>{bid.cpm=-Infinity;}],
 ['string CPM',bid=>{bid.cpm='0';}],
 ['removed native adId',bid=>{delete bid.adId;}],
 ['empty native adId',bid=>{bid.adId='';}],
 ['zero native adId',bid=>{bid.adId=0;}],
];
for(const [name,invalidate]of invalidDeals)for(const phase of ['at completion','after completion'])test(name+' cannot veto an eligible reserve '+phase,()=>{
 const h=fixture(),fresh=h.bid('current-deal','a2',{cpm:0,dealId:'valid-deal'});
 if(phase==='at completion')invalidate(fresh);
 h.complete('a2',[fresh]);
 if(phase==='after completion'){assert.equal(h.filter(),false);invalidate(fresh);}
 assert.equal(h.filter(),true,'only a currently deliverable fresh deal may veto the valid positive cached bid');
 assert.equal(h.reserve.ttl,300);
});
test('valid fresh zero CPM deal priority does not admit zero CPM into later cache reuse',()=>{
 const h=fixture(),fresh=h.bid('current-deal','a2',{cpm:0,dealId:'valid-deal'});h.complete('a2',[fresh]);assert.equal(h.filter(),false);
 h.complete('a3',[]);assert.equal(h.config.bidCacheFilterFunction(fresh),false);assert.equal(h.filter(),true,'ordinary positive reserve remains eligible in the next natural auction');
});
