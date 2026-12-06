/** 3.28: bounded owned-object evidence; reporting never controls ad delivery. */
export function createTesseraRequestMetrics(win, config) {
  var first = null, gateStart = null, decisionAt = null;
  var currentEpoch = null, history = [], strong = [], strongHead = 0, identityCount = 0;
  var MAX_AUCTIONS = 64, MAX_IDS = 4096, MAX_WEAK_HANDLES = 32768, weakCount = 0;
  var proofAvailable = typeof WeakMap === 'function' && typeof WeakRef === 'function';
  var diagnostics = {weakHandleLimit:MAX_WEAK_HANDLES, strongIdentityLimit:MAX_IDS, auctionLimit:MAX_AUCTIONS,
    weakFeaturesAvailable:proofAvailable, limited:false, incomplete:false, mutated:false, weakMissing:false,
    resolutions:0, scannedHandles:0, strongScans:0, weakScans:0, lastScanMode:'none'};
  function stamp() {
    try { var now = win.performance.now(); if (typeof now === 'number' && Number.isFinite(now)) return now; } catch (_) {}
    return Date.now();
  }
  function navigation() {
    try { var now = win.performance.now(); if (typeof now === 'number' && Number.isFinite(now) && now >= 0) return now; } catch (_) {}
    try {
      var start = win.performance.timing.navigationStart, elapsed = Date.now() - start;
      if (typeof start === 'number' && start > 0 && Number.isFinite(elapsed) && elapsed >= 0) return elapsed;
    } catch (_) {}
    return null;
  }
  function bucket(ms) {
    if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return null;
    return ms < 500 ? 'lt_500' : ms < 1000 ? '500_999' : ms < 1500 ? '1000_1499' :
      ms < 2000 ? '1500_1999' : ms < 3000 ? '2000_2999' : '3000_plus';
  }
  function release(entry) {
    if (!entry.active) return;
    entry.active = false;
    weakCount -= entry.handles ? entry.handles.length : 0;
    // A native pool may retain every bid for the page lifetime. Retiring the
    // entire per-auction WeakMap releases its values independently of that pool.
    entry.proofs = null; entry.handles = null;
  }
  function drop() {
    history.forEach(release); history = [];
    strong = []; strongHead = 0; identityCount = 0;
  }
  function retain(proof) {
    if (identityCount === MAX_IDS) {
      var old = strong[strongHead];
      if (old.token.active && old.expires > Date.now()) old.token.indexPartial = true;
      strong[strongHead] = proof; strongHead = (strongHead + 1) % MAX_IDS;
    } else { strong.push(proof); identityCount++; }
  }
  function prune() {
    var now = Date.now(), kept = [];
    history.forEach(function(entry) {
      if (!entry.active) return;
      if (entry.maxExpires <= now) { release(entry); return; }
      if (entry.nextExpires <= now && entry.handles) {
        var handles = [], nextExpires = Infinity, failed = false;
        for (var j = 0; j < entry.handles.length; j++) {
          var handle = entry.handles[j];
          if (handle.expires > now) { handles.push(handle); nextExpires = Math.min(nextExpires,handle.expires); continue; }
          try { var object = handle.deref(); if (object) entry.proofs.delete(object); }
          catch (_) { failed = true; }
        }
        weakCount -= entry.handles.length - handles.length;
        entry.handles = handles; entry.nextExpires = nextExpires;
        if (failed) {
          // Failure to retire a WeakMap value cannot silently exceed the budget.
          weakCount -= handles.length; entry.proofs = null; entry.handles = [];
          entry.incomplete = true; entry.incompleteUntil = Infinity;
        }
      }
      if (entry.incomplete && entry.incompleteUntil <= now) entry.incomplete = false;
    });
    for (var i = 0; i < identityCount; i++) {
      var proof = strong[(strongHead + i) % strong.length];
      if (proof.token.active && proof.expires > now) kept.push(proof);
    }
    strong = kept; strongHead = 0; identityCount = kept.length;
  }
  function data(value, key) {
    var property = Object.getOwnPropertyDescriptor(value, key);
    if (!property || !Object.prototype.hasOwnProperty.call(property, 'value')) throw new Error('Unproved accessor');
    return property.value;
  }
  function scalarNumber(value) {
    if (typeof value !== 'number' && typeof value !== 'string') throw new Error('Unproved numeric coercion');
    return Number(value);
  }
  function tuple(bid) {
    var id = data(bid,'adId'), code = data(bid,'adUnitCode'), bidder = data(bid,'bidderCode'), auctionId = data(bid,'auctionId');
    var cpm = data(bid,'cpm'), received = scalarNumber(data(bid,'responseTimestamp')), ttl = scalarNumber(data(bid,'ttl'));
    if (typeof id !== 'string' || !id || typeof code !== 'string' || !code ||
        typeof bidder !== 'string' || !bidder || typeof auctionId !== 'string' || !auctionId ||
        typeof cpm !== 'number' || !Number.isFinite(cpm) || cpm <= 0 ||
        !Number.isFinite(received) || received <= 0 || !Number.isFinite(ttl) || ttl <= 0) return null;
    return {id:id, code:code, bidder:bidder, auction:auctionId, cpm:cpm, received:received, ttl:ttl,
      expires:received + Math.max(0,ttl - 1) * 1000};
  }
  function same(a,b) {
    return a.id === b.id && a.code === b.code && a.bidder === b.bidder && a.auction === b.auction &&
      a.cpm === b.cpm && a.received === b.received && a.ttl === b.ttl;
  }
  function consent(ready, epoch) {
    if (currentEpoch !== epoch) { drop(); currentEpoch = epoch; }
    // Identity epochs can change while CMP remains ready. Such a change does
    // not turn intervening SSP/library work into time spent waiting for CMP.
    if (!ready && decisionAt !== null) { gateStart = null; decisionAt = null; }
    if (gateStart !== null && ready && decisionAt === null) decisionAt = stamp();
  }
  function enter(ready) {
    // A resolved gate may later be revoked before the first GAM request.
    // Start that new waiting episode at its actual serving-gate entry, while
    // repeated calls during one continuous pending episode retain its start.
    if (gateStart === null || !ready && decisionAt !== null) {
      gateStart = stamp(); decisionAt = ready ? gateStart : null;
    } else if (ready && decisionAt === null) decisionAt = stamp();
  }
  function auction(codes, bids, auctionId, epoch, completed) {
    if (!completed || currentEpoch !== epoch || typeof auctionId !== 'string' || !auctionId) return;
    prune();
    var entry = {id:auctionId, epoch:epoch, maxExpires:0, nextExpires:Infinity, active:true, proofs:null, handles:[],
      indexPartial:false, incomplete:false, incompleteUntil:0, tainted:false};
    try { if (proofAvailable) entry.proofs = new WeakMap(); } catch (_) { entry.incomplete = true; entry.incompleteUntil = Infinity; }
    history.forEach(function(old) { if (old.active && old.id === auctionId) { old.tainted = true; entry.tainted = true; } });
    history.push(entry); while (history.length > MAX_AUCTIONS) release(history.shift());
    try {
      (codes || []).forEach(function(code) {
        var row = bids && bids[code];
        (row && Array.isArray(row.bids) ? row.bids : []).forEach(function(bid) {
          if (!bid || typeof bid !== 'object') return;
          var value;
          try { value = tuple(bid); } catch (_) { entry.incomplete = true; entry.incompleteUntil = Infinity; entry.maxExpires = Infinity; return; }
          if (!value || value.auction !== auctionId || value.code !== code) return;
          entry.maxExpires = Math.max(entry.maxExpires,value.expires);
          if (value.expires <= Date.now()) return;
          if (!proofAvailable || !entry.proofs) { entry.incomplete = true; entry.incompleteUntil = Infinity; return; }
          var existing = entry.proofs.get(bid);
          if (existing) { if (!same(existing,value)) { existing.poisoned = true; entry.tainted = true; } return; }
          if (weakCount >= MAX_WEAK_HANDLES || value.id.length > 256 || value.code.length > 256 ||
              value.bidder.length > 128 || value.auction.length > 256) {
            entry.incomplete = true; entry.incompleteUntil = Math.max(entry.incompleteUntil,value.expires); diagnostics.limited = true; return;
          }
          var poisoned = false;
          history.forEach(function(old) {
            if (old === entry || !old.active || !old.proofs) return;
            var prior = old.proofs.get(bid);
            if (prior) { prior.poisoned = true; old.tainted = true; poisoned = true; }
          });
          var proof = {id:value.id,code:value.code,bidder:value.bidder,auction:value.auction,cpm:value.cpm,
            received:value.received,ttl:value.ttl,expires:value.expires,epoch:epoch,token:entry,poisoned:poisoned,ref:null};
          try { proof.ref = new WeakRef(bid); proof.ref.expires = proof.expires; entry.proofs.set(bid,proof); }
          catch (_) { entry.incomplete = true; entry.incompleteUntil = Infinity; return; }
          if (poisoned) entry.tainted = true;
          entry.handles.push(proof.ref); entry.nextExpires = Math.min(entry.nextExpires,proof.expires); weakCount++; retain(proof);
        });
      });
    } catch (_) { entry.incomplete = true; entry.incompleteUntil = Infinity; entry.maxExpires = Infinity; }
    prune();
  }
  function single(values) {
    var list = Array.isArray(values) ? values : values === undefined || values === null ? [] : [values];
    if (!list.length || !list.every(function(value){return typeof value === 'string' && value.length > 0 && value === list[0];})) return null;
    return list[0];
  }
  function originQuery(slot, service) {
    var query = {slot:slot, value:null, candidate:null, ambiguous:false, id:null};
    try {
      if (!config.prebid(slot)) return query;
      var code = config.code(slot);
      if (config.reportingPrebid && !config.reportingPrebid(code)) return query;
      var primary = slot.getTargeting('hb_adid');
      if (Array.isArray(primary) && !primary.length) {
        var pagePrimary = service && typeof service.getTargeting === 'function' ? service.getTargeting('hb_adid') : null;
        query.value = Array.isArray(pagePrimary) && !pagePrimary.length ? 'none' : null;
        return query;
      }
      var id = single(primary), bidder = single(slot.getTargeting('hb_bidder')), record = config.readiness(code);
      if (!record || !record.completed || record.epoch !== currentEpoch || typeof record.auctionId !== 'string' ||
          !id || !bidder) return query;
      var allowedExpiry = data(record.allowed,id);
      if (typeof allowedExpiry !== 'number' || allowedExpiry <= Date.now()) return query;
      query.id = id; query.bidder = bidder; query.code = code; query.record = record; query.epoch = currentEpoch;
    } catch (_) {}
    return query;
  }
  function resolve(queries) {
    var wanted = Object.create(null), count = 0, now;
    queries.forEach(function(query) { if (query.id) { if (!wanted[query.id]) wanted[query.id] = []; wanted[query.id].push(query); count++; } });
    if (!count) return;
    diagnostics.resolutions = Math.min(9007199254740991,diagnostics.resolutions + 1);
    // Finish every callback-capable GPT/readiness read before the ONE owned-proof scan.
    // A later getter may mutate any bid, including a different bid into this ID.
    queries.forEach(function(query) {
      if (!query.id) return;
      try {
        query.finalId = single(query.slot.getTargeting('hb_adid'));
        query.finalBidder = single(query.slot.getTargeting('hb_bidder'));
        query.finalRecord = config.readiness(query.code);
        query.finalAllowed = data(query.record.allowed,query.id);
        query.rechecked = true;
      } catch (_) {}
    });
    now = Date.now();
    prune();
    if (!proofAvailable) { diagnostics.incomplete = true; return; }
    for (var i = 0; i < history.length; i++) {
      var entry = history[i];
      if (entry.active && (entry.incomplete || entry.tainted)) {
        diagnostics.incomplete = diagnostics.incomplete || entry.incomplete;
        diagnostics.mutated = diagnostics.mutated || entry.tainted; return;
      }
    }
    function visit(proof, object) {
      if (proof.expires <= now) return true;
      diagnostics.scannedHandles = Math.min(9007199254740991,diagnostics.scannedHandles + 1);
      var token = proof.token, id, current;
      try {
        if (!object) { token.incomplete = true; token.incompleteUntil = Math.max(token.incompleteUntil,proof ? proof.expires : token.maxExpires); diagnostics.weakMissing = true; return false; }
        if (!token.proofs || token.proofs.get(object) !== proof || proof.poisoned) {
          token.tainted = true; diagnostics.mutated = true; return false;
        }
        id = data(object,'adId');
        if (id !== proof.id) { token.tainted = true; diagnostics.mutated = true; return false; }
        if (!wanted[id]) return true;
        current = tuple(object);
        if (!current || !same(proof,current)) { token.tainted = true; diagnostics.mutated = true; return false; }
      } catch (_) { token.tainted = true; diagnostics.mutated = true; return false; }
      var matching = wanted[id];
      for (var q = 0; q < matching.length; q++) {
        var query = matching[q];
        if (query.candidate && !same(query.candidate,proof)) query.ambiguous = true;
        else if (!query.candidate) query.candidate = proof;
      }
      return true;
    }
    // A complete strong ring covers every live owned identity. A partial ring
    // never proves uniqueness; use one bounded OWNED weak-handle pass instead.
    var complete = history.every(function(entry) { return !entry.active || !entry.indexPartial; });
    diagnostics.lastScanMode = complete ? 'strong' : 'weak';
    if (complete) {
      diagnostics.strongScans = Math.min(9007199254740991,diagnostics.strongScans + 1);
      for (var r = 0; r < identityCount; r++) {
        var retained = strong[(strongHead + r) % strong.length], object;
        try { object = retained.ref.deref(); } catch (_) { retained.token.incomplete = true; retained.token.incompleteUntil = Math.max(retained.token.incompleteUntil,retained.expires); diagnostics.weakMissing = true; return; }
        if (!visit(retained,object)) return;
      }
    } else {
      diagnostics.weakScans = Math.min(9007199254740991,diagnostics.weakScans + 1);
      for (var h = 0; h < history.length; h++) {
        var token = history[h]; if (!token.active || !token.handles) continue;
        for (var j = 0; j < token.handles.length; j++) {
          var handle = token.handles[j]; if (handle.expires <= now) continue;
          var object, proof;
          try { object = handle.deref(); proof = object && token.proofs.get(object); }
          catch (_) { token.incomplete = true; token.incompleteUntil = Math.max(token.incompleteUntil,handle.expires); diagnostics.weakMissing = true; return; }
          if (!object || !proof) { token.incomplete = true; token.incompleteUntil = Math.max(token.incompleteUntil,handle.expires); diagnostics.weakMissing = true; return; }
          if (!visit(proof,object)) return;
        }
      }
    }
    queries.forEach(function(query) {
      if (!query.rechecked || query.ambiguous) return;
      var proof = query.candidate, record = query.record;
      if (!proof || !proof.token.active || proof.code !== query.code || proof.bidder !== query.bidder ||
          proof.epoch !== query.epoch || query.finalRecord !== record || query.finalId !== query.id || query.finalBidder !== query.bidder) return;
      try {
        var object = proof.ref.deref(), current = object && tuple(object);
        if (!current || !same(proof,current)) { proof.token.tainted = true; diagnostics.mutated = true; return; }
        if (currentEpoch !== query.epoch || !record.completed || record.epoch !== query.epoch ||
            typeof query.finalAllowed !== 'number' || query.finalAllowed <= Date.now() || proof.expires <= Date.now()) return;
        query.value = proof.auction === record.auctionId ? 'fresh' : 'cached';
      } catch (_) { proof.token.tainted = true; diagnostics.mutated = true; }
    });
  }

  function setSlot(slot, values) {
    try {
      if (slot.setConfig) { slot.setConfig({targeting:values}); return; }
      Object.keys(values).forEach(function(key){ if (values[key] === null) slot.clearTargeting(key); else slot.setTargeting(key, values[key]); });
    } catch (_) {}
  }
  function setPage(service, values) {
    try {
      if (win.googletag && typeof win.googletag.setConfig === 'function') { win.googletag.setConfig({targeting:values}); return; }
      Object.keys(values).forEach(function(key){ if (values[key] === null) service.clearTargeting(key); else service.setTargeting(key, values[key]); });
    } catch (_) {}
  }
  function before(service, slots) {
    if (!slots.length) return null;
    var queries = slots.map(function(slot) { return originQuery(slot,service); });
    resolve(queries);
    queries.forEach(function(query){setSlot(query.slot, {aq_bid_origin:query.value, aq_first_request:null, aq_consent_wait:null});});
    var created = first === null;
    if (created) {
      var wait=decisionAt === null || gateStart === null ? null : Math.max(0, decisionAt - gateStart);
      var consentValue=gateStart === null ? 'na' : bucket(wait), deadline=null;
      try { if(config.consentDeadline)deadline=config.consentDeadline(slots.map(config.code)); } catch (_) {}
      if (wait !== null && typeof deadline === 'number' && Number.isFinite(deadline) && deadline > 0 && wait >= deadline) consentValue='timeout';
      first = {navigation:bucket(navigation()), consent:consentValue, committed:false};
    }
    setPage(service, {aq_bid_origin:null, aq_page_request:null, aq_first_request:first.navigation, aq_consent_wait:first.consent});
    return {entry:first, created:created};
  }
  function snapshot() {
    return Object.assign({},diagnostics,{strongIdentities:identityCount,weakHandles:weakCount,
      retainedAuctions:history.length,partialAuctions:history.filter(function(entry){return entry.active && entry.indexPartial;}).length,
      incompleteAuctions:history.filter(function(entry){return entry.active && entry.incomplete;}).length,
      taintedAuctions:history.filter(function(entry){return entry.active && entry.tainted;}).length});
  }
  // Counts/status only: no native IDs, responses, objects or evidence handles.
  try { win.__AD_BID_ORIGIN = {snapshot:snapshot}; } catch (_) {}
  return {
    enter:enter, consent:consent, auction:auction, before:before, snapshot:snapshot,
    commit:function(token){if(token)token.entry.committed=true;},
    rollback:function(service, token){
      if (token && token.created && first === token.entry && !first.committed) {
        first = null; setPage(service, {aq_bid_origin:null, aq_page_request:null, aq_first_request:null, aq_consent_wait:null});
      }
    }
  };
}
