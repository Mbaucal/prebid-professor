import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {managedHarness, functionSource} from '../support/managed-lifecycle-harness.mjs';
import {descriptor} from '../../.generated/runtime-336-manifest.mjs';
import {previewInput} from '../../worker/runtime-336/snapshot.mjs';
import {compileRuntime336} from '../../worker/runtime-336/compiler.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {runtime3354Source} from '../../scripts/prepare-runtime3354.mjs';
import {runtime336Source} from '../../scripts/prepare-runtime336.mjs';

const snapshot = bidCacheSite({cache:{enabled:true,maxBidAgeSeconds:60}});
const source = compileRuntime336(previewInput(snapshot,descriptor,'20261212_120000')).adsJs;
const harness = managedHarness(source);
const strict = {exitViewPct:50, minViewPct:50, minSeconds:30, accumulateViewTime:false};
function position(opts={}) {
  const h = harness({refresh:strict, ...opts});
  const width = id => h.doc.getElementById(id).width;
  h.engine.containerSignature = id => width(id) >= 728 ? 'wide' : width(id) >= 300 ? 'small' : 'empty';
  h.engine.containerBlocked = id => width(id) < 300;
  h.engine.sizes = id => !h.engine.containerBlocked(id);
  const tracking = new Set();
  let observerCount=0;
  h.win.ResizeObserver = class {
    constructor(callback){ h.resize=callback; observerCount++; }
    observe(element){ tracking.add(element); }
    unobserve(element){ assert(tracking.delete(element)); }
    disconnect(){ assert.equal(tracking.size,0); observerCount--; }
  };
  const page = h.begin(), {node,handle} = h.register(page);
  return Object.assign(h,{node,handle,page,tracking,count:()=>observerCount});
}

test('3.36.0 has its own registered inputs, neutral output and unchanged parent hash', async () => {
  const root = new URL('../..',import.meta.url).pathname;
  assert.equal((await runtime3354Source(root)).codeSha256, '26df1eda754be0d2a27d4014b37fd5910372949931c0bf5b8297fa44ef6dfa9b');
  assert.equal((await runtime336Source(root)).codeSha256,descriptor.codeSha256);
  assert.equal(position().api.inspect().runtimeVersion,'3.36.0');
  assert.doesNotMatch(source,/tessera|ad-runtime-3\.35\.4/i);
});

test('too narrow and CMP waits are distinct, one observer disconnects after the last host', () => {
  const h = position({ready:false});
  h.node.width=240;
  const second=h.register(h.page,'P2');
  h.advance(5000);
  assert.equal(h.requests.length,0);
  h.consent(true);
  h.advance(1000);
  assert.deepEqual([...h.api.inspect().widthBlockedPositions],['P1']);
  assert.equal(h.requests.length,1);
  assert.equal(h.count(),1);
  assert.equal(h.tracking.size,2);
  h.node.width=300; h.resize(); h.advance(1000);
  assert.equal(h.requests.length,2);
  assert.equal(h.api.inspect().widthBlockedPositions.length,0);
  h.api.disposeSlot(second.handle);
  assert.equal(h.tracking.size,1);
  h.api.disposePage(h.page);
  assert.equal(h.count(),0);
  assert.equal(h.api.inspect().resources.observedElements,0);
  assert.equal(h.api.inspect().resources.activeTimers,0);
});

test('a width change invalidates only changed sizes and drops a prefetched bid before render', () => {
  const h=position({prebid:true,lazy:{enabled:true,fetchMarginPx:600,renderMarginPx:100}});
  h.node.width=850; h.node.top=1050; h.advance(1000);
  assert.equal(h.prefetches.length,1);
  h.node.width=790; h.resize();
  assert.equal(h.owner.valid(h.prefetches[0].token),true);
  h.prefetches[0].complete(true);
  h.node.width=450;
  assert.equal(h.owner.valid(h.prefetches[0].token),false);
  h.node.top=200; h.resize(); h.advance(500);
  assert.equal(h.destroyed.length,1);
  assert.equal(h.requests.length,1);
  assert.equal(h.requests[0].preloaded,false);
});

test('canceling a queued multi-slot delivery releases surviving siblings without canceling the replacement', () => {
  const h=position({defer:true});
  h.register(h.page,'P2'); h.node.width=900; h.advance(500);
  const {slots}=h.requests[0], pendingSlots=new Set(slots);
  let ready;
  const deliver = vm.runInNewContext('('+functionSource(source,'deliver')+')',{
    _adLifecycle:h.owner, options:{code:slot=>slot.id}, pendingSlots, whenConsent:fn=>{ready=fn;}
  });
  deliver({},slots,{},false);
  h.node.width=450; h.resize(); h.advance(500);
  const replacement=h.requests.at(-1);
  assert.equal(replacement.slots[0].id,'P1');
  ready();
  assert.equal(pendingSlots.size,0);
  assert(h.dispatch(replacement));
  h.advance(1000);
  assert.equal(h.requests.length,3);
  assert.equal(h.requests[2].slots.length,1);
  assert.equal(h.requests[2].slots[0].id,'P2');
  assert(h.dispatch(h.requests[2]));
  assert.equal(h.api.inspect().totals.requests,2);
});

for (const reason of ['background','history','container','hidden','consent']) {
  test('continuous visibility starts over after '+reason+' interruption', () => {
    const h=position();
    h.advance(20000);
    const pause = stopped => {
      if(reason==='background')h.visibility(stopped);
      if(reason==='history')h.windowEvent(stopped?'pagehide':'pageshow',{persisted:true});
      if(reason==='hidden')h.node.style.display=stopped?'none':'block';
      if(reason==='container')h.node.width=stopped?290:450;
      if(reason==='consent')h.consent(!stopped);
    };
    pause(true); h.advance(16000);
    pause(false); h.advance(29000);
    assert.equal(h.requests.length,1);
    h.advance(2000);
    assert.equal(h.requests.length,2);
    assert.equal(h.requests[0].slots[0],h.requests[1].slots[0]);
  });
}

test('explicitly accumulated visible time survives pauses and excludes background time', () => {
  const h=position({refresh:{...strict,accumulateViewTime:true}});
  h.advance(20000); h.visibility(true); h.advance(16000); h.visibility(false);
  h.advance(9000); assert.equal(h.requests.length,1);
  h.advance(2500); assert.equal(h.requests.length,2);
});

test('a refresh auction cannot deliver after the position drops below its configured exit threshold', () => {
  const h=position({defer:true});
  h.advance(100); assert(h.dispatch(h.requests[0]));
  h.advance(31000); assert.equal(h.requests.length,2);
  h.node.top=676;
  assert.equal(h.dispatch(h.requests[1]),false);
  h.node.top=675; h.advance(29500);
  assert.equal(h.requests.length,2);
  h.advance(3000); assert(h.dispatch(h.requests[2]));
});

test('a resize between native submit and delayed slotRequested never duplicates the first request', () => {
  const h=position({nativeDelay:500});
  h.node.width=800; h.advance(100);
  assert.equal(h.wireLabels.length,1);
  h.node.width=450; h.resize(); h.advance(1000);
  assert.equal(h.wireLabels.length,1);
  assert.equal(h.api.inspect().totals.requests,1);
  assert.equal(h.destroyed.length,0);
});

test('width-only changes preserve the displayed creative and reject old refresh work even if the width returns', () => {
  const h=position({defer:true});
  h.node.width=800; h.advance(100); assert(h.dispatch(h.requests[0]));
  h.advance(31000);
  h.node.width=450; h.resize(); h.node.width=800; h.resize();
  assert.equal(h.destroyed.length,0);
  assert.equal(h.dispatch(h.requests[1]),false);
  h.advance(2000);
  assert.equal(h.requests.length,3);
  assert.equal(h.requests[0].slots[0],h.requests[2].slots[0]);
  assert(h.dispatch(h.requests[2]));
});

test('a sampled drop below threshold cannot revive the pending refresh on re-entry', () => {
  const h=position({defer:true});
  h.advance(100); assert(h.dispatch(h.requests[0])); h.advance(31000);
  h.node.top=676; h.advance(900); h.node.top=675;
  assert.equal(h.dispatch(h.requests[1]),false);
  h.advance(29500); assert.equal(h.requests.length,2);
  h.advance(3000); assert(h.dispatch(h.requests[2]));
});
