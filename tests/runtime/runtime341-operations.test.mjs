import assert from 'node:assert/strict';import test from 'node:test';import {createAuctionOperations341} from '../../worker/runtime-341/browser-operations.mjs';
function fixture(){let consent={ready:true,epoch:1},blocked=new Set();const a={logicalId:'A',nativeId:'N1',generation:1,retired:false},b={logicalId:'B',nativeId:'N2',generation:2,retired:false};a.slot={id:'N1'};b.slot={id:'N2'};const slots=new Map([[a.slot,a],[b.slot,b]]),committed=[],cancelled=[];const operations=createAuctionOperations341({}, {identity:{forSlot:s=>slots.get(s),current:r=>!r.retired},consent:()=>consent,eligible:s=>blocked.has(s)?'visibility':'',commit:(s,v)=>committed.push([s,v]),cancel:(s,r)=>cancelled.push([s,r]),context:unit=>({sizes:unit.sizes,floor:unit.floor})});return {operations,a,b,committed,cancelled,blocked,setConsent:c=>consent=c,forgetSlot:slot=>slots.delete(slot)};}
test('reservations do not commit accounting; targeting cancellation preserves healthy peers and native statuses',()=>{
 const f=fixture(),op=f.operations.reserve([f.a.slot,f.b.slot],'refresh'),nativeBid={adUnitCode:'N1',status:'targetingSet'},sent=[];
 f.operations.stage(op,f.a.slot,{bid:nativeBid});f.operations.stage(op,f.b.slot,{origin:'fresh'});assert.equal(f.committed.length,0);f.blocked.add(f.a.slot);
 f.operations.handoff(op,[f.a.slot,f.b.slot],slots=>sent.push(slots));assert.deepEqual(sent,[[f.b.slot]]);assert.deepEqual(f.committed,[[f.b.slot,{origin:'fresh'}]]);assert.equal(nativeBid.status,'targetingSet');assert.equal(f.operations.snapshot().counters.handed,1);assert.equal(f.operations.snapshot().counters.cancelled,1);
});
test('same current N late response retains its original request epoch after a consent change and new auction',()=>{
 const f=fixture(),old=f.operations.reserve([f.a.slot],'refresh'),unit={code:'N1',sizes:[[300,250]],floor:1};f.operations.auction(old,'old',[unit]);f.operations.bidderRequest({auctionId:'old',bidderCode:'example',bids:[{adUnitCode:'N1',bidId:'r-old'}]});
 f.setConsent({ready:true,epoch:2});f.operations.finish(old,'consent');const current=f.operations.reserve([f.a.slot],'refresh');f.operations.auction(current,'new',[{...unit,floor:2}]);f.operations.bidderRequest({auctionId:'new',bidderCode:'example',bids:[{adUnitCode:'N1',bidId:'r-new'}]});
 const late={auctionId:'old',requestId:'r-old',adUnitCode:'N1',bidderCode:'example',status:'available'},before=structuredClone(late),ctx=f.operations.contextForBid(late);
 assert.equal(ctx.epoch,1);assert.equal(ctx.current,false);assert.equal(ctx.policy.floor,1);assert.deepEqual(late,before);const fresh=f.operations.contextForBid({...late,auctionId:'new',requestId:'r-new'});assert.equal(fresh.epoch,2);assert.equal(fresh.current,true);assert.equal(fresh.policy.floor,2);assert.equal(f.operations.contextForBid({...late,requestId:'r-new'}),null);
});
test('eligibility repeats at native handoff; slot retirement and native exceptions release locks without commit',()=>{
 const f=fixture(),op=f.operations.reserve([f.a.slot],'refresh');f.operations.stage(op,f.a.slot,{count:1});f.a.retired=true;assert.equal(f.operations.handoff(op,[f.a.slot],()=>assert.fail('retired handoff')),undefined);assert.equal(f.committed.length,0);
 f.a.retired=false;const next=f.operations.reserve([f.a.slot],'refresh');assert.throws(()=>f.operations.handoff(next,[f.a.slot],()=>{throw Error('native failed');}),/native failed/);assert.equal(f.committed.length,0);assert(f.operations.reserve([f.a.slot],'refresh'));
});
test('handed request waiting for native GPT CMP/network cannot be replayed by this operation',()=>{
 const f=fixture(),op=f.operations.reserve([f.a.slot],'refresh');let nativeCalls=0;f.operations.handoff(op,[f.a.slot],()=>{nativeCalls++;});f.operations.handoff(op,[f.a.slot],()=>{nativeCalls++;});assert.equal(nativeCalls,1);assert.equal(f.operations.snapshot().counters.handed,1);
});

test('a native throw after retirement preserves its original error without a stale slot lookup',()=>{
 const f=fixture(),op=f.operations.reserve([f.a.slot],'refresh');assert.throws(()=>f.operations.handoff(op,[f.a.slot],()=>{f.forgetSlot(f.a.slot);throw Error('native failed after retirement');}),/native failed after retirement/);assert.equal(f.operations.snapshot().counters.handed,0);assert.equal(f.operations.snapshot().counters.cancelled,1);f.operations.finish(op);assert.equal(f.operations.snapshot().operations.length,0);
});
