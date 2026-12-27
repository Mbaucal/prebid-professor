import assert from 'node:assert/strict';
import test from 'node:test';
import {createKeywordPrebidGate} from '../../worker/runtime-333/browser-keyword-gate.mjs';

// Independent contract probes. Synthetic GPT targeting only: no browser,
// publisher, GAM or bidder transport is available in this test.
function target(initial = {}) {
  const data = new Map(Object.entries(initial).map(([key, values]) => [key, [].concat(values)]));
  return {
    setTargeting(key, values) { data.set(key, [].concat(values)); },
    clearTargeting(key) { data.delete(key); },
    getTargeting(key) { return (data.get(key) || []).slice(); },
    getTargetingKeys() { return [...data.keys()]; },
  };
}
function page({pauseRefresh = true, keywords = {section: 'editorial'}} = {}) {
  const win = {adsKeywords: keywords}, automatic = new Set(), cancelled = [];
  const gate = createKeywordPrebidGate(win, {
    enabled: true, key: 'section', values: ['welcome'], pauseRefresh,
  }, {automatic: slot => automatic.has(slot), cancelAutomatic: slot => cancelled.push(slot)});
  return {win, gate, automatic, cancelled};
}

test('dispatch replaces a managed keyword instead of retaining older page or slot values', () => {
  const p = page(), service = target({section: ['welcome', 'old'], unrelated: ['page']}),
    slot = target({section: ['welcome'], unrelated: ['position'], hb_adid: ['fresh']});
  assert.equal(p.gate.prepare(service, [slot], true), true);
  assert.deepEqual(service.getTargeting('section'), ['editorial']);
  assert.deepEqual(slot.getTargeting('section'), ['editorial']);
  assert.deepEqual(service.getTargeting('unrelated'), ['page']);
  assert.deepEqual(slot.getTargeting('unrelated'), ['position']);
  assert.deepEqual(slot.getTargeting('hb_adid'), ['fresh']);
  delete p.win.adsKeywords.section;
  assert.equal(p.gate.prepare(service, [slot], true), true);
  assert.deepEqual(service.getTargeting('section'), []);
  assert.deepEqual(slot.getTargeting('section'), []);
});

test('matched initial and lazy requests clear all Prebid targeting on both levels without changing unrelated keys', () => {
  const p = page({keywords: {section: ['news', 'welcome']}}),
    service = target({hb_adid: ['cached-page'], hb_pb_openx: ['1.20'], VersionId: ['v1']}),
    slot = target({hb_adid: ['cached-slot'], hb_adid_long_bidder: ['old'], hb_ver: ['1'], refresh_count: ['0']});
  assert.deepEqual(p.gate.filterAutomatic([slot]), [slot]);
  assert.equal(p.gate.prepare(service, [slot], true), true);
  for (const item of [service, slot]) assert.equal(item.getTargetingKeys().some(key => key.startsWith('hb_')), false);
  assert.deepEqual(service.getTargeting('section'), ['news', 'welcome']);
  assert.deepEqual(service.getTargeting('VersionId'), ['v1']);
  assert.deepEqual(slot.getTargeting('refresh_count'), ['0']);
});

test('a normal automatic request retains its classification until the final callback and pauses after a signal change', () => {
  const p = page(), service = target(), slot = target();
  p.automatic.add(slot);
  assert.deepEqual(p.gate.filterAutomatic([slot]), [slot]);
  assert.equal(p.gate.prepare(service, [slot], false), true);
  p.win.adsKeywords.section = 'welcome';
  assert.equal(p.gate.prepare(service, [slot], true), false);
  assert.deepEqual(p.cancelled, [slot]);
  assert.equal(p.gate.snapshot().counters.pausedRefreshes, 1);
  p.automatic.delete(slot);
  assert.equal(p.gate.prepare(service, [slot], true), true, 'a later independent initial/lazy opportunity has no stale automatic marker');
});

test('pauseRefresh=false permits the matched automatic opportunity while still removing cached bid targeting', () => {
  const p = page({pauseRefresh: false, keywords: {section: 'welcome'}}), service = target({hb_adid: ['old']}), slot = target({hb_pb: ['2.00']});
  p.automatic.add(slot);
  assert.equal(p.gate.pauseRefresh(), false);
  assert.deepEqual(p.gate.filterAutomatic([slot]), [slot]);
  assert.equal(p.gate.prepare(service, [slot], false), true);
  assert.equal(p.gate.prepare(service, [slot], true), true);
  assert.deepEqual(p.cancelled, []);
  assert.deepEqual(service.getTargeting('hb_adid'), []);
  assert.deepEqual(slot.getTargeting('hb_pb'), []);
});

test('unreadable provided signals block dispatch without invoking publisher accessors', () => {
  for (const where of ['root', 'key', 'array-item']) {
    const p = page(), service = target(), slot = target();
    let reads = 0;
    if (where === 'root') Object.defineProperty(p.win, 'adsKeywords', {get() {reads++; return {section: 'editorial'};}});
    if (where === 'key') Object.defineProperty(p.win.adsKeywords, 'section', {get() {reads++; return 'editorial';}});
    if (where === 'array-item') {
      const values = ['editorial'];
      Object.defineProperty(values, '0', {get() {reads++; return 'editorial';}});
      p.win.adsKeywords.section = values;
    }
    assert.equal(p.gate.matches(), true, where);
    assert.equal(p.gate.prepare(service, [slot], true), false, where);
    assert.equal(reads, 0, where);
    assert.equal(p.gate.snapshot().valid, false, where);
  }
});

test('invalid scalar and oversized supplied arrays cannot accidentally enable normal demand', () => {
  for (const signal of [0, false, {}, [], ['welcome', null], Array.from({length: 33}, () => 'editorial')]) {
    const p = page({keywords: {section: signal}});
    assert.equal(p.gate.matches(), true);
    assert.equal(p.gate.prepare(target(), [target()], true), false);
  }
});

test('a publisher state mutation during targeting application refuses the dispatch and a coherent later attempt can proceed', () => {
  const p = page(), service = target(), slot = target(), set = service.setTargeting;
  let once = true;
  service.setTargeting = function (key, values) {
    set.call(this, key, values);
    if (once) {once = false; p.win.adsKeywords.section = 'welcome';}
  };
  assert.equal(p.gate.prepare(service, [slot], true), false);
  assert.equal(p.gate.prepare(service, [slot], true), true);
  assert.deepEqual(service.getTargeting('section'), ['welcome']);
  assert.deepEqual(slot.getTargeting('section'), ['welcome']);
});

test('a failed targeting replacement or incomplete Prebid cleanup blocks the matched request', () => {
  const p = page({keywords: {section: 'welcome'}}), service = target({hb_adid: ['stale']}), slot = target();
  const clear = service.clearTargeting;
  service.clearTargeting = function (key) {if (key !== 'hb_adid') clear.call(this, key);};
  assert.equal(p.gate.prepare(service, [slot], true), false);
  const refusingSlot = target({section: ['old']});
  refusingSlot.setTargeting = function () {};
  assert.equal(p.gate.prepare(target(), [refusingSlot], true), false);
});
