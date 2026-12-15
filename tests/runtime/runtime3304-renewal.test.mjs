import test from 'node:test';
import assert from 'node:assert/strict';
import {descriptor} from '../../.generated/runtime-3304-manifest.mjs';
import {previewInput} from '../../worker/runtime-3304/snapshot.mjs';
import {compileRuntime3304} from '../../worker/runtime-3304/compiler.mjs';
import {descriptor as previous} from '../../.generated/runtime-3303-manifest.mjs';
import {previewInput as previousInput} from '../../worker/runtime-3303/snapshot.mjs';
import {compileRuntime3303} from '../../worker/runtime-3303/compiler.mjs';
import {bidCachePage, decided} from './bid-cache323-page.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

const stamp = '20261215_010101';
function snapshot({lazy, refresh = true, atfOnly = false} = {}) {
  const site = bidCacheSite();
  const config = JSON.parse(site.config.config_json);
  config.enablePrebid = false;
  site.config.config_json = JSON.stringify(config);
  site.bidders = [];
  if (atfOnly) site.units.pop();
  else site.units[1].type = 'BTF';
  site.rules = [{rule_key:'__DEFAULT__', rule_json:JSON.stringify({
    refresh:{enabled:refresh, minSeconds:30, minViewPct:50, requirePreviousViewable:false, checkEveryMs:1000},
    ...(lazy === undefined ? {} : {lazy:{enabled:lazy, fetchMarginPx:0, renderMarginPx:0}})
  })}];
  return site;
}
function generate(options) {
  return compileRuntime3304(previewInput(snapshot(options), descriptor, stamp)).adsJs;
}
const source = generate();

// The reusable VM fixture supplies the clock, CMP and GPT. Record actual
// targeting at dispatch, before the page marker resets, and keep slot identity.
function fixture(js = source, containers = ['Billboard'], beforeRefresh) {
  const page = bidCachePage(js, {containers, prebid:false});
  const {context:win, document:doc, clock, service} = page;
  const wire = [], mutations = new Set(), intersections = new Set(), listeners = new Map();
  const {refresh, addEventListener} = service;
  service.addEventListener = function(type, fn) {
    if (!listeners.has(type)) listeners.set(type, []);
    listeners.get(type).push(fn);
    return addEventListener.call(this, type, fn);
  };
  service.refresh = function(slots, ...rest) {
    beforeRefresh?.(slots);
    for (const slot of slots) {
      const value = key => slot.getTargeting(key).join(',');
      wire.push({slot, at:win.performance.now(), policy:value('refresh_policy'),
        count:value('refresh_count'), marker:value('aq_page_request')});
    }
    return refresh.call(this, slots, ...rest);
  };
  win.MutationObserver = class {
    constructor(callback) { this.callback = callback; }
    observe() { mutations.add(this); }
    disconnect() { mutations.delete(this); }
    takeRecords() { return []; }
  };
  win.IntersectionObserver = class {
    constructor(callback) { this.callback = callback; this.nodes = new Set(); }
    observe(node) {
      this.nodes.add(node);
      intersections.add(this);
      clock.setTimeout(() => this.sample(node), 0);
    }
    unobserve(node) { this.nodes.delete(node); if (!this.nodes.size) this.disconnect(); }
    disconnect() { this.nodes.clear(); intersections.delete(this); }
    takeRecords() { return []; }
    sample(node) {
      if (!this.nodes.has(node)) return;
      const rect = node.getBoundingClientRect();
      const height = Math.max(0, Math.min(rect.bottom, win.innerHeight) - Math.max(0, rect.top));
      const ratio = node.isConnected ? height / rect.height : 0;
      this.callback([{target:node, isIntersecting:ratio > 0, intersectionRatio:ratio,
        boundingClientRect:rect, intersectionRect:{...rect, height}}], this);
    }
  };
  function change(id, pct) {
    const old = doc.getElementById(id);
    old?.remove();
    const el = pct === null ? null : doc.createElement('div');
    if (el) {
      el.id = id;
      el.className = 'wrapperAd';
      el.top = win.innerHeight - el.offsetHeight * pct / 100;
      doc.body.appendChild(el);
    }
    for (const observer of [...mutations]) {
      observer.callback([{type:'childList', target:doc.body, addedNodes:el ? [el] : [], removedNodes:old ? [old] : []}], observer);
    }
  }
  function visible(id, pct) {
    const node = doc.getElementById(id);
    node.top = win.innerHeight - node.offsetHeight * pct / 100;
    for (const observer of [...intersections]) observer.sample(node);
    for (const fn of win.listeners.get('scroll') ?? []) fn();
  }
  const emit = (type, slot, extra) => {
    for (const fn of listeners.get(type) ?? []) fn({slot, ...extra});
  };
  page.run();
  return {page, win, wire, emit, visible, change, tick:clock.tick};
}

test('3.30.4 leaves initial delivery and an already qualified timed refresh identical to 3.30.3', async () => {
  async function trace(js, scrollAt) {
    const {page, win, wire, tick} = fixture(js);
    await tick(7000);
    assert.equal(wire.length, 0);
    page.consent(decided());
    await tick(scrollAt);
    win.document.getElementById('Billboard').top = 1200;
    await tick(40000 - scrollAt);
    assert.deepEqual(page.errors, []);
    return wire.map(({at, policy, count, marker}) => [at, policy, count, marker]);
  }
  const original = compileRuntime3303(previousInput(snapshot(), previous, stamp)).adsJs;
  for (const at of [15000, 35000]) {
    const baseline = await trace(original, at);
    assert.equal(baseline.length, at === 15000 ? 1 : 2);
    assert.deepEqual(await trace(source, at), baseline);
  }
});

test('3.30.4 delayed consent and resize cannot dispatch to a retired slot or skip renewed ATF visibility', async () => {
  for (const grant of [250, 700]) {
    const {page, win, wire, change, visible, tick} = fixture();
    const old = win.adSlots.Billboard;
    change('Billboard', 0);
    await tick(grant);
    page.consent(decided());
    await tick(2000);
    for (const fn of win.listeners.get('resize') ?? []) fn();
    await tick(250);
    visible('Billboard', 49);
    await tick(500);
    assert.equal(wire.length, 0, 'grant at ' + grant + ' ms');
    visible('Billboard', 50);
    await tick(500);
    assert.equal(wire.length, 1);
    assert.notEqual(wire[0].slot, old);
    assert.equal(wire[0].slot, win.adSlots.Billboard);
    assert.equal(wire[0].policy, 'user_action');
    assert.equal(wire[0].marker, 'first');
  }
});

test('3.30.4 the old batch cannot dispatch during replacement debounce', async () => {
  const {page, win, wire, change, tick} = fixture();
  page.consent(decided());
  await tick(36000); // With this fixture the qualified refresh flushes at 36.2 s.
  assert.equal(wire.length, 1);
  change('Billboard', 100);
  await tick(400);
  assert.equal(wire.length, 1);
  await tick(600);
  assert.equal(wire.length, 2);
  assert.equal(wire[1].slot, win.adSlots.Billboard);
  assert.notEqual(wire[0].slot, wire[1].slot);
  assert.deepEqual(wire.map(r => [r.policy,r.count,r.marker]),
    [['initial','0','first'],['user_action','0','other']]);
});

test('3.30.4 rapid changes coalesce and stale GPT events cannot cancel the new refresh timer', async () => {
  const {page, win, wire, change, tick, emit} = fixture();
  page.consent(decided());
  await tick(5000);
  const old = win.adSlots.Billboard;
  for (let i = 0; i < 3; i++) {
    change('Billboard', 100);
    await tick(200);
  }
  assert.equal(wire.length, 1);
  await tick(500);
  const current = win.adSlots.Billboard;
  assert.notEqual(current, old);
  assert.equal(wire.length, 2);
  assert.equal(win.__ADS_SCAN.snapshot().renewals, 1);
  assert.deepEqual(page.gptSlots(), [current]);
  emit('slotVisibilityChanged', current, {inViewPercentage:100});
  emit('slotVisibilityChanged', old, {inViewPercentage:0});
  emit('slotRenderEnded', old, {isEmpty:true});
  await tick(29000);
  assert.equal(wire.length, 2);
  await tick(5000);
  assert.equal(wire.length, 3);
  assert.equal(wire[2].slot, current);
  assert.deepEqual([wire[2].policy,wire[2].count,wire[2].marker], ['gam_only','1','other']);
  change('Billboard', null);
  await tick(65000);
  assert.equal(wire.length, 3);
  assert.equal(page.gptSlots().length, 0);
  assert.equal(win.__ADS_SCAN.snapshot().tracked.length, 0);
  assert.deepEqual(page.errors, []);
});

test('3.30.4 late hosts work after legacy discovery expires and ordinary hints are idempotent', async () => {
  const {page, win, wire, change, tick} = fixture(source, []);
  page.consent(decided());
  await tick(25000);
  assert.equal(wire.length, 0);
  change('P1', 100);
  await tick(1000);
  assert.equal(wire.length, 1);
  assert.equal(wire[0].policy, 'initial');
  win.__ADS_SCAN();
  win.__ADS_SCAN({renew:['absent']});
  await tick(1000);
  assert.equal(wire.length, 1);
  const node = page.document.getElementById('P1');
  win.__ADS_SCAN({renew:['P1','P1']});
  await tick(1000);
  assert.equal(page.document.getElementById('P1'), node);
  assert.equal(wire.length, 2);
  assert.equal(wire[1].policy, 'user_action');
  assert.notEqual(wire[1].slot, wire[0].slot);
  assert.deepEqual(page.gptSlots(), [wire[1].slot]);
});

test('3.30.4 renewal survives scheduler pruning for all-ATF and fully configured lazy sites', async () => {
  for (const setting of [{atfOnly:true}, {lazy:true}, {lazy:false}]) {
    const id = setting.atfOnly ? 'Billboard' : 'P1';
    const {page, wire, change, visible, tick} = fixture(generate({...setting, refresh:false}), [id]);
    page.consent(decided());
    await tick(4000);
    assert.equal(wire.length, 1);
    change(id, 25);
    await tick(3000);
    assert.equal(wire.length, 1);
    visible(id, 60);
    await tick(65000);
    assert.equal(wire.length, 2);
    assert.equal(wire[1].policy, 'user_action');
    assert.equal(page.gptSlots().length, 1);
  }
});

test('3.30.4 a sustained burst settles within two seconds of its first change', async () => {
  const {page, win, wire, change, tick} = fixture();
  page.consent(decided());
  await tick(5000);
  for (let i = 0; i < 5; i++) {
    change('Billboard', 100);
    await tick(400);
  }
  await tick(50);
  assert.equal(wire.length, 2);
  assert.equal(wire[1].slot, win.adSlots.Billboard);
  assert.equal(wire[1].policy, 'user_action');
  await tick(1000);
  assert.equal(wire.length, 2);
  assert.equal(page.gptSlots().length, 1);
});

test('3.30.4 refuses duplicate registrations when GPT fails to destroy a retired slot', async () => {
  for (const destroy of [() => false, () => { throw Error('Synthetic GPT failure'); }]) {
    const {page, win, wire, change, tick} = fixture();
    page.consent(decided());
    await tick(5000);
    const old = win.adSlots.Billboard;
    page.googletag.destroySlots = destroy;
    change('Billboard', 100);
    await tick(40000);
    assert.deepEqual(page.gptSlots(), [old]);
    assert.equal(wire.length, 1);
  }
});

test('3.30.4 duplicate host IDs are isolated until exactly one remains', async () => {
  const {page, win, wire, change, tick} = fixture(source, ['Billboard','Billboard','P1']);
  page.consent(decided());
  await tick(4000);
  assert.deepEqual([...win.__ADS_SCAN.snapshot().duplicates], ['Billboard']);
  assert.deepEqual(page.gptSlots().map(s => s.id), ['P1']);
  assert.deepEqual(wire.map(r => r.slot.id), ['P1']);
  change('Billboard', null); // Remove only the first of the two elements.
  await tick(1000);
  assert.equal(win.__ADS_SCAN.snapshot().duplicates.length, 0);
  assert.equal(page.gptSlots().length, 2);
  assert.deepEqual(wire.map(r => [r.slot.id, r.policy, r.marker]),
    [['P1','initial','first'], ['Billboard','initial','other']]);
});

test('3.30.4 rejects unsupported demand and special formats before generation', () => {
  const reject = (site, takeOver) => assert.throws(
    () => previewInput(site, descriptor, stamp, takeOver),
    error => error.status === 422 && /GAM display/.test(error.message)
  );
  reject(bidCacheSite());
  reject(snapshot(), {enabled:true});
  const site = snapshot();
  const config = JSON.parse(site.config.config_json);
  config.runtimeControls.sticky.bottomAdUnitId = 'Billboard';
  site.config.config_json = JSON.stringify(config);
  reject(site);
});

// Override only the one emitted constant, leaving the site settings untouched.
function withLimit(limit) {
  const literal = 'var MAX_RENEWALS_PER_SLOT = 20;';
  assert.equal(source.split(literal).length, 2);
  return limit === 20 ? source : source.replace(literal, 'var MAX_RENEWALS_PER_SLOT = ' + limit + ';');
}
function usage(win, id = 'Billboard') {
  const {renewCounts, renewalsCapped} = win.__ADS_SCAN.snapshot();
  return [renewCounts[id] ?? 0, renewalsCapped];
}

for (const [limit, changes, allowed] of [[20,25,20], [3,10,3], [-1,25,25], [0,3,0]]) {
  test(`3.30.4 allows ${allowed} renewals for ${changes} replacements with limit ${limit}`, async () => {
    const {page, win, wire, change, tick, emit} = fixture(withLimit(limit));
    page.consent(decided());
    await tick(4000);
    assert.deepEqual(wire.map(r => r.policy), ['initial']);
    assert.deepEqual(usage(win), [0,0]);
    for (let i = 1; i <= changes; i++) {
      change('Billboard', 100);
      await tick(700);
      const sent = Math.min(i, allowed);
      assert.equal(wire.length, 1 + sent);
      assert.deepEqual(usage(win), [sent, i - sent]);
    }
    assert.ok(wire.slice(1).every(r => r.policy === 'user_action' && r.marker === 'other'));
    if (changes > allowed) {
      emit('slotVisibilityChanged', win.adSlots.Billboard, {inViewPercentage:100});
      for (let i = 0; i < 3; i++) {
        win.__ADS_SCAN();
        await tick(700);
      }
      await tick(40000);
      assert.equal(wire.length, 1 + allowed);
      assert.deepEqual(usage(win), [allowed, changes - allowed]);
    }
  });
}

test('3.30.4 the limit is per placement, persists through removal, and resets with the document', async () => {
  const script = withLimit(1);
  const {page, win, wire, change, tick} = fixture(script, ['Billboard','P1']);
  page.consent(decided());
  await tick(4000);
  change('Billboard', 100);
  await tick(700);
  change('Billboard', 100);
  change('P1', 100);
  await tick(700);
  assert.deepEqual(usage(win), [1,1]);
  assert.deepEqual(usage(win, 'P1'), [1,1]);
  assert.deepEqual(wire.filter(r => r.policy === 'user_action').map(r => r.slot.id), ['Billboard','P1']);
  change('Billboard', null);
  await tick(700);
  change('Billboard', 100);
  change('P1', 100);
  await tick(40000);
  assert.deepEqual(usage(win), [1,3]);
  assert.equal(wire.length, 4);

  const fresh = fixture(script);
  fresh.page.consent(decided());
  await fresh.tick(4000);
  fresh.change('Billboard', 100);
  await fresh.tick(700);
  assert.deepEqual(fresh.wire.map(r => r.policy), ['initial','user_action']);
  assert.deepEqual(usage(fresh.win), [1,0]);
});

test('3.30.4 ordinary scans and timed refresh are free while forced renewal uses the same allowance', async () => {
  const {page, win, wire, tick, emit} = fixture(withLimit(1));
  page.consent(decided());
  await tick(4000);
  const node = page.document.getElementById('Billboard');
  win.__ADS_SCAN();
  await tick(36000);
  assert.deepEqual(wire.map(r => r.policy), ['initial','gam_only']);
  assert.deepEqual(usage(win), [0,0]);
  win.__ADS_SCAN({renew:['Billboard','Billboard']});
  win.__ADS_SCAN({renew:['Billboard']});
  await tick(700);
  assert.equal(page.document.getElementById('Billboard'), node);
  assert.deepEqual(usage(win), [1,0]);
  emit('slotVisibilityChanged', win.adSlots.Billboard, {inViewPercentage:100});
  win.__ADS_SCAN();
  await tick(40000);
  assert.deepEqual(wire.map(r => r.policy), ['initial','gam_only','user_action','gam_only']);
  assert.deepEqual(usage(win), [1,0]);
  // Diagnostic snapshots must not let a caller reset the limit.
  win.__ADS_SCAN.snapshot().renewCounts.Billboard = 0;
  win.__ADS_SCAN({renew:['Billboard']});
  await tick(700);
  assert.equal(wire.length, 4);
  assert.deepEqual(usage(win), [1,1]);
});

test('3.30.4 the first actual request is free even after remounts while waiting for CMP', async () => {
  const {page, win, wire, change, visible, tick} = fixture(withLimit(0));
  change('Billboard', 100);
  await tick(700);
  change('Billboard', 49);
  await tick(700);
  page.consent(decided());
  await tick(4000);
  assert.equal(wire.length, 0);
  assert.deepEqual(usage(win), [0,0]);
  visible('Billboard', 50);
  await tick(700);
  assert.deepEqual(wire.map(r => [r.policy,r.marker]), [['user_action','first']]);
  assert.deepEqual(usage(win), [0,0]);
  change('Billboard', 100);
  await tick(700);
  assert.equal(wire.length, 1);
  assert.deepEqual(usage(win), [0,1]);
});

test('3.30.4 discarded offscreen or CMP-blocked replacements spend no allowance', async () => {
  const {page, win, wire, change, tick} = fixture(withLimit(1));
  page.consent(decided());
  await tick(4000);
  change('Billboard', 25);
  await tick(700);
  page.consent(decided('', {eventStatus:'cmpuishown'}));
  change('Billboard', 100);
  await tick(700);
  change('Billboard', 100);
  await tick(700);
  assert.equal(wire.length, 1);
  assert.deepEqual(usage(win), [0,0]);
  page.consent(decided());
  await tick(700);
  assert.equal(wire.length, 2);
  assert.equal(wire[1].slot, win.adSlots.Billboard);
  assert.deepEqual(usage(win), [1,0]);
});

test('3.30.4 a failed GPT definition can be retried without spending a renewal', async () => {
  for (const fail of [() => null, () => { throw Error('Synthetic GPT definition failure'); }]) {
    const {page, win, wire, change, tick} = fixture(withLimit(1));
    page.consent(decided());
    await tick(4000);
    const define = page.googletag.defineSlot;
    page.googletag.defineSlot = fail;
    change('Billboard', 100);
    await tick(700);
    assert.equal(page.gptSlots().length, 0);
    assert.deepEqual(usage(win), [0,0]);
    page.googletag.defineSlot = define;
    win.__ADS_SCAN();
    await tick(700);
    assert.deepEqual(wire.map(r => r.policy), ['initial','user_action']);
    assert.deepEqual(usage(win), [1,0]);
  }
});

test('3.30.4 a thrown native refresh does not consume the last renewal', async () => {
  const error = Error('Synthetic GAM dispatch failure');
  let attempts = 0;
  const {page, win, wire, change, tick} = fixture(withLimit(1), ['Billboard'], () => {
    if (++attempts === 2) throw error;
  });
  page.consent(decided());
  await tick(4000);
  change('Billboard', 100);
  try { await tick(700); } catch (e) { assert.equal(e, error); }
  assert.equal(attempts, 2);
  assert.equal(wire.length, 1);
  assert.deepEqual(usage(win), [0,0]);
  win.__ADS_SCAN();
  await tick(700);
  assert.deepEqual(wire.map(r => r.policy), ['initial','user_action']);
  assert.deepEqual(usage(win), [1,0]);
});
