import test from 'node:test';
import assert from 'node:assert/strict';
import {managedHarness} from '../support/managed-lifecycle-harness.mjs';
import {managedMonetizationSite} from './managed-monetization-site.mjs';
import {descriptor} from '../../.generated/runtime-3361-manifest.mjs';
import {previewInput} from '../../worker/runtime-3361/snapshot.mjs';
import {compileRuntime3361} from '../../worker/runtime-3361/compiler.mjs';
import {descriptor as parent} from '../../.generated/runtime-336-manifest.mjs';
import {previewInput as parentInput} from '../../worker/runtime-336/snapshot.mjs';
import {compileRuntime336} from '../../worker/runtime-336/compiler.mjs';
import {runtime336Source} from '../../scripts/prepare-runtime336.mjs';
import {runtime3361Source} from '../../scripts/prepare-runtime3361.mjs';

const site = () => managedMonetizationSite({enablePrebid:false,cache:false});
const stamp = '20261212_180000';
const source = compileRuntime3361(previewInput(site(),descriptor,stamp)).adsJs;
const previous = compileRuntime336(parentInput(site(),parent,stamp)).adsJs;
const harness = managedHarness(source,previous);
const strict = {minSeconds:30,minGapSeconds:30,minViewPct:50,exitViewPct:50,accumulateViewTime:false};

test('3.36.1 retains the registered parent and its distinct public runtime identity', async () => {
  const root = new URL('../..',import.meta.url).pathname;
  assert.equal((await runtime336Source(root)).codeSha256,'52a845c844853bfd66dc5200cae6eb288c310b014f09a1c4e7785ffed01dc615');
  assert.equal((await runtime3361Source(root)).codeSha256,descriptor.codeSha256);
  assert.notEqual(parent.codeSha256,descriptor.codeSha256);
  assert.equal(harness().api.inspect().runtimeVersion,'3.36.1');
  assert.doesNotMatch(source,/tessera|ad-runtime-3\.36\.0/i);
});

// Separate slotRequested from slotRenderEnded. The default harness acknowledges
// both together, concealing reuse of the previous creative's dwell and viewability.
function secondRequest({baseline=false,requireView=false,firstEmpty=false,hysteresis=false}={}) {
  const h = harness({baseline,defer:true,refresh:{...strict,requirePreviousViewable:requireView,...(hysteresis?{exitViewPct:10,accumulateViewTime:true}:{})}});
  const {node} = h.register(h.begin());
  const sent = [];
  const request = h.engine.request;
  h.engine.request = (slots,token,automatic,complete,preloaded) => {
    request(slots,token,automatic,complete,preloaded);
    assert.equal(slots.length,1);
    assert.equal(automatic,sent.length>0);
    h.owner.nativeOptions(token);
    sent.push(h.clock());
    h.emit('slotRequested',slots[0]);
    complete(true);
  };
  h.advance(0);
  const slot = h.requests[0].slots[0];
  const render = (empty=false) => h.emit('slotRenderEnded',slot,{isEmpty:empty,size:empty?null:[300,250]});
  const view = () => h.emit('impressionViewable',slot);
  render(firstEmpty);
  if(!firstEmpty) view();
  h.advance(31000);
  assert.equal(sent.length,2);
  assert.equal(h.requests[1].slots[0],slot);
  assert(sent[1]>=30000);
  return {h,node,sent,render,view};
}

test('3.36.0 control counts pending response time towards the next refresh', () => {
  const {h,sent,render} = secondRequest({baseline:true});
  h.advance(12000);
  const at = h.clock();
  render();
  h.advance(20000);
  assert.equal(sent.length,3);
  assert(sent[2]-at<20000);
});

for(const [name,options] of [
  ['standard banner',{}],
  ['viewable banner',{requireView:true}],
  ['previous empty response',{requireView:true,firstEmpty:true}],
  ['new empty response',{requireView:true,secondEmpty:true}],
]) test('3.36.1 starts a fresh interval after the second render for '+name, () => {
  const {h,sent,render,view} = secondRequest(options);
  h.advance(12000);
  const at = h.clock();
  render(options.secondEmpty);
  if(!options.secondEmpty) view();
  h.advance(29999);
  assert.equal(sent.length,2);
  h.advance(1001);
  assert.equal(sent.length,3);
  assert(sent[2]-at>=30000);
});

for(const requireView of [false,true]) test('3.36.1 never refreshes an unanswered request with requirePreviousViewable='+requireView, () => {
  const {h,sent} = secondRequest({requireView});
  h.advance(90000);
  assert.equal(sent.length,2);
});

test('an old viewability event before the next render cannot authorize that creative', () => {
  const {h,sent,render,view} = secondRequest({requireView:true});
  let observed = 0;
  h.engine.viewable = () => { observed++; };
  h.advance(3000);
  view();
  assert.equal(observed,0,'ignore a stale event while waiting for this response');
  h.advance(9000);
  render();
  h.advance(60000);
  assert.equal(sent.length,2);
  view();
  assert.equal(observed,1);
  h.advance(31000);
  assert.equal(sent.length,3);
});

test('a new creative between entry and exit thresholds must reach entry before accumulating dwell', () => {
  const {h,node,sent,render} = secondRequest({hysteresis:true});
  node.top = -175; // 30% of a 250 px slot remains visible.
  render();
  h.advance(40000);
  assert.equal(sent.length,2);
  node.top = -125;
  h.advance(29999);
  assert.equal(sent.length,2);
  h.advance(1001);
  assert.equal(sent.length,3);
});

for(const conflict of [true,false]) test('predefined GPT '+(conflict?'slot with the requested ID fails closed':'slot with an unrelated ID remains untouched'), () => {
  const h = harness();
  const foreign = {getSlotElementId:()=>conflict?'P1':'unrelated'};
  h.win.googletag.pubads().getSlots = () => [foreign];
  h.register(h.begin());
  h.advance(5000);
  const state = h.api.inspect();
  assert.equal(state.phase,conflict?'failed':'ready');
  if(conflict) {
    assert.equal(state.failure.code,'gpt-ownership-error');
    assert.equal(state.failure.reason,'gpt-slot-conflict');
  } else assert.equal(state.failure,null);
  assert.equal(h.requests.length,conflict?0:1);
  assert.equal(h.destroyed.length,0);
});

test('a later conflicting host invalidates a previously queued delivery', () => {
  const h = harness({defer:true});
  const page = h.begin();
  h.register(page);
  h.advance(500);
  const queued = h.requests[0];
  assert(h.owner.valid(queued.token));
  const foreign = {getSlotElementId:()=>'P2'};
  h.win.googletag.pubads().getSlots = () => [queued.slots[0],foreign];
  h.register(page,'P2');
  h.advance(500);
  assert.equal(h.api.inspect().failure.code,'gpt-ownership-error');
  assert.equal(h.api.inspect().failure.reason,'gpt-slot-conflict');
  assert.equal(h.dispatch(queued),false);
  assert.equal(h.wireLabels.length,0);
  h.api.disposePage(page);
  assert.deepEqual(h.destroyed,[queued.slots[0]]);
});

test('transparent ancestor blocks initial demand and resets continuous refresh dwell', () => {
  const h = harness({refresh:strict});
  const {node} = h.register(h.begin());
  const parent = node.parentElement = {nodeType:1,style:{opacity:'0'}};
  h.advance(5000);
  assert.equal(h.requests.length,0);
  parent.style.opacity = '1';
  h.advance(20000);
  assert.equal(h.requests.length,1);
  parent.style.opacity = '0';
  h.advance(40000);
  assert.equal(h.requests.length,1);
  parent.style.opacity = '1';
  h.advance(29999);
  assert.equal(h.requests.length,1);
  h.advance(1001);
  assert.equal(h.requests.length,2);
});

test('ancestor overflow clipping counts only the visible portion of the slot', () => {
  const h = harness({refresh:strict});
  const {node} = h.register(h.begin());
  let height = 124;
  node.parentElement = {
    nodeType:1,style:{overflow:'hidden',overflowY:'hidden',overflowX:'hidden'},
    clientWidth:300,get clientHeight(){return height;},clientTop:0,clientLeft:0,
    getBoundingClientRect:()=>({left:0,right:300,top:0,bottom:height,width:300,height}),
  };
  h.advance(40000);
  assert.equal(h.requests.length,1,'49.6% visibility cannot refresh');
  height = 125;
  h.advance(29999);
  assert.equal(h.requests.length,1);
  h.advance(1001);
  assert.equal(h.requests.length,2,'50% is sufficient for a new dwell interval');
});

test('horizontal and vertical clipping combine across nested ancestors', () => {
  const h = harness({refresh:strict});
  const {node} = h.register(h.begin());
  let width = 0;
  node.parentElement = {
    nodeType:1,style:{overflowX:'clip'},
    getBoundingClientRect:()=>({left:0,right:width,top:0,bottom:250,width,height:250}),
    parentElement:{
      nodeType:1,style:{overflowY:'auto'},
      getBoundingClientRect:()=>({left:0,right:300,top:0,bottom:200,width:300,height:200}),
    },
  };
  h.advance(5000);
  assert.equal(h.requests.length,0,'fully clipped container');
  width = 180;
  h.advance(40000);
  assert.equal(h.requests.length,1,'60% width and 80% height expose only 48% of the slot');
  width = 240;
  h.advance(31000);
  assert.equal(h.requests.length,2);
});

test('wrapper-hidden Sticky can still prefill and retry an empty response', () => {
  const h = harness({sticky:true,type:'BTF'});
  const {node} = h.register(h.begin());
  node.computedStyle = {visibility:'hidden'};
  h.advance(0);
  assert.equal(h.requests.length,1);
  h.emit('slotRenderEnded',h.requests[0].slots[0],{isEmpty:true,size:null});
  h.advance(31000);
  assert.equal(h.requests.length,1);
  assert.equal(h.owner.refreshCode('P1'),true);
  assert.equal(h.requests.length,2);
});
