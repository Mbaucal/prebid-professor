/** 3.27: one marked initial display attempt per document, never a pageview claim.
 * Caller supplies the final consent/visibility-authorized explicit slot list.
 * No request, timer, listener, storage or delivery policy is added here.
 */
export function createGamPageRequestMarker(win, config) {
  if (!win || !win.document || !config || typeof config.owns !== 'function' || typeof config.countable !== 'function') throw new TypeError('A document, ownership and explicit display eligibility are required.');
  var key = Symbol.for('aq.gam-initial-attempt.v1');
  var descriptor = Object.getOwnPropertyDescriptor(win.document, key);
  if (!descriptor) {
    Object.defineProperty(win.document, key, {
      value: {schemaVersion: 1, attempted: false, firstSlot: null, nativeReturned: false,
        nativeError: false, taggingFailed: false, resetFailed: false},
      enumerable: false, writable: false, configurable: false
    });
    descriptor = Object.getOwnPropertyDescriptor(win.document, key);
  }
  var state = descriptor.value;
  if (!state || state.schemaVersion !== 1 || typeof state.attempted !== 'boolean') throw new TypeError('Unknown document marker state.');
  function mark(slot, value) {
    try {
      if (typeof slot.setConfig === 'function') {
        slot.setConfig({targeting: {aq_page_request: value}});
        return true;
      }
    } catch (_) {}
    try {
      if (typeof slot.setTargeting === 'function') {
        slot.setTargeting('aq_page_request', value);
        return true;
      }
    } catch (_) {}
    if (value === 'other') {
      try {
        if (typeof slot.clearTargeting === 'function') {
          slot.clearTargeting('aq_page_request');
          return true;
        }
      } catch (_) {}
    }
    return false;
  }
  function reset() {
    if (state.firstSlot && !mark(state.firstSlot, 'other')) state.resetFailed = true;
  }
  function before(service, list) {
    if (!Array.isArray(list)) throw new TypeError('Pass the explicit final slot list.');
    var slots = [], countable = [], seen = new Set();
    list.forEach(function(slot) {
      if (!slot || seen.has(slot)) return;
      seen.add(slot);
      try {
        if (!config.owns(slot)) return;
        slots.push(slot);
        if (config.countable(slot) === true) countable.push(slot);
      } catch (_) {}
    });
    if (!slots.length) return {eligible: 0, first: false};
    var first = !state.attempted && countable.length > 0;
    // Consume before setters/native refresh; even an earlier publisher event
    // listener that reenters cannot get a second first. Never re-arm a canceled
    // or destroyed first attempt: that would trade missing data for duplicates.
    if (first) { state.attempted = true; state.firstSlot = countable[0]; }
    slots.forEach(function(slot) {
      if (!mark(slot, first && slot === state.firstSlot ? 'first' : 'other')) state.taggingFailed = true;
    });
    return {eligible: slots.length, countable: countable.length, first: first};
  }
  return {
    before: before,
    dispatch: function(original, service, list, options) {
      if (typeof original !== 'function' || !Array.isArray(list)) throw new TypeError('The marker requires a function and explicit final slot list.');
      var attemptedBefore = state.attempted;
      try { before(service, list); } catch (_) { state.taggingFailed = true; }
      var initial = !attemptedBefore && state.attempted;
      try {
        var result = original.call(service, list, options);
        if (initial) state.nativeReturned = true;
        return result;
      } catch (error) {
        if (initial) state.nativeError = true;
        throw error;
      } finally {
        // Keep no live first for raw native refreshes or later public callbacks.
        // GPT snapshots the invocation before returning; coalescing can still
        // cancel that marked invocation, yielding no GAM marker for the page.
        reset();
      }
    },
    snapshot: function() {
      return {schemaVersion: 1, claimed: state.attempted, attempted: state.attempted,
        phase: !state.attempted ? 'idle' : state.nativeError || state.taggingFailed || state.resetFailed ? 'uncertain' : 'attempted',
        nativeReturned: state.nativeReturned, nativeError: state.nativeError,
        taggingFailed: state.taggingFailed, resetFailed: state.resetFailed,
        coverage: 'unknown', serverReceipt: false};
    }
  };
}
