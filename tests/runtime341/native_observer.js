// Passive public-API observations; native SDK bytes/results remain unchanged.
(() => {
  const q = window.__qa341 = {
    phase: 'initial', calls: [], auctions: [], bidRequests: [], responses: [],
    targeting: [], renders: [], wins: [], gamCalls: [], gptEvents: [],
    errors: [], slots: [], slotTargeting: [], targetingObservers: [], transitions: [], ends: [], noBids: [], timeouts: [],
  };
  const identities = new WeakMap();
  const seenBids = new Map();
  const instrumentation = {requestHook: 'waiting', nativeRequestPointerUnchanged: null};
  let observedNativeRequest = null;
  let serial = 0;
  function identity(value) {
    if (!value || (typeof value !== 'object' && typeof value !== 'function')) return null;
    if (!identities.has(value)) identities.set(value, ++serial);
    return identities.get(value);
  }
  function snapshot(name) {
    const value = window[name];
    try { return typeof value?.snapshot === 'function' ? value.snapshot() : null; }
    catch (error) { return {observationError: String(error)}; }
  }
  function contexts() {
    return {readiness: snapshot('__AD_READINESS'), cache: snapshot('__AD_BID_CACHE'),
      revenue: snapshot('__AD_REVENUE'), floors: snapshot('__AD_FLOORS'),
      placement: snapshot('__AD_PLACEMENT'), feedback: snapshot('__AD_VIEWABILITY'),
      publisher: snapshot('__AD_PUBLISHER_INTEGRATION'), operations: snapshot('__AD_REQUEST_OPERATIONS'),
      nativeDefinitions: q.slots.map(row => ({...row}))};
  }
  function bid(b) {
    return b ? {object: identity(b), adId: b.adId, auctionId: b.auctionId,
      requestId: b.requestId, bidder: b.bidderCode || b.bidder,
      nativeId: b.adUnitCode, cpm: b.cpm, currency: b.currency,
      width: b.width, height: b.height, ttl: b.ttl,
      responseTimestamp: b.responseTimestamp, status: b.status} : null;
  }
  function nativeSlot(s) {
    const nativeId = s.getSlotElementId(), ancestorIds = [];
    let host = document.getElementById(nativeId);
    while (host && ancestorIds.length < 24) {
      if (host.id) ancestorIds.push(host.id);
      host = host.parentElement;
    }
    return {object: identity(s), nativeId, path: s.getAdUnitPath(), ancestorIds,
      targeting: Object.fromEntries(s.getTargetingKeys().map(k => [k, s.getTargeting(k)]))};
  }
  q.read = () => ({phase: q.phase, calls: q.calls, auctions: q.auctions,
    bidRequests: q.bidRequests, responses: q.responses, targeting: q.targeting,
    renders: q.renders, wins: q.wins, gamCalls: q.gamCalls,
    gptEvents: q.gptEvents, definitions: q.slots, slotTargeting: q.slotTargeting,
    transitions: q.transitions, errors: q.errors,
    ends: q.ends, noBids: q.noBids, timeouts: q.timeouts,
    positions: Object.entries(window.adSlots || {}).map(([policyKey, s]) => ({policyKey, ...nativeSlot(s)})),
    nativeSlots: window.googletag?.pubadsReady ? googletag.pubads().getSlots().map(nativeSlot) : [],
    nativeBids: typeof window.pbjs?.getBidResponses === 'function'
      ? Object.values(pbjs.getBidResponses()).flatMap(row => (row.bids || []).map(bid)) : [],
    seenNativeBids: Array.from(seenBids.values(), bid),
    runtime: contexts(), prebidVersion: window.pbjs?.version || null,
    instrumentation: {...instrumentation, nativeRequestPointerUnchanged:
      observedNativeRequest ? window.pbjs?.requestBids === observedNativeRequest : null},
    gptReady: !!window.googletag?.apiReady});
  addEventListener('unhandledrejection', e => q.errors.push(String(e.reason)));
  window.pbjs = window.pbjs || {que: []};
  window.pbjs.que = window.pbjs.que || [];
  window.pbjs.que.push(() => {
    const pb = window.pbjs, request = pb.requestBids;
    if (typeof request.before !== 'function') {
      instrumentation.requestHook = 'unavailable';
      q.errors.push('Actual native requestBids.before observation hook is unavailable');
      return;
    }
    observedNativeRequest = request;
    // Native fun-hooks keeps the SDK's public method pointer unchanged. A queued
    // pointer replacement can race script.onload and invalidate a real lease.
    request.before(function (next, input) {
      q.calls.push({phase: q.phase, at: Date.now(), auctionId: input.auctionId,
        units: (input.adUnits || []).map(u => ({nativeId: u.code,
          mediaTypes: JSON.parse(JSON.stringify(u.mediaTypes || {})),
          bidders: (u.bids || []).map(b => b.bidder)})), context: contexts()});
      return next.apply(this, Array.prototype.slice.call(arguments, 1));
    });
    instrumentation.requestHook = 'actual-native-before';
    pb.onEvent('auctionInit', a => q.auctions.push({phase: q.phase, at: Date.now(),
      auctionId: a.auctionId, nativeIds: a.adUnitCodes, timeout: a.timeout}));
    pb.onEvent('bidRequested', a => q.bidRequests.push({phase: q.phase, at: Date.now(),
      auctionId: a.auctionId, bidder: a.bidderCode, bidderRequestId: a.bidderRequestId,
      bids: (a.bids || []).map(b => ({bidId: b.bidId, nativeId: b.adUnitCode,
        sizes: b.sizes, mediaTypes: b.mediaTypes}))}));
    pb.onEvent('bidResponse', b => {
      // Bounded private references permit later status/identity observation even
      // when native history rolls over. No native object is changed or exposed.
      seenBids.set(identity(b), b);
      if (seenBids.size > 500) seenBids.delete(seenBids.keys().next().value);
      q.responses.push({phase: q.phase, at: Date.now(), ...bid(b)});
    });
    pb.onEvent('noBid', b => q.noBids.push({phase: q.phase, at: Date.now(),
      bidId: b.bidId, bidder: b.bidder, nativeId: b.adUnitCode}));
    pb.onEvent('bidTimeout', rows => q.timeouts.push({phase: q.phase, at: Date.now(),
      bids: (rows || []).map(b => ({bidId: b.bidId, bidder: b.bidder, nativeId: b.adUnitCode}))}));
    pb.onEvent('auctionEnd', a => q.ends.push({phase: q.phase, at: Date.now(),
      auctionId: a.auctionId, nativeIds: a.adUnitCodes}));
    pb.onEvent('setTargeting', value => q.targeting.push({phase: q.phase, at: Date.now(),
      value: JSON.parse(JSON.stringify(value))}));
    pb.onEvent('bidWon', b => q.wins.push({phase: q.phase, at: Date.now(), ...bid(b)}));
    pb.onEvent('adRenderSucceeded', e => q.renders.push({phase: q.phase, at: Date.now(),
      adId: e.adId, bid: bid(e.bid), hasDocument: !!e.doc}));
  });
  window.googletag = window.googletag || {cmd: []};
  window.googletag.cmd = window.googletag.cmd || [];
  window.googletag.cmd.push(() => {
    const g = window.googletag, p = g.pubads(), define = g.defineSlot, defineOutOfPage = g.defineOutOfPageSlot, refresh = p.refresh;
    const observedSlots = new WeakSet();
    function observeSlot(slot) {
      if (observedSlots.has(slot)) return;
      observedSlots.add(slot);
      const set = slot.setTargeting, configure = slot.setConfig;
      function observed(slot, key, value, method) {
        // One selected creative-ID mutation is the required race boundary;
        // other setters forward unchanged without quadratic targeting logs.
        if (key !== 'hb_adid') return;
        let observedValue = null;
        try { if (value !== undefined) observedValue = JSON.parse(JSON.stringify(value)); }
        catch (_) { observedValue = {observationError: 'unserializable-input'}; }
        const entry = {phase: q.phase, at: Date.now(), slot: nativeSlot(slot), method, key,
          value: observedValue, returned: true};
        q.slotTargeting.push(entry);
        // Only synthetic DOM inputs subscribe here. The native setter has
        // already returned successfully; no SDK/GPT outcome is manufactured.
        for (const observer of q.targetingObservers) {
          try { observer(entry); }
          catch (error) { q.errors.push('Synthetic targeting observer failed: ' + String(error)); }
        }
      }
      slot.setTargeting = function (key, value) {
        const result = set.apply(this, arguments);
        observed(this, key, value, 'setTargeting');
        return result;
      };
      if (typeof configure === 'function') slot.setConfig = function (input) {
        const result = configure.apply(this, arguments);
        if (input?.targeting && Object.prototype.hasOwnProperty.call(input.targeting, 'hb_adid'))
          observed(this, 'hb_adid', input.targeting.hb_adid, 'setConfig');
        return result;
      };
    }
    g.defineSlot = function () {
      const s = define.apply(this, arguments);
      if (s) { q.slots.push({at: Date.now(), kind: 'in-page', ...nativeSlot(s)}); observeSlot(s); }
      return s;
    };
    g.defineOutOfPageSlot = function () {
      const s = defineOutOfPage.apply(this, arguments);
      if (s) { q.slots.push({at: Date.now(), kind: 'out-of-page', ...nativeSlot(s)}); observeSlot(s); }
      return s;
    };
    p.refresh = function (list, options) {
      const entry = {phase: q.phase, at: Date.now(), slots: (list || p.getSlots()).map(nativeSlot),
        context: contexts(), returned: false, error: null};
      q.gamCalls.push(entry);
      try { const result = refresh.apply(this, arguments); entry.returned = true; return result; }
      catch (error) { entry.error = String(error); throw error; }
    };
    for (const type of ['slotRequested', 'slotRenderEnded', 'impressionViewable']) {
      p.addEventListener(type, e => q.gptEvents.push({type, phase: q.phase, at: Date.now(),
        slot: nativeSlot(e.slot), empty: e.isEmpty ?? null, backfill: e.isBackfill ?? null}));
    }
  });
})();
