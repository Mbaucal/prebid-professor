/**
 * 3.27: document-owned request marker; no storage, collector or serving policy.
 * The caller supplies its final, explicit consent/visibility-authorized slots.
 * Every owned request, including refresh, must pass through before().
 */
export function createGamPageRequestMarker(win, {owns} = {}) {
  if (!win || !win.document || typeof owns !== 'function') throw new TypeError('A document and explicit slot ownership are required.');
  const key = Symbol.for('aq.gam-page-request.v1');
  let descriptor = Object.getOwnPropertyDescriptor(win.document, key);
  if (!descriptor) {
    Object.defineProperty(win.document, key, {
      value: {schemaVersion: 2, phase: 'idle', firstSlot: null, services: new WeakSet(),
        listener: null, taggingFailed: false, resetFailed: false},
      enumerable: false, writable: false, configurable: false,
    });
    descriptor = Object.getOwnPropertyDescriptor(win.document, key);
  }
  const state = descriptor.value;
  if (!state || state.schemaVersion !== 2 || !['idle', 'pending', 'confirmed', 'uncertain', 'unavailable'].includes(state.phase)) {
    throw new TypeError('Unknown document marker state.');
  }

  function mark(slot, value) {
    try {
      if (typeof slot.setConfig === 'function') {
        slot.setConfig({targeting: {aq_page_request: value}});
        return true;
      }
    } catch (_) { /* Preserve delivery if one targeting API is unavailable. */ }
    try {
      if (typeof slot.setTargeting === 'function') {
        slot.setTargeting('aq_page_request', value);
        return true;
      }
    } catch (_) { /* A failed reset must also try the narrow clear operation. */ }
    if (value === 'other') {
      try {
        if (typeof slot.clearTargeting === 'function') {
          slot.clearTargeting('aq_page_request');
          return true;
        }
      } catch (_) { /* Arbitrary failure of every targeting API is not measurable. */ }
    }
    return false;
  }
  function reset() {
    if (state.firstSlot && !mark(state.firstSlot, 'other')) state.resetFailed = true;
  }
  if (!state.listener) {
    state.listener = event => {
      if (!event || event.slot !== state.firstSlot || state.phase !== 'pending') return;
      // Native GPT can cancel a queued slot when refresh is called again.
      // Its request event, not refresh() returning, confirms this reservation.
      state.phase = 'confirmed';
      reset();
    };
  }
  function listen(service) {
    try {
      if (state.services.has(service)) return true;
      if (typeof service.addEventListener !== 'function') return false;
      service.addEventListener('slotRequested', state.listener);
      state.services.add(service);
      return true;
    } catch (_) { return false; }
  }
  function lockOut() {
    if (state.phase === 'idle' || state.phase === 'pending') state.phase = 'uncertain';
    reset();
  }

  function before(service, list) {
    if (!Array.isArray(list)) throw new TypeError('Pass the explicit final slot list.');
    const slots = [], seen = new Set();
    for (const slot of list) {
      if (!slot || seen.has(slot)) continue;
      seen.add(slot);
      try { if (owns(slot)) slots.push(slot); } catch (_) { /* Unknown ownership is not measured. */ }
    }
    if (!slots.length) return {eligible: 0, first: false};
    if (!listen(service)) { reset(); state.phase = 'unavailable'; }
    if (state.phase === 'pending') {
      // A destroyed slot that never emitted a request can be replaced. An
      // unknown/failed inspection is not evidence permitting a new first.
      try {
        const active = service.getSlots();
        if (Array.isArray(active) && !active.includes(state.firstSlot)) {
          reset();
          if (!state.resetFailed) { state.phase = 'idle'; state.firstSlot = null; }
          else state.phase = 'uncertain';
        }
      } catch (_) { /* Keep the reservation while its outcome is unknown. */ }
    }
    if (state.phase === 'idle') {
      // Reserve before setters/native refresh: synchronous callbacks may reenter.
      state.phase = 'pending';
      state.firstSlot = slots[0];
    }
    for (const slot of slots) {
      const value = state.phase === 'pending' && slot === state.firstSlot ? 'first' : 'other';
      // Slot scope overrides page targeting; never put first in cust_params.
      if (!mark(slot, value)) { state.taggingFailed = true; lockOut(); }
    }
    return {eligible: slots.length, first: state.phase === 'pending', phase: state.phase};
  }
  return {
    before,
    // Native [] emits nothing; implicit refresh() means
    // all slots, so it requires separate integration with the wrapper's gate.
    dispatch(original, service, list, options) {
      if (typeof original !== 'function' || !Array.isArray(list)) {
        throw new TypeError('The marker dispatch requires a function and explicit final slot list.');
      }
      try { before(service, list); } catch (_) { lockOut(); }
      try { return original.call(service, list, options); }
      catch (error) { lockOut(); throw error; }
      finally {
        // GPT snapshots targeting for this invocation before refresh returns.
        // Keep the reservation pending until its request event, but remove the
        // live first value so a retained raw native refresh cannot repeat it.
        // A queued same-slot managed call restores first while still pending.
        reset();
      }
    },
    snapshot() { return {schemaVersion: 2, claimed: state.phase !== 'idle' && state.phase !== 'unavailable', phase: state.phase,
      taggingFailed: state.taggingFailed, resetFailed: state.resetFailed}; },
  };
}
