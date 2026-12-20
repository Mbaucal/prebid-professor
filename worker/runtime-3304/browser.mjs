// Emitted in the inherited wrapper scope. All identifiers here are compiler
// owned. Unit names and selectors always come from the validated site input.
export function displayLifecycle({refresh, configured}) {
  return String.raw`
var adWatch = (function() {
  var records = new Map(), bySlot = new WeakMap(), seen = new Set();
  var blocked = new Set(), renew = new Set(), observer = null;
  var timer = null, since = null, queued = false, started = false, legacyReady = false;
  var scans = 0, renewals = 0, removals = 0, failures = 0, lastScanAt = null;
  var gateForget = null;
  // Undefined means GPT has never accepted a request for this ID in this document.
  var renewCounts = Object.create(null), renewalsCapped = 0;

  function live(slot) {
    var r = bySlot.get(slot);
    return !!r && !r.capped && !r.retiring && !blocked.has(r.id) && !renew.has(r.id) &&
      window.adSlots[r.id] === slot && document.getElementById(r.id) === r.el &&
      r.el.isConnected !== false && r.el.matches(AD_CONTAINER_SELECTOR);
  }

  function stopObserving(r) {
    if (r.io) r.io.disconnect();
    if (r.resize) r.resize.disconnect();
    r.io = r.resize = null;
  }

  function release(r, present) {
    var id = r.id;
    r.retiring = true;
    stopObserving(r);
    var st = _slotState[id];
    if (st) {
      clearTimeout(st.dwellTimer);
      clearTimeout(st.refreshGuardTimer);
    }
    ${refresh ? `_refreshQueue = _refreshQueue.filter(function(item) { return item.slot !== r.slot; });
    if (!_refreshQueue.length) { clearTimeout(_batchTimer); _batchTimer = null; }` : ''}
    if (window.__ADS_GATE_IO) window.__ADS_GATE_IO.unobserve(r.el);
    var done = false;
    try { done = googletag.destroySlots([r.slot]) === true; } catch (_) {}
    if (!done) {
      failures++;
      if (++r.retries <= 2) schedule();
      return;
    }
    if (gateForget) gateForget(id);
    delete _slotState[id];
    delete _refreshCounts[id];
    delete _lastRefreshAt[id];
    delete _adLastRefreshSentAt[id];
    delete _adRefreshPending[id];
    delete _slotMeta[id];
    delete AD_CONDITIONAL_DECISIONS[id];
    if (window.__ADS_DWELL_VERIFIED) delete window.__ADS_DWELL_VERIFIED[id];
    bySlot.delete(r.slot);
    records.delete(id);
    if (window.adSlots[id] === r.slot) delete window.adSlots[id];
    if (!present) removals++;
  }

  // Read the DOM in the GPT command, never before the library arrives.
  function collect() {
    queued = false;
    var nodes = new Map();
    blocked.clear();
    Array.prototype.forEach.call(document.querySelectorAll(AD_CONTAINER_SELECTOR), function(el) {
      var id = el.id || el.getAttribute('data-slot') || el.getAttribute('data-ad') || el.getAttribute('data-gpt');
      if (!id || !findExplicitUnit(id)) return;
      var other = document.getElementById(id);
      if (nodes.has(id) || (other && other !== el)) blocked.add(id);
      nodes.set(id, el);
    });
    records.forEach(function(r, id) {
      if (!blocked.has(id) && (r.retiring || nodes.get(id) !== r.el || renew.has(id))) {
        release(r, nodes.has(id));
      }
    });
    renew.clear();
    var result = [];
    nodes.forEach(function(el, id) {
      if (!blocked.has(id) && !records.has(id)) result.push(el);
    });
    return result;
  }

  function track(slot, el, id) {
    var replacement = seen.has(id);
    if (replacement) renewals++;
    seen.add(id);
    // Decide once for the new instance. The last admitted instance can still refresh.
    var capped = replacement && MAX_RENEWALS_PER_SLOT >= 0 &&
      renewCounts[id] !== undefined && renewCounts[id] >= MAX_RENEWALS_PER_SLOT;
    if (capped) renewalsCapped++;
    var cfg = getUnitConfigById(id);
    var atf = String(cfg.type || 'BTF').toUpperCase() === 'ATF';
    var rule = ${configured ? 'adLazyRule(id)' : 'null'};
    var legacy = !replacement && !rule && !atf;
    var threshold = replacement ? 0.5 : legacy ? Math.max(0.01,(LAZY_DISPLAY_IN_VIEW_PCT || 50)/100) : 0;
    var r = {slot:slot, id:id, el:el, renewed:replacement, legacy:legacy, capped:capped, counted:false,
      margin:!replacement && rule && rule.enabled ? rule.renderMarginPx : 0,
      lazy:replacement || legacy || !!(rule && rule.enabled), threshold:threshold,
      intersecting:false, retries:0, retiring:false, io:null, resize:null};
    records.set(id,r);
    bySlot.set(slot,r);
    if (!capped && window.__ADS_GATE_IO) window.__ADS_GATE_IO.observe(el);
  }

  // An observer entry can predate a scroll or consent decision. Check the
  // actual visible area again at dispatch, but only for a new replacement.
  function halfVisible(el) {
    var box = el.getBoundingClientRect();
    if (!(box.width > 0 && box.height > 0)) return false;
    var width = Math.max(0, Math.min(window.innerWidth,box.right) - Math.max(0,box.left));
    var height = Math.max(0, Math.min(window.innerHeight,box.bottom) - Math.max(0,box.top));
    var style = window.getComputedStyle(el);
    return style.visibility !== 'hidden' && style.visibility !== 'collapse' && style.display !== 'none' &&
      width * height >= box.width * box.height / 2;
  }

  function eligible(r) {
    if (!live(r.slot) || !slotHasCurrentViewportSizes(r.id)) return false;
    if (_adLastRefreshSentAt[r.id] != null) return true;
    return started && pageActive() && (!r.legacy || legacyReady) &&
      (!r.lazy || r.intersecting) && (!r.renewed || halfVisible(r.el));
  }

  function start(r, list) {
    if (!started || !live(r.slot) || _adLastRefreshSentAt[r.id] != null || (r.legacy && !legacyReady)) return;
    if (r.lazy && !r.io) {
      if (typeof IntersectionObserver === 'function') {
        r.io = new IntersectionObserver(function(entries) {
          if (!r.io || !entries.length) return;
          var e = entries[entries.length-1];
          r.intersecting = e.isIntersecting && e.intersectionRatio >= r.threshold;
          if (r.intersecting) start(r);
        }, {rootMargin:r.margin+'px', threshold:[r.threshold]});
        r.io.observe(r.el);
        if (typeof ResizeObserver === 'function') {
          r.resize = new ResizeObserver(function() { if (r.io && live(r.slot)) start(r); });
          r.resize.observe(r.el);
        }
        return;
      }
      r.intersecting = !r.threshold || getSlotViewPct(r.id) >= r.threshold * 100;
    }
    if (!eligible(r) || (!list && !_adReady.snapshot().consent.ready)) return;
    if (list) list.push(r.slot);
    else _adReady.dispatch(googletag.pubads(), [r.slot]);
  }

  function resume() {
    var list = [];
    if (!started || !_adReady.snapshot().consent.ready) return;
    records.forEach(function(r) { start(r, list); });
    if (list.length) _adReady.dispatch(googletag.pubads(),list);
  }

  function schedule() {
    if (queued) return;
    var t = Date.now();
    if (since === null) since = t;
    clearTimeout(timer);
    timer = setTimeout(function() {
      since = timer = null;
      scans++;
      lastScanAt = Date.now();
      queued = true;
      defineAllSlots();
    },Math.max(0, Math.min(500, since + 2000 - t)));
  }

  function relevant(node) {
    return node.nodeType === 1 && (node.matches(AD_CONTAINER_SELECTOR) || node.querySelector(AD_CONTAINER_SELECTOR));
  }
  function changed(m) {
    if (m.type === 'attributes') {
      var el = m.target, id = el.id;
      if (m.attributeName === 'class' && el.matches(AD_CONTAINER_SELECTOR) &&
          records.has(id) && records.get(id).el === el) return false;
      return records.has(id) || el.matches(AD_CONTAINER_SELECTOR);
    }
    return Array.prototype.some.call(m.addedNodes,relevant) || Array.prototype.some.call(m.removedNodes,relevant);
  }

  function install() {
    if (typeof MutationObserver === 'function') {
      observer = new MutationObserver(function(changes) {
        if (changes.some(changed)) schedule();
      });
      observer.observe(document.documentElement, {childList:true, subtree:true,
        attributeFilter:['id','class','data-slot','data-ad','data-gpt']});
    }
    window.addEventListener('resize', resume);
    window.addEventListener('orientationchange', resume);
    window.addEventListener('focus', resume);
    document.addEventListener('visibilitychange', resume);
    if (typeof IntersectionObserver !== 'function') window.addEventListener('scroll',resume,{passive:true});
  }

  window.__ADS_SCAN = function(options) {
    var ids = options && options.renew;
    (Array.isArray(ids) ? ids : [ids]).forEach(function(id) {
      if (typeof id === 'string' && records.has(id)) renew.add(id);
    });
    schedule();
  };
  window.__ADS_SCAN.snapshot = function() {
    return {watching:!!observer, scans:scans, renewals:renewals, removals:removals,
      lastScanAt:lastScanAt, tracked:Array.from(records.keys()), duplicates:Array.from(blocked),
      destroyFailures:failures, renewalsCapped:renewalsCapped,
      renewCounts:Object.assign(Object.create(null), renewCounts)};
  };
  return {install:install,collect:collect,track:track,live:live,resume:resume,
    gate:function(fn) { gateForget=fn; },
    alive:function(slot) { var r=bySlot.get(slot); return !!r && eligible(r); },
    renewed:function(slot) { var r=bySlot.get(slot); return !!r && r.renewed; },
    sent:function(slot) {
      var r = bySlot.get(slot);
      if (!r || r.counted) return;
      r.counted = true;
      if (renewCounts[r.id] === undefined) renewCounts[r.id] = 0;
      else if (r.renewed) renewCounts[r.id]++;
      stopObserving(r);
    },
    begin:function() {
      started = true;
      resume();
      setTimeout(function() { legacyReady = true; resume(); }, 1000);
    }
  };
})();
`;
}
