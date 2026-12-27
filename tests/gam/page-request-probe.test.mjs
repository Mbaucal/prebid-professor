import test from 'node:test';
import assert from 'node:assert/strict';
import {createGamPageRequestMarker} from '../../worker/experiments/gam-page-request-probe.mjs';

function fixture() {
  const win = {document: {}}, slots = [], listeners = [];
  const service = {
    addEventListener(name, listener) { assert.equal(name, 'slotRequested'); listeners.push(listener); },
    getSlots() { return slots.slice(); },
  };
  const owns = slot => slots.includes(slot);
  const marker = createGamPageRequestMarker(win, {owns});
  function slot(id) {
    const values = {Variant: 'B', VersionId: 'example_1', publisher_key: 'preserved'};
    const result = {
      id, values,
      setConfig({targeting}) { Object.assign(values, targeting); },
      setTargeting(key, value) { values[key] = value; },
      clearTargeting(key) { delete values[key]; },
    };
    slots.push(result);
    return result;
  }
  const requested = slot => listeners.forEach(listener => listener({slot}));
  return {win, marker, service, slots, listeners, slot, owns, requested};
}

test('one slot in a batch is first; a confirmed request resets it before refresh and later slots', () => {
  const f = fixture(), a = f.slot('A'), b = f.slot('B'), wire = [];
  function native(list) {
    assert.equal(this, f.service);
    wire.push(list.map(slot => ({id: slot.id, ...slot.values})));
    list.forEach(f.requested);
    return 'native result';
  }
  assert.equal(f.marker.dispatch(native, f.service, [a, b]), 'native result');
  assert.deepEqual(wire[0].map(row => row.aq_page_request), ['first', 'other']);
  assert.equal(a.values.aq_page_request, 'other');
  f.marker.dispatch(native, f.service, [a]);
  f.marker.dispatch(native, f.service, [f.slot('Lazy')]);
  assert(wire.slice(1).flat().every(row => row.aq_page_request === 'other'));
  for (const row of wire.flat()) {
    assert.equal(row.Variant, 'B'); assert.equal(row.VersionId, 'example_1');
    assert.equal(row.publisher_key, 'preserved');
  }
});

test('a second immediate call preserves the reserved first slot until GPT actually requests it', () => {
  const f = fixture(), a = f.slot('A'), b = f.slot('B');
  const calls = [];
  function queued(list) { calls.push(list); }
  f.marker.dispatch(queued, f.service, [a, b]);
  f.marker.dispatch(queued, f.service, [a]);
  assert.equal(f.marker.snapshot().phase, 'pending');
  assert.equal(a.values.aq_page_request, 'first');
  assert.equal(b.values.aq_page_request, 'other');
  // The separate native-GPT wire test proves actual coalescing; this check
  // asserts that the reservation is not consumed merely by refresh returning.
  f.requested(b);
  assert.equal(f.marker.snapshot().phase, 'pending');
  assert.equal(a.values.aq_page_request, 'first');
  f.requested(a);
  assert.equal(f.marker.snapshot().phase, 'confirmed');
  assert.equal(a.values.aq_page_request, 'other');
  assert.equal(calls.length, 2);
});

test('duplicate factories share one reservation and one listener on the same document', () => {
  const f = fixture(), a = f.slot('A'), b = f.slot('B');
  f.marker.before(f.service, [a]);
  const duplicate = createGamPageRequestMarker(f.win, {owns: f.owns});
  duplicate.before(f.service, [b]);
  assert.equal(f.listeners.length, 1);
  assert.equal(a.values.aq_page_request, 'first');
  assert.equal(b.values.aq_page_request, 'other');
  f.requested(a);
  duplicate.before(f.service, [b]);
  assert.equal(b.values.aq_page_request, 'other');
  assert.equal(duplicate.snapshot().phase, 'confirmed');
});

test('empty and unowned final lists do not claim the first request or register listeners', () => {
  const f = fixture(); let calls = 0;
  const native = list => { calls++; assert(Array.isArray(list)); };
  f.marker.dispatch(native, f.service, []);
  f.marker.dispatch(native, f.service, [{setConfig() { assert.fail('unowned targeting touched'); }}]);
  assert.equal(calls, 2);
  assert.equal(f.marker.snapshot().phase, 'idle');
  assert.equal(f.listeners.length, 0);
  const a = f.slot('A'); f.marker.before(f.service, [a]);
  assert.equal(a.values.aq_page_request, 'first');
});

test('an ambiguous native exception preserves the exception and never re-arms first', () => {
  const f = fixture(), a = f.slot('A'), error = new Error('native failure');
  let calls = 0;
  assert.throws(() => f.marker.dispatch(() => { calls++; throw error; }, f.service, [a]), value => value === error);
  assert.equal(calls, 1); assert.equal(f.marker.snapshot().phase, 'uncertain');
  assert.equal(a.values.aq_page_request, 'other');
  f.marker.before(f.service, [a, f.slot('B')]);
  assert(f.slots.every(slot => slot.values.aq_page_request === 'other'));
});

test('first-request cleanup falls back to the narrow setter and then narrow clear without touching other keys', () => {
  for (const clear of [false, true]) {
    const f = fixture(), a = f.slot('A'); f.marker.before(f.service, [a]);
    a.setConfig = () => { throw Error('setConfig unavailable'); };
    if (clear) a.setTargeting = () => { throw Error('setter unavailable'); };
    f.requested(a);
    assert.notEqual(a.values.aq_page_request, 'first');
    assert.equal(a.values.Variant, 'B'); assert.equal(a.values.VersionId, 'example_1');
    assert.equal(f.marker.snapshot().resetFailed, false);
  }
});

test('failed targeting does not stop delivery or fabricate a reliable count', () => {
  const f = fixture(), a = f.slot('A'); let calls = 0;
  a.setConfig = a.setTargeting = a.clearTargeting = () => { throw Error('unavailable'); };
  f.marker.dispatch(() => { calls++; }, f.service, [a]);
  assert.equal(calls, 1);
  assert.equal(f.marker.snapshot().phase, 'uncertain');
  assert.equal(f.marker.snapshot().taggingFailed, true);
  assert.equal(f.marker.snapshot().resetFailed, true);
});

test('a confirmed-destroyed pending slot can be replaced, while a failed inspection cannot re-arm it', () => {
  for (const unknown of [false, true]) {
    const f = fixture(), a = f.slot('A'), b = f.slot('B');
    f.marker.before(f.service, [a]);
    if (unknown) f.service.getSlots = () => { throw Error('unknown'); };
    else f.slots.splice(f.slots.indexOf(a), 1);
    f.marker.before(f.service, [b]);
    assert.equal(b.values.aq_page_request, unknown ? 'other' : 'first');
  }
});

test('missing request-event support leaves ads running but does not claim a first marker', () => {
  const f = fixture(), a = f.slot('A'); delete f.service.addEventListener;
  let calls = 0; f.marker.dispatch(() => { calls++; }, f.service, [a]);
  assert.equal(calls, 1); assert.equal(a.values.aq_page_request, 'other');
  assert.equal(f.marker.snapshot().phase, 'unavailable');
});

test('a new document starts independently without browser storage or an extra request', () => {
  const first = fixture(), second = fixture();
  const a = first.slot('A'), b = second.slot('B');
  first.marker.before(first.service, [a]); first.requested(a);
  second.marker.before(second.service, [b]);
  assert.equal(a.values.aq_page_request, 'other'); assert.equal(b.values.aq_page_request, 'first');
});
