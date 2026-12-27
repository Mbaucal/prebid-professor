/** Automatic BTF state belongs to one physical slot/host generation. */
export function createAutomaticLazy3412(win, settings, hooks) {
  var jobs = new Map(), targets = new WeakMap(), lockOwners = new Map();
  var queue = [], timer = null, stopped = false, prefetchIO = null, displayIO = null;
  function current(job) {
    return !!(job && !stopped && !job.retired && jobs.get(job.code) === job &&
      win.adSlots && win.adSlots[job.code] === job.slot &&
      hooks.current(job.slot) && hooks.element(job.code) === job.host &&
      job.host.isConnected !== false);
  }
  function ready(job) {
    if (!current(job)) return false;
    return (!hooks.requestable || hooks.requestable(job.slot, job.code)) && current(job);
  }
  function release(job) {
    if (lockOwners.get(job.code) !== job) return;
    lockOwners.delete(job.code);
    if (hooks.locks[job.code] === job) delete hooks.locks[job.code];
  }
  function unobserve(job) {
    if (prefetchIO) prefetchIO.unobserve(job.host);
    if (displayIO) displayIO.unobserve(job.host);
  }
  function retire(code, host, slot) {
    var job = jobs.get(code);
    if (!job || job.host !== host || job.slot !== slot) return;
    job.retired = true;
    jobs.delete(code);
    targets.delete(host);
    unobserve(job);
    queue = queue.filter(function(item) { return item !== job; });
    release(job);
    if (!queue.length && timer !== null) {
      win.clearTimeout(timer);
      timer = null;
    }
  }
  function sent(job) {
    return job.displayed || hooks.handed && hooks.handed(job.code, job.slot);
  }
  function display(job, full) {
    if (!ready(job) || sent(job)) return;
    job.pendingDisplay = false;
    job.displayed = true;
    unobserve(job);
    if (full) {
      hooks.fetch([job.slot]);
      return;
    }
    hooks.enqueue(function() {
      if (!ready(job)) {
        if (current(job)) {
          job.displayed = false;
          observeDisplay(job);
        }
        return;
      }
      hooks.dispatch([job.slot]);
    });
  }
  function observeDisplay(job) {
    if (current(job) && !sent(job) && displayIO) displayIO.observe(job.host);
  }
  function completed(batch) {
    batch.forEach(release);
    var active = batch.filter(current);
    if (active.length && hooks.applyTargeting)
      hooks.applyTargeting(active.map(function(job) { return job.code; }));
    active.forEach(function(job) {
      if (!current(job)) return;
      job.bidsReady = true;
      if (job.pendingDisplay && !sent(job)) {
        if (ready(job)) display(job, false);
        else {
          job.pendingDisplay = false;
          observeDisplay(job);
        }
      }
    });
  }
  function flush() {
    timer = null;
    var pending = queue;
    queue = [];
    var batch = [], units = [], timeout = 0;
    pending.forEach(function(job) {
      if (!current(job) || sent(job)) return;
      if (!ready(job)) {
        // A temporary size/layout refusal must not leave an auction that was
        // never started marked as in flight when the current host recovers.
        job.prefetched = false;
        observeDisplay(job);
        if (current(job) && prefetchIO) prefetchIO.observe(job.host);
        return;
      }
      if (hooks.locks[job.code]) {
        // An existing request owns this logical slot. Leave the display path
        // available; do not claim or release another operation's lock.
        job.prefetched = false;
        observeDisplay(job);
        return;
      }
      var unit = hooks.unit(job.code);
      if (!unit || !current(job)) {
        job.prefetched = false;
        observeDisplay(job);
        return;
      }
      hooks.locks[job.code] = job;
      lockOwners.set(job.code, job);
      batch.push(job);
      units.push(unit);
      timeout = Math.max(timeout, Number(hooks.timeout(job.code)) || 0);
    });
    if (!batch.length) return;
    var settled = false;
    function done() {
      if (settled) return;
      settled = true;
      completed(batch);
    }
    try { hooks.request(units, timeout || settings.timeout, done); }
    catch (_) { done(); }
  }
  if (typeof win.IntersectionObserver === 'function') {
    prefetchIO = new win.IntersectionObserver(function(entries) {
      if (stopped || !hooks.hasDemand()) return;
      entries.forEach(function(entry) {
        var job = targets.get(entry.target);
        if (!entry.isIntersecting || !current(job) || sent(job) || job.prefetched) return;
        if (!ready(job)) {
          if (current(job)) prefetchIO.unobserve(job.host);
          return;
        }
        job.prefetched = true;
        prefetchIO.unobserve(job.host);
        queue.push(job);
        if (timer === null) timer = win.setTimeout(flush, 200);
      });
    }, {rootMargin: settings.margin + ' 0px ' + settings.margin + ' 0px', threshold: 0});
    displayIO = new win.IntersectionObserver(function(entries) {
      if (stopped) return;
      entries.forEach(function(entry) {
        var job = targets.get(entry.target);
        if (!entry.isIntersecting || entry.intersectionRatio < settings.displayPct ||
          !current(job) || sent(job)) return;
        if (!ready(job)) {
          if (current(job)) displayIO.unobserve(job.host);
          return;
        }
        if (!job.prefetched) {
          job.prefetched = true;
          display(job, true);
        } else if (!job.bidsReady) {
          job.pendingDisplay = true;
          displayIO.unobserve(job.host);
        } else display(job, false);
      });
    }, {rootMargin: '0px', threshold: [settings.displayPct]});
  }
  function observe(code) {
    if (stopped || hooks.rule(code) || hooks.excluded(code)) return;
    var config = hooks.config(code) || {};
    if (String(config.type || 'BTF').toUpperCase() === 'ATF') return;
    var slot = win.adSlots && win.adSlots[code], host = hooks.element(code), previous = jobs.get(code);
    if (!slot || !host || !hooks.current(slot)) return;
    if (previous && (previous.slot !== slot || previous.host !== host))
      retire(code, previous.host, previous.slot);
    var job = jobs.get(code);
    if (!job) {
      job = {code: code, slot: slot, host: host, retired: false, prefetched: false,
        bidsReady: false, pendingDisplay: false, displayed: false};
      jobs.set(code, job);
      targets.set(host, job);
    }
    if (!current(job) || sent(job)) return;
    if (!displayIO) {
      // The same consent-gated initial flow is used when observing is absent.
      display(job, true);
      return;
    }
    if (!job.prefetched) prefetchIO.observe(host);
    if (!job.pendingDisplay) displayIO.observe(host);
  }
  function observeAll() {
    Object.keys(win.adSlots || {}).forEach(observe);
  }
  function settled(slots) {
    jobs.forEach(function(job) {
      if ((slots || []).indexOf(job.slot) < 0 || !current(job) || !job.displayed ||
          hooks.handed && hooks.handed(job.code, job.slot)) return;
      // Readiness calls only after releasing its pending delivery. An unsent
      // current initial may now try again; a still-pending attempt may not.
      job.displayed = false;
      job.pendingDisplay = false;
      if (!job.bidsReady) job.prefetched = false;
      observeDisplay(job);
      if (!job.prefetched && prefetchIO) prefetchIO.observe(job.host);
    });
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    if (timer !== null) win.clearTimeout(timer);
    timer = null;
    queue = [];
    Array.from(jobs.values()).forEach(function(job) {
      job.retired = true;
      release(job);
    });
    jobs.clear();
    if (prefetchIO) prefetchIO.disconnect();
    if (displayIO) displayIO.disconnect();
  }
  return {observe: observe, observeAll: observeAll, retire: retire, settled: settled, stop: stop};
}
