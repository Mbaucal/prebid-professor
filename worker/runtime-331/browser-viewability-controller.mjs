/** Owned dispatch admission only. No auction, refresh, targeting or transport changes. */
export function createAdViewabilityController(win, settings, readConsent) {
  var enabled = !!(settings && settings.enabled === true), owner = null, ownerPb = null, ownerApi = null;
  var service = null, wired = false, terminal = false, phase = enabled ? 'waiting' : 'disabled';
  var slots = [], events = [], maxSlots = 128;
  var seenRequested = enabled && typeof WeakSet === 'function' ? new WeakSet() : null;
  function note(reason, code) {
    events.push({reason: reason, code: typeof code === 'string' ? code.slice(0, 256) : null});
    if (events.length > 50) events.shift();
  }
  function value(object, key) {
    try {
      var descriptor = object && Object.getOwnPropertyDescriptor(object, key);
      return descriptor && Object.prototype.hasOwnProperty.call(descriptor, 'value') ? descriptor.value : undefined;
    } catch (_) { return undefined; }
  }
  function find(slot) {
    for (var i = 0; i < slots.length; i++) if (slots[i].slot === slot) return slots[i];
    return null;
  }
  function requested(event) {
    try { if (seenRequested && event && event.slot) seenRequested.add(event.slot); } catch (_) {}
    var row = event && find(event.slot);
    if (row) row.requests++;
  }
  function wire() {
    if (!enabled || !seenRequested || wired || terminal) return;
    try {
      var tag = win.googletag, next = tag && typeof tag.pubads === 'function' ? tag.pubads() : null;
      if (!next || typeof next.addEventListener !== 'function' || typeof next.removeEventListener !== 'function') return;
      next.addEventListener('slotRequested', requested);
      service = next; wired = true;
    } catch (_) { note('gpt-observation-unavailable'); }
  }
  function prune() {
    if (!service || typeof service.getSlots !== 'function') return;
    try {
      var active = service.getSlots();
      if (Array.isArray(active)) slots = slots.filter(function(row) { return active.indexOf(row.slot) !== -1; });
    } catch (_) {}
  }
  function defined(slot, code) {
    if (!enabled || terminal || !slot || typeof code !== 'string') return;
    // Only the compiler's new-slot boundary calls this method. An observer
    // installed after that boundary cannot retrospectively certify freshness.
    if (!wired || seenRequested.has(slot)) { note('slot-history-unobserved', code); return; }
    var old = find(slot);
    if (old) { old.trusted = false; stop(); note('slot-definition-repeated', code); return; }
    prune();
    if (slots.length >= maxSlots) { note('slot-limit', code); return; }
    slots.push({slot: slot, code: code, requests: 0, trusted: true});
  }
  function configure(pb) {
    if (!enabled || terminal || !pb || !wired) return;
    if (owner && pb === ownerPb && value(pb, 'adViewability') === ownerApi) return;
    if (ownerPb && pb !== ownerPb) {
      stop(); note('prebid-instance-replaced'); return;
    }
    var api = value(pb, 'adViewability');
    if (owner && api !== ownerApi) { stop(); note('module-instance-replaced'); return; }
    if (value(api, 'protocol') !== 'ad-viewability-1' || value(api, 'prebidVersion') !== '11.34.0' ||
        typeof value(api, 'createOwner') !== 'function') {
      phase = 'module-unavailable'; return;
    }
    try {
      var created = api.createOwner({siteId: settings.siteId, firePixels: settings.firePixels === true, getConsent: readConsent});
      if (!created || typeof value(created, 'prepare') !== 'function' || typeof value(created, 'stop') !== 'function' ||
          typeof value(created, 'consentChanged') !== 'function' || typeof value(created, 'snapshot') !== 'function') {
        try { if (created && typeof value(created, 'stop') === 'function') created.stop(); } catch (_) {}
        phase = 'module-unavailable'; return;
      }
      owner = created; ownerPb = pb; ownerApi = api; phase = 'observing';
    } catch (_) { phase = 'module-unavailable'; note('module-initialization-refused'); }
  }
  function targetIds(slot) {
    var targeting = null, ids = [];
    try {
      if (typeof slot.getConfig === 'function') {
        var config = slot.getConfig('targeting');
        targeting = config && value(config, 'targeting');
      }
      if (!targeting && typeof slot.getTargetingMap === 'function') targeting = slot.getTargetingMap();
      if (!targeting || typeof targeting !== 'object') return ids;
      var keys = Object.keys(targeting);
      if (keys.length > 512) return ids;
      keys.forEach(function(key) {
        if (!/^hb_adid(?:_|$)/.test(key)) return;
        var entry = value(targeting, key), list = Array.isArray(entry) ? entry : [entry];
        if (list.length > 128) return;
        list.forEach(function(id) {
          if (typeof id === 'string' && id.length > 0 && id.length <= 256 && ids.indexOf(id) === -1 && ids.length < 128) ids.push(id);
        });
      });
    } catch (_) { return []; }
    return ids;
  }
  function before(nextService, list) {
    if (!enabled || terminal || !wired || nextService !== service || !Array.isArray(list)) return;
    configure(win.pbjs);
    if (!owner) { note('module-unavailable'); return; }
    prune();
    list.forEach(function(slot) {
      if (terminal || !owner) return;
      var row = find(slot);
      if (!row || !row.trusted) return;
      try { owner.prepare({slot: slot, code: row.code, adIds: targetIds(slot), fresh: row.requests === 0}); }
      catch (_) { stop(); note('admission-refused', row.code); }
    });
  }
  function consentChanged() {
    if (!enabled || !owner || terminal) return;
    try { owner.consentChanged(); } catch (_) { stop(); note('consent-invalidation-failed'); }
  }
  function stop() {
    if (terminal) return;
    terminal = true; phase = 'stopped';
    try { if (owner) owner.stop(); } catch (_) {}
    try { if (wired && service) service.removeEventListener('slotRequested', requested); } catch (_) {}
    try { if (typeof win.removeEventListener === 'function') win.removeEventListener('pagehide', pagehide); } catch (_) {}
    owner = null; slots = []; wired = false;
  }
  function pagehide() { stop(); }
  function projection(snapshot) {
    var output = {}, fields = ['protocol', 'prebidVersion', 'active', 'stopped', 'gptReady', 'supported', 'firePixels'];
    fields.forEach(function(key) {
      var item = value(snapshot, key);
      if (typeof item === 'boolean' || typeof item === 'string' && item.length <= 256) output[key] = item;
    });
    ['retainedBids', 'retainedSlots'].forEach(function(key) {
      var item = value(snapshot, key);
      if (typeof item === 'number' && Number.isFinite(item) && item >= 0) output[key] = item;
    });
    var counts = value(snapshot, 'counts');
    if (counts && typeof counts === 'object') {
      output.counts = {};
      ['bidResponses', 'requests', 'nativeFrames', 'notifyAttempts', 'localEvents', 'callbackDelegations',
        'availableCallbackDelegations', 'trackerDelegations', 'deferredBillingDelegations', 'interrupted'].forEach(function(key) {
        var item = value(counts, key);
        if (typeof item === 'number' && Number.isFinite(item) && item >= 0) output.counts[key] = item;
      });
    }
    var history = value(snapshot, 'events');
    if (Array.isArray(history) && history.length <= 100) output.events = history.map(function(event) {
      var row = {};
      ['reason', 'position'].forEach(function(key) {
        var item = value(event, key);
        if (typeof item === 'string' && item.length <= 256) row[key] = item;
      });
      ['generation'].forEach(function(key) {
        var item = value(event, key);
        if (typeof item === 'number' && Number.isFinite(item)) row[key] = item;
      });
      ['localEventEmitted', 'callbackDelegated', 'callbackAvailable', 'trackersEnabled', 'deferredBillingDelegated', 'interrupted'].forEach(function(key) {
        var item = value(event, key);
        if (typeof item === 'boolean') row[key] = item;
      });
      return row;
    });
    return output;
  }
  function snapshot() {
    var result = {schemaVersion: 1, enabled: enabled, available: !!owner && !terminal,
      phase: phase, firePixels: enabled && settings.firePixels === true,
      events: events.map(function(event) { return {reason: event.reason, code: event.code}; })};
    if (owner) try { result.native = projection(owner.snapshot()); } catch (_) { result.native = {phase: 'unavailable'}; }
    return result;
  }
  if (enabled) {
    try { if (win.googletag && win.googletag.cmd && typeof win.googletag.cmd.push === 'function') win.googletag.cmd.push(wire); } catch (_) {}
    try { if (typeof win.addEventListener === 'function') win.addEventListener('pagehide', pagehide); } catch (_) {}
  }
  return {defined: defined, configure: configure, before: before, consentChanged: consentChanged, stop: stop, snapshot: snapshot};
}
