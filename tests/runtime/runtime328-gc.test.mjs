/** Real GC proof is required in CI: run node --expose-gc --test this file. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {createTesseraRequestMetrics} from '../../worker/runtime-328/browser-request-metrics.mjs';
assert.equal(typeof globalThis.gc,'function','Run the mandatory328 retention proof with --expose-gc.');
const turn=()=>new Promise(resolve=>setImmediate(resolve));
async function collect(){for(let i=0;i<8;i++){await turn();globalThis.gc();await turn();}}

test('retired per-auction WeakMaps collect after130 completions even while native pool retains every bid',async()=>{
  const NativeWeakMap=globalThis.WeakMap,NativeWeakRef=globalThis.WeakRef,maps=[],proofs=[],nativePool=[];
  let metrics;
  try{
    globalThis.WeakMap=class extends NativeWeakMap{constructor(){super();maps.push(new NativeWeakRef(this));}set(key,value){proofs.push(new NativeWeakRef(value));return super.set(key,value);}};
    metrics=createTesseraRequestMetrics({performance:{now:()=>100}},{});metrics.consent(true,1);
    const stamp=Date.now();
    for(let auction=0;auction<130;auction++){
      const id='a'+auction,bids=Array.from({length:300},(_,i)=>({adId:id+'-'+i,adUnitCode:'P1',bidderCode:'pm',auctionId:id,cpm:1,responseTimestamp:stamp,ttl:300}));
      nativePool.push(...bids);metrics.auction(['P1'],{P1:{bids}},id,1,true);
    }
  }finally{globalThis.WeakMap=NativeWeakMap;}
  assert.equal(nativePool.length,39000);assert.equal(maps.length,130);
  const retained=metrics.snapshot();assert.equal(retained.retainedAuctions,64);assert.equal(retained.weakHandles,19200);assert.equal(retained.strongIdentities,4096);
  await collect();
  assert.equal(maps.slice(0,66).filter(ref=>ref.deref()).length,0,'Every retired map/value cycle must become unreachable');
  assert.equal(proofs.slice(0,66*300).filter(ref=>ref.deref()).length,0,'Retired immutable proof values are also collectible');
  assert.equal(maps.slice(66).filter(ref=>ref.deref()).length,64,'Active proof maps are retained by their own64-token lifecycle');
  metrics.consent(false,2);assert.equal(metrics.snapshot().weakHandles,0);assert.equal(metrics.snapshot().strongIdentities,0);
  await collect();assert.equal(maps.filter(ref=>ref.deref()).length,0,'Consent drop releases every proof map');
  assert.equal(proofs.filter(ref=>ref.deref()).length,0,'Consent drop releases every immutable proof value');
  assert.equal(nativePool[0].adId,'a0-0');assert.equal(nativePool.at(-1).adId,'a129-299','Native data stays strongly retained and unmodified');
});

test('short-lived proofs release their budget and values despite long-lived anchors and a retained native pool',async()=>{
  const NativeWeakMap=globalThis.WeakMap,NativeWeakRef=globalThis.WeakRef,realNow=Date.now,proofs=[],nativePool=[];
  let clock=realNow(),metrics;Date.now=()=>clock;
  try{
    globalThis.WeakMap=class extends NativeWeakMap{set(key,value){proofs.push({ref:new NativeWeakRef(value),short:key.ttl===2});return super.set(key,value);}};
    metrics=createTesseraRequestMetrics({performance:{now:()=>100}},{prebid:()=>true,code:()=> 'P1',readiness:()=>record});metrics.consent(true,1);
    for(let auction=0;auction<9;auction++){
      const id='anchor'+auction,bids=Array.from({length:4096},(_,i)=>({adId:id+'-'+i,adUnitCode:'P1',bidderCode:'pm',auctionId:id,cpm:1,responseTimestamp:clock,ttl:i===0?300:2}));
      for(const bid of bids)nativePool.push(bid);metrics.auction(['P1'],{P1:{bids}},id,1,true);
    }
    assert.equal(metrics.snapshot().weakHandles,32768);assert.equal(metrics.snapshot().incompleteAuctions,1);
    clock+=2000;
    const bid={adId:'legal-after-prune',adUnitCode:'P1',bidderCode:'pm',auctionId:'new',cpm:1,responseTimestamp:clock,ttl:60};nativePool.push(bid);
    metrics.auction(['P1'],{P1:{bids:[bid]}},'new',1,true);
    assert.equal(metrics.snapshot().weakHandles,9,'8 retained anchors plus the new legal primary remain');
    assert.equal(metrics.snapshot().incompleteAuctions,1,'The omitted long-lived anchor remains explicitly unknown');
    clock+=300000;metrics.auction(['P1'],{P1:{bids:[{...bid,adId:'fresh',auctionId:'latest',responseTimestamp:clock}]}},'latest',1,true);
    assert.equal(metrics.snapshot().weakHandles,1);assert.equal(metrics.snapshot().incompleteAuctions,0);
  }finally{globalThis.WeakMap=NativeWeakMap;Date.now=realNow;}
  await collect();assert.equal(proofs.filter(value=>value.short&&value.ref.deref()).length,0,'Expired WeakMap values collect even though native keys remain strongly retained');
  assert.equal(nativePool.length,36865);
});

test('a weakly collected needed object produces unknown without losing confirmed-none semantics',()=>{
  const NativeWeakRef=globalThis.WeakRef;let metrics;
  const values={hb_adid:'lost',hb_bidder:'pm'},record={completed:true,epoch:1,auctionId:'a',allowed:{lost:Date.now()+59000}};
  try{
    globalThis.WeakRef=class{deref(){return undefined;}};
    metrics=createTesseraRequestMetrics({performance:{now:()=>100}},{prebid:()=>true,code:()=> 'P1',readiness:()=>record});
    metrics.consent(true,1);metrics.auction(['P1'],{P1:{bids:[{adId:'lost',adUnitCode:'P1',bidderCode:'pm',auctionId:'a',cpm:1,responseTimestamp:Date.now(),ttl:60}]}},'a',1,true);
  }finally{globalThis.WeakRef=NativeWeakRef;}
  const slot={getTargeting:key=>values[key]?[values[key]]:[],setConfig({targeting}){Object.assign(values,targeting);}},service={getTargeting:()=>[]};
  assert.doesNotThrow(()=>metrics.before(service,[slot]));assert.equal(values.aq_bid_origin,null);assert.equal(metrics.snapshot().weakMissing,true);
  delete values.hb_adid;delete values.hb_bidder;metrics.before(service,[slot]);assert.equal(values.aq_bid_origin,'none');
});
