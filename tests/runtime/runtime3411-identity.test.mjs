import assert from 'node:assert/strict';import test from 'node:test';
import {createNativeIdentity3411} from '../../worker/runtime-3411/browser-identity.mjs';
function page(){const nodes=[];function node(id=''){const n={id,isConnected:true,nodeType:1,style:{},setAttribute(){},appendChild(child){child.parentNode=this;child.parentElement=this;nodes.push(child);},removeChild(child){child.isConnected=false;child.parentNode=null;}};nodes.push(n);return n;}const win={document:{getElementById:id=>nodes.find(n=>n.isConnected&&n.id===id)||null,createElement:()=>node()}};return {win,node};}
test('L/D/N are directional even when another saved logical ID equals an authored DOM ID',()=>{
 const p=page(),a=p.node('B'),b=p.node('C'),bridge=createNativeIdentity3411(p.win,{A:{domId:'B'},B:{domId:'C'}});
 const ar=bridge.create('A',a),br=bridge.create('B',b),as={getSlotElementId:()=>ar.nativeId},bs={getSlotElementId:()=>br.nativeId};bridge.bind(as,ar);bridge.bind(bs,br);
 assert.notEqual(ar.nativeId,'A');assert.notEqual(ar.nativeId,'B');assert.notEqual(ar.nativeId,br.nativeId);assert.equal(a.id,'B');assert.equal(b.id,'C');
 assert.equal(bridge.logicalForNative(ar.nativeId),'A');assert.equal(bridge.logicalForNative(br.nativeId),'B');assert.equal(bridge.forLogical('B'),br);assert.equal(bridge.codeForElement(ar.host),'A');assert.equal(bridge.forSlot(as),ar);assert(bridge.current(ar));
});
test('retired native generations cannot become current and original native bid objects remain unchanged',()=>{
 const p=page(),outer=p.node('D'),bridge=createNativeIdentity3411(p.win,{L:{domId:'D'}}),old=bridge.create('L',outer),slot={getSlotElementId:()=>old.nativeId};bridge.bind(slot,old);
 const bid={adUnitCode:old.nativeId,auctionId:'old',status:'targetingSet'};bridge.retire(old);outer.removeChild(old.host);const next=bridge.create('L',outer),nextSlot={getSlotElementId:()=>next.nativeId};bridge.bind(nextSlot,next);
 assert(!bridge.current(old));assert(bridge.current(next));assert.notEqual(old.nativeId,next.nativeId);assert.equal(bridge.forSlot(slot),old);assert.equal(bridge.logicalForNative(bid.adUnitCode),'L');assert.deepEqual(bid,{adUnitCode:old.nativeId,auctionId:'old',status:'targetingSet'});
 assert.throws(()=>bridge.bind({getSlotElementId:()=>next.nativeId},{...next}),/does not match/);
});
test('real getter and connected exact host are mandatory; no borrowed or fabricated getter proof',()=>{
 const p=page(),outer=p.node('D'),bridge=createNativeIdentity3411(p.win,{L:{domId:'D'}}),row=bridge.create('L',outer);
 assert.throws(()=>bridge.bind({getSlotElementId:()=> 'L'},row),/actual host/);bridge.bind({getSlotElementId:()=>row.nativeId},row);row.host.id='foreign';assert(!bridge.current(row));
});
test('an observer target disconnected before the next ownership scan has no logical lookup',()=>{
 const p=page(),outer=p.node('D'),bridge=createNativeIdentity3411(p.win,{L:{domId:'D'}}),row=bridge.create('L',outer);bridge.bind({getSlotElementId:()=>row.nativeId},row);
 assert.equal(bridge.codeForElement(row.host),'L');outer.removeChild(row.host);assert.equal(bridge.codeForElement(row.host),null);assert.equal(bridge.codeForElement(outer),null);
});
