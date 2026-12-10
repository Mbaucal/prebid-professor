import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {parse} from 'acorn';
import {previewInput} from '../../worker/runtime-333/snapshot.mjs';
import {compileRuntime333} from '../../worker/runtime-333/compiler.mjs';
import {descriptor} from '../../.generated/runtime-333-manifest.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

// Actual compiled Sticky retry functions and generated controller wiring, with
// a synthetic clock and a stub at the auction boundary. This checks scheduling
// state, not browser rendering, native GPT requests or SSP acceptance.
const snapshot = bidCacheSite({cache: {enabled: true, maxBidAgeSeconds: 60}});
snapshot.units.push({...snapshot.units[0], code: 'Sticky', sort_order: 2});
const config = JSON.parse(snapshot.config.config_json);
config.runtimeControls.sticky = {bottomAdUnitId: 'Sticky'};
config.runtimeControls.keywordGate = {enabled: true, key: 'ad_mode', values: ['promo'], pauseRefresh: true};
snapshot.config.config_json = JSON.stringify(config);
const source = compileRuntime333(previewInput(snapshot, descriptor, '20261210_200000')).adsJs;
const names = ['createKeywordPrebidGate', 'clearStickyEmptyRetryTimer', 'scheduleStickyEmptyRetryDelay',
  'scheduleStickyEmptyRetry', 'adDeferStickyEmptyRetry', 'pauseStickyEmptyRetryTimer',
  'resumeStickyEmptyRetryTimer', 'adKeywordStickyRetryDelay', 'adKeywordRestoreStickyRetry', 'tryRefresh'];
const functions = Object.create(null);
let controller;
(function walk(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && names.includes(node.id?.name)) functions[node.id.name] = source.slice(node.start, node.end);
  if (node.type === 'VariableDeclarator' && node.id?.name === '_adKeywordGate') controller = 'var ' + source.slice(node.start, node.end) + ';';
  for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(walk); else if (value && typeof value === 'object') walk(value);
})(parse(source, {ecmaVersion: 2015}));
assert.equal(Object.keys(functions).length, names.length);
assert(controller);

function targeting() {
  const data = new Map();
  return {setTargeting(key, value) {data.set(key, [].concat(value));}, clearTargeting(key) {data.delete(key);},
    getTargeting(key) {return (data.get(key) || []).slice();}, getTargetingKeys() {return [...data.keys()];}};
}
function page({mode = 'promo', retryDelay = 5000, refreshEnabled = true} = {}) {
  let time = 1_000_000, id = 0, active = true, callbacks = 0;
  const timers = new Map(), opportunities = [], slot = {...targeting(), getSlotElementId: () => 'Sticky', setConfig() {}}, service = targeting();
  const sticky = {closed: false, everFilled: false, retryIdx: 0}, pending = {}, counts = {},
    state = {Sticky: {}}, diagnostics = {discarded: 0, planned: 0};
  const win = {adsKeywords: {ad_mode: mode}, adSlots: {Sticky: slot}};
  const context = vm.createContext({window: win, STICKY_TARGET_ID: 'Sticky', STICKY_TOP_TARGET_ID: '',
    STICKY_EMPTY_RETRY_DELAYS: [retryDelay, 15000, 30000], _sticky: sticky, _stickyTop: {},
    _slotState: state, _adRefreshPending: pending, _refreshCounts: counts, _lastRefreshAt: {},
    _adLastRefreshSentAt: {Sticky: time}, _slotMeta: {}, REFRESH_EXCLUDE_IDS: [],
    GAM_NOREFRESH_ADVERTISER_IDS: [], AD_OUTSTREAM: {disabledRefreshCodes: []}, MAX_REFRESHES_PER_SLOT: 20,
    now: () => time, pageActive: () => active, log() {},
    setTimeout(fn, delay) {timers.set(++id, {at: time + Number(delay), fn}); return id;},
    clearTimeout(token) {timers.delete(token);},
    getAdUnitRefreshRule: () => ({enabled: refreshEnabled, minSeconds: 30, minGapSeconds: 0, maxRefreshes: 20}),
    canRefreshSlotNow: () => ({ok: refreshEnabled, reason: 'refresh disabled'}), scheduleRefreshGuardRetry() {}, slotHasCurrentViewportSizes: () => true,
    _gamReporting: {discard() {diagnostics.discarded++;}, plan() {diagnostics.planned++;}},
    _adReady: {keywordDiscard() {}},
    fetchBidsAndRefresh(slots) {opportunities.push({at: time, slots: slots.map(item => item.getSlotElementId())});},
    enqueueRefresh() {throw Error('Only the actual Sticky branch is expected');},
  });
  vm.runInContext(Object.values(functions).join('\n') + '\n' + controller, context);
  function advance(ms) {
    const deadline = time + ms;
    while (true) {
      const due = [...timers.entries()].filter(([, timer]) => timer.at <= deadline).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!due) break;
      assert(++callbacks < 1000, 'A paused retry must not create a short-interval polling loop');
      timers.delete(due[0]); time = due[1].at; due[1].fn();
    }
    time = deadline;
  }
  return {context, win, sticky, pending, counts, state, slot, service, timers, opportunities, diagnostics,
    gate: context._adKeywordGate, advance, active(value) {active = value;}, time: () => time,
    callbacks: () => callbacks, nextDelay: () => Math.min(...[...timers.values()].map(timer => timer.at - time))};
}

test('a long matching period retains the same empty retry step beyond the three legacy gap deferrals', () => {
  const p = page();
  p.context.scheduleStickyEmptyRetry();
  p.sticky.emptyGapDeferrals = 3;
  p.sticky.emptyGapMark = 'existing-budget';
  p.advance(185000);
  assert.equal(p.sticky.retryIdx, 1);
  assert.equal(p.sticky.emptyGapDeferrals, 3);
  assert.equal(p.sticky.emptyGapMark, 'existing-budget');
  assert.equal(p.timers.size, 1);
  assert.equal(p.opportunities.length, 0);
  assert.equal(p.counts.Sticky || 0, 0);
  p.win.adsKeywords.ad_mode = 'regular';
  assert.equal(p.opportunities.length, 0, 'changing the CMS value itself must not request an ad');
  p.advance(30000);
  assert.equal(p.opportunities.length, 1);
  assert.equal(p.sticky.retryIdx, 1, 'resuming the same opportunity must not take a new retry step');
});

test('a hidden-page one-millisecond parked retry resumes at a bounded cadence while still matched', () => {
  const p = page();
  p.context.scheduleStickyEmptyRetry(); p.active(false); p.advance(5000);
  assert.equal(p.sticky.emptyRemainingMs, 1);
  assert.equal(p.timers.size, 0);
  p.active(true); p.context.resumeStickyEmptyRetryTimer(); p.advance(1);
  assert.equal(p.timers.size, 1);
  assert(p.nextDelay() >= 30000, 'the parked1ms value must not become the paused retry cadence');
  p.advance(60000);
  assert(p.callbacks() < 10);
  assert.equal(p.sticky.retryIdx, 1);
  assert.equal(p.opportunities.length, 0);
});

test('even an explicitly short original retry delay cannot turn a matching period into a hot loop', () => {
  const p = page({retryDelay: 1});
  p.context.scheduleStickyEmptyRetry(); p.advance(1);
  assert.equal(p.timers.size, 1);
  assert(p.nextDelay() >= 30000);
  p.advance(120000);
  assert(p.callbacks() < 10);
  assert.equal(p.sticky.retryIdx, 1);
  assert.equal(p.opportunities.length, 0);
});

test('a late automatic cancellation restores the existing empty retry instead of losing the only Sticky opportunity', () => {
  const p = page({mode: 'regular'});
  p.context.scheduleStickyEmptyRetry(); p.advance(35000);
  assert.equal(p.opportunities.length, 1);
  assert.equal(p.pending.Sticky, p.slot);
  assert.equal(p.timers.size, 0);
  const budget = p.sticky.emptyGapDeferrals;
  p.win.adsKeywords.ad_mode = 'promo';
  assert.equal(p.gate.filterAutomatic([p.slot]).length, 0);
  assert.equal(p.pending.Sticky, undefined);
  assert.equal(p.timers.size, 1);
  assert.equal(p.sticky.retryIdx, 1);
  assert.equal(p.sticky.emptyGapDeferrals, budget);
  assert.equal(p.counts.Sticky || 0, 0, 'no native-counter commit exists in this refused opportunity');
  p.win.adsKeywords.ad_mode = 'regular';
  assert.equal(p.opportunities.length, 1);
  p.advance(30000);
  assert.equal(p.opportunities.length, 2);
  assert.equal(p.sticky.retryIdx, 1);
});

test('final-boundary refusal restores the retry exactly once, and a successful send clears its pending hint', () => {
  const p = page({mode: 'regular'});
  p.context.scheduleStickyEmptyRetry(); p.advance(35000);
  assert.equal(p.gate.filterAutomatic([p.slot]).length, 1);
  assert.equal(p.gate.prepare(p.service, [p.slot], false), true);
  p.win.adsKeywords.ad_mode = 'promo';
  assert.equal(p.gate.prepare(p.service, [p.slot], true), false);
  assert.equal(p.diagnostics.discarded, 1);
  assert.equal(p.timers.size, 1);
  p.win.adsKeywords.ad_mode = 'regular'; p.advance(30000);
  assert(p.sticky.keywordRetryDelayMs > 0);
  p.gate.sent([p.slot]);
  assert.equal(p.sticky.keywordRetryDelayMs, null);
  p.context.adKeywordRestoreStickyRetry();
  assert.equal(p.timers.size, 0, 'a completed native opportunity must not acquire another restored retry');
});

test('an empty retry can resume after an earlier filled Sticky becomes empty on a later refresh', () => {
  const p = page({mode: 'regular'});
  // The real render handler retains this historical flag when a later render
  // is empty, clears the filled timer and starts scheduleStickyEmptyRetry().
  p.sticky.everFilled = true;
  p.context.scheduleStickyEmptyRetry(); p.advance(35000);
  assert.equal(p.opportunities.length, 1);
  assert(p.sticky.keywordRetryDelayMs > 0);
  p.win.adsKeywords.ad_mode = 'promo';
  assert.equal(p.gate.filterAutomatic([p.slot]).length, 0);
  assert.equal(p.timers.size, 1, 'everFilled is history, not evidence of a currently recurring filled timer');
  p.win.adsKeywords.ad_mode = 'regular'; p.advance(30000);
  assert.equal(p.opportunities.length, 2);
  assert.equal(p.sticky.retryIdx, 1);
});

test('closing the Sticky while its retry is paused leaves no replacement work', () => {
  const p = page();
  p.context.scheduleStickyEmptyRetry(); p.advance(5000);
  assert.equal(p.timers.size, 1);
  p.sticky.closed = true; p.advance(30000);
  assert.equal(p.timers.size, 0);
  p.win.adsKeywords.ad_mode = 'regular'; p.context.resumeStickyEmptyRetryTimer(); p.context.adKeywordRestoreStickyRetry();
  assert.equal(p.timers.size, 0);
  assert.equal(p.opportunities.length, 0);
});

test('returning to normal does not enable a Sticky whose existing refresh rule is disabled', () => {
  const p = page({refreshEnabled: false});
  p.context.scheduleStickyEmptyRetry(); p.advance(65000);
  assert.equal(p.sticky.retryIdx, 1);
  assert.equal(p.opportunities.length, 0);
  p.win.adsKeywords.ad_mode = 'regular';
  assert.equal(p.opportunities.length, 0);
  p.advance(30000);
  assert.equal(p.opportunities.length, 0);
  assert.equal(p.counts.Sticky || 0, 0);
  assert.equal(p.timers.size, 0);
});
