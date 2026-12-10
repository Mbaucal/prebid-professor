/** Source-copied into the explicit runtime. No audience inference, timer or storage. */
export function createKeywordPrebidGate(win, settings, options) {
  var own = Object.prototype.hasOwnProperty, key = settings.key;
  var expected = settings.values.slice(), activeAutomatic = new WeakSet();
  var counts = {checks:0, bypasses:0, discarded:0, pausedRefreshes:0, blockedDispatches:0};
  var last = 'not-checked', mode = null, revision = 0, blocked = Object.freeze({blocked:true});
  function count(name) { counts[name] = Math.min(9007199254740991, counts[name] + 1); }
  function value(object, name) {
    var field = object && Object.getOwnPropertyDescriptor(object, name);
    if (field && !own.call(field, 'value')) throw Error('accessor');
    return field ? {present:true, value:field.value} : {present:false};
  }
  function read() {
    count('checks');
    try {
      var root = value(win, 'adsKeywords');
      if (!root.present || root.value == null) { last = 'missing-key'; return {valid:true, matched:false, values:[]}; }
      if (typeof root.value !== 'object' || Array.isArray(root.value)) throw Error('keywords');
      var field = value(root.value, key);
      if (!field.present) { last = 'missing-key'; return {valid:true, matched:false, values:[]}; }
      var raw = field.value, list = Array.isArray(raw) ? raw : [raw], values = [];
      if (!list.length || list.length > 32) throw Error('values');
      for (var i = 0; i < list.length; i++) {
        var item = Array.isArray(raw) ? value(raw, String(i)) : {present:true, value:raw};
        if (!item.present || typeof item.value !== 'string' || !item.value || item.value.length > 40 || /[\u0000-\u001f\u007f]/.test(item.value)) throw Error('value');
        if (values.indexOf(item.value) < 0) values.push(item.value);
      }
      var matched = values.some(function(item){ return expected.indexOf(item) >= 0; });
      last = matched ? 'matched' : 'not-matched';
      return {valid:true, matched:matched, values:values};
    } catch (_) {
      last = 'invalid-signal';
      // An unreadable supplied signal must not accidentally start commercial demand.
      return {valid:false, matched:true, values:[]};
    }
  }
  function current() {
    var result=read(), next=result.valid ? result.matched ? 'matched' : 'normal' : 'invalid';
    if(next!==mode){mode=next;revision=Math.min(9007199254740991,revision+1);}
    return result;
  }
  function matches() { return current().matched; }
  function pauseRefresh() { return settings.pauseRefresh !== false && matches(); }
  function cancel(slot) { try { if (options.cancelAutomatic) options.cancelAutomatic(slot); } catch (_) {} }
  function filterAutomatic(list) {
    var pause = pauseRefresh();
    return (list || []).filter(function(slot) {
      var automatic = false;
      try { automatic = !!options.automatic(slot); } catch (_) {}
      if (automatic && pause) { count('pausedRefreshes'); cancel(slot); return false; }
      if (automatic) activeAutomatic.add(slot);
      return true;
    });
  }
  function setCurrent(target, values) {
    if (!target || typeof target.clearTargeting !== 'function' || typeof target.setTargeting !== 'function') return false;
    if (values.length) target.setTargeting(key, values.slice()); else target.clearTargeting(key);
    if (typeof target.getTargeting === 'function') {
      var actual = target.getTargeting(key);
      if (!Array.isArray(actual) || actual.length !== values.length || actual.some(function(item,index){return item !== values[index];})) return false;
    }
    return true;
  }
  function clearBids(target) {
    if (!target || typeof target.getTargetingKeys !== 'function' || typeof target.clearTargeting !== 'function') return false;
    var keys = target.getTargetingKeys();
    if (!Array.isArray(keys)) return false;
    keys.forEach(function(name){if(typeof name === 'string' && name.indexOf('hb_') === 0)target.clearTargeting(name);});
    return !target.getTargetingKeys().some(function(name){return typeof name === 'string' && name.indexOf('hb_') === 0;});
  }
  function prepare(service, list, final) {
    var state = current(), ok = state.valid;
    try {
      if (state.matched && settings.pauseRefresh !== false && (list || []).some(function(slot){return activeAutomatic.has(slot);})) {
        count('pausedRefreshes'); ok = false;
      }
      if (ok) {
        if (state.matched && options.restrict) options.restrict();
        ok = setCurrent(service, state.values);
        (list || []).forEach(function(slot){if (!setCurrent(slot, state.values)) ok = false;});
        if (state.matched) {
          if (!clearBids(service)) ok = false;
          (list || []).forEach(function(slot){if(!clearBids(slot))ok=false;});
        }
        var latest = current();
        if (!latest.valid || latest.matched !== state.matched || JSON.stringify(latest.values) !== JSON.stringify(state.values)) ok = false;
      }
    } catch (_) { ok = false; }
    if (final || !ok) (list || []).forEach(function(slot){
      if(!ok && activeAutomatic.has(slot))cancel(slot);
      activeAutomatic.delete(slot);
    });
    if (!ok) { count('blockedDispatches'); last = 'dispatch-blocked'; }
    return ok;
  }
  return {
    blocked:blocked, matches:matches, pauseRefresh:pauseRefresh, filterAutomatic:filterAutomatic, prepare:prepare,
    revision:function(){current();return revision;},
    sent:function(list){(list||[]).forEach(function(slot){try{if(options.sent)options.sent(slot);}catch(_){}});},
    bypass:function(){count('bypasses');}, discard:function(){count('discarded');},
    snapshot:function(){
      var state = current();
      return {protocol:'ad-keyword-prebid-gate-1', runtimeVersion:'3.33.0', enabled:true, key:key,
        matched:state.matched, valid:state.valid, pauseRefresh:settings.pauseRefresh !== false,
        phase:last, counters:Object.assign({},counts)};
    }
  };
}
