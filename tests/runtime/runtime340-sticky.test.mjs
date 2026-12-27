import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {parse} from 'acorn';
import {descriptor} from '../../.generated/runtime-3401-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {buildArtifactCandidate} from '../../worker/runtime-3401/artifact-candidate.mjs';
import {publisherSnapshot, STAMP} from '../support/runtime339-fixtures.mjs';

// Use the actual specialized display program. In particular, the test must not
// call adRefresh340.start() itself. The bug was in its generated call sites.
async function compile(mixed) {
  const snapshot = publisherSnapshot('biz');
  const defaults = snapshot.rules.find(row => row.rule_key === '__DEFAULT__');
  const rule = JSON.parse(defaults.rule_json);
  rule.refresh.enabled = mixed;
  defaults.rule_json = JSON.stringify(rule);
  snapshot.rules.push({rule_key:'Sticky', rule_json:JSON.stringify({refresh:{...rule.refresh, enabled:true}})});
  const {files} = await buildArtifactCandidate({
    snapshot, pin:pinRuntime(descriptor, {allowPreview:true}), buildTimestamp:STAMP
  });
  const js = new TextDecoder().decode(files['ads.js']);
  const body = parse(js, {ecmaVersion:2015}).body.find(n => n.expression?.callee?.body).expression.callee.body.body;
  const name = node => node.id?.name ?? node.declarations?.[0].id.name;
  const index = key => {
    const i = body.findIndex(n => name(n) === key);
    assert.notEqual(i, -1, key);
    return i;
  };
  const block = (first, next) => js.slice(body[index(first)].start, body[index(next)].start);
  const helpers = ['AD_UNIT_RULES', 'STICKY_TARGET_ID', 'STICKY_EMPTY_RETRY_DELAYS', '_sticky',
    '_plainMerge', 'getAdUnitRuntimeRule', 'getAdUnitRefreshRule', 'adStickyDelay', 'pageActive'];
  assert.equal(body.some(n => name(n) === 'setupAutoRefresh'), mixed);
  if (mixed) helpers.push('setupAutoRefresh');
  const code = helpers.map(key => body[index(key)]).map(n => js.slice(n.start, n.end));
  // Include the real pause/resume listeners, both Sticky timers, scheduling
  // manager and GPT render handler, in the same order as the downloaded JS.
  code.push(block('clearStickyTimer', 'requestInitialSticky'));
  code.push(block('adRefresh340', 'startAfterGptAndConsent'));
  return new vm.Script(code.join('\n'));
}

function page(script) {
  let time = 0, seq = 0;
  const timers = new Map(), events = new Map(), listeners = new Map(), calls = [], pending = [];
  function through(end) {
    for (let count = 0; ; count++) {
      assert(count < 100, 'Unexpected timer loop');
      const next = [...timers].sort((a,b) => a[1].at-b[1].at)[0];
      if (!next || next[1].at > end) break;
      time = next[1].at;
      timers.delete(next[0]);
      next[1].fn();
    }
    time = end;
  }
  const slot = {id:'Adhesion', getSlotElementId:()=>'Adhesion', getTargeting:()=>[]};
  const host = {isConnected:true, firstElementChild:{}, querySelector:()=>null,
    getBoundingClientRect:()=>({top:0, left:0, right:300, bottom:100, width:300, height:100})};
  const document = {hidden:false, visibilityState:'visible', addEventListener:(key, fn)=>listeners.set(key,fn)};
  const window = {document, innerWidth:1366, innerHeight:900, adSlots:{Adhesion:slot},
    getComputedStyle:()=>({display:'block', visibility:'visible', opacity:'1'}),
    addEventListener:(key,fn)=>listeners.set(key,fn)};
  const service = {
    addEventListener(key,fn) {
      assert(!events.has(key), 'Duplicate GPT listener ' + key);
      events.set(key,fn);
    },
    refresh(slots) {
      assert.deepEqual(Array.from(slots, x=>x.id), ['Adhesion']);
      calls.push(time);
    }
  };
  let hold = false;
  const ctx = {
    document, window, now:()=>time, isMobile:()=>false, DWELL_MIN_VIEW_SEC:30,
    setTimeout(fn,ms) { timers.set(++seq,{fn,at:time+ms}); return seq; },
    clearTimeout:id=>timers.delete(id),
    DEBUG_MODE:false, log(){}, hideSticky(){}, ensureStickyClose(){}, showSticky(){}, computeTargetH:()=>100,
    _slotState:{Adhesion:{}}, _refreshCounts:{}, _adLastRefreshSentAt:{Adhesion:0}, _lastRefreshAt:{},
    adContainerSticky:id=>id==='Adhesion', slotHasCurrentViewportSizes:()=>true, getUnitConfigById:()=>({type:'ATF'}),
    _adPublisher:{element:()=>host, slotCode:s=>s.id, event:fn=>fn}, _adLayoutReadiness:{rendered(){}},
    googletag:{cmd:{push:fn=>fn()}, pubads:()=>service}, _gamReporting:{plan(){}},
    _adReady:{
      refreshEpoch:()=>1,
      dispatch(service, slots, options) {
        const send = () => ctx.adRefresh340.dispatch(service, slots, options,
          (handoff, _, list)=>handoff(list), ()=>({sent:1}));
        if (hold) pending.push(send);
        else send();
      }
    }
  };
  script.runInNewContext(ctx);
  if (ctx.setupAutoRefresh) ctx.setTimeout(ctx.setupAutoRefresh, 1200);
  return {
    through, calls, events,
    render(empty=false) {
      events.get('slotRenderEnded')({slot, isEmpty:empty, size:empty ? null : [300,100]});
    },
    visibility(hidden) {
      document.hidden = hidden;
      document.visibilityState = hidden ? 'hidden' : 'visible';
      listeners.get('visibilitychange')();
    },
    hold() { hold = true; },
    release() {
      assert.equal(pending.length, 1);
      hold = false;
      pending.shift()();
    }
  };
}

test('3.40.1 Sticky as the only refreshing slot pauses dwell and recovers a held empty retry', async () => {
  const script = await compile(false);
  const filled = page(script);
  filled.render();
  filled.through(15000); filled.visibility(true);
  filled.through(25000); filled.visibility(false);
  filled.through(39999);
  assert.deepEqual(filled.calls, []);
  filled.through(40000);
  assert.deepEqual(filled.calls, [40000]);

  const empty = page(script);
  empty.render(true);
  empty.through(28500); empty.hold();
  empty.through(31000); empty.visibility(true);
  empty.through(32500); empty.release();
  empty.through(41000);
  assert.deepEqual(empty.calls, []);
  empty.visibility(false);
  empty.through(81000);
  assert.deepEqual(empty.calls, [41000]);
});

test('3.40.1 mixed display pauses Sticky before delayed standard refresh setup', async () => {
  const p = page(await compile(true));
  p.render();
  p.through(500); p.visibility(true);
  assert.equal(p.events.has('slotVisibilityChanged'), false);
  p.through(1200);
  assert(p.events.has('slotVisibilityChanged'));
  p.through(10500); p.visibility(false);
  p.through(39999);
  assert.deepEqual(p.calls, []);
  p.through(40000);
  assert.deepEqual(p.calls, [40000]);
});
