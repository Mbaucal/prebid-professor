// Real wrapper/controller with an observable GPT service and a protocol fixture.
// Native render identity, activity policy and trackers are tested independently.
import assert from 'node:assert/strict';
import test from 'node:test';
import {createAdViewabilityController} from '../../worker/runtime-331/browser-viewability-controller.mjs';

function fixture({enabled = true, firePixels = false, wire = true, module = true, makeOwner} = {}) {
  const effects = {created: [], prepares: [], stops: 0, consentChanges: 0, getters: 0, gptReads: 0, targetReads: [], targetMapReads: 0};
  const active = [], callbacks = [], slotListeners = new Map(), pageListeners = new Map();
  const listener = (map, name, fn, add) => {
    if (!map.has(name)) map.set(name, new Set());
    if (add) map.get(name).add(fn); else map.get(name).delete(fn);
  };
  const service = {
    addEventListener(name, fn) { listener(slotListeners, name, fn, true); },
    removeEventListener(name, fn) { listener(slotListeners, name, fn, false); },
    getSlots: () => active.slice(),
  };
  const native = {protocol: 'ad-viewability-1', prebidVersion: '11.34.0', active: true, counts: {}, events: []};
  const owner = Object.freeze({
    prepare(value) { effects.prepares.push(value); if (f.onPrepare) return f.onPrepare(value); },
    stop() { effects.stops++; },
    consentChanged() { effects.consentChanges++; if (f.onConsent) return f.onConsent(); },
    snapshot() { if (f.onSnapshot) return f.onSnapshot(); return native; },
  });
  const api = Object.freeze({protocol: 'ad-viewability-1', prebidVersion: '11.34.0', createOwner(options) {
    effects.created.push(options); return makeOwner ? makeOwner(options, owner) : owner;
  }});
  const win = {
    googletag: {cmd: {push(fn) { callbacks.push(fn); }}, pubads() { effects.gptReads++; return service; }},
    pbjs: module ? {adViewability: api} : {},
    addEventListener(name, fn) { listener(pageListeners, name, fn, true); },
    removeEventListener(name, fn) { listener(pageListeners, name, fn, false); },
  };
  const readConsent = () => { throw Error('Wrapper must delegate consent reads to the native owner.'); };
  const f = {effects, service, active, callbacks, win, owner, api, native, readConsent,
    emit(name, event) { for (const fn of [...(slotListeners.get(name) ?? [])]) fn(event); },
    pagehide() { for (const fn of [...(pageListeners.get('pagehide') ?? [])]) fn({type: 'pagehide'}); },
    listeners: () => [...slotListeners.values(), ...pageListeners.values()].reduce((n, set) => n + set.size, 0),
    wire() { for (const fn of callbacks.splice(0)) fn(); },
    slot(code = 'P1', targeting = {hb_adid: ['bid-1']}, {legacy = false} = {}) {
      const slot = {getSlotElementId: () => code};
      if (!legacy) slot.getConfig = key => { effects.targetReads.push(key); return {targeting}; };
      slot.getTargetingMap = () => { effects.targetMapReads++; return targeting; };
      active.push(slot); return slot;
    },
    before(slots, nextService = service) { f.controller.before(nextService, slots); },
  };
  f.controller = createAdViewabilityController(win, {enabled, firePixels, siteId: 'fixture-site'}, readConsent);
  if (wire) f.wire();
  return f;
}
const reasons = f => f.controller.snapshot().events.map(row => row.reason);

// Tests assert admission at the real compiler-facing calls. They do not turn a
// fixture owner's prepare() into evidence that a viewability signal was sent.
test('OFF installs nothing and entry points cannot initialize or prepare a native owner', () => {
  const f = fixture({enabled: false});
  const slot = f.slot();
  f.controller.defined(slot, 'P1'); f.controller.configure(f.win.pbjs);
  f.before([slot]); f.controller.consentChanged(); f.pagehide();
  assert.equal(f.listeners(), 0); assert.equal(f.callbacks.length, 0); assert.equal(f.effects.gptReads, 0);
  assert.equal(f.effects.created.length, 0); assert.equal(f.effects.prepares.length, 0);
  assert.deepEqual(f.effects.targetReads, []); assert.equal(f.effects.consentChanges, 0);
  assert.deepEqual(f.controller.snapshot(), {schemaVersion: 1, enabled: false, available: false, phase: 'disabled', firePixels: false, events: []});
});

test('only a newly defined slot with observed history is initially marked fresh', () => {
  const f = fixture(), known = f.slot('Known'), unknown = f.slot('Unknown');
  f.controller.defined(known, 'Known'); f.before([unknown, known]);
  assert.equal(f.effects.prepares.length, 1); assert.equal(f.effects.prepares[0].slot, known);
  assert.equal(f.effects.prepares[0].fresh, true);
  f.emit('slotRequested', {slot: known}); f.before([known]);
  assert.equal(f.effects.prepares[1].fresh, false);
  assert.equal(f.effects.created.length, 1);
  assert.deepEqual(f.effects.created[0], {siteId: 'fixture-site', firePixels: false, getConsent: f.readConsent});
});

test('definition before observation and definition after a prior request cannot reconstruct history', () => {
  const f = fixture({wire: false}), early = f.slot('Early');
  f.controller.defined(early, 'Early'); f.wire(); f.before([early]);
  const late = f.slot('Late'); f.emit('slotRequested', {slot: late}); f.controller.defined(late, 'Late'); f.before([late]);
  assert.equal(f.effects.prepares.length, 0);
  assert.deepEqual(reasons(f), ['slot-history-unobserved', 'slot-history-unobserved']);
});

test('only the actual wired GPT service and an explicit slot list can prepare', () => {
  const f = fixture(), slot = f.slot(); f.controller.defined(slot, 'P1');
  f.before([slot], {...f.service}); f.before(null); f.before(slot); f.before({0: slot, length: 1});
  assert.equal(f.effects.created.length, 0); assert.equal(f.effects.prepares.length, 0);
  f.before([slot]); assert.equal(f.effects.prepares.length, 1);
});

test('native owner protocol is own data only; inherited and accessor properties are never executed', () => {
  for (const field of ['adViewability', 'protocol', 'prebidVersion', 'createOwner']) {
    const f = fixture(), slot = f.slot(); f.controller.defined(slot, 'P1');
    const api = {protocol: 'ad-viewability-1', prebidVersion: '11.34.0', createOwner: f.api.createOwner};
    const getter = () => { f.effects.getters++; throw Error('Module accessor must not run.'); };
    if (field === 'adViewability') Object.defineProperty(f.win.pbjs, field, {get: getter});
    else { Object.defineProperty(api, field, {get: getter}); f.win.pbjs.adViewability = api; }
    f.before([slot]); assert.equal(f.effects.getters, 0); assert.equal(f.effects.prepares.length, 0);
    assert.equal(f.controller.snapshot().phase, 'module-unavailable');
  }
  const f = fixture(); f.win.pbjs = Object.create({adViewability: f.api}); f.controller.configure(f.win.pbjs);
  assert.equal(f.effects.created.length, 0);
});

test('wrong native protocol/version and malformed owner fail closed with safe cleanup', () => {
  for (const values of [{protocol: 'foreign'}, {prebidVersion: '11.35.0'}, {createOwner: 'not callable'}]) {
    const f = fixture(), slot = f.slot(); f.controller.defined(slot, 'P1');
    f.win.pbjs.adViewability = {...f.api, ...values}; f.before([slot]);
    assert.equal(f.effects.prepares.length, 0); assert.equal(f.controller.snapshot().available, false);
  }
  for (const field of ['prepare', 'stop', 'consentChanged', 'snapshot']) {
    let getters = 0, cleanup = 0;
    const f = fixture({makeOwner() {
      const bad = {prepare() {}, stop() { cleanup++; }, consentChanged() {}, snapshot() {}};
      Object.defineProperty(bad, field, {get() { getters++; throw Error('Do not run owner accessors.'); }}); return bad;
    }});
    f.controller.configure(f.win.pbjs); assert.equal(getters, 0); assert.equal(f.controller.snapshot().available, false);
    assert.equal(cleanup, field === 'stop' ? 0 : 1);
  }
});

test('owner factory failure stays unavailable and can recover before the first request', () => {
  const f = fixture(), slot = f.slot(); f.controller.defined(slot, 'P1');
  f.win.pbjs.adViewability = {...f.api, createOwner() { throw Error('Synthetic initialization failure'); }};
  f.before([slot]); assert.equal(f.effects.prepares.length, 0); assert(reasons(f).includes('module-initialization-refused'));
  f.win.pbjs.adViewability = f.api; f.before([slot]);
  assert.equal(f.effects.prepares.length, 1); assert.equal(f.effects.prepares[0].fresh, true);
});

test('same instance is idempotent; replacing Prebid or the module stops ownership permanently', () => {
  for (const replacement of ['prebid', 'module', 'missing']) {
    const f = fixture(), slot = f.slot(); f.controller.defined(slot, 'P1'); f.before([slot]);
    f.controller.configure(f.win.pbjs); assert.equal(f.effects.created.length, 1);
    if (replacement === 'prebid') f.win.pbjs = {adViewability: f.api};
    else f.win.pbjs.adViewability = replacement === 'module' ? {...f.api} : undefined;
    f.before([slot]); assert.equal(f.effects.stops, 1); assert.equal(f.effects.prepares.length, 1); assert.equal(f.listeners(), 0);
    assert.equal(f.controller.snapshot().phase, 'stopped');
    assert(reasons(f).includes(replacement === 'prebid' ? 'prebid-instance-replaced' : 'module-instance-replaced'));
    f.win.pbjs = {adViewability: f.api}; f.before([slot]); f.controller.configure(f.win.pbjs); f.controller.stop();
    assert.equal(f.effects.created.length, 1); assert.equal(f.effects.stops, 1);
  }
});

test('all actual hb_adid targeting keys are admitted once without unrelated targeting', () => {
  const targeting = Object.assign(Object.create({hb_adid_inherited: ['inherited']}), {
    hb_adid: ['base', 'duplicate'], hb_adid_openx: ['openx', 'duplicate'], hb_adid_custom_alias: 'alias',
    hb_adidX: ['not-an-adid-key'], hb_adid_empty: [], hb_pb: ['1.00'], userId: ['private'],
    hb_adid_invalid: ['', 12, null, {}, 'x'.repeat(257)],
  });
  let getters = 0; Object.defineProperty(targeting, 'hb_adid_accessor', {enumerable: true, get() { getters++; throw Error('Do not run targeting getters.'); }});
  const f = fixture({firePixels: true}), slot = f.slot('P1', targeting); f.controller.defined(slot, 'P1'); f.before([slot]);
  assert.deepEqual(f.effects.prepares[0].adIds, ['base', 'duplicate', 'openx', 'alias']);
  assert.deepEqual(f.effects.targetReads, ['targeting']); assert.equal(f.effects.targetMapReads, 0); assert.equal(getters, 0);
  assert.equal(f.effects.created[0].firePixels, true);
});

test('legacy GPT targeting fallback is read only when current targeting is unavailable', () => {
  const f = fixture(), legacy = f.slot('Legacy', {hb_adid: ['legacy']}, {legacy: true});
  f.controller.defined(legacy, 'Legacy'); f.before([legacy]); assert.deepEqual(f.effects.prepares[0].adIds, ['legacy']);
  const fallback = f.slot('Fallback', {hb_adid_openx: ['fallback']}); fallback.getConfig = () => ({});
  f.controller.defined(fallback, 'Fallback'); f.before([fallback]); assert.deepEqual(f.effects.prepares[1].adIds, ['fallback']);
  const failed = f.slot('Failure'); failed.getConfig = () => { throw Error('Synthetic GPT failure'); };
  f.controller.defined(failed, 'Failure'); f.before([failed]); assert.deepEqual(f.effects.prepares[2].adIds, []);
  assert.equal(f.effects.targetMapReads, 2);
});

test('targeting bounds cap IDs, skip oversized entries, and reject oversized maps', () => {
  const f = fixture(), targeting = {hb_adid: Array.from({length: 128}, (_, i) => 'base-' + i), hb_adid_openx: ['extra']};
  const slot = f.slot('P1', targeting); f.controller.defined(slot, 'P1'); f.before([slot]);
  assert.equal(f.effects.prepares[0].adIds.length, 128); assert(!f.effects.prepares[0].adIds.includes('extra'));
  const oversized = f.slot('Oversized', {hb_adid: Array(129).fill('ignored'), hb_adid_openx: ['accepted']});
  f.controller.defined(oversized, 'Oversized'); f.before([oversized]); assert.deepEqual(f.effects.prepares[1].adIds, ['accepted']);
  const many = Object.fromEntries(Array.from({length: 513}, (_, i) => ['hb_adid_' + i, ['b' + i]]));
  const map = f.slot('Map', many); f.controller.defined(map, 'Map'); f.before([map]); assert.deepEqual(f.effects.prepares[2].adIds, []);
});

test('consent invalidation delegates only to current owner and an error stops all future admission', () => {
  const f = fixture(); f.controller.consentChanged(); assert.equal(f.effects.consentChanges, 0);
  const slot = f.slot(); f.controller.defined(slot, 'P1'); f.before([slot]);
  f.controller.consentChanged(); assert.equal(f.effects.consentChanges, 1);
  f.onConsent = () => { throw Error('Synthetic invalidation failure'); }; f.controller.consentChanged();
  assert.equal(f.effects.stops, 1); assert.equal(f.listeners(), 0); assert(reasons(f).includes('consent-invalidation-failed'));
  f.before([slot]); assert.equal(f.effects.prepares.length, 1);
});

test('pagehide tears down once and never resumes an old owner', () => {
  const f = fixture(), slot = f.slot(); f.controller.defined(slot, 'P1'); f.before([slot]); assert.equal(f.listeners(), 2);
  f.pagehide(); f.pagehide(); f.controller.stop(); f.before([slot]); f.controller.configure(f.win.pbjs);
  assert.equal(f.effects.stops, 1); assert.equal(f.listeners(), 0); assert.equal(f.effects.prepares.length, 1);
  assert.equal(f.controller.snapshot().phase, 'stopped'); assert.equal(f.controller.snapshot().available, false);
});

test('duplicate definition, prepare failure and reentrant stop terminate the remaining batch', () => {
  const duplicate = fixture(), one = duplicate.slot(); duplicate.controller.defined(one, 'P1'); duplicate.before([one]);
  duplicate.controller.defined(one, 'P1'); assert.equal(duplicate.effects.stops, 1); assert(reasons(duplicate).includes('slot-definition-repeated'));
  for (const reentrant of [false, true]) {
    const f = fixture(), first = f.slot('First'), second = f.slot('Second');
    f.controller.defined(first, 'First'); f.controller.defined(second, 'Second');
    f.onPrepare = () => { if (reentrant) f.controller.stop(); else throw Error('Synthetic native refusal'); };
    f.before([first, second]); assert.equal(f.effects.prepares.length, 1); assert.equal(f.effects.stops, 1); assert.equal(f.listeners(), 0);
    if (!reentrant) assert(reasons(f).includes('admission-refused'));
  }
});

test('missing module recovers fresh before the first request and stays nonfresh after a fallback request', () => {
  for (const fallback of [false, true]) {
    const f = fixture({module: false}), slot = f.slot(); f.controller.defined(slot, 'P1'); f.before([slot]);
    assert.equal(f.effects.prepares.length, 0); assert.equal(f.controller.snapshot().phase, 'module-unavailable');
    if (fallback) f.emit('slotRequested', {slot});
    f.win.pbjs.adViewability = f.api; f.before([slot]); assert.equal(f.effects.prepares.length, 1);
    assert.equal(f.effects.prepares[0].fresh, !fallback, 'Native owner must receive unknown prior history after fallback.');
  }
});

test('slot admission is bounded and prunes removed GPT objects before admitting replacements', () => {
  const f = fixture(), slots = Array.from({length: 129}, (_, i) => f.slot('P' + i));
  slots.forEach((slot, i) => f.controller.defined(slot, 'P' + i)); f.before(slots);
  assert.equal(f.effects.prepares.length, 128); assert(reasons(f).includes('slot-limit'));
  assert(!f.effects.prepares.some(row => row.slot === slots[128]));
  f.active.splice(f.active.indexOf(slots[0]), 1);
  f.controller.defined(slots[128], 'P128'); f.effects.prepares.length = 0; f.before([slots[0], slots[128]]);
  assert.equal(f.effects.prepares.length, 1); assert.equal(f.effects.prepares[0].slot, slots[128]);
});

test('diagnostic history is bounded and code strings are truncated', () => {
  const f = fixture({wire: false}), slot = f.slot();
  for (let i = 0; i < 90; i++) f.controller.defined(slot, 'P' + i + '-'.repeat(300));
  const snapshot = f.controller.snapshot(); assert.equal(snapshot.events.length, 50);
  assert(snapshot.events[0].code.startsWith('P40')); assert(snapshot.events[49].code.startsWith('P89'));
  assert(snapshot.events.every(row => row.code.length === 256));
});

test('native projection exposes actual technical counters and facts without bid IDs, consent, URLs or getters', () => {
  const secret = 'private-adId-TCString-trackerURL';
  const f = fixture(), slot = f.slot(); f.controller.defined(slot, 'P1'); f.before([slot]);
  const fields = ['bidResponses', 'requests', 'nativeFrames', 'notifyAttempts', 'localEvents', 'callbackDelegations',
    'availableCallbackDelegations', 'trackerDelegations', 'deferredBillingDelegations', 'interrupted'];
  Object.assign(f.native, {active: true, stopped: false, gptReady: true, supported: true, firePixels: false, retainedBids: 7, retainedSlots: 2,
    counts: Object.fromEntries(fields.map((key, i) => [key, i])), userIds: secret, TCString: secret, trackerURL: secret,
    events: [{reason: 'local-viewability-event', position: 'P1', generation: 4, localEventEmitted: true, callbackDelegated: true,
      callbackAvailable: false, trackersEnabled: false, deferredBillingDelegated: false, interrupted: false,
      adId: secret, auctionId: secret, bidder: secret, TCString: secret, trackerURL: secret}]});
  let getters = 0;
  for (const object of [f.native, f.native.counts, f.native.events[0]]) Object.defineProperty(object, 'ignored', {get() { getters++; throw Error(secret); }});
  Object.defineProperty(f.native.counts, 'requests', {get() { getters++; throw Error(secret); }});
  const native = f.controller.snapshot().native;
  assert.deepEqual(Object.keys(native).sort(), ['protocol', 'prebidVersion', 'active', 'stopped', 'gptReady', 'supported', 'firePixels', 'retainedBids', 'retainedSlots', 'counts', 'events'].sort());
  assert.deepEqual(Object.keys(native.counts).sort(), fields.filter(key => key !== 'requests').sort());
  assert.equal(native.counts.localEvents, 4); assert.equal(native.retainedBids, 7);
  assert.deepEqual(native.events[0], {reason: 'local-viewability-event', position: 'P1', generation: 4,
    localEventEmitted: true, callbackDelegated: true, callbackAvailable: false, trackersEnabled: false, deferredBillingDelegated: false, interrupted: false});
  assert.equal(getters, 0); assert.doesNotMatch(JSON.stringify(f.controller.snapshot()), new RegExp(secret));
  native.counts.localEvents = 999; native.events[0].position = 'Changed';
  assert.equal(f.controller.snapshot().native.counts.localEvents, 4); assert.equal(f.controller.snapshot().native.events[0].position, 'P1');
});

test('native diagnostic overflow or failure cannot expose raw payload or break runtime inspection', () => {
  const f = fixture(), slot = f.slot(); f.controller.defined(slot, 'P1'); f.before([slot]);
  f.native.events = Array.from({length: 101}, () => ({reason: 'requested', adId: 'private'}));
  f.native.counts = {requests: -1, localEvents: Infinity, nativeFrames: NaN};
  let snapshot = f.controller.snapshot(); assert.equal(snapshot.native.events, undefined); assert.deepEqual(snapshot.native.counts, {});
  f.onSnapshot = () => { throw Error('private diagnostic error'); }; snapshot = f.controller.snapshot();
  assert.deepEqual(snapshot.native, {phase: 'unavailable'}); assert.equal(snapshot.phase, 'observing');
  assert.doesNotMatch(JSON.stringify(snapshot), /private/); assert.equal(f.effects.stops, 0);
});
