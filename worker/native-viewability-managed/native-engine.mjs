/**
 * Passive correlation for the explicitly built native display-frame receipt.
 * This protocol is an ownership/collision contract, not an authentication boundary
 * against code running in the publisher's own page.
 */
export function createAdViewabilityEngine(deps) {
  const win = deps && deps.win;
  const WeakReference = win && win.WeakRef;
  const Observer = win && win.MutationObserver;
  const MAX_BIDS = 8192, MAX_SLOTS = 64, MAX_IDS = 128, MAX_EVENTS = 50;
  const index = new Map(), rows = new Set(), bySlot = new WeakMap();
  const retiredSlots = new WeakSet();
  const tokens = new WeakMap(), requestedEvents = new WeakSet(), renderedEvents = new WeakSet(), viewedEvents = new WeakSet();
  const seenRequests = new WeakSet(), attemptedBids = new WeakSet(), everAdmittedBids = new WeakSet();
  const diagnostics = [], counters = {bidResponses: 0, requests: 0, nativeFrames: 0, notifyAttempts: 0, localEvents: 0, callbackDelegations: 0, availableCallbackDelegations: 0, trackerDelegations: 0, deferredBillingDelegations: 0, interrupted: 0};
  let owner = null, options = null, stopped = false, suspended = false, pubads = null, gptInstalled = false;
  const listeners = [];

  function own(object, key) {
    try { const descriptor = Object.getOwnPropertyDescriptor(object, key); return descriptor && 'value' in descriptor ? descriptor.value : undefined; }
    catch (_) { return undefined; }
  }
  function text(value) { return typeof value === 'string' && value.length > 0 && value.length <= 256 && !/[\u0000-\u001f]/.test(value); }
  function isObject(value) { return value !== null && (typeof value === 'object' || typeof value === 'function'); }
  function tuple(bid) {
    if (!isObject(bid)) return null;
    const result = {};
    for (const key of ['adId', 'auctionId', 'bidder', 'adUnitCode']) {
      const value = own(bid, key); if (!text(value)) return null; result[key] = value;
    }
    for (const key of ['adapterCode', 'requestId']) {
      const value = own(bid, key); if (value != null && !text(value)) return null; result[key] = value == null ? null : value;
    }
    result.mediaType = own(bid, 'mediaType'); result.source = own(bid, 'source');
    const deferred = own(bid, 'deferBilling');
    if (deferred != null && typeof deferred !== 'boolean') return null;
    result.deferBilling = deferred === true;
    if (result.mediaType !== 'banner' || result.source !== 'client' || (result.adapterCode !== null && result.adapterCode !== result.bidder)) return null;
    return Object.freeze(result);
  }
  function equalTuple(bid, identity) {
    const value = tuple(bid); return !!(value && Object.keys(identity).every(key => value[key] === identity[key]));
  }
  function log(reason, row, identity, facts) {
    const event = {reason};
    if (row) { event.position = row.code; event.generation = row.generation; }
    if (identity) { event.adId = identity.adId; event.auctionId = identity.auctionId; event.bidder = identity.bidder; }
    if (facts) for (const key of ['localEventEmitted', 'callbackDelegated', 'callbackAvailable', 'trackersEnabled', 'deferredBillingDelegated', 'interrupted']) event[key] = facts[key] === true;
    diagnostics.push(event); if (diagnostics.length > MAX_EVENTS) diagnostics.shift();
  }
  function snapshot() {
    return {protocol: 'ad-viewability-2', prebidVersion: '11.34.0', active: !!owner && !stopped && !suspended,
      stopped, suspended, gptReady: gptInstalled, supported: typeof WeakReference === 'function' && typeof Observer === 'function',
      firePixels: !!(options && options.firePixels), retainedBids: index.size, retainedSlots: rows.size,
      counts: {...counters}, events: diagnostics.map(event => ({...event}))};
  }
  function consent() {
    if (!options || stopped) return null;
    try {
      const native = deps.getNativeConsent();
      const current = options.getConsent(native && own(native, 'data'));
      if (!current || own(current, 'ready') !== true || !Number.isSafeInteger(own(current, 'epoch')) || own(current, 'epoch') < 0 ||
          !native || own(native, 'known') !== true || typeof own(native, 'key') !== 'string') return null;
      const after = deps.getNativeConsent();
      if (!after || own(after, 'known') !== true || own(after, 'key') !== own(native, 'key')) return null;
      return {epoch: own(current, 'epoch'), nativeKey: own(native, 'key')};
    } catch (_) { return null; }
  }
  function sameConsent(captured) {
    const current = consent(); return !!(captured && current && captured.epoch === current.epoch && captured.nativeKey === current.nativeKey);
  }
  function currentSlot(slot) {
    try { return !!pubads && pubads.getSlots().filter(value => value === slot).length === 1; }
    catch (_) { return false; }
  }
  function slotElement(slot, code) {
    try {
      const id = slot.getSlotElementId();
      if (id !== code || !/^[A-Za-z0-9_.:-]{1,256}$/.test(id)) return null;
      const nodes = win.document.querySelectorAll('[id="' + id + '"]');
      return nodes.length === 1 && nodes[0].isConnected === true ? nodes[0] : null;
    } catch (_) { return null; }
  }
  function disconnectProof(proof) {
    if (!proof || proof.disposed) return;
    proof.disposed = true;
    for (const item of proof.observers) { try { item.observer.disconnect(); item.observer.takeRecords(); } catch (_) {} }
    proof.observers.length = 0;
    proof.document = proof.frame = proof.wrapper = proof.host = proof.body = proof.root = null;
    proof.allowedAppends.length = 0;
    proof.ancestors.length = 0;
  }
  function clearCandidate(cycle) {
    if (!cycle || !cycle.candidate) return;
    const candidate = cycle.candidate;
    disconnectProof(candidate.proof);
    if (candidate.token) tokens.delete(candidate.token);
    cycle.candidate = null;
  }
  function invalidate(row, reason, permanent) {
    if (row.cycle) { clearCandidate(row.cycle); row.cycle.invalid = true; }
    row.pending = null;
    if (permanent) row.blocked = true;
    log(reason, row);
  }
  function weakValue(reference) { try { return reference && reference.deref(); } catch (_) { return null; } }
  function activeRow(row) { const slot = weakValue(row.slot); return !!slot && currentSlot(slot); }
  function retireRow(row, reason) {
    const slot = weakValue(row.slot), admitted = new Set();
    for (const cycle of [row.pending, row.cycle]) {
      if (!cycle) continue;
      for (const record of cycle.admissions.values()) admitted.add(record);
      clearCandidate(cycle); cycle.admissions.clear(); cycle.invalid = true; cycle.consent = null;
    }
    row.blocked = true; row.pending = null; row.cycle = null;
    rows.delete(row);
    if (slot) { retiredSlots.add(slot); bySlot.delete(slot); }
    row.slot = null;
    // Only the exact retired instance's admissions are removed. Bids already
    // received for a replacement with the same code remain available.
    for (const record of admitted) {
      const shared = [...rows].some(other => [other.pending, other.cycle].some(cycle => cycle && [...cycle.admissions.values()].includes(record)));
      if (!shared && index.get(record.identity.adId) === record) index.delete(record.identity.adId);
    }
    log(reason, row);
  }
  function pruneBids() {
    for (const [id, record] of index) if (!weakValue(record.bid)) index.delete(id);
  }
  function pruneRows() {
    for (const row of rows) {
      if (!activeRow(row)) retireRow(row, 'slot-replaced');
    }
    pruneBids();
  }
  function retireSlots(slots) {
    if (!owner || stopped || !Array.isArray(slots) || slots.length > 256 || !slots.every(isObject)) return 0;
    let count = 0;
    for (const slot of new Set(slots)) {
      retiredSlots.add(slot);
      const row = bySlot.get(slot);
      if (row) { retireRow(row, 'slot-retired'); count++; }
    }
    pruneRows();
    return count;
  }
  function bidResponse(bid) {
    if (!owner || stopped || suspended) return;
    const identity = tuple(bid); if (!identity) return;
    counters.bidResponses++;
    if (counters.bidResponses % 128 === 0) pruneRows();
    let record = index.get(identity.adId);
    if (record) {
      if (weakValue(record.bid) !== bid || !equalTuple(bid, record.identity)) {
        record.poisoned = true;
        log('ambiguous-bid-identity', null, identity);
      }
    } else {
      record = {bid: new WeakReference(bid), identity, poisoned: false};
      index.set(identity.adId, record);
      if (index.size > MAX_BIDS) index.delete(index.keys().next().value);
    }
    // An evicted but currently admitted reference must also become ambiguous if
    // a different response later claims its adId.
    for (const row of rows) {
      const cycle = row.pending || row.cycle, admitted = cycle && cycle.admissions.get(identity.adId);
      if (admitted && (weakValue(admitted.bid) !== bid || !equalTuple(bid, admitted.identity))) {
        admitted.poisoned = true;
        if (row.cycle && row.cycle.candidate && row.cycle.candidate.record === admitted) invalidate(row, 'ambiguous-bid-identity', false);
      }
    }
  }
  function prepare(input) {
    if (!owner || stopped || suspended || !input || !gptInstalled) return false;
    const {slot, code, adIds, fresh} = input;
    if (!isObject(slot) || retiredSlots.has(slot) || !text(code) || !currentSlot(slot) || !slotElement(slot, code)) { log('slot-unproven'); return false; }
    pruneRows();
    let row = bySlot.get(slot);
    if (!row) {
      if (rows.size >= MAX_SLOTS) { log('slot-capacity'); return false; }
      row = {slot: new WeakReference(slot), code, generation: 0, pending: null, cycle: null,
        blocked: fresh !== true || seenRequests.has(slot)};
      bySlot.set(slot, row); rows.add(row);
      if (row.blocked) log('unknown-slot-history', row);
    }
    if (row.code !== code) { invalidate(row, 'slot-code-changed', true); return false; }
    if (row.blocked) return false;
    if (row.pending) { invalidate(row, 'multiple-prepares-before-request', true); return false; }
    if (row.cycle && !row.cycle.invalid && !row.cycle.viewed && !row.cycle.empty) { invalidate(row, 'ambiguous-prior-unviewed-cycle', true); return false; }
    if (row.cycle) clearCandidate(row.cycle);
    const admissions = new Map(), captured = consent();
    row.generation++;
    let valid = Array.isArray(adIds) && adIds.length <= MAX_IDS;
    if (valid) {
      for (const id of adIds) {
        if (!text(id)) { valid = false; break; }
        const record = index.get(id), bid = record && weakValue(record.bid);
        if (record && !record.poisoned && bid && record.identity.adUnitCode === code && equalTuple(bid, record.identity) && !admissions.has(id)) {
          if (everAdmittedBids.has(bid)) log('bid-previously-admitted', row, record.identity);
          else { admissions.set(id, record); everAdmittedBids.add(bid); }
        }
      }
    }
    if (!valid) admissions.clear();
    row.pending = {generation: row.generation, admissions, consent: captured, invalid: !valid || !captured,
      candidate: null, rendered: false, empty: false, backfill: null, viewed: false};
    log(!valid ? 'invalid-admission' : !captured ? 'consent-unavailable' : 'prepared', row);
    return valid && !!captured;
  }
  function eventSlot(event, dedupe) {
    if (!isObject(event) || dedupe.has(event)) return null;
    dedupe.add(event);
    const slot = own(event, 'slot'); return isObject(slot) ? slot : null;
  }
  function requested(event) {
    if (!owner || stopped) return;
    const slot = eventSlot(event, requestedEvents); if (!slot) return;
    seenRequests.add(slot);
    const row = bySlot.get(slot); if (!row) return;
    counters.requests++;
    if (!currentSlot(slot) || row.blocked) return;
    if (suspended) { invalidate(row, 'request-while-suspended', true); return; }
    if (!row.pending) { invalidate(row, 'unprepared-request', true); return; }
    row.cycle = row.pending; row.pending = null;
    log('requested', row);
  }
  function rendered(event) {
    if (!owner || stopped) return;
    const slot = eventSlot(event, renderedEvents), row = slot && bySlot.get(slot), cycle = row && row.cycle;
    if (!row || !cycle || row.blocked || !currentSlot(slot)) return;
    if (suspended) { invalidate(row, 'render-while-suspended', true); return; }
    const empty = own(event, 'isEmpty'), backfill = own(event, 'isBackfill');
    cycle.rendered = typeof empty === 'boolean'; cycle.empty = empty === true; cycle.backfill = typeof backfill === 'boolean' ? backfill : null;
    if (cycle.empty || cycle.backfill !== false) clearCandidate(cycle);
    log(cycle.empty ? 'empty-render' : cycle.backfill === true ? 'backfill-render' : cycle.backfill === false ? 'rendered' : 'render-source-unknown', row);
  }
  function relevantOwnerMutation(records, proof) {
    if (records.length > 2048) return true;
    for (const record of records) {
      if (record.type === 'attributes') {
        const wrapper = weakValue(proof.wrapper);
        if (record.target === wrapper && (record.attributeName === 'src' || record.attributeName === 'srcdoc')) return true;
      } else if (record.type === 'childList') {
        if (record.addedNodes.length + record.removedNodes.length > 4096) return true;
        const changed = [...record.addedNodes, ...record.removedNodes];
        if (changed.some(node => proof.ancestors.some(reference => weakValue(reference) === node))) return true;
      }
    }
    return false;
  }
  function allowedAppend(record, proof) {
    if (record.type !== 'childList' || record.removedNodes.length !== 0 || record.addedNodes.length === 0) return false;
    for (const node of record.addedNodes) {
      const allowed = proof.allowedAppends.find(value => value.remaining > 0 && weakValue(value.node) === node && weakValue(value.parent) === record.target);
      if (!allowed) return false;
      allowed.remaining--;
    }
    return true;
  }
  function allowAppend(proof, node) {
    if (proof.allowedAppends.length >= 2 || !node.parentNode) return false;
    proof.allowedAppends.push({node: new WeakReference(node), parent: new WeakReference(node.parentNode), remaining: 1});
    return true;
  }
  function processRecords(row, proof, records, kind) {
    if (proof.disposed || proof.invalid || !records || records.length === 0) return;
    const changed = kind === 'owner' ? relevantOwnerMutation(records, proof) :
      kind === 'document' ? records.some(record => !allowedAppend(record, proof)) : true;
    if (changed) {
      proof.invalid = true;
      disconnectProof(proof);
      log('render-lifetime-invalidated', row);
    }
  }
  function drainProof(row, proof) {
    if (!proof || proof.disposed || proof.invalid) return false;
    for (const item of proof.observers) {
      try { processRecords(row, proof, item.observer.takeRecords(), item.kind); }
      catch (_) { proof.invalid = true; }
    }
    return !proof.invalid;
  }
  function liveProof(row, proof) {
    if (!proof || proof.disposed || proof.invalid) return false;
    try {
      const slot = weakValue(row.slot), doc = weakValue(proof.document), frame = weakValue(proof.frame), wrapper = weakValue(proof.wrapper), host = weakValue(proof.host);
      if (!slot || !currentSlot(slot) || !doc || !frame || !wrapper || !host || slotElement(slot, row.code) !== host ||
          frame.ownerDocument !== doc || frame.isConnected !== true || wrapper.isConnected !== true || !doc.body || !doc.body.contains(frame) ||
          doc.defaultView !== wrapper.contentWindow || wrapper.contentDocument !== doc || wrapper.ownerDocument !== win.document ||
          !host.contains(wrapper) || weakValue(proof.body) !== doc.body || weakValue(proof.root) !== doc.documentElement) return false;
      let current = wrapper;
      for (const reference of proof.ancestors) {
        if (weakValue(reference) !== current) return false;
        current = current.parentNode;
      }
      return current === null;
    } catch (_) { return false; }
  }
  function mutationCallback(row, proof, kind) {
    return function (records) { processRecords(row, proof, records, kind); };
  }
  function installProof(row, doc) {
    let wrapper, host;
    try {
      const slot = weakValue(row.slot); host = slot && slotElement(slot, row.code);
      wrapper = doc && doc.defaultView && doc.defaultView.frameElement;
      if (!host || !wrapper || wrapper.ownerDocument !== win.document || !host.contains(wrapper) || wrapper.contentDocument !== doc ||
          doc.defaultView !== wrapper.contentWindow || doc.nodeType !== 9 || !doc.body || !doc.documentElement || wrapper.isConnected !== true) return null;
      const proof = {document: new WeakReference(doc), frame: null, wrapper: new WeakReference(wrapper),
        host: new WeakReference(host), body: new WeakReference(doc.body), root: new WeakReference(doc.documentElement),
        ancestors: [], observers: [], allowedAppends: [], invalid: false, disposed: false};
      let ancestor = wrapper;
      while (ancestor && proof.ancestors.length < 64) { proof.ancestors.push(new WeakReference(ancestor)); ancestor = ancestor.parentNode; }
      if (ancestor) return null;
      try {
        for (const kind of ['document', 'owner']) {
          const observer = new Observer(mutationCallback(row, proof, kind));
          proof.observers.push({observer, kind});
          if (kind === 'document') observer.observe(doc, {childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ['src', 'srcdoc']});
          else observer.observe(win.document, {childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'srcdoc']});
        }
      } catch (_) { disconnectProof(proof); return null; }
      return proof;
    } catch (_) { return null; }
  }
  function beginRender(doc, bid, adId) {
    if (!owner || stopped || suspended || !isObject(doc) || !isObject(bid) || !text(adId)) return null;
    const identity = tuple(bid); if (!identity || identity.adId !== adId) return null;
    const matches = [];
    for (const row of rows) {
      const cycle = row.cycle, record = cycle && cycle.admissions.get(adId), slot = weakValue(row.slot);
      if (!row.blocked && cycle && !cycle.invalid && !cycle.viewed && !cycle.empty && cycle.backfill !== true &&
          record && !record.poisoned && weakValue(record.bid) === bid && equalTuple(bid, record.identity) &&
          record.identity.adUnitCode === row.code && slot && currentSlot(slot) && sameConsent(cycle.consent)) matches.push({row, cycle, record});
    }
    if (matches.length !== 1) return null;
    const {row, cycle, record} = matches[0];
    if (cycle.candidate) { invalidate(row, 'multiple-native-render-begins', false); return null; }
    const proof = installProof(row, doc);
    if (!proof) { log('native-begin-unproven', row, identity); return null; }
    const token = Object.freeze({});
    const candidate = {token, document: new WeakReference(doc), record, proof, frameCreated: false, nativeSucceeded: false};
    cycle.candidate = candidate;
    tokens.set(token, {row, cycle, candidate});
    return token;
  }
  function frameCreated(token, frame) {
    if (!owner || stopped || suspended || !isObject(token) || !isObject(frame)) return false;
    const context = tokens.get(token);
    if (!context) return false;
    const {row, cycle, candidate} = context;
    if (row.cycle !== cycle || cycle.candidate !== candidate || row.blocked || cycle.invalid || cycle.viewed || !sameConsent(cycle.consent)) return false;
    if (candidate.frameCreated) { invalidate(row, 'multiple-native-frames', false); return false; }
    const doc = weakValue(candidate.document), bid = weakValue(candidate.record.bid);
    if (!doc || !bid || candidate.record.poisoned || !equalTuple(bid, candidate.record.identity)) return false;
    const proof = candidate.proof;
    try {
      if (!proof || proof.disposed || proof.invalid || frame.nodeType !== 1 || frame.tagName !== 'IFRAME' || frame.ownerDocument !== doc ||
          !doc.body.contains(frame) || frame.isConnected !== true || !allowAppend(proof, frame)) throw Error('Unproven native frame');
      proof.frame = new WeakReference(frame);
      const observer = new Observer(mutationCallback(row, proof, 'frame'));
      proof.observers.push({observer, kind: 'frame'});
      observer.observe(frame, {attributes: true, attributeFilter: ['src', 'srcdoc']});
      candidate.frameCreated = true;
      if (!drainProof(row, proof) || !liveProof(row, proof)) throw Error('Invalid native frame lifetime');
    } catch (_) { invalidate(row, 'native-frame-unproven', false); return false; }
    counters.nativeFrames++; log('native-frame-created', row, candidate.record.identity); return true;
  }
  function commentCreated(token, comment) {
    if (!owner || stopped || suspended || !isObject(token) || !isObject(comment)) return false;
    const context = tokens.get(token);
    if (!context) return false;
    const {row, cycle, candidate} = context, doc = weakValue(candidate.document), proof = candidate.proof;
    if (row.cycle !== cycle || cycle.candidate !== candidate || cycle.invalid || row.blocked || cycle.viewed || !doc ||
        !proof || proof.disposed || proof.invalid || comment.nodeType !== 8 || comment.ownerDocument !== doc ||
        comment.parentNode !== doc.documentElement || !allowAppend(proof, comment)) return false;
    return drainProof(row, proof);
  }
  function nativeSucceeded(event) {
    if (!owner || stopped || suspended || !isObject(event)) return;
    const doc = own(event, 'doc'), bid = own(event, 'bid'), adId = own(event, 'adId');
    for (const row of rows) {
      const cycle = row.cycle, candidate = cycle && cycle.candidate;
      if (!candidate || candidate.record.identity.adId !== adId || weakValue(candidate.record.bid) !== bid) continue;
      if (weakValue(candidate.document) !== doc || !equalTuple(bid, candidate.record.identity) || candidate.record.poisoned ||
          !candidate.frameCreated || !sameConsent(cycle.consent) || !drainProof(row, candidate.proof) || !liveProof(row, candidate.proof)) {
        invalidate(row, 'native-success-unproven', false); continue;
      }
      candidate.nativeSucceeded = true; log('native-render-succeeded', row, candidate.record.identity);
    }
  }
  function nativeFailed(event) {
    if (!owner || stopped || !isObject(event)) return;
    const bid = own(event, 'bid'), adId = own(event, 'adId');
    for (const row of rows) {
      const candidate = row.cycle && row.cycle.candidate;
      if (candidate && candidate.record.identity.adId === adId && (!bid || weakValue(candidate.record.bid) === bid)) invalidate(row, 'native-render-failed', false);
    }
  }
  function stillAllowed(row, cycle, candidate) {
    if (!owner || stopped || suspended || row.blocked || row.cycle !== cycle || cycle.invalid || cycle.candidate !== candidate ||
        !candidate.nativeSucceeded || !candidate.frameCreated || candidate.record.poisoned || !sameConsent(cycle.consent) ||
        !drainProof(row, candidate.proof) || !liveProof(row, candidate.proof)) return false;
    const bid = weakValue(candidate.record.bid);
    if (!bid || !equalTuple(bid, candidate.record.identity)) return false;
    try { if (deps.policy(bid) !== true) return false; } catch (_) { return false; }
    return sameConsent(cycle.consent) && equalTuple(bid, candidate.record.identity) && drainProof(row, candidate.proof) && liveProof(row, candidate.proof);
  }
  function viewed(event) {
    if (!owner || stopped) return;
    const slot = eventSlot(event, viewedEvents), row = slot && bySlot.get(slot), cycle = row && row.cycle;
    if (!row || !cycle || row.blocked || cycle.viewed || !currentSlot(slot)) return;
    cycle.viewed = true; // Natural GPT viewability is consumed even for direct/AdX/denied demand.
    if (suspended) { clearCandidate(cycle); log('viewed-while-suspended', row); return; }
    const candidate = cycle.candidate;
    if (!cycle.rendered || cycle.empty || cycle.backfill !== false || !candidate) { clearCandidate(cycle); return; }
    const bid = weakValue(candidate.record.bid);
    if (!bid || attemptedBids.has(bid) || !stillAllowed(row, cycle, candidate)) {
      log(bid && attemptedBids.has(bid) ? 'bid-already-notified' : 'viewability-unproven-or-denied', row, candidate.record.identity);
      clearCandidate(cycle); return;
    }
    attemptedBids.add(bid); counters.notifyAttempts++;
    try {
      const result = deps.notify(bid, options.firePixels === true, () => stillAllowed(row, cycle, candidate));
      const facts = {};
      for (const key of ['localEventEmitted', 'callbackDelegated', 'callbackAvailable', 'trackersEnabled', 'deferredBillingDelegated', 'interrupted']) facts[key] = own(result, key) === true;
      if (!isObject(result)) facts.interrupted = true;
      if (facts.localEventEmitted) counters.localEvents++;
      if (facts.callbackDelegated) counters.callbackDelegations++;
      if (facts.callbackDelegated && facts.callbackAvailable) counters.availableCallbackDelegations++;
      if (facts.trackersEnabled) counters.trackerDelegations++;
      if (facts.deferredBillingDelegated) counters.deferredBillingDelegations++;
      if (facts.interrupted) counters.interrupted++;
      log(facts.localEventEmitted ? 'local-viewability-event' : 'notification-interrupted', row, candidate.record.identity, facts);
    } catch (_) { counters.interrupted++; log('sender-error', row, candidate.record.identity); }
    clearCandidate(cycle);
  }
  function consentChanged() {
    if (!owner || stopped) return;
    for (const row of rows) {
      invalidate(row, 'consent-changed', false);
      if (row.cycle) { row.cycle.consent = null; row.cycle.admissions.clear(); }
    }
    index.clear();
  }
  function suspend() {
    if (!owner || stopped || suspended) return false;
    suspended = true;
    log('suspended');
    return true;
  }
  function resume() {
    if (!owner || stopped) return false;
    if (!suspended) return true;
    suspended = false;
    if (!gptInstalled && win.googletag && typeof win.googletag.pubads === 'function') installGpt();
    pruneRows();
    // A retained render may resume only with the same real consent and frame
    // lifetime. Neither restoration nor elapsed time can create permission.
    for (const row of rows) {
      const cycle = row.cycle;
      if (row.pending && !sameConsent(row.pending.consent)) { row.pending.admissions.clear(); row.pending = null; }
      if (cycle && (!sameConsent(cycle.consent) || cycle.candidate && (!drainProof(row, cycle.candidate.proof) || !liveProof(row, cycle.candidate.proof)))) {
        invalidate(row, 'resume-proof-unavailable', false);
        cycle.consent = null; cycle.admissions.clear();
      }
    }
    log('resumed');
    return true;
  }
  function pagehide(event) {
    if (event && event.persisted === true) suspend();
    else stop();
  }
  function pageshow(event) { if (event && event.persisted === true) resume(); }
  function stop() {
    if (stopped) return;
    stopped = true;
    for (const row of rows) { clearCandidate(row.cycle); row.pending = null; row.cycle = null; }
    rows.clear(); index.clear();
    for (const listener of listeners.splice(0)) { try { listener(); } catch (_) {} }
    pubads = null; gptInstalled = false; options = null;
    log('stopped');
  }
  function installGpt() {
    if (!owner || stopped || suspended || gptInstalled) return;
    try {
      const api = win.googletag.pubads();
      if (!api || typeof api.addEventListener !== 'function' || typeof api.removeEventListener !== 'function' || typeof api.getSlots !== 'function') { log('gpt-api-unavailable'); stop(); return; }
      pubads = api;
      for (const [name, callback] of [['slotRequested', requested], ['slotRenderEnded', rendered], ['impressionViewable', viewed]]) {
        api.addEventListener(name, callback); listeners.push(() => api.removeEventListener(name, callback));
      }
      gptInstalled = true;
    } catch (_) { stop(); }
  }
  function createOwner(input) {
    if (stopped || !input || !text(input.siteId) || typeof input.getConsent !== 'function' || typeof input.firePixels !== 'boolean') return null;
    if (owner) return options.siteId === input.siteId && options.firePixels === input.firePixels && options.getConsent === input.getConsent ? owner : null;
    if (typeof WeakReference !== 'function' || typeof Observer !== 'function' || !win.document ||
        !deps.events || typeof deps.events.on !== 'function' || typeof deps.events.off !== 'function' ||
        typeof deps.getNativeConsent !== 'function' || typeof deps.policy !== 'function' || typeof deps.notify !== 'function' ||
        typeof win.addEventListener !== 'function' || typeof win.removeEventListener !== 'function') return null;
    options = {siteId: input.siteId, firePixels: input.firePixels, getConsent: input.getConsent};
    owner = Object.freeze({prepare: function (input) {
      try { return prepare(input); } catch (_) { log('prepare-error'); return false; }
    }, retireSlots: function (slots) {
      try { return retireSlots(slots); } catch (_) { log('retire-slots-error'); return 0; }
    }, consentChanged, suspend, resume, stop, snapshot});
    try {
      for (const [name, callback] of [[deps.eventTypes.BID_RESPONSE, bidResponse], [deps.eventTypes.AD_RENDER_SUCCEEDED, nativeSucceeded], [deps.eventTypes.AD_RENDER_FAILED, nativeFailed]]) {
        deps.events.on(name, callback); listeners.push(() => deps.events.off(name, callback));
      }
      if (typeof win.addEventListener === 'function') {
        win.addEventListener('pagehide', pagehide); listeners.push(() => win.removeEventListener('pagehide', pagehide));
        win.addEventListener('pageshow', pageshow); listeners.push(() => win.removeEventListener('pageshow', pageshow));
      }
      const tag = win.googletag;
      if (tag && typeof tag.pubads === 'function') installGpt();
      else if (tag && tag.cmd && typeof tag.cmd.push === 'function') tag.cmd.push(installGpt);
      else stop();
    } catch (_) { stop(); }
    return stopped ? null : owner;
  }
  return Object.freeze({publicApi: Object.freeze({protocol: 'ad-viewability-2', prebidVersion: '11.34.0', capabilities: Object.freeze(['retire-slots', 'bfcache-resume']), createOwner}), beginRender, frameCreated, commentCreated});
}
