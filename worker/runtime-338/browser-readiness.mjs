/**
 * CMP API lifecycle for the explicit 3.38 profile. It forwards only actual CMP
 * callbacks. A pending/error timer is diagnostic and never becomes permission.
 *
 * After an authoritative decision, replacing that CMP API needs a
 * page reload: the pinned native libraries do not offer a proven atomic rebind.
 * This helper deliberately does not replace or impersonate window.__tcfapi.
 */
export function createConsentLifecycle(win, hooks, settings) {
  hooks = hooks || {};
  settings = settings || {};
  function bounded(value, fallback, min, max) {
    return typeof value === 'number' && isFinite(value) ? Math.max(min, Math.min(max, Math.floor(value))) : fallback;
  }
  var mode = settings.mode === 'observe' ? 'observe' : 'recover';
  var stallMs = bounded(settings.stallAfterMs, 30000, 1000, 120000);
  var pollMs = bounded(settings.pollMs, 250, 50, 1000);
  var retryMs = bounded(settings.retryMs, 1000, 250, 10000);
  var maxRegistrations = bounded(settings.maxRegistrations, 8, 1, 32);
  var maxRetries = bounded(settings.maxRetries, 3, 1, 8);
  var now = typeof hooks.now === 'function' ? hooks.now : function () { return Date.now(); };
  var api = null, subscription = null, generation = 0, timer = null, verificationTimer = null;
  var started = false, stopped = false, synchronizing = false, nativeLocked = false, initialized = false;
  var reloadRequired = false, ready = false, phase = 'cmp-missing', waitingSince = now();
  var responseReceived = false;
  var registrations = 0, attempts = 0, retryAt = 0, replacements = 0;
  var cleanupFailed = 0, cleanupUnavailable = 0, staleCallbacks = 0;
  var initialNativePresent = false, nativeObserved = false, everDecision = false, consumed = false;
  var initialPingAttempted = false, initialStubApi = null, initialStubWitness = false;
  var startup = null, startupHandoffs = 0, startupVerified = false;
  try { initialNativePresent = typeof hooks.nativeStarted === 'function' && hooks.nativeStarted() === true; }
  catch (_) { initialNativePresent = true; }
  nativeObserved = initialNativePresent;
  function nativeStarted() {
    var value = false;
    try { value = typeof hooks.nativeStarted === 'function' && hooks.nativeStarted() === true; }
    catch (_) { value = true; }
    if (value) nativeObserved = true;
    return value;
  }
  function actualDecision(data, success) {
    return success === true && data && data.cmpStatus !== 'error' &&
      (data.gdprApplies === false || data.gdprApplies === true && data.cmpStatus === 'loaded' &&
      (data.eventStatus === 'tcloaded' || data.eventStatus === 'useractioncomplete') &&
      typeof data.tcString === 'string' && data.tcString.length > 0);
  }
  function decisionKey(data, success) {
    if (!actualDecision(data, success) || data.gdprApplies !== false && data.cmpStatus !== 'loaded') return null;
    var visited = 0;
    function canonical(value, depth, root) {
      if (++visited > 50000 || depth > 16) throw Error('CMP decision exceeds the supported structure.');
      if (value === undefined) return undefined;
      if (value === null || typeof value === 'boolean' || typeof value === 'string' || typeof value === 'number' && isFinite(value)) return JSON.stringify(value);
      if (!value || typeof value !== 'object') throw Error('CMP decision must contain JSON data.');
      if (Array.isArray(value)) return '[' + value.map(function (item) { var result = canonical(item, depth + 1, false); return result === undefined ? 'null' : result; }).join(',') + ']';
      var fields = [];
      Object.keys(value).sort().forEach(function (key) {
        if (root && (key === 'listenerId' || key === 'eventStatus')) return;
        var property = Object.getOwnPropertyDescriptor(value, key);
        if (!property || !Object.prototype.hasOwnProperty.call(property, 'value')) throw Error('CMP decision accessors are unsupported.');
        var result = canonical(property.value, depth + 1, false);
        if (result !== undefined) fields.push(JSON.stringify(key) + ':' + result);
      });
      return '{' + fields.join(',') + '}';
    }
    var key = canonical(data, 0, true);
    if (key.length > 262144) throw Error('CMP decision is too large.');
    return key;
  }
  function safeCall(fn, first, second) {
    if (typeof fn === 'function') {
      try { fn(first, second); } catch (_) {}
    }
  }
  function pending(nextPhase, notify) {
    var hadDecision = ready;
    ready = false;
    phase = nextPhase;
    if (waitingSince === null) waitingSince = now();
    if (hadDecision && notify !== false) safeCall(hooks.invalidate);
  }
  function detach(record, completed) {
    if (!record) return;
    record.active = false;
    if (typeof record.listenerId !== 'number') {
      cleanupUnavailable++;
      if (completed) completed(!record.sawSuccess);
      return;
    }
    try {
      (record.cleanupApi || record.api)('removeEventListener', 2, function (removed) {
        if (removed !== true) cleanupFailed++;
        if (completed) completed(removed === true);
      }, record.listenerId);
    } catch (_) { cleanupFailed++; if (completed) completed(false); }
  }
  function observeInitialStub(record) {
    if (initialPingAttempted || initialNativePresent || nativeObserved || registrations !== 1 || everDecision || consumed) return;
    initialPingAttempted = true;
    try {
      record.api('ping', 2, function (data, success) {
        try {
          if (!record.active || record.generation !== generation || stopped || api !== record.api ||
              win.__tcfapi !== record.api || initialNativePresent || nativeObserved || nativeStarted() || everDecision || consumed) return;
          if (success !== false && (success === true || success === undefined) && data && data.cmpStatus === 'stub' && data.cmpLoaded === false &&
              typeof data.apiVersion === 'string' && /^2(?:\.|$)/.test(data.apiVersion)) {
            initialStubApi = record.api;
            initialStubWitness = true;
          }
        } catch (_) {}
      });
    } catch (_) {}
  }
  function verifyStartup() {
    if (verificationTimer !== null) return;
    verificationTimer = win.setTimeout(function () {
      verificationTimer = null;
      var stage = startup;
      if (!stage || stopped || reloadRequired || consumed || everDecision ||
          !stage.original.active || !stage.probe || !stage.probe.active ||
          !stage.originalKey || stage.originalKey !== stage.probeKey ||
          typeof stage.original.listenerId !== 'number' || typeof stage.probe.listenerId !== 'number') return;
      if (stage.original.listenerId === stage.probe.listenerId) { pending('startup-listener-ambiguous', false); return; }
      try { if (win.__tcfapi !== stage.api) { synchronize(); return; } }
      catch (_) { synchronize(); return; }
      // The original queued callback and a new listener agree. Yielding this
      // turn lets the CMP finish its FIFO startup delivery to native clients.
      var probeRevision = stage.probe.revision;
      startup = null;
      startupVerified = true;
      stage.original.cleanupApi = stage.api;
      detach(stage.original);
      try { if (win.__tcfapi !== stage.api) { synchronize(); return; } }
      catch (_) { synchronize(); return; }
      // Removing a listener can synchronously deliver a newer current event.
      // That event, including malformed/pending data, supersedes this snapshot.
      if (stage.probe.revision !== probeRevision) return;
      receive(stage.probe, stage.probeData, stage.probeSuccess);
    }, 0);
  }
  function receiveStartup(record, data, success) {
    var stage = startup;
    if (!stage || stopped || reloadRequired || !record.active) return;
    try { if (win.__tcfapi !== stage.api) { synchronize(); return; } }
    catch (_) { synchronize(); return; }
    if (data && typeof data.listenerId === 'number' && isFinite(data.listenerId) && data.listenerId >= 0)
      record.listenerId = data.listenerId;
    record.cleanupApi = stage.api;
    if (success === true) record.sawSuccess = true;
    responseReceived = true;
    var key = decisionKey(data, success);
    if (record === stage.original) stage.originalKey = key;
    else if (record === stage.probe) {
      stage.probeKey = key;
      stage.probeChoosing = success === true && data && data.cmpStatus === 'loaded' && data.eventStatus === 'cmpuishown';
      // Build from the canonical JSON itself. JSON.stringify(data) could invoke
      // an inherited/non-enumerable toJSON and change its consent permissions.
      stage.probeData = key ? JSON.parse(key) : null;
      if (key) {
        stage.probeData.eventStatus = data.eventStatus;
        stage.probeData.listenerId = record.listenerId;
        if (decisionKey(stage.probeData, success) !== key) throw Error('CMP decision changed while copying.');
      }
      stage.probeSuccess = success;
    }
    pending(success !== true || data && data.cmpStatus === 'error' ? 'cmp-error' : stage.probeChoosing ? 'user-decision' : 'startup-verifying', false);
    if (key && stage.originalKey === stage.probeKey) verifyStartup();
  }
  function receive(record, data, success) {
    // Increment before touching payload getters so an error event also cancels
    // a pending handoff snapshot during reentrant listener cleanup.
    record.revision++;
    if (startup && (record === startup.original || record === startup.probe)) {
      receiveStartup(record, data, success);
      return;
    }
    // Identity is checked here as well as at every consumer boundary. A former
    // API cannot restore its old Accept in the gap before the next poll.
    if (!record.active || stopped || record.generation !== generation || record.api !== api) {
      staleCallbacks++;
      return;
    }
    var current;
    try { current = win.__tcfapi; } catch (_) { current = null; }
    if (current !== record.api) {
      synchronize();
      if (startup && record === startup.original) { receiveStartup(record, data, success); return; }
      staleCallbacks++;
      return;
    }
    responseReceived = true;
    if (data && typeof data.listenerId === 'number' && isFinite(data.listenerId) && data.listenerId >= 0)
      record.listenerId = data.listenerId;
    var actualReady = actualDecision(data, success);
    if (reloadRequired) return;
    if (actualReady) {
      everDecision = true;
      ready = true;
      phase = 'decision-ready';
      waitingSince = null;
    } else {
      pending(success !== true || data && data.cmpStatus === 'error' ? 'cmp-error' :
        data && data.eventStatus === 'cmpuishown' ? 'user-decision' :
        data && typeof data.gdprApplies !== 'boolean' ? 'scope-unknown' : 'cmp-loading', false);
    }
    // Preserve storage/cache/reporting consumers of the original readiness
    // callback. Error payloads are forwarded as unsuccessful, never as false.
    try {
      if (typeof hooks.accept === 'function') hooks.accept(data, success === true && !(data && data.cmpStatus === 'error'));
    } catch (_) { pending('cmp-error'); }
    if (success === true) record.sawSuccess = true;
    else if (!record.sawSuccess) {
      // TCF success=false on the first callback means registration failed. A
      // previously successful subscription instead remains available for a
      // later real recovery event on that same API.
      record.active = false;
      subscription = null;
      retryAt = Infinity;
      detach(record, function (removed) {
        if (stopped || record.generation !== generation) return;
        if (removed) retryAt = now() + retryMs;
        else attempts = maxRetries;
      });
    }
  }
  function attach() {
    if (!api || subscription || attempts >= maxRetries || now() < retryAt) return;
    if (registrations >= maxRegistrations) {
      reloadRequired = true;
      pending('reload-required');
      return;
    }
    var record = {api: api, generation: generation, active: true, listenerId: null, sawSuccess: false, revision: 0};
    subscription = record;
    attempts++;
    registrations++;
    phase = 'cmp-no-response';
    responseReceived = false;
    if (startup) startup.probe = record;
    else observeInitialStub(record);
    try {
      api('addEventListener', 2, function (data, success) {
        try { receive(record, data, success); }
        catch (_) {
          if (startup && (record === startup.original || record === startup.probe)) {
            if (record === startup.original) startup.originalKey = null;
            else { startup.probeKey = null; startup.probeData = null; startup.probeChoosing = false; }
            win.clearTimeout(verificationTimer); verificationTimer = null;
            pending('cmp-error');
          } else if (record.active && record.generation === generation && !stopped) pending('cmp-error');
        }
      });
    } catch (_) {
      // A throwing registration can still have installed a listener. Retire its
      // closure before retrying, and remove it when its ID was provided.
      record.active = false;
      subscription = null;
      detach(record);
      retryAt = now() + retryMs;
      pending('cmp-error');
    }
  }
  function synchronize() {
    if (stopped) return false;
    if (synchronizing) {
      // A synchronous CMP callback can call a wrapper boundary while its
      // registration is still in progress. Reentrancy must not bless an API
      // changed by that callback before the outer synchronization completes.
      try { return ready && !reloadRequired && win.__tcfapi === api; }
      catch (_) { return false; }
    }
    synchronizing = true;
    try {
      var downstreamStarted = nativeStarted();
      if (initialized && downstreamStarted) nativeLocked = true;
      var current = null, readError = false;
      try { var candidate = win.__tcfapi; if (typeof candidate === 'function') current = candidate; }
      catch (_) { readError = true; }
      if (current !== api) {
        var old = subscription, previousApi = api;
        var handoff = current && previousApi && initialStubWitness && previousApi === initialStubApi &&
          !everDecision && !consumed && startupHandoffs === 0 && !startup && old && old.active;
        generation++;
        subscription = null;
        api = current;
        attempts = 0;
        retryAt = 0;
        responseReceived = false;
        // Invalidate before cleanup, which itself can call the previous API.
        if (!handoff && (nativeLocked || everDecision || startup || mode === 'observe' && registrations > 0)) reloadRequired = true;
        if (handoff) {
          startupHandoffs++;
          startup = {api: current, original: old, probe: null, originalKey: null, probeKey: null, probeData: null, probeSuccess: false};
        }
        pending(reloadRequired ? 'reload-required' : handoff ? 'startup-verifying' : current ? 'cmp-loading' : readError ? 'cmp-error' : 'cmp-missing');
        if (previousApi) replacements++;
        if (!handoff) {
          if (startup) { detach(startup.original); startup = null; }
          win.clearTimeout(verificationTimer); verificationTimer = null;
          detach(old);
        }
      } else if (!current && !reloadRequired) {
        pending(readError ? 'cmp-error' : 'cmp-missing');
      }
      if (!reloadRequired) attach();
      initialized = true;
      if (downstreamStarted) nativeLocked = true;
      return ready && !reloadRequired;
    } finally { synchronizing = false; }
  }
  function poll() {
    timer = null;
    if (stopped) return;
    synchronize();
    // An exhausted/unsafe rebind is terminal for this document; a poll cannot
    // make native consent listeners safe again.
    if (!reloadRequired) timer = win.setTimeout(poll, pollMs);
  }
  function pagehide(event) { if (!event || !event.persisted) stop(); }
  function start() {
    if (started || stopped) return;
    started = true;
    if (typeof win.addEventListener === 'function') win.addEventListener('pagehide', pagehide);
    poll();
  }
  function validate() { return !stopped && synchronize(); }
  function consume() {
    if (!validate()) return false;
    consumed = true;
    nativeLocked = true;
    return true;
  }
  function stop() {
    if (stopped) return;
    stopped = true;
    generation++;
    win.clearTimeout(timer);
    win.clearTimeout(verificationTimer);
    timer = null;
    verificationTimer = null;
    var old = subscription;
    subscription = null;
    pending('stopped');
    if (startup) { detach(startup.original); startup = null; }
    detach(old);
    if (typeof win.removeEventListener === 'function') win.removeEventListener('pagehide', pagehide);
  }
  function snapshot() {
    // Debug reads must not register listeners, invalidate auctions or perform
    // native work. Identity validation at consumer boundaries performs those
    // state changes; here an observed mismatch simply cannot report ready.
    var current = null;
    try { var candidate = win.__tcfapi; if (typeof candidate === 'function') current = candidate; } catch (_) {}
    var apiChanged = initialized && current !== api;
    var waitMs = waitingSince === null ? 0 : Math.max(0, now() - waitingSince);
    return {activeTimers: (timer === null ? 0 : 1) + (verificationTimer === null ? 0 : 1), initialStubWitness: initialStubWitness,
      startupHandoff: startup ? 'verifying' : startupVerified ? 'verified' : 'none',
      mode: mode, phase: phase, ready: ready && !reloadRequired && !stopped && !apiChanged, apiChanged: apiChanged, responseReceived: responseReceived, waitMs: waitMs,
      stalled: !ready && !reloadRequired && !stopped && phase !== 'user-decision' && waitMs >= stallMs,
      stallMs: stallMs, nativeLocked: nativeLocked, reloadRequired: reloadRequired,
      registrations: registrations, replacements: replacements, registrationAttempts: attempts,
      cleanupFailed: cleanupFailed, cleanupUnavailable: cleanupUnavailable, staleCallbacks: staleCallbacks};
  }
  return {start: start, validate: validate, consume: consume, snapshot: snapshot, stop: stop};
}
