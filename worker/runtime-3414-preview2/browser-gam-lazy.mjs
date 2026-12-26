/** Automatic GAM-only BTF loading belongs to one physical slot and host.
 * Preview2 fork of worker/runtime-3413/browser-gam-lazy.mjs (MBA-521): once
 * the owner has handed a position to GAM, refresh and readiness own it, so a
 * hidden tab or a collapsed position no longer drops a refresh that is
 * already waiting in its batch window. */
export function createGamAutomaticLazy3414Preview2(win, settings, hooks) {
  var jobs = new Map(), slots = new WeakMap(), stopped = false;
  function current(job) {
    return !!(job && !stopped && !job.retired && jobs.get(job.code) === job &&
      win.adSlots && win.adSlots[job.code] === job.slot && hooks.current(job.slot) &&
      hooks.element(job.code) === job.host && job.host.isConnected !== false);
  }
  function handed(job) { return !!(hooks.handed && hooks.handed(job.code, job.slot)); }
  function ready(job) { return current(job) && hooks.requestable(job.slot, job.code) && current(job); }
  function unobserve(job) { job.armed = false; if (job.observer) job.observer.unobserve(job.host); }
  function retire(code, host, slot) {
    var job = jobs.get(code);
    if (!job || job.host !== host || job.slot !== slot) return;
    job.retired = true;
    jobs.delete(code);
    if (job.observer) job.observer.disconnect();
  }
  function attempt(job) {
    if (!current(job) || !job.armed || job.pending || handed(job)) return;
    if (!ready(job)) { if (current(job)) unobserve(job); return; }
    job.pending = true;
    unobserve(job);
    function failed() {
      if (!current(job)) return;
      job.pending = false;
      job.deferredWake = false;
      unobserve(job);
    }
    try {
      hooks.enqueue(function() {
        if (!ready(job)) { if (current(job)) job.pending = false; return; }
        if (handed(job)) { job.pending = false; return; }
        // Readiness owns this attempt while CMP is pending. Settlement releases
        // it only after the same pending-slot ownership has been removed.
        try { hooks.dispatch([job.slot]); }
        catch (error) { failed(); throw error; }
      });
    } catch (error) { failed(); throw error; }
  }
  function observe(code) {
    if (stopped || typeof win.IntersectionObserver !== 'function' || hooks.rule(code) || hooks.excluded(code)) return;
    var config = hooks.config(code) || {};
    if (String(config.type || 'BTF').toUpperCase() === 'ATF') return;
    var slot = win.adSlots && win.adSlots[code], host = hooks.element(code), previous = jobs.get(code);
    if (previous && (previous.slot !== slot || previous.host !== host))
      retire(code, previous.host, previous.slot);
    if (!slot || !host || !hooks.current(slot)) return;
    var job = jobs.get(code);
    if (!job) {
      job = {code: code, slot: slot, host: host, retired: false, pending: false, deferredWake: false, armed: false, observer: null};
      jobs.set(code, job);
      slots.set(slot, job);
      // Capture this generation, including when the publisher reuses the same
      // physical node. A queued retired notification cannot acquire a new job.
      job.observer = new win.IntersectionObserver(function(entries) {
        if (!current(job)) return;
        entries.forEach(function(entry) {
          if (entry.target !== job.host || !entry.isIntersecting || entry.intersectionRatio < settings.displayPct) return;
          attempt(job);
        });
      }, {rootMargin: '0px', threshold: [settings.displayPct]});
    }
    if (!current(job) || handed(job)) return;
    if (job.pending) { job.deferredWake = true; return; }
    // A still-intersecting host may recover without crossing an IO threshold.
    // An actual publisher/container wake therefore requests a fresh measure.
    unobserve(job);
    job.armed = true;
    job.observer.observe(job.host);
  }
  function observeAll() { Object.keys(win.adSlots || {}).forEach(observe); }
  function requestable(slot) {
    var job = slot && slots.get(slot);
    return !job || handed(job) || ready(job);
  }
  function settled(slots) {
    jobs.forEach(function(job) {
      if ((slots || []).indexOf(job.slot) < 0 || !current(job) || !job.pending) return;
      var rearm = job.deferredWake;
      job.pending = false;
      job.deferredWake = false;
      // An unsent opportunity waits for a real layout/container wake. Do not
      // create an immediate retry loop when native GPT consistently throws.
      unobserve(job);
      // Do not lose a real recovery that arrived during the last delivery's
      // cleanup. This is distinct from retrying every unsent native attempt.
      if (rearm && !handed(job)) observe(job.code);
    });
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    jobs.forEach(function(job) { job.retired = true; if (job.observer) job.observer.disconnect(); });
    jobs.clear();
    if (win.removeEventListener) win.removeEventListener('focus', observeAll);
    if (win.document && win.document.removeEventListener) win.document.removeEventListener('visibilitychange', observeAll);
  }
  if (win.addEventListener) win.addEventListener('focus', observeAll);
  if (win.document && win.document.addEventListener) win.document.addEventListener('visibilitychange', observeAll);
  return {observe: observe, observeAll: observeAll, retire: retire, settled: settled, requestable: requestable, stop: stop};
}
