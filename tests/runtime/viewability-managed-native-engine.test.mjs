import assert from 'node:assert/strict';
import test from 'node:test';
import {createAdViewabilityEngine} from '../../worker/native-viewability-managed/native-engine.mjs';

function harness({queued = false, weak = true, observer = true, pixels = false} = {}) {
  const handlers = new Map(), nativeHandlers = new Map(), windowHandlers = new Map(), observers = [];
  const register = (map, name, fn) => { if (!map.has(name)) map.set(name, new Set()); map.get(name).add(fn); };
  const remove = (map, name, fn) => map.get(name)?.delete(fn);
  const emit = (map, name, value) => { for (const fn of [...(map.get(name) || [])]) fn(value); };
  const slots = [], domIds = new Map(), queuedCommands = [], sends = [], stages = [];
  const state = {ready: true, epoch: 1, nativeKnown: true, nativeKey: 'synthetic-consent-1', policy: true, mutatePolicy: null, mutateSender: null};
  function node(type, name, parent, doc) {
    const result = {nodeType: type, tagName: name, parentNode: parent, ownerDocument: doc, isConnected: true};
    result.contains = child => { while (child) { if (child === result) return true; child = child.parentNode; } return false; };
    return result;
  }
  const top = node(9, undefined, null, null); top.ownerDocument = null;
  top.documentElement = node(1, 'HTML', top, top); top.body = node(1, 'BODY', top.documentElement, top);
  top.querySelectorAll = selector => domIds.get(selector.slice(5, -2)) || [];
  class MutationObserver {
    constructor(callback) { this.callback = callback; this.records = []; this.target = null; this.disconnects = 0; observers.push(this); }
    observe(target, options) { this.target = target; this.options = options; }
    disconnect() { this.target = null; this.disconnects++; this.records = []; }
    takeRecords() { return this.records.splice(0); }
  }
  const pubads = {getSlots: () => slots, addEventListener: (name, fn) => register(handlers, name, fn), removeEventListener: (name, fn) => remove(handlers, name, fn)};
  const tag = queued ? {cmd: {push: fn => queuedCommands.push(fn)}} : {pubads: () => pubads, cmd: {push: fn => fn()}};
  const win = {document: top, WeakRef: weak ? WeakRef : undefined, MutationObserver: observer ? MutationObserver : undefined,
    googletag: tag, addEventListener: (name, fn) => register(windowHandlers, name, fn), removeEventListener: (name, fn) => remove(windowHandlers, name, fn)};
  const types = {BID_RESPONSE: 'bidResponse', AD_RENDER_SUCCEEDED: 'adRenderSucceeded', AD_RENDER_FAILED: 'adRenderFailed'};
  const consentData = {synthetic: 'private-consent-object'};
  const getConsent = native => ({ready: state.ready && (!native || native === consentData), epoch: state.epoch});
  const engine = createAdViewabilityEngine({win,
    events: {on: (name, fn) => register(nativeHandlers, name, fn), off: (name, fn) => remove(nativeHandlers, name, fn)}, eventTypes: types,
    getNativeConsent: () => ({known: state.nativeKnown, key: state.nativeKey, data: consentData}),
    policy(bid) { state.mutatePolicy?.(bid); return state.policy; },
    notify(bid, firePixels, allowed) {
      const facts = {localEventEmitted: false, callbackDelegated: false, callbackAvailable: true,
        trackersEnabled: false, deferredBillingDelegated: false, interrupted: false};
      for (const stage of ['pixels', 'callback', 'billing', 'event']) {
        if (!allowed()) { facts.interrupted = true; return facts; }
        if (stage === 'pixels' && firePixels) facts.trackersEnabled = true;
        if (stage === 'callback') facts.callbackDelegated = true;
        if (stage === 'billing' && bid.deferBilling === true) facts.deferredBillingDelegated = true;
        if (stage === 'event') { facts.localEventEmitted = true; sends.push({adId: bid.adId, auctionId: bid.auctionId, bidder: bid.bidder, firePixels}); }
        stages.push(stage); state.mutateSender?.(stage, bid);
      }
      return facts;
    }});
  function createSlot(code = 'P1') {
    const host = node(1, 'DIV', top.body, top); host.id = code; domIds.set(code, [...(domIds.get(code) || []), host]);
    const slot = {getSlotElementId: () => code}; slots.push(slot);
    return {slot, code, host};
  }
  function frameFor(position) {
    const wrapper = node(1, 'IFRAME', position.host, top);
    const doc = node(9, undefined, null, null); doc.ownerDocument = null;
    doc.documentElement = node(1, 'HTML', doc, doc); doc.body = node(1, 'BODY', doc.documentElement, doc);
    doc.defaultView = {frameElement: wrapper}; wrapper.contentWindow = doc.defaultView; wrapper.contentDocument = doc;
    const frame = node(1, 'IFRAME', doc.body, doc);
    const comment = node(8, undefined, doc.documentElement, doc);
    return {wrapper, doc, frame, comment};
  }
  const bid = (id = 'bid-A', code = 'P1', extra = {}) => ({adId: id, auctionId: 'auction-' + id, bidder: 'sample', adapterCode: 'sample',
    requestId: 'request-' + id, adUnitCode: code, mediaType: 'banner', source: 'client', deferBilling: false, ...extra});
  const owner = () => engine.publicApi.createOwner({siteId: 'synthetic-site', firePixels: pixels, getConsent});
  function response(value) { emit(nativeHandlers, types.BID_RESPONSE, value); }
  function request(position, values, api, fresh = false) {
    const prepared = api.prepare({slot: position.slot, code: position.code, adIds: values.map(value => value.adId), fresh});
    emit(handlers, 'slotRequested', {slot: position.slot}); return prepared;
  }
  function observerFor(target, kind) {
    return observers.findLast(value => value.target === target && (kind === 'frame' ? value.options.attributes && !value.options.childList : value.options.childList));
  }
  function appendRecord(target, addedNodes) { return {type: 'childList', target, addedNodes, removedNodes: []}; }
  function native(position, value, {commentFirst = false, success = true} = {}) {
    const f = frameFor(position), token = engine.beginRender(f.doc, value, value.adId);
    if (!token) return {...f, token, receipt: false};
    const documentObserver = observerFor(f.doc, 'document');
    if (commentFirst) {
      documentObserver.records.push(appendRecord(f.doc.documentElement, [f.comment]));
      assert.equal(engine.commentCreated(token, f.comment), true);
    }
    documentObserver.records.push(appendRecord(f.doc.body, [f.frame]));
    const receipt = engine.frameCreated(token, f.frame);
    if (!commentFirst && receipt) {
      documentObserver.records.push(appendRecord(f.doc.documentElement, [f.comment]));
      assert.equal(engine.commentCreated(token, f.comment), true);
    }
    if (success) emit(nativeHandlers, types.AD_RENDER_SUCCEEDED, {doc: f.doc, bid: value, adId: value.adId});
    return {...f, token, receipt};
  }
  const render = (position, values = {}) => emit(handlers, 'slotRenderEnded', {slot: position.slot, isEmpty: false, isBackfill: false, ...values});
  const view = (position, event = {slot: position.slot}) => { emit(handlers, 'impressionViewable', event); return event; };
  return {engine, owner, getConsent, win, top, state, slots, handlers, nativeHandlers, windowHandlers, observers, sends, stages,
    queuedCommands, pubads, domIds, createSlot, frameFor, bid, response, request, native, render, view, observerFor, appendRecord,
    nativeEmit: (type, value) => emit(nativeHandlers, type, value), gptEmit: (type, value) => emit(handlers, type, value),
    listenerCount: () => [...handlers.values(), ...nativeHandlers.values(), ...windowHandlers.values()].reduce((n, set) => n + set.size, 0)};
}

test('OFF construction installs no listener or queued callback; unsupported environments stay inert', () => {
  const h = harness({queued: true}); assert.equal(h.listenerCount(), 0); assert.equal(h.queuedCommands.length, 0);
  for (const options of [{weak: false}, {observer: false}]) { const u = harness(options); assert.equal(u.owner(), null); assert.equal(u.listenerCount(), 0); }
});

test('native A then B emit exact current identities once on a previously viewed slot', () => {
  const h = harness(), api = h.owner(), position = h.createSlot();
  for (const [id, fresh, commentFirst] of [['A', true, false], ['B', false, true]]) {
    const value = h.bid(id); h.response(value); assert.equal(h.request(position, [value], api, fresh), true);
    const f = h.native(position, value, {commentFirst}); assert.equal(f.receipt, true); h.render(position);
    const event = h.view(position); h.view(position, event); h.view(position);
  }
  assert.deepEqual(h.sends.map(value => value.adId), ['A', 'B']);
  assert.equal(api.snapshot().counts.localEvents, 2); assert.equal(api.snapshot().counts.trackerDelegations, 0);
  assert(h.observers.every(value => value.target === null));
});

test('cached bid identity and an exact alias survive admission without selecting or modifying bids', () => {
  const h = harness({pixels: true}), api = h.owner(), position = h.createSlot('P10');
  const value = h.bid('cached-A', 'P10', {auctionId: 'original-cache-auction', bidder: 'sample_secondary', adapterCode: 'sample_secondary'});
  const before = structuredClone(value); h.response(value); h.request(position, [value], api, true); h.native(position, value); h.render(position); h.view(position);
  assert.deepEqual(value, before); assert.equal(h.sends[0].auctionId, 'original-cache-auction'); assert.equal(h.sends[0].bidder, 'sample_secondary');
  assert.equal(api.snapshot().counts.trackerDelegations, 1);
});

test('direct, AdX, empty and targeting-only cycles never reuse an old Prebid winner', () => {
  const h = harness(), api = h.owner(), position = h.createSlot();
  const a = h.bid('A'); h.response(a); h.request(position, [a], api, true); h.native(position, a); h.render(position); h.view(position);
  h.request(position, [], api); h.render(position, {isBackfill: false}); h.view(position);
  h.request(position, [a], api); h.render(position, {isBackfill: true}); h.view(position);
  h.request(position, [], api); h.render(position, {isEmpty: true});
  const b = h.bid('B'); h.response(b); h.request(position, [b], api); h.render(position); h.view(position);
  assert.deepEqual(h.sends.map(value => value.adId), ['A']);
});

test('filled unviewed history and coalesced prepares are permanently ambiguous', () => {
  for (const mode of ['unviewed', 'coalesced']) {
    const h = harness(), api = h.owner(), position = h.createSlot(), a = h.bid('A'), b = h.bid('B');
    h.response(a); h.response(b);
    if (mode === 'unviewed') { h.request(position, [a], api, true); h.native(position, a); h.render(position); }
    else assert.equal(api.prepare({slot: position.slot, code: position.code, adIds: ['A'], fresh: true}), true);
    assert.equal(api.prepare({slot: position.slot, code: position.code, adIds: ['B'], fresh: false}), false);
    h.gptEmit('slotRequested', {slot: position.slot}); h.native(position, b); h.render(position); h.view(position);
    assert.equal(h.sends.length, 0); assert(api.snapshot().events.some(event => event.reason.includes('ambiguous') || event.reason.includes('multiple-prepares')));
  }
});

test('existing, previously requested and foreign-refreshed slots do not acquire invented history', () => {
  for (const mode of ['existing', 'observed-request', 'foreign-refresh']) {
    const h = harness(), api = h.owner(), position = h.createSlot(), value = h.bid(); h.response(value);
    if (mode === 'observed-request') h.gptEmit('slotRequested', {slot: position.slot});
    if (mode === 'foreign-refresh') { h.request(position, [value], api, true); h.native(position, value); h.render(position); h.view(position); h.gptEmit('slotRequested', {slot: position.slot}); }
    const before = h.sends.length;
    h.request(position, [value], api, mode !== 'existing'); h.native(position, value); h.render(position); h.view(position);
    assert.equal(h.sends.length, before);
  }
});

test('late old render callbacks, cloned responses and mutated identity cannot match a current admission', () => {
  for (const mode of ['old', 'clone', 'mutated']) {
    const h = harness(), api = h.owner(), position = h.createSlot(), a = h.bid('A'), b = h.bid('B'); h.response(a); h.response(b);
    h.request(position, [b], api, true);
    const value = mode === 'old' ? a : mode === 'clone' ? {...b} : b;
    if (mode === 'mutated') b.auctionId = 'changed-auction';
    assert.equal(h.native(position, value).token, null); h.render(position); h.view(position); assert.equal(h.sends.length, 0);
  }
});

test('pre-render and same-task structural replacements are rejected before the observer callback runs', () => {
  for (const mode of ['before-frame', 'after-frame', 'text-change']) {
    const h = harness(), api = h.owner(), position = h.createSlot(), value = h.bid(); h.response(value); h.request(position, [value], api, true);
    const f = h.frameFor(position), token = h.engine.beginRender(f.doc, value, value.adId), observer = h.observerFor(f.doc, 'document');
    if (mode === 'before-frame') observer.records.push({type: 'childList', target: f.doc.body, addedNodes: [], removedNodes: [{}]});
    observer.records.push(h.appendRecord(f.doc.body, [f.frame]));
    const receipt = h.engine.frameCreated(token, f.frame);
    if (mode === 'before-frame') assert.equal(receipt, false);
    else {
      assert.equal(receipt, true);
      observer.records.push(mode === 'text-change' ? {type: 'characterData', target: {}} : {type: 'childList', target: f.doc.body, addedNodes: [], removedNodes: [{}]});
      h.nativeEmit('adRenderSucceeded', {doc: f.doc, bid: value, adId: value.adId});
    }
    h.render(position); h.view(position); assert.equal(h.sends.length, 0);
    assert(h.observers.every(item => item.target === null));
  }
});

test('only one exact native append is permitted; remove/reinsert and unrelated added content invalidate', () => {
  for (const mode of ['reinsert', 'extra-node', 'second-frame']) {
    const h = harness(), api = h.owner(), position = h.createSlot(), value = h.bid(); h.response(value); h.request(position, [value], api, true);
    const f = h.native(position, value), observer = h.observerFor(f.doc, 'document');
    if (mode === 'second-frame') assert.equal(h.engine.frameCreated(f.token, {...f.frame}), false);
    else observer.records.push(mode === 'reinsert' ? {type: 'childList', target: f.doc.body, removedNodes: [f.frame], addedNodes: [f.frame]} : h.appendRecord(f.doc.body, [{}]));
    h.render(position); h.view(position); assert.equal(h.sends.length, 0);
  }
});

test('same-value frame navigation, owner/ancestor moves and wrapper replacement invalidate synchronously', () => {
  for (const mode of ['frame-srcdoc', 'wrapper-src', 'ancestor-move', 'new-wrapper-doc', 'detached']) {
    const h = harness(), api = h.owner(), position = h.createSlot(), value = h.bid(); h.response(value); h.request(position, [value], api, true);
    const f = h.native(position, value);
    if (mode === 'frame-srcdoc') h.observerFor(f.frame, 'frame').records.push({type: 'attributes', target: f.frame, attributeName: 'srcdoc'});
    if (mode === 'wrapper-src') h.observerFor(h.top, 'owner').records.push({type: 'attributes', target: f.wrapper, attributeName: 'src'});
    if (mode === 'ancestor-move') h.observerFor(h.top, 'owner').records.push({type: 'childList', target: h.top.body, addedNodes: [position.host], removedNodes: [position.host]});
    if (mode === 'new-wrapper-doc') f.wrapper.contentDocument = {};
    if (mode === 'detached') f.wrapper.isConnected = false;
    h.render(position); h.view(position); assert.equal(h.sends.length, 0);
  }
});

test('unrelated top-page mutations do not invalidate the owned frame', () => {
  const h = harness(), api = h.owner(), position = h.createSlot(), value = h.bid(); h.response(value); h.request(position, [value], api, true);
  h.native(position, value); h.observerFor(h.top, 'owner').records.push({type: 'childList', target: h.top.body, addedNodes: [{}], removedNodes: []});
  h.render(position); h.view(position); assert.equal(h.sends.length, 1);
});

test('consent epoch/native scope/P7 checks are current, including synchronous sender and policy changes', () => {
  for (const mode of ['epoch', 'native-key', 'unknown-native', 'denied-policy', 'policy-revoke', 'sender-revoke', 'billing-flip']) {
    const h = harness(), api = h.owner(), position = h.createSlot(), value = h.bid(); h.response(value); h.request(position, [value], api, true); h.native(position, value); h.render(position);
    if (mode === 'epoch') h.state.epoch++;
    if (mode === 'native-key') h.state.nativeKey = 'changed';
    if (mode === 'unknown-native') h.state.nativeKnown = false;
    if (mode === 'denied-policy') h.state.policy = false;
    if (mode === 'policy-revoke') h.state.mutatePolicy = () => { h.state.epoch++; };
    if (mode === 'sender-revoke') h.state.mutateSender = stage => { if (stage === 'callback') h.state.epoch++; };
    if (mode === 'billing-flip') h.state.mutateSender = (stage, bid) => { if (stage === 'callback') bid.deferBilling = true; };
    h.view(position); assert.equal(h.sends.length, 0);
    assert.equal(api.snapshot().counts.deferredBillingDelegations, 0);
    if (mode === 'sender-revoke' || mode === 'billing-flip') {
      assert.equal(api.snapshot().counts.notifyAttempts, 1); assert.equal(api.snapshot().counts.callbackDelegations, 1); assert.equal(api.snapshot().counts.interrupted, 1);
    }
  }
});

test('exact supported client/banner identity is required; duplicates and unsupported alternate bidders skip', () => {
  for (const extra of [{source: 's2s'}, {source: undefined}, {mediaType: 'native'}, {mediaType: 'video'}, {adapterCode: 'different'}]) {
    const h = harness(), api = h.owner(), position = h.createSlot(), value = h.bid('A', 'P1', extra); h.response(value); h.request(position, [value], api, true);
    assert.equal(h.native(position, value).token, null); h.render(position); h.view(position); assert.equal(h.sends.length, 0);
  }
  const h = harness(), api = h.owner(), position = h.createSlot(), a = h.bid(); h.response(a); h.response({...a}); h.request(position, [a], api, true);
  assert.equal(h.native(position, a).token, null); h.render(position); h.view(position); assert.equal(h.sends.length, 0);
});

test('stop before GPT load leaves its queued callback inert and repeated configurations do not leak', () => {
  const h = harness({queued: true}), api = h.owner(); assert(api); assert.equal(h.queuedCommands.length, 1);
  assert.equal(h.owner(), api); assert.equal(h.listenerCount(), 5);
  api.stop(); assert.equal(h.listenerCount(), 0); h.win.googletag.pubads = () => h.pubads;
  h.queuedCommands[0](); assert.equal(h.listenerCount(), 0); assert.equal(h.owner(), null); assert.equal(api.snapshot().stopped, true);
});

test('stop/consent invalidation releases owned observers and diagnostics never expose raw bid/consent data', () => {
  const h = harness(), api = h.owner(), position = h.createSlot(), value = h.bid('A', 'P1', {ad: 'private-markup', userIdAsEids: ['private-eid']});
  h.response(value); h.request(position, [value], api, true); h.native(position, value); api.consentChanged();
  assert(h.observers.every(item => item.target === null));
  h.render(position); h.view(position); assert.equal(h.sends.length, 0);
  const output = JSON.stringify(api.snapshot()); assert(!output.includes('private-')); assert(!output.includes('synthetic-consent-1'));
  api.stop(); assert.equal(h.listenerCount(), 0); assert.equal(api.snapshot().retainedBids, 0); assert.equal(api.snapshot().retainedSlots, 0);
});

test('the bounded index evicts old evidence without disabling later fresh signals or changing a bid', () => {
  const h = harness(), api = h.owner(), position = h.createSlot(), first = h.bid('old-0');
  h.response(first);
  let last;
  for (let i = 1; i <= 8192; i++) { last = h.bid('new-' + i); h.response(last); }
  assert.equal(api.snapshot().retainedBids, 8192);
  h.request(position, [first], api, true); assert.equal(h.native(position, first).token, null); h.render(position); h.view(position);
  h.request(position, [last], api); h.native(position, last); h.render(position); h.view(position);
  assert.deepEqual(h.sends.map(value => value.adId), ['new-8192']);
});

test('null documents, duplicate slot IDs, replaced Slot objects and malformed admission skip safely', () => {
  const h = harness(), api = h.owner(), position = h.createSlot(), value = h.bid(); h.response(value);
  assert.equal(api.prepare({slot: position.slot, code: position.code, adIds: new Proxy([], {get() { throw Error('Synthetic input error'); }}), fresh: true}), false);
  h.gptEmit('slotRequested', {slot: position.slot}); h.render(position, {isEmpty: true});
  h.request(position, [value], api); assert.equal(h.engine.beginRender(null, value, value.adId), null);
  h.createSlot('P1'); assert.equal(h.native(position, value).token, null);
  h.render(position); h.view(position); assert.equal(h.sends.length, 0);
  h.slots.splice(0, 1); assert.equal(h.native(position, value).token, null); assert.equal(h.sends.length, 0);
});

test('a connected frame navigation before its private receipt is caught by the begin observer', () => {
  const h = harness(), api = h.owner(), position = h.createSlot(), value = h.bid(); h.response(value); h.request(position, [value], api, true);
  const f = h.frameFor(position), token = h.engine.beginRender(f.doc, value, value.adId), observer = h.observerFor(f.doc, 'document');
  assert.deepEqual(observer.options.attributeFilter, ['src', 'srcdoc']);
  observer.records.push(h.appendRecord(f.doc.body, [f.frame]), {type: 'attributes', target: f.frame, attributeName: 'srcdoc'});
  assert.equal(h.engine.frameCreated(token, f.frame), false);
  h.nativeEmit('adRenderSucceeded', {doc: f.doc, bid: value, adId: value.adId}); h.render(position); h.view(position);
  assert.equal(h.sends.length, 0);
});

test('warm native success before the decorative comment still preserves the exact owned append', () => {
  const h = harness(), api = h.owner(), position = h.createSlot(), value = h.bid('warm', 'P1', {deferBilling: true});
  h.response(value); h.request(position, [value], api, true);
  const f = h.frameFor(position), token = h.engine.beginRender(f.doc, value, value.adId), observer = h.observerFor(f.doc, 'document');
  observer.records.push(h.appendRecord(f.doc.body, [f.frame])); assert.equal(h.engine.frameCreated(token, f.frame), true);
  h.nativeEmit('adRenderSucceeded', {doc: f.doc, bid: value, adId: value.adId});
  observer.records.push(h.appendRecord(f.doc.documentElement, [f.comment])); assert.equal(h.engine.commentCreated(token, f.comment), true);
  h.render(position); h.view(position); h.view(position);
  assert.equal(h.sends.length, 1); assert.equal(api.snapshot().counts.deferredBillingDelegations, 1);
});

test('an already consumed old event object cannot view a later native request', () => {
  const h = harness(), api = h.owner(), position = h.createSlot(), a = h.bid('A'), b = h.bid('B'); h.response(a); h.response(b);
  h.request(position, [a], api, true); h.native(position, a); h.render(position); const old = h.view(position);
  h.request(position, [b], api); h.native(position, b); h.render(position); h.view(position, old);
  assert.deepEqual(h.sends.map(value => value.adId), ['A']);
  h.view(position); assert.deepEqual(h.sends.map(value => value.adId), ['A', 'B']);
});

test('consent invalidation clears old private admission evidence while allowing new epoch bids', () => {
  const h = harness(), api = h.owner(), position = h.createSlot(), a = h.bid('A'); h.response(a); h.request(position, [a], api, true); h.native(position, a);
  h.state.epoch++; h.state.nativeKey = 'new-private-native-key'; api.consentChanged();
  assert.equal(api.snapshot().retainedBids, 0); h.render(position); h.view(position);
  h.request(position, [a], api); assert.equal(h.native(position, a).token, null); h.render(position); h.view(position);
  const b = h.bid('B'); h.response(b); h.request(position, [b], api); h.native(position, b); h.render(position); h.view(position);
  assert.deepEqual(h.sends.map(value => value.adId), ['B']);
  assert(!JSON.stringify(api.snapshot()).includes('new-private-native-key'));
});

test('a bid admitted to an earlier request cannot adopt a newer cycle after native deferred rendering', () => {
  for (const prior of ['empty', 'viewed']) {
    const h = harness(), api = h.owner(), position = h.createSlot(), value = h.bid('deferred'); h.response(value);
    h.request(position, [value], api, true);
    if (prior === 'empty') h.render(position, {isEmpty: true});
    else { h.render(position); h.view(position); }
    h.request(position, [value], api);
    const f = h.frameFor(position);
    assert.equal(h.engine.beginRender(f.doc, value, value.adId), null);
    h.render(position); h.view(position);
    assert.equal(h.sends.length, 0);
    assert(api.snapshot().events.some(event => event.reason === 'bid-previously-admitted'));
  }
});

test('managed native protocol retires only exact slot instances and preserves an unviewed sibling',()=>{
  const h=harness(),api=h.owner(),p1=h.createSlot('P1'),p2=h.createSlot('P2');
  assert.equal(h.engine.publicApi.protocol,'ad-viewability-2');
  assert.deepEqual(h.engine.publicApi.capabilities,['retire-slots','bfcache-resume']);
  const a=h.bid('old-P1','P1'),b=h.bid('live-P2','P2');
  h.response(a);h.response(b);h.request(p1,[a],api,true);const f1=h.native(p1,a);h.render(p1);
  h.request(p2,[b],api,true);const f2=h.native(p2,b);h.render(p2);
  assert.equal(api.retireSlots([p1.slot,p1.slot]),1);assert.equal(api.snapshot().retainedSlots,1);
  assert.equal(h.observerFor(f1.doc,'document'),undefined);
  assert(h.observerFor(f2.doc,'document'));assert.equal(api.snapshot().stopped,false);
  h.view(p1);h.view(p2);assert.deepEqual(h.sends.map(value=>value.adId),['live-P2']);
  assert.equal(api.prepare({slot:p1.slot,code:'P1',adIds:['old-P1'],fresh:true}),false);
  assert.equal(h.engine.frameCreated(f1.token,f1.frame),false);
});

test('same-ID replacement keeps its already received fresh bid and ignores stale disposer/native callbacks',()=>{
  const h=harness(),api=h.owner(),old=h.createSlot('P1'),a=h.bid('old'),b=h.bid('replacement');
  h.response(a);h.request(old,[a],api,true);const frame=h.native(old,a);h.render(old);
  h.response(b);assert.equal(api.retireSlots([old.slot]),1);
  h.slots.splice(h.slots.indexOf(old.slot),1);h.domIds.delete('P1');old.host.isConnected=false;
  const next=h.createSlot('P1');assert.equal(h.request(next,[b],api,true),true);h.native(next,b);h.render(next);
  assert.equal(api.retireSlots([old.slot]),0);
  h.nativeEmit('adRenderSucceeded',{doc:frame.doc,bid:a,adId:a.adId});h.view(old);h.view(next);
  assert.deepEqual(h.sends.map(value=>value.adId),['replacement']);assert.equal(api.snapshot().retainedSlots,1);
});

test('repeated retirement beyond the old capacity releases exact admissions and every observer',()=>{
  const h=harness(),api=h.owner();
  for(let i=0;i<160;i++){
    const position=h.createSlot('P1'),value=h.bid('churn-'+i);h.response(value);
    assert.equal(h.request(position,[value],api,true),true);assert(h.native(position,value).receipt);h.render(position);
    assert.equal(api.retireSlots([position.slot]),1);assert.equal(api.snapshot().retainedSlots,0);assert.equal(api.snapshot().retainedBids,0);
    assert(h.observers.every(observer=>observer.target===null));
    h.slots.splice(0);h.domIds.delete('P1');position.host.isConnected=false;
  }
  assert.equal(api.snapshot().stopped,false);assert.equal(h.sends.length,0);
});

test('persisted page lifecycle parks feedback and resumes the same proven render without terminal stop',()=>{
  const h=harness(),api=h.owner(),position=h.createSlot(),value=h.bid('retained');
  h.response(value);h.request(position,[value],api,true);h.native(position,value);h.render(position);
  for(const listener of h.windowHandlers.get('pagehide'))listener({persisted:true});
  assert.equal(api.snapshot().suspended,true);assert.equal(api.snapshot().stopped,false);assert.equal(api.snapshot().retainedSlots,1);
  assert.equal(h.sends.length,0);assert.equal(api.prepare({slot:position.slot,code:'P1',adIds:[],fresh:false}),false);
  for(const listener of h.windowHandlers.get('pageshow'))listener({persisted:true});
  assert.equal(api.snapshot().suspended,false);h.view(position);assert.deepEqual(h.sends.map(row=>row.adId),['retained']);
  for(const listener of h.windowHandlers.get('pagehide'))listener({persisted:false});
  assert.equal(api.snapshot().stopped,true);assert.equal(h.listenerCount(),0);
});

test('resume cannot preserve a changed consent or frame proof and a fresh epoch can start safely',()=>{
  for(const change of ['consent','frame']){
    const h=harness(),api=h.owner(),position=h.createSlot(),old=h.bid('before-park');
    h.response(old);h.request(position,[old],api,true);const frame=h.native(position,old);h.render(position);api.suspend();
    if(change==='consent'){h.state.epoch++;h.state.nativeKey='changed';}
    else frame.wrapper.contentDocument={};
    api.resume();h.view(position);assert.equal(h.sends.length,0);
    const fresh=h.bid('after-park');h.response(fresh);assert.equal(h.request(position,[fresh],api),true);h.native(position,fresh);h.render(position);h.view(position);
    assert.deepEqual(h.sends.map(row=>row.adId),['after-park']);
  }
});

test('retirement remains precise while suspended and a queued GPT install may resume later',()=>{
  const h=harness({queued:true}),api=h.owner();api.suspend();h.win.googletag.pubads=()=>h.pubads;h.queuedCommands[0]();
  assert.equal(api.snapshot().gptReady,false);api.resume();assert.equal(api.snapshot().gptReady,true);
  const position=h.createSlot(),value=h.bid();h.response(value);h.request(position,[value],api,true);h.native(position,value);api.suspend();
  assert.equal(api.retireSlots([position.slot]),1);assert.equal(api.snapshot().retainedSlots,0);assert(h.observers.every(observer=>observer.target===null));
  api.resume();h.view(position);assert.equal(h.sends.length,0);
});

test('parked GPT or native invalidations cannot resurrect old proof and never affect an unrelated sibling',()=>{
  for(const change of ['request','backfill','empty','native-failure']){
    const h=harness(),api=h.owner(),p1=h.createSlot('P1'),p2=h.createSlot('P2'),a=h.bid('affected','P1'),b=h.bid('sibling','P2');
    h.response(a);h.response(b);h.request(p1,[a],api,true);h.native(p1,a);h.render(p1);
    h.request(p2,[b],api,true);h.native(p2,b);h.render(p2);api.suspend();
    if(change==='request')h.gptEmit('slotRequested',{slot:p1.slot});
    if(change==='backfill')h.render(p1,{isBackfill:true});
    if(change==='empty')h.render(p1,{isEmpty:true});
    if(change==='native-failure')h.nativeEmit('adRenderFailed',{bid:a,adId:a.adId});
    api.resume();h.view(p1);h.view(p2);
    assert.deepEqual(h.sends.map(value=>value.adId),['sibling'],change);
    assert.equal(api.snapshot().stopped,false);
  }
});

test('a natural view consumed while parked cannot replay and allows a later fresh owned cycle',()=>{
  const h=harness(),api=h.owner(),p1=h.createSlot('P1'),p2=h.createSlot('P2'),a=h.bid('parked','P1'),b=h.bid('sibling','P2');
  h.response(a);h.response(b);h.request(p1,[a],api,true);h.native(p1,a);h.render(p1);
  h.request(p2,[b],api,true);h.native(p2,b);h.render(p2);api.suspend();
  const oldEvent=h.view(p1);assert.equal(h.sends.length,0);api.resume();h.view(p1,oldEvent);assert.equal(h.sends.length,0);
  const next=h.bid('fresh-after-park','P1');h.response(next);assert.equal(h.request(p1,[next],api),true);h.native(p1,next);h.render(p1);
  h.view(p1,oldEvent);assert.equal(h.sends.length,0);h.view(p1);h.view(p2);
  assert.deepEqual(h.sends.map(value=>value.adId),['fresh-after-park','sibling']);
});
