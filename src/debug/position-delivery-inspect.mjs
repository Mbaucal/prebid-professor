/** A bounded snapshot of one position. Never requests ads, mutates bids or reads identity APIs. */
export function inspectPositionDelivery(options) {
  'use strict';
  options = options || {};
  function own(object, name) {
    try {
      var d = object && Object.getOwnPropertyDescriptor(object, name);
      return d && Object.prototype.hasOwnProperty.call(d, 'value') ? d.value : undefined;
    } catch (_) {
      return undefined;
    }
  }
  function method(object, name) {
    for (var i = 0; object && i < 5; i++) {
      var value = own(object, name);
      if (typeof value === 'function') return value;
      try {
        if (Object.getOwnPropertyDescriptor(object, name)) return null;
        object = Object.getPrototypeOf(object);
      } catch (_) {
        return null;
      }
    }
    return null;
  }
  function invoke(object, name, args) {
    try {
      var fn = method(object, name);
      return fn ? fn.apply(object, args || []) : undefined;
    } catch (_) {
      return undefined;
    }
  }
  function text(value, max) {
    return typeof value === 'string' && value.length <= max && !/[\u0000-\u001f\u007f]/.test(value) ? value : null;
  }
  function id(value) {
    return text(value, 160);
  }
  function bidder(value) {
    return typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(value) ? value : null;
  }
  function number(value) {
    return typeof value === 'number' && isFinite(value) ? value : null;
  }
  function bool(value) {
    return typeof value === 'boolean' ? value : null;
  }
  function length(value) {
    var n = number(own(value, 'length'));
    return n !== null && n >= 0 && n <= 4294967295 && Math.floor(n) === n ? n : 0;
  }
  function array(value, limit, tail) {
    if (!Array.isArray(value)) return [];
    var n = length(value), out = [], start = tail ? Math.max(0, n - limit) : 0, end = tail ? n : Math.min(n, limit);
    for (var i = start, steps = 0; i < end && steps < limit; i++, steps++) out.push(own(value, String(i)));
    return out;
  }
  function contains(value, selected) {
    return array(value, 100, false).some(function(item) {
      return item === selected;
    });
  }
  function at(object, path) {
    for (var i = 0; i < path.length; i++) {
      object = own(object, path[i]);
      if (object == null) return undefined;
    }
    return object;
  }
  function path(value) {
    value = text(value, 1024);
    if (!value) return null;
    value = value.split(/[?#]/)[0];
    return value.replace(/^((?:[a-z][a-z0-9+.-]*:)?\/\/)[^\/]*@/i, '$1');
  }
  function presence(value) {
    return value === undefined || value === null ? 'absent' : 'present';
  }
  function nodeCount(value) {
    var nodes = own(value, 'nodes');
    return Array.isArray(nodes) ? Math.min(number(own(nodes, 'length')) || 0, 100) : null;
  }
  function chain(object) {
    var paths = [ [ 'schain', 'config' ], [ 'schain' ], [ 'ortb2', 'source', 'ext', 'schain' ], [ 'ortb2', 'source', 'schain' ], [ 'source', 'ext', 'schain' ], [ 'source', 'schain' ] ];
    for (var i = 0; i < paths.length; i++) {
      var found = at(object, paths[i]);
      if (found && typeof found === 'object') return found;
    }
    return undefined;
  }
  var root = own(options, 'root');
  if (!root) {
    try {
      root = window;
    } catch (_) {
      root = {};
    }
  }
  var selected = id(own(options, 'adUnit')), rawBidder = own(options, 'bidder'), chosen = bidder(rawBidder);
  var report = {
    schemaVersion: 1,
    kind: 'position-delivery',
    status: 'snapshot',
    scope: {
      adUnit: selected,
      bidder: chosen
    },
    frame: 'unknown',
    generatedAt: number(own(options, 'now')),
    readiness: { ready: null, phase: 'unknown', epoch: null, events: [] },
    cache: { selection: null, scope: 'position-advisory-without-bidder-or-auction-identity' },
    limits: {
      events: 600,
      requests: 100,
      bids: 60,
      rules: 100,
      slots: 100,
      gamEvents: 100
    },
    truncated: {
      events: 0,
      requests: 0,
      bids: 0,
      rules: 0,
      slots: 0,
      gamEvents: 0
    },
    availability: {
      prebid: 'unavailable',
      gpt: 'unavailable',
      rules: 'unavailable',
      accounts: 'unavailable',
      context: 'unavailable',
      readiness: 'unavailable',
      cache: 'unavailable',
      history: 'unavailable',
      capture: 'unavailable'
    },
    auction: {
      id: null,
      status: 'unknown',
      source: null,
      ageMs: null,
      completed: null
    },
    rules: {
      events: [],
      accounts: []
    },
    bids: {
      requests: [],
      responses: [],
      timeouts: [],
      rejections: [],
      noBids: [],
      unmatched: 0
    },
    signals: {
      schain: {
        configuration: 'unknown',
        prebid: 'unknown',
        http: 'unknown',
        ssp: 'unknown'
      },
      gpid: {
        configuration: 'unknown',
        prebid: 'unknown',
        http: 'unknown',
        ssp: 'unknown'
      },
      pps: {
        configuration: 'unknown',
        prebid: 'unknown',
        http: 'unknown',
        ssp: 'unknown'
      }
    },
    gam: {
      slots: [],
      events: [],
      latest: {
        request: null,
        response: null,
        render: null,
        viewable: null
      },
      correlation: {
        status: 'unknown',
        reason: 'GPT does not expose the winning Prebid auction identity.'
      },
      outcome: 'unknown',
      noFillReason: 'unknown'
    },
    findings: [],
    limitations: [ 'This snapshot uses retained local evidence. Missing history is unknown, never proof that an event did not happen.', 'The latest selected Prebid request is not necessarily the auction behind the current rendered ad. Cached bids keep their original auction identities.', 'Configuration, Prebid inputs, a captured HTTP call and SSP acceptance are separate evidence stages. SSP receipt and acceptance remain unknown.', 'Targeting, a high bid or a nonempty render cannot establish the winning bidder, revenue, or the reason GAM returned an empty result.', 'No user IDs, consent strings, personal data, creative markup or full request payloads are included.' ]
  };
  if (!selected) {
    report.status = 'select-position';
    report.findings.push({
      code: 'select-position',
      message: 'Select one ad position before running this report.'
    });
    return report;
  }
  if (rawBidder !== undefined && rawBidder !== null && rawBidder !== '' && !chosen) {
    report.status = 'invalid-bidder';
    report.findings.push({
      code: 'invalid-bidder',
      message: 'Choose a valid exact bidder code before running this report.'
    });
    return report;
  }
  var top;
  try {
    top = root.top;
    report.frame = top === root ? 'top' : 'iframe';
  } catch (_) {
    report.frame = 'unknown';
  }
  if (report.frame !== 'top') {
    report.status = 'wrong-console-context';
    report.findings.push({
      code: 'top-frame-required',
      message: 'Choose the top page in the Console context menu and rerun. No position was inspected.'
    });
    return report;
  }
  if (report.generatedAt === null) {
    try {
      report.generatedAt = Date.now();
    } catch (_) {}
  }
  function helper(name, key) {
    var object = own(root, name), value = invoke(object, 'snapshot');
    if (value && typeof value === 'object') {
      report.availability[key] = 'available';
      return value;
    }
    return undefined;
  }
  var pb = own(root, 'pbjs'), history = invoke(pb, 'getEvents'), rawLength = Array.isArray(history) ? length(history) : 0, events = array(history, report.limits.events, true);
  if (pb && typeof pb === 'object') report.availability.prebid = 'loaded-history-unavailable';
  if (Array.isArray(history)) {
    report.availability.prebid = 'available';
    report.truncated.events = Math.max(0, rawLength - events.length);
  }
  var requests = [], requestKeys = Object.create(null), eventRows = [], candidateMap = Object.create(null), unknownCandidate = null;
  function candidate(auction, index, started, source) {
    if (!auction) {
      if (!unknownCandidate || unknownCandidate.index < index) unknownCandidate = {
        id: null,
        index,
        at: started,
        source
      };
      return;
    }
    var previous = candidateMap[auction];
    if (!previous || index < previous.index) candidateMap[auction] = {
      id: auction,
      index,
      at: started,
      source
    }; else if (previous.at === null && started !== null) previous.at = started;
  }
  events.forEach(function(event, index) {
    var type = own(event, 'eventType'), args = own(event, 'args');
    if (type === 'bidRequested') {
      var parentBidder = bidder(own(args, 'bidderCode') || own(args, 'bidder')), parentAuction = id(own(args, 'auctionId'));
      array(own(args, 'bids'), 100, false).forEach(function(bid) {
        if (own(bid, 'adUnitCode') !== selected) return;
        var code = bidder(own(bid, 'bidder')) || parentBidder;
        var nativeAuction = id(own(bid, 'auctionId')), auction = parentAuction || nativeAuction;
        if (parentAuction && nativeAuction && parentAuction !== nativeAuction) auction = null;
        candidate(auction, index, number(own(args, 'auctionStart')), 'prebid-history');
        var bidId = id(own(bid, 'bidId') || own(bid, 'requestId')), key = JSON.stringify([ auction, code, bidId ]);
        if (requestKeys[key]) return;
        requestKeys[key] = true;
        requests.push({
          auctionId: auction,
          bidder: code,
          bidId,
          index,
          at: number(own(args, 'auctionStart')),
          bid,
          request: args
        });
      });
    } else if ([ 'bidResponse', 'bidRejected', 'bidTimeout', 'noBid', 'auctionEnd', 'auctionInit' ].indexOf(type) >= 0) eventRows.push({
      type,
      args,
      index
    });
  });
  report.truncated.requests = Math.max(0, requests.length - report.limits.requests);
  requests = requests.slice(-report.limits.requests);
  eventRows.forEach(function(event) {
    if (event.type !== 'auctionInit' && event.type !== 'auctionEnd') return;
    var auction = id(own(event.args, 'auctionId')), selectedScope = contains(own(event.args, 'adUnitCodes'), selected) || array(own(event.args, 'adUnits'), 100, false).some(function(unit) {
      return own(unit, 'code') === selected;
    });
    if (auction && (selectedScope || candidateMap[auction])) candidate(auction, event.index, number(own(event.args, 'auctionStart') || own(event.args, 'timestamp')), 'native-' + event.type);
  });
  var candidates = Object.keys(candidateMap).map(function(key) {
    return candidateMap[key];
  });
  if (unknownCandidate) candidates.push(unknownCandidate);
  candidates.sort(function(a, b) {
    return a.index - b.index;
  });
  var last = candidates.length ? candidates[candidates.length - 1] : null;
  if (last && last.id) {
    report.auction = {
      id: last.id,
      status: 'observed',
      source: last.source,
      ageMs: last.at !== null && report.generatedAt !== null && report.generatedAt >= last.at ? report.generatedAt - last.at : null,
      completed: null
    };
  }
  var current = requests.filter(function(row) {
    return report.auction.id !== null && row.auctionId === report.auction.id && (!chosen || row.bidder === chosen);
  });
  report.bids.requests = current.slice(-report.limits.bids).map(function(row) {
    return {
      auctionId: row.auctionId,
      bidder: row.bidder,
      bidId: row.bidId
    };
  });
  report.truncated.bids = Math.max(0, current.length - report.limits.bids);
  function correlate(value) {
    if (own(value, 'adUnitCode') !== selected) return null;
    var key = id(own(value, 'requestId') || own(value, 'bidId')), auction = id(own(value, 'auctionId')), adapter = bidder(own(value, 'adapterCode')), code = adapter || bidder(own(value, 'bidderCode') || own(value, 'bidder'));
    if (!key || !code) return null;
    var found = requests.filter(function(row) {
      return row.bidId === key && row.bidder === code && (!auction || auction === row.auctionId);
    });
    return found.length === 1 && found[0].auctionId ? found[0] : null;
  }
  eventRows.forEach(function(event) {
    if (event.type === 'auctionEnd') {
      if (own(event.args, 'auctionId') === report.auction.id && report.auction.id) report.auction.completed = true;
      return;
    }
    var values = event.type === 'bidTimeout' ? array(event.args, 100, false) : [ event.args ];
    values.forEach(function(value) {
      if (own(value, 'adUnitCode') !== selected) return;
      var nativeBidder = bidder(own(value, 'adapterCode') || own(value, 'bidderCode') || own(value, 'bidder'));
      if (chosen && nativeBidder && nativeBidder !== chosen) return;
      var linked = correlate(value);
      if (!linked) {
        report.bids.unmatched++;
        return;
      }
      if (linked.auctionId !== report.auction.id || chosen && linked.bidder !== chosen) return;
      var row = {
        auctionId: linked.auctionId,
        bidder: linked.bidder,
        bidId: linked.bidId,
        evidence: 'native-' + event.type
      };
      if (event.type === 'bidResponse') {
        row.cpm = number(own(value, 'cpm'));
        var currency = own(value, 'currency');
        row.currency = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency) ? currency : null;
        report.bids.responses.push(row);
      } else if (event.type === 'bidRejected') {
        row.reason = own(value, 'rejectionReason') === 'Bid does not meet price floor' ? 'floor-not-met' : 'native-rejection';
        report.bids.rejections.push(row);
      } else if (event.type === 'bidTimeout') report.bids.timeouts.push(row); else if (event.type === 'noBid') report.bids.noBids.push(row);
    });
  });
  [ 'responses', 'timeouts', 'rejections', 'noBids' ].forEach(function(key) {
    if (report.bids[key].length > report.limits.bids) {
      report.truncated.bids += report.bids[key].length - report.limits.bids;
      report.bids[key] = report.bids[key].slice(-report.limits.bids);
    }
  });
  var rules = helper('__AD_BIDDER_RULES', 'rules'), accounts = helper('__AD_BIDDER_ACCOUNTS', 'accounts'), context = helper('__AD_CONTEXT', 'context'), readiness = helper('__AD_READINESS', 'readiness'), cache = helper('__AD_BID_CACHE', 'cache');
  report.readiness = {
    ready: bool(at(readiness, [ 'consent', 'ready' ])),
    phase: 'unknown',
    epoch: number(at(readiness, [ 'consent', 'epoch' ])),
    events: []
  };
  var phases = [ 'cmp-missing', 'cmp-loading', 'scope-unknown', 'user-decision', 'decision-ready', 'cmp-error', 'prebid-config-error', 'prebid-unavailable', 'pre-auction', 'auction-start', 'auction-complete', 'auction-deadline', 'pre-auction-deadline', 'consent-changed', 'prebid-error', 'auction-id-unavailable' ];
  var consentPhase = at(readiness, [ 'consent', 'phase' ]);
  if (phases.indexOf(consentPhase) >= 0) report.readiness.phase = consentPhase;
  array(own(readiness, 'events'), 100, true).forEach(function(row) {
    if (!contains(own(row, 'codes'), selected) || phases.indexOf(own(row, 'phase')) < 0) return;
    var auction = id(own(row, 'auctionId'));
    report.readiness.events.push({
      phase: own(row, 'phase'),
      at: number(own(row, 'at')),
      auctionId: auction,
      completed: bool(own(row, 'completed')),
      correlation: auction && auction === report.auction.id ? 'selected-auction' : 'uncorrelated'
    });
  });
  report.readiness.events = report.readiness.events.slice(-30);
  var lastSelection = own(cache, 'lastSelection');
  report.cache = {
    selection: null,
    scope: 'position-advisory-without-bidder-or-auction-identity'
  };
  if (own(lastSelection, 'code') === selected && [ 'cached', 'fresh', 'none' ].indexOf(own(lastSelection, 'winner')) >= 0) report.cache.selection = {
    winner: own(lastSelection, 'winner'),
    at: number(own(lastSelection, 'at')),
    winnerAgeMs: number(own(lastSelection, 'winnerAgeMs')),
    cachedBids: number(own(lastSelection, 'cachedBids'))
  };
  var allowedReasons = [ 'disabled', 'no-rule', 'allowed', 'layout-unknown', 'layout-excluded', 'country-unknown-allowed', 'country-unknown-skipped', 'country-excluded' ];
  array(own(rules, 'events'), 100, true).forEach(function(row) {
    if (own(row, 'code') !== selected || chosen && own(row, 'bidder') !== chosen) return;
    var auction = id(own(row, 'auctionId'));
    report.rules.events.push({
      auctionId: auction,
      bidder: bidder(own(row, 'bidder')),
      allowed: bool(own(row, 'allowed')),
      reason: allowedReasons.indexOf(own(row, 'reason')) >= 0 ? own(row, 'reason') : 'unknown',
      ruleId: id(own(row, 'ruleId')),
      correlation: auction && auction === report.auction.id ? 'selected-auction' : 'uncorrelated'
    });
  });
  var accountRows = array(own(accounts, 'accounts'), 80, false).filter(function(row) {
    return chosen ? own(row, 'bidder') === chosen : current.some(function(request) {
      return request.bidder === own(row, 'bidder');
    });
  });
  accountRows.forEach(function(row) {
    var mode = own(row, 'mode'), status = own(row, 'status');
    report.rules.accounts.push({
      bidder: bidder(own(row, 'bidder')),
      baseAdapter: bidder(own(row, 'baseAdapter')),
      mode: [ 'inherit', 'custom', 'none' ].indexOf(mode) >= 0 ? mode : 'unknown',
      status: [ 'configured', 'blocked', 'pending', 'registered' ].indexOf(status) >= 0 ? status : 'unknown',
      scope: 'current-account-configuration'
    });
  });
  var configuredChains = accountRows.map(function(row) {
    return own(row, 'mode') === 'none' ? 'absent' : presence(own(row, 'schain'));
  });
  function combine(values) {
    if (!values.length) return 'unknown';
    return values.every(function(value) {
      return value === values[0];
    }) ? values[0] : 'mixed';
  }
  report.signals.schain.configuration = combine(configuredChains);
  var placement = invoke(own(root, '__AD_PLACEMENT'), 'snapshot'), position = array(own(placement, 'positions'), 100, false).filter(function(row) {
    return own(row, 'code') === selected;
  });
  if (position.length === 1) {
    report.signals.gpid.configuration = presence(own(position[0], 'gpid'));
    report.signals.gpid.configurationScope = 'last-owned-decoration-without-auction-identity';
  }
  if (context) {
    var outputs = array(own(context, 'outputs'), 80, false).filter(function(row) {
      return chosen ? own(row, 'destination') === chosen : current.some(function(request) {
        return request.bidder === own(row, 'destination');
      });
    });
    report.signals.pps.configuration = outputs.length ? 'present' : own(context, 'enabled') === false ? 'absent' : 'unknown';
    report.signals.pps.configurationScope = 'current-route-configuration';
  }
  report.signals.schain.prebid = combine(current.map(function(row) {
    return presence(chain(row.bid) || chain(row.request));
  }));
  report.signals.gpid.prebid = combine(current.map(function(row) {
    return presence(at(row.bid, [ 'ortb2Imp', 'ext', 'gpid' ]));
  }));
  report.signals.pps.prebid = combine(current.map(function(row) {
    var data = at(row.bid, [ 'ortb2', 'site', 'content', 'data' ]) || at(row.request, [ 'ortb2', 'site', 'content', 'data' ]);
    return Array.isArray(data) && length(data) > 0 ? 'present' : 'absent';
  }));
  var captured = invoke(own(root, '__AD_REQUEST_DEBUG'), 'snapshot');
  var capturedRequest = own(captured, 'request');
  if (own(captured, 'status') === 'matched' && own(captured, 'evidence') === 'captured-http-call' && own(capturedRequest, 'adUnitCode') === selected && own(capturedRequest, 'auctionId') === report.auction.id) {
    var matched = current.filter(function(row) {
      return row.bidId === own(capturedRequest, 'bidId') && row.bidder === own(capturedRequest, 'bidder');
    });
    if (matched.length === 1) {
      report.signals.schain.http = presence(own(capturedRequest, 'schain'));
      report.signals.gpid.http = presence(at(capturedRequest, [ 'impression', 'gpid' ]));
      report.http = {
        evidence: 'captured-page-http-call',
        bidder: matched[0].bidder,
        auctionId: matched[0].auctionId,
        bidId: matched[0].bidId,
        endpoint: path(own(capturedRequest, 'endpoint'))
      };
    }
  }
  var gt = own(root, 'googletag'), service, slots = [];
  if (own(gt, 'apiReady') === true || own(gt, 'pubadsReady') === true) {
    service = invoke(gt, 'pubads');
    var found = invoke(service, 'getSlots');
    if (Array.isArray(found)) {
      report.availability.gpt = 'available';
      report.truncated.slots = Math.max(0, length(found) - report.limits.slots);
      slots = array(found, report.limits.slots, false).filter(function(slot) {
        return invoke(slot, 'getSlotElementId') === selected;
      });
    }
  }
  slots.forEach(function(slot) {
    var response = invoke(slot, 'getResponseInformation'), row = {
      elementId: selected,
      adUnitPath: path(invoke(slot, 'getAdUnitPath')),
      response: null
    };
    if (response && typeof response === 'object') {
      row.response = {
        isBackfill: bool(own(response, 'isBackfill')),
        advertiserId: number(own(response, 'advertiserId')),
        campaignId: number(own(response, 'campaignId')),
        lineItemId: number(own(response, 'lineItemId')),
        creativeId: number(own(response, 'creativeId')),
        sourceAgnosticLineItemId: number(own(response, 'sourceAgnosticLineItemId')),
        sourceAgnosticCreativeId: number(own(response, 'sourceAgnosticCreativeId'))
      };
    }
    report.gam.slots.push(row);
  });
  function gamEvent(row, source) {
    var type = own(row, 'type'), data = own(row, 'data') || row, slotId = own(data, 'slotId') || own(data, 'elementId');
    if (slotId !== selected) return;
    var allowed = [ 'gpt:slotRequested', 'gpt:slotResponseReceived', 'gpt:slotRenderEnded', 'gpt:impressionViewable', 'slotRequested', 'slotResponseReceived', 'slotRenderEnded', 'impressionViewable' ];
    if (allowed.indexOf(type) < 0) return;
    var normalized = type.replace(/^gpt:/, ''), value = {
      type: normalized,
      at: number(own(row, 'ts') || own(row, 'at')),
      source,
      cycle: number(own(row, 'cycle')),
      correlation: source === 'explicit-passive-capture' ? id(own(row, 'correlation')) : 'historical-position-only',
      isEmpty: bool(own(data, 'isEmpty')),
      isBackfill: bool(own(data, 'isBackfill')),
      lineItemId: number(own(data, 'lineItemId')),
      creativeId: number(own(data, 'creativeId')),
      advertiserId: number(own(data, 'advertiserId'))
    };
    report.gam.events.push(value);
    var key = {
      slotRequested: 'request',
      slotResponseReceived: 'response',
      slotRenderEnded: 'render',
      impressionViewable: 'viewable'
    }[normalized];
    var previous = report.gam.latest[key];
    if (!previous || value.at !== null && (previous.at === null || value.at >= previous.at)) report.gam.latest[key] = value;
  }
  var debug = own(root, 'adopsDebug'), state = invoke(debug, 'state');
  if (state) {
    report.availability.history = 'available';
    array(own(state, 'events'), 700, true).forEach(function(row) {
      gamEvent(row, 'existing-safe-event-history');
    });
  }
  function ownedCapture(value) {
    if (own(value, 'protocol') !== 'ad-position-capture-v1' || own(value, 'ownerTag') !== '3c79cd02b2454eefab96094d3f76f726') return false;
    return [ 'start', 'stop', 'snapshot', 'matchesSlot' ].every(function(name) {
      var d;
      try {
        d = Object.getOwnPropertyDescriptor(value, name);
      } catch (_) {
        return false;
      }
      return d && d.configurable === false && d.writable === false && typeof d.value === 'function';
    });
  }
  var capture = own(root, '__AD_POSITION_DEBUG');
  if (ownedCapture(capture)) {
    var snapshot = invoke(capture, 'snapshot'), scope = own(snapshot, 'scope');
    if (own(scope, 'adUnit') === selected && (!chosen || own(scope, 'bidder') === chosen)) {
      var currentSlot = invoke(capture, 'matchesSlot', slots.length === 1 ? [ slots[0] ] : []);
      if (currentSlot === true && slots.length === 1 && report.truncated.slots === 0) {
        report.availability.capture = 'available';
        array(own(snapshot, 'events'), 100, true).forEach(function(row) {
          gamEvent(row, 'explicit-passive-capture');
        });
        report.gam.captureStatus = id(own(snapshot, 'status'));
      } else report.findings.push({
        code: 'capture-slot-changed',
        message: 'The captured GPT slot no longer matches this position. Start a new observation for the current slot.'
      });
    }
  }
  if (report.gam.events.length > report.limits.gamEvents) {
    report.truncated.gamEvents = report.gam.events.length - report.limits.gamEvents;
    report.gam.events = report.gam.events.slice(-report.limits.gamEvents);
  }
  if (slots.length > 1) {
    report.findings.push({
      code: 'duplicate-gpt-position',
      message: 'More than one GPT slot uses this position ID; delivery identity is ambiguous.'
    });
    report.gam.correlation.reason = 'Duplicate GPT slot identities.';
  }
  var render = report.gam.latest.render;
  if (report.truncated.slots === 0 && slots.length === 1 && render && render.source === 'explicit-passive-capture' && render.cycle !== null && render.correlation === 'single-captured-request' && render.isEmpty !== null) report.gam.outcome = render.isEmpty ? 'empty' : 'rendered';
  if (report.bids.timeouts.length) report.findings.push({
    code: 'observed-bid-timeout',
    message: 'Native Prebid recorded a timeout for a linked request. This does not explain GAM fill.'
  });
  if (report.bids.rejections.some(function(row) {
    return row.reason === 'floor-not-met';
  })) report.findings.push({
    code: 'observed-floor-rejection',
    message: 'Native Prebid explicitly rejected a linked bid below its floor. GAM no-fill remains a separate outcome.'
  });
  if (report.rules.events.some(function(row) {
    return row.allowed === false && row.correlation === 'selected-auction';
  })) report.findings.push({
    code: 'observed-rule-skip',
    message: 'An eligibility rule skipped a bidder in the selected observed auction.'
  });
  if (report.availability.prebid === 'unavailable' && report.availability.gpt === 'unavailable') report.status = 'unavailable';
  if (cache) report.limitations.push('Cache diagnostics are current aggregate state; they cannot establish this request’s rejection reason or the rendered bid identity.');
  if (readiness) report.limitations.push('CMP and readiness helpers were available; no consent string or identity signal was read into this report.');
  return report;
}

/** Explicit bounded GPT-only observation; never calls display, refresh or bidding APIs. */ export function capturePositionDelivery(options) {
  'use strict';
  options = options || {};
  function own(object, name) {
    try {
      var d = object && Object.getOwnPropertyDescriptor(object, name);
      return d && Object.prototype.hasOwnProperty.call(d, 'value') ? d.value : undefined;
    } catch (_) {
      return undefined;
    }
  }
  function method(object, name) {
    for (var i = 0; object && i < 5; i++) {
      var fn = own(object, name);
      if (typeof fn === 'function') return fn;
      try {
        if (Object.getOwnPropertyDescriptor(object, name)) return null;
        object = Object.getPrototypeOf(object);
      } catch (_) {
        return null;
      }
    }
    return null;
  }
  function call(object, name, args) {
    try {
      var fn = method(object, name);
      return fn ? fn.apply(object, args || []) : undefined;
    } catch (_) {
      return undefined;
    }
  }
  function text(value) {
    return typeof value === 'string' && value.length <= 160 && !/[\u0000-\u001f\u007f]/.test(value) ? value : null;
  }
  function number(value) {
    return typeof value === 'number' && isFinite(value) ? value : null;
  }
  var root = own(options, 'root');
  if (!root) {
    try {
      root = window;
    } catch (_) {
      root = {};
    }
  }
  var selected = text(own(options, 'adUnit')), rawBidder = own(options, 'bidder'), chosen = typeof rawBidder === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(rawBidder) ? rawBidder : null, protocol = 'ad-position-capture-v1', limit = 100, seconds = 60;
  function refusal(status) {
    return {
      schemaVersion: 1,
      kind: 'position-delivery-observation',
      status,
      scope: {
        adUnit: selected,
        bidder: chosen
      },
      events: [],
      limits: {
        events: limit,
        seconds
      }
    };
  }
  if (!selected) return refusal('select-position');
  if (rawBidder !== undefined && rawBidder !== null && rawBidder !== '' && !(typeof rawBidder === 'string' && /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(rawBidder))) return refusal('invalid-bidder');
  try {
    if (root.top !== root) return refusal('wrong-console-context');
  } catch (_) {
    return refusal('wrong-console-context');
  }
  function ownedCapture(value) {
    if (own(value, 'protocol') !== protocol || own(value, 'ownerTag') !== '3c79cd02b2454eefab96094d3f76f726') return false;
    return [ 'start', 'stop', 'snapshot', 'matchesSlot' ].every(function(name) {
      var d;
      try {
        d = Object.getOwnPropertyDescriptor(value, name);
      } catch (_) {
        return false;
      }
      return d && d.configurable === false && d.writable === false && typeof d.value === 'function';
    });
  }
  var namespace;
  try {
    var owner = root;
    for (var depth = 0; owner && depth < 10; depth++) {
      var located = Object.getOwnPropertyDescriptor(owner, '__AD_POSITION_DEBUG');
      if (located) {
        if (owner !== root) return refusal('namespace-conflict');
        namespace = located;
        break;
      }
      owner = Object.getPrototypeOf(owner);
    }
  } catch (_) {
    return refusal('namespace-conflict');
  }
  var prior = own(root, '__AD_POSITION_DEBUG');
  if (namespace) {
    if (!ownedCapture(prior) || !namespace.configurable) return refusal('namespace-conflict');
    call(prior, 'stop');
  }
  var gt = own(root, 'googletag');
  if (own(gt, 'apiReady') !== true && own(gt, 'pubadsReady') !== true) return refusal('gpt-unavailable');
  var service = call(gt, 'pubads'), found = call(service, 'getSlots'), slots = [];
  if (Array.isArray(found)) {
    if ((number(own(found, 'length')) || 0) > 100) return refusal('slot-list-truncated');
    var length = Math.min(number(own(found, 'length')) || 0, 100);
    for (var i = 0; i < length; i++) {
      var candidate = own(found, String(i));
      if (call(candidate, 'getSlotElementId') === selected) slots.push(candidate);
    }
  }
  if (slots.length !== 1) return refusal(slots.length ? 'ambiguous-slot' : 'slot-unavailable');
  if (!method(service, 'addEventListener') || !method(service, 'removeEventListener')) return refusal('gpt-events-unavailable');
  var addListener = method(service, 'addEventListener'), removeListener = method(service, 'removeEventListener');
  var slot = slots[0], events = [], listeners = [], timer = null, status = 'idle', sequence = 0, pending = [], overlap = false, startedAt = null;
  function now() {
    try {
      return Date.now();
    } catch (_) {
      return null;
    }
  }
  function matchesSlot(candidate) {
    return candidate === slot;
  }
  function snapshot() {
    return {
      schemaVersion: 1,
      kind: 'position-delivery-observation',
      protocol,
      status,
      scope: {
        adUnit: selected,
        bidder: chosen
      },
      startedAt,
      limits: {
        events: limit,
        seconds
      },
      events: events.map(function(row) {
        return Object.assign({}, row);
      })
    };
  }
  function stop(reason) {
    if (status === 'observing') status = typeof reason === 'string' && [ 'limit', 'expired', 'slot-changed' ].indexOf(reason) >= 0 ? reason : 'stopped';
    for (var j = 0; j < listeners.length; j++) {
      try {
        removeListener.call(service, listeners[j].type, listeners[j].fn);
      } catch (_) {}
    }
    listeners = [];
    if (timer !== null) {
      call(root, 'clearTimeout', [ timer ]);
      timer = null;
    }
    return snapshot();
  }
  function receive(type, event) {
    if (status !== 'observing' || own(event, 'slot') !== slot) return;
    var current = call(service, 'getSlots'), same = false, duplicates = 0;
    if (Array.isArray(current)) {
      var count = number(own(current, 'length'));
      if (count === null || count < 0 || count > 100 || Math.floor(count) !== count) {
        stop('slot-changed');
        return;
      }
      for (var k = 0; k < count; k++) {
        var item = own(current, String(k));
        if (item === slot) same = true;
        if (call(item, 'getSlotElementId') === selected) duplicates++;
      }
    }
    if (!same || duplicates !== 1) {
      stop('slot-changed');
      return;
    }
    var cycle = null, correlation = 'unmatched-request';
    if (type === 'slotRequested') {
      sequence++;
      pending.push({
        id: sequence,
        response: false
      });
      if (pending.length > 1) overlap = true;
      cycle = sequence;
      correlation = 'captured-request';
    } else if (type === 'slotResponseReceived' && pending.length === 1 && !overlap) {
      pending[0].response = true;
      cycle = pending[0].id;
      correlation = 'single-captured-request';
    } else if (type === 'slotRenderEnded') {
      if (pending.length === 1 && !overlap && pending[0].response) {
        cycle = pending[0].id;
        correlation = 'single-captured-request';
      }
      if (pending.length) pending.shift();
    }
    if (overlap && type !== 'slotRequested') correlation = 'ambiguous-overlapping-requests';
    var row = {
      type,
      slotId: selected,
      at: now(),
      cycle,
      correlation,
      isEmpty: typeof own(event, 'isEmpty') === 'boolean' ? own(event, 'isEmpty') : null,
      isBackfill: typeof own(event, 'isBackfill') === 'boolean' ? own(event, 'isBackfill') : null,
      lineItemId: number(own(event, 'lineItemId')),
      creativeId: number(own(event, 'creativeId')),
      advertiserId: number(own(event, 'advertiserId'))
    };
    events.push(row);
    if (events.length >= limit) stop('limit');
  }
  function start() {
    if (own(root, '__AD_POSITION_DEBUG') !== api) {
      status = 'superseded';
      return snapshot();
    }
    var live = call(service, 'getSlots'), liveCount = number(own(live, 'length')), seen = false, duplicates = 0;
    if (Array.isArray(live) && liveCount !== null && liveCount >= 0 && liveCount <= 100 && Math.floor(liveCount) === liveCount) {
      for (var index = 0; index < liveCount; index++) {
        var item = own(live, String(index));
        if (item === slot) seen = true;
        if (call(item, 'getSlotElementId') === selected) duplicates++;
      }
    }
    if (!seen || duplicates !== 1) {
      stop('slot-changed');
      status = 'slot-changed';
      return snapshot();
    }
    if (status === 'observing') stop();
    events = [];
    pending = [];
    sequence = 0;
    overlap = false;
    status = 'observing';
    startedAt = now();
    try {
      [ 'slotRequested', 'slotResponseReceived', 'slotRenderEnded', 'impressionViewable' ].forEach(function(type) {
        var fn = function(event) {
          receive(type, event);
        };
        listeners.push({
          type,
          fn
        });
        addListener.call(service, type, fn);
      });
      var schedule = method(root, 'setTimeout');
      if (!schedule) {
        stop();
        status = 'timer-unavailable';
      } else timer = schedule.call(root, function() {
        stop('expired');
      }, seconds * 1e3);
    } catch (_) {
      stop();
      status = 'capture-unavailable';
    }
    return snapshot();
  }
  // This stable public tag prevents accidental namespace collisions; it is not authentication against malicious same-origin scripts.
    var api = Object.freeze({
    protocol,
    ownerTag: '3c79cd02b2454eefab96094d3f76f726',
    start,
    stop,
    snapshot,
    matchesSlot
  });
  try {
    var existing = Object.getOwnPropertyDescriptor(root, '__AD_POSITION_DEBUG');
    if (existing && !existing.configurable) return refusal('namespace-conflict');
    Object.defineProperty(root, '__AD_POSITION_DEBUG', {
      value: api,
      writable: false,
      configurable: true,
      enumerable: false
    });
  } catch (_) {
    return refusal('namespace-conflict');
  }
  return start();
}

function commandOptions(options) {
  return {
    adUnit: typeof options?.adUnit === 'string' ? options.adUnit : '',
    bidder: typeof options?.bidder === 'string' ? options.bidder : ''
  };
}

function literal(value) {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

export function positionDeliveryInspectCommand(options = {}) {
  return '(() => { const report=(' + inspectPositionDelivery.toString() + ')(' + literal(commandOptions(options)) + '); console.log("Position delivery report", report); return report; })();';
}

export function positionDeliveryCaptureCommand(options = {}) {
  return '(() => { const report=(' + capturePositionDelivery.toString() + ')(' + literal(commandOptions(options)) + '); console.log("Position delivery observation", report); return report; })();';
}
