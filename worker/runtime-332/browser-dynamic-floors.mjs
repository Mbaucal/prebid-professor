/** Opt-in, memory-only floor models. Native Prebid remains the floor authority. */
export function createDynamicFloorsController(win, options, readConsent) {
  var enabled = !!(options && options.enabled === true), stopped = false, configured = false;
  var pb = null, saved = null, expected = null, model = null, pending = null;
  var epoch = null, serial = 0, lastAttempt = null, phase = enabled ? 'waiting' : 'disabled';
  var events = [], guarded = [], own = Object.prototype.hasOwnProperty, deadlineMs = 1000, maxBytes = 131072;
  var allowedCodes = enabled && Array.isArray(options.allowedCodes) ? options.allowedCodes.slice() : [];
  var codeIdentities = Object.create(null), caseCollision = false;
  allowedCodes.forEach(function(code) {
    if (typeof code !== 'string') return;
    var key = code.toLowerCase();
    if (own.call(codeIdentities, key)) caseCollision = true;
    codeIdentities[key] = true;
  });
  var countries = 'AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW'.split(' ');
  function value(object, key) {
    try { var p = object && Object.getOwnPropertyDescriptor(object, key); return p && own.call(p, 'value') ? p.value : undefined; }
    catch (_) { return undefined; }
  }
  function object(item) {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    var prototype = Object.getPrototypeOf(item);
    return prototype === Object.prototype || prototype === null;
  }
  function exact(item, keys) {
    if (!object(item) || Object.getOwnPropertySymbols(item).length || Object.keys(item).length !== keys.length) return false;
    return keys.every(function(key) { return own.call(item, key) && value(item, key) !== undefined; });
  }
  function finite(number) { return typeof number === 'number' && isFinite(number); }
  function now() { try { return win.Date && typeof win.Date.now === 'function' ? win.Date.now() : Date.now(); } catch (_) { return Date.now(); } }
  function clock() { try { return win.performance && typeof win.performance.now === 'function' ? win.performance.now() : now(); } catch (_) { return now(); } }
  function note(reason, source, details) {
    var row = {reason: reason, source: source};
    if (details) Object.keys(details).forEach(function(key) { row[key] = details[key]; });
    events.push(row); if (events.length > 50) events.shift();
  }
  function consent() {
    try {
      var result = typeof readConsent === 'function' ? readConsent() : null;
      var current = value(result, 'epoch');
      return {ready: value(result, 'ready') === true && finite(current) && current >= 0, epoch: current};
    } catch (_) { return {ready: false, epoch: null}; }
  }
  function cancel(reason) {
    serial++;
    if (!pending) return;
    var request = pending; pending = null;
    try { win.clearTimeout(request.timer); } catch (_) {}
    try { request.controller.abort(); } catch (_) {}
    try { if (request.reader) Promise.resolve(request.reader.cancel()).catch(function() {}); } catch (_) {}
    if (reason) note(reason, 'manual');
  }
  function synchronize() {
    var current = consent();
    if (!current.ready || epoch !== current.epoch) {
      if (pending || model) cancel('consent-changed');
      model = null; epoch = current.ready ? current.epoch : null;
    }
    return current.ready;
  }
  function plainCopy(input) {
    var count = 0;
    function visit(item, depth) {
      if (++count > 2000 || depth > 12) throw Error('unsupported');
      if (item === null || typeof item === 'boolean' || typeof item === 'string' || finite(item)) return item;
      if (!object(item) && !Array.isArray(item)) throw Error('unsupported');
      if (Object.getOwnPropertySymbols(item).length) throw Error('unsupported');
      var array = Array.isArray(item), output = array ? [] : {};
      Object.getOwnPropertyNames(item).forEach(function(key) {
        if (array && key === 'length') return;
        var p = Object.getOwnPropertyDescriptor(item, key);
        if (!p.enumerable || !own.call(p, 'value') || key === '__proto__' || key === 'constructor' || key === 'prototype' || array && !/^(0|[1-9][0-9]*)$/.test(key)) throw Error('unsupported');
        output[key] = visit(p.value, depth + 1);
      });
      if (array && output.length !== item.length) throw Error('unsupported');
      return output;
    }
    return visit(input, 0);
  }
  function configKey(config) {
    return JSON.stringify(plainCopy(config));
  }
  function ownership() {
    if (!configured || !pb || typeof pb.getConfig !== 'function') return false;
    try { return configKey(pb.getConfig('floors')) === expected; } catch (_) { return false; }
  }
  function parseRules(data, allowed) {
    if (!data || !object(data.schema) || data.schema.delimiter !== '|' || !Array.isArray(data.schema.fields) || !object(data.values)) return null;
    var fields = data.schema.fields.slice(), keys = Object.keys(data.values), rules = [];
    if (!fields.length || fields.length > 7 || fields.some(function(field, i) { return allowed.indexOf(field) === -1 || fields.indexOf(field) !== i; }) || !keys.length || keys.length > 1000) return null;
    for (var i = 0; i < keys.length; i++) {
      var parts = keys[i].split('|'), floor = value(data.values, keys[i]);
      if (parts.length !== fields.length || !finite(floor) || floor < 0 || floor > 1000) return null;
      rules.push({parts: parts.map(function(part) { return part.toLowerCase(); }), floor: floor, rule: keys[i].toLowerCase()});
    }
    if (!rules.some(function(rule) { return rule.parts.every(function(part) { return part === '*'; }); })) return null;
    rules.sort(function(left, right) {
      var a = left.parts.filter(function(part) { return part === '*'; }).length;
      var b = right.parts.filter(function(part) { return part === '*'; }).length;
      if (a !== b) return a - b;
      for (var j = 0; j < fields.length; j++) {
        if (left.parts[j] === '*' && right.parts[j] !== '*') return 1;
        if (left.parts[j] !== '*' && right.parts[j] === '*') return -1;
      }
      return 0;
    });
    return {fields: fields, rules: rules};
  }
  function capture(floors) {
    if (!floors || floors.enabled !== true || !floors.data || floors.data.currency !== floors.currency || ['EUR', 'USD'].indexOf(floors.currency) === -1) return null;
    var rules = parseRules(floors.data, ['mediaType', 'size', 'deviceType', 'dayType', 'timeOfDay']);
    if (!rules) return null;
    var media = ['*'], sizes = ['*'];
    rules.rules.forEach(function(rule) {
      rules.fields.forEach(function(field, i) {
        if (field === 'mediaType' && media.indexOf(rule.parts[i]) === -1) media.push(rule.parts[i]);
        if (field === 'size' && sizes.indexOf(rule.parts[i]) === -1) sizes.push(rule.parts[i]);
      });
    });
    // Older manual rule maps may use arbitrary tokens. Keep their original
    // global native data when it cannot be safely collapsed within this cap.
    if (media.length * sizes.length > 4096) return null;
    return {currency: floors.currency, floorMin: finite(floors.floorMin) ? floors.floorMin : 0, rules: rules};
  }
  function configure(next, floors) {
    if (!enabled || stopped) return floors;
    if (configured) return undefined;
    // Native floor rules match ad-unit codes case-insensitively. Check the
    // complete compiled inventory, not only positions sharing one auction.
    if (caseCollision) {
      phase = 'unavailable'; note('case-colliding-ad-unit-codes', 'manual'); return floors;
    }
    var manual = capture(floors), foreign;
    if (!manual || !next || typeof next.version !== 'string' || !/^v?11\.(?:11|34)\.0$/.test(next.version) || typeof next.getConfig !== 'function') {
      phase = 'unavailable'; note('native-or-manual-configuration-unavailable', 'manual'); return floors;
    }
    try { foreign = next.getConfig('floors'); } catch (_) { phase = 'unavailable'; note('native-configuration-unreadable', 'manual'); return floors; }
    if (foreign != null && (!object(foreign) || Object.keys(foreign).length)) {
      phase = 'conflict'; note('foreign-floor-configuration', 'conflict'); return undefined;
    }
    var nativeConfig = {enabled: true, currency: manual.currency, floorMin: manual.floorMin,
      enforcement: plainCopy(floors.enforcement || {}), skipRate: 0, auctionDelay: 0, endpoint: {}};
    saved = manual; pb = next; configured = true; expected = configKey(nativeConfig); phase = 'manual';
    return nativeConfig;
  }
  function configuration(next, config) {
    if (!enabled || stopped) return config;
    var result = Object.assign({}, config), floors = configure(next, config && config.floors);
    if (floors === undefined) delete result.floors;
    else result.floors = floors;
    return result;
  }
  function timestamp(input) {
    if (typeof input !== 'string' || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{3})?Z$/.test(input)) return null;
    var parsed = Date.parse(input);
    if (!finite(parsed)) return null;
    var normalized = new Date(parsed).toISOString();
    return normalized === input || normalized.replace('.000Z', 'Z') === input ? parsed : null;
  }
  function validPart(field, part) {
    if (part === '*') return true;
    if (field === 'adUnitCode') return /^[a-z0-9][a-z0-9_.:-]{0,255}$/i.test(part) && !/^(?:__proto__|constructor|prototype)$/i.test(part);
    if (field === 'mediaType') return ['banner', 'video', 'native'].indexOf(part) !== -1;
    if (field === 'size') return /^[1-9]\d{0,4}x[1-9]\d{0,4}$/.test(part);
    if (field === 'deviceType') return ['desktop', 'mobile', 'tablet'].indexOf(part) !== -1;
    if (field === 'country') return countries.indexOf(part.toUpperCase()) !== -1;
    if (field === 'dayType') return ['weekday', 'weekend'].indexOf(part) !== -1;
    if (field === 'timeOfDay') return ['morning', 'afternoon', 'evening', 'night'].indexOf(part) !== -1;
    return false;
  }
  function validate(input) {
    if (!exact(input, ['schemaVersion', 'siteId', 'modelVersion', 'issuedAt', 'expiresAt', 'currency', 'schema', 'values']) ||
        input.schemaVersion !== 1 || input.siteId !== options.siteId || typeof input.modelVersion !== 'string' || !/^[A-Za-z0-9_.-]{1,64}$/.test(input.modelVersion) ||
        input.currency !== saved.currency || !exact(input.schema, ['fields', 'delimiter'])) return null;
    var issued = timestamp(input.issuedAt), expires = timestamp(input.expiresAt), time = now();
    if (issued === null || expires === null || expires <= time || issued > time + 60000 || expires <= issued || expires - issued > 86400000) return null;
    var data = parseRules(input, ['adUnitCode', 'mediaType', 'size', 'deviceType', 'country', 'dayType', 'timeOfDay']);
    if (!data) return null;
    var seen = Object.create(null);
    for (var i = 0; i < data.rules.length; i++) {
      var rule = data.rules[i];
      if (own.call(seen, rule.rule) || rule.parts.some(function(part, index) { return !validPart(data.fields[index], part); })) return null;
      seen[rule.rule] = true;
    }
    return {version: input.modelVersion, issuedAt: input.issuedAt, expiresAt: input.expiresAt, expires: expires, currency: input.currency, rules: data};
  }
  function endpoint() {
    try {
      if (typeof options.endpoint !== 'string' || !options.endpoint || options.endpoint.length > 2048) return null;
      var Constructor = win.URL || URL, url = new Constructor(options.endpoint);
      return url.protocol === 'https:' && !url.username && !url.password && !url.hash ? url.href : null;
    } catch (_) { return null; }
  }
  function begin() {
    if (!enabled || stopped || !configured || pending || !synchronize() || !ownership()) return;
    var time = now();
    if (model && model.expires > time || lastAttempt !== null && time - lastAttempt < 60000) return;
    var target = endpoint();
    if (!target || typeof win.fetch !== 'function' || typeof win.AbortController !== 'function' || typeof win.TextDecoder !== 'function' || typeof win.setTimeout !== 'function' || typeof win.clearTimeout !== 'function') {
      phase = 'manual'; note('transport-unavailable', 'manual'); lastAttempt = time; return;
    }
    var request = {id: ++serial, epoch: epoch, started: clock(), controller: new win.AbortController(), reader: null, timer: null};
    pending = request; lastAttempt = time; phase = 'loading';
    function current() {
      if (pending !== request || stopped || request.id !== serial) return false;
      var permission = consent();
      if (!permission.ready || permission.epoch !== request.epoch) { cancel('consent-changed'); model = null; epoch = permission.ready ? permission.epoch : null; phase = 'manual'; return false; }
      if (clock() - request.started >= deadlineMs) { finish('timeout'); return false; }
      if (!ownership()) { finish('foreign-floor-configuration', null, 'conflict'); return false; }
      return true;
    }
    function finish(reason, accepted, source) {
      if (pending !== request) return;
      pending = null;
      try { win.clearTimeout(request.timer); } catch (_) {}
      try { request.controller.abort(); } catch (_) {}
      try { if (request.reader) Promise.resolve(request.reader.cancel()).catch(function() {}); } catch (_) {}
      if (accepted) { model = accepted; phase = 'ready'; note('model-ready', 'model', {modelVersion: accepted.version, currency: accepted.currency}); }
      else { if (source === 'conflict') model = null; phase = source === 'conflict' ? 'conflict' : 'manual'; note(reason, source || 'manual'); }
    }
    try {
      request.timer = win.setTimeout(function() { finish('timeout'); }, deadlineMs);
      Promise.resolve(win.fetch(target, {method: 'GET', mode: 'cors', credentials: 'omit', cache: 'no-store', redirect: 'error', referrerPolicy: 'no-referrer', signal: request.controller.signal})).then(function(response) {
        if (!current()) return;
        if (!response || response.ok !== true || !response.headers || typeof response.headers.get !== 'function') { finish('http-error'); return; }
        if (!/^application\/json(?:\s*;|$)/i.test(response.headers.get('content-type') || '')) { finish('invalid-response'); return; }
        var length = response.headers.get('content-length');
        if (length !== null && (!/^\d+$/.test(length) || Number(length) > maxBytes)) { finish('body-too-large'); return; }
        if (!response.body || typeof response.body.getReader !== 'function') { finish('body-reader-unavailable'); return; }
        request.reader = response.body.getReader();
        var decoder = new win.TextDecoder('utf-8', {fatal: true}), bytes = 0, text = '';
        function read() {
          return Promise.resolve(request.reader.read()).then(function(chunk) {
            if (!current()) return;
            if (!chunk || typeof chunk.done !== 'boolean') { finish('invalid-response'); return; }
            if (chunk.done) {
              try { text += decoder.decode(); } catch (_) { finish('invalid-response'); return; }
              var decoded, accepted;
              try { decoded = JSON.parse(text); accepted = validate(decoded); } catch (_) { finish('invalid-model'); return; }
              if (!current()) return;
              if (!accepted) { finish('invalid-model'); return; }
              finish(null, accepted); return;
            }
            if (Object.prototype.toString.call(chunk.value) !== '[object Uint8Array]') { finish('invalid-response'); return; }
            bytes += chunk.value.byteLength;
            if (bytes > maxBytes) { finish('body-too-large'); return; }
            try { text += decoder.decode(chunk.value, {stream: true}); } catch (_) { finish('invalid-response'); return; }
            return read();
          });
        }
        return read();
      }).catch(function() { if (current()) finish('network-error'); });
    } catch (_) { finish('network-error'); }
  }
  function context() {
    var date = new Date(now()), country = '*', ua = '';
    try { ua = win.navigator && win.navigator.userAgent || ''; } catch (_) {}
    try {
      var geo = value(win, '__AD_GEO'), snapshot = geo && value(geo, 'version') === 1 && typeof value(geo, 'getSnapshot') === 'function' ? geo.getSnapshot() : null;
      var found = snapshot && value(snapshot, 'country');
      if (value(snapshot, 'version') === 1 && value(snapshot, 'status') === 'known' && value(snapshot, 'source') === 'cloudflare' && countries.indexOf(found) !== -1) country = found.toLowerCase();
    } catch (_) {}
    var day = date.getDay(), hour = date.getHours();
    return {country: country, deviceType: /Tablet|iPad/i.test(ua) ? 'tablet' : /Mobi|Android/i.test(ua) ? 'mobile' : 'desktop',
      dayType: day === 0 || day === 6 ? 'weekend' : 'weekday', timeOfDay: hour >= 6 && hour < 12 ? 'morning' : hour >= 12 && hour < 18 ? 'afternoon' : hour >= 18 && hour < 22 ? 'evening' : 'night'};
  }
  function collapse(data, state, code) {
    var media = ['*'], sizes = ['*'], choices = {}, matches = {}, patterns = Object.create(null);
    var candidates = data.rules.filter(function(rule) {
      return rule.parts.every(function(part, i) {
        var field = data.fields[i];
        return field === 'mediaType' || field === 'size' || part === '*' || part === (field === 'adUnitCode' ? code.toLowerCase() : state[field]);
      });
    });
    candidates.forEach(function(rule, rank) {
      var mediaPart = '*', sizePart = '*';
      data.fields.forEach(function(field, i) {
        if (field === 'mediaType') { mediaPart = rule.parts[i]; if (media.indexOf(mediaPart) === -1) media.push(mediaPart); }
        if (field === 'size') { sizePart = rule.parts[i]; if (sizes.indexOf(sizePart) === -1) sizes.push(sizePart); }
      });
      var key = mediaPart + '|' + sizePart;
      if (!own.call(patterns, key)) patterns[key] = {rank: rank, floor: rule.floor, rule: rule.rule};
    });
    if (media.length * sizes.length > 4096) throw Error('expanded-model-too-large');
    media.forEach(function(type) {
      sizes.forEach(function(size) {
        var found = null;
        [type + '|' + size, type + '|*', '*|' + size, '*|*'].forEach(function(key) {
          var candidate = patterns[key];
          if (candidate && (!found || candidate.rank < found.rank)) found = candidate;
        });
        if (!found) throw Error('floor-default-unavailable');
        choices[type + '|' + size] = found.floor; matches[type + '|' + size] = found.rule;
      });
    });
    return {values: choices, matches: matches};
  }
  function prepare(units, auctionId) {
    if (!enabled || !configured || !Array.isArray(units) || !units.length) return units;
    // This hook owns only newly compiled requests. Mixing an external ad-unit
    // floor schema would let native Prebid silently discard other unit rules.
    // The existing readiness boundary catches this and uses its clean GAM path.
    if (units.some(function(unit) { return unit && typeof unit === 'object' && 'floors' in unit; })) {
      phase = 'conflict'; note('unit-floor-conflict', 'conflict');
      throw Error('An external ad-unit floor configuration conflicts with this owned request.');
    }
    var conflict = !ownership();
    if (conflict) { cancel(); model = null; phase = 'conflict'; note('foreign-floor-configuration', 'conflict'); }
    // A foreign global model remains native-authoritative. These fallback
    // values are used only when that owner's native global data is absent.
    var permitted = !stopped && !conflict && synchronize(), selected = permitted && model && model.expires > now() ? model : null;
    var state = context(), codes = Object.create(null), collision = false;
    if (units.length > 128) { selected = null; note('unit-limit', 'manual'); }
    units.forEach(function(unit) {
      var code = unit && typeof unit.code === 'string' ? unit.code.toLowerCase() : '';
      if (!code || own.call(codes, code)) collision = true;
      codes[code] = true;
    });
    if (collision) selected = null;
    var metadata = selected ? selected.version : 'manual', issued = selected ? selected.issuedAt : undefined;
    try {
      var result = units.map(function(unit) {
        if (!unit || typeof unit !== 'object' || typeof unit.code !== 'string') return unit;
        var code = unit.code, remote = selected && allowedCodes.indexOf(code) !== -1;
        var data = collapse(remote ? selected.rules : saved.rules, state, code);
        var floors = {floorsSchemaVersion: 1, currency: saved.currency, schema: {fields: ['mediaType', 'size'], delimiter: '|'},
          values: data.values, modelVersion: metadata};
        if (issued !== undefined) floors.modelTimestamp = issued;
        var copy = Object.assign({}, unit, {floors: floors});
        if (Array.isArray(unit.bids)) copy.bids = unit.bids.map(function(bid) { return Object.assign({}, bid); });
        note(remote ? 'model-selected' : conflict ? 'foreign-floor-configuration' : collision ? 'ambiguous-ad-unit-code' : !permitted ? 'consent-not-ready' : model && model.expires <= now() ? 'model-expired' : selected ? 'position-excluded' : 'model-unavailable', remote ? 'model' : 'manual',
          {code: typeof code === 'string' ? code.slice(0, 256) : null, modelVersion: metadata, currency: saved.currency,
            rule: data.matches['*|*'], floor: Math.max(saved.floorMin, data.values['*|*']), ruleCount: Object.keys(data.values).length});
        return copy;
      });
      if (permitted) begin();
      if (!pending && !stopped && !conflict) phase = selected ? 'ready' : 'manual';
      return result;
    } catch (_) {
      // A model expansion failure must not remove the saved contextual floor.
      // Its generated fallback has a valid catchall and no ad-unit dimension.
      var fallback = collapse(saved.rules, state, '');
      if (!stopped && !conflict) phase = 'manual'; note('floor-context-unavailable', 'manual');
      return units.map(function(unit) {
        if (!unit || typeof unit !== 'object' || typeof unit.code !== 'string') return unit;
        var copy = Object.assign({}, unit, {floors: {floorsSchemaVersion: 1, currency: saved.currency,
          schema: {fields: ['mediaType', 'size'], delimiter: '|'}, values: Object.assign({}, fallback.values), modelVersion: 'manual'}});
        if (Array.isArray(unit.bids)) copy.bids = unit.bids.map(function(bid) { return Object.assign({}, bid); });
        return copy;
      });
    }
  }
  function guardAdjustments(next, keys) {
    if (!enabled || !configured || next !== pb || !Array.isArray(keys) || keys.length > 512) return;
    keys.forEach(function(key) {
      if (typeof key !== 'string' || key === '__proto__' || key === 'constructor' || key === 'prototype') return;
      var account = value(pb.bidderSettings, key), original = value(account, 'bidCpmAdjustment');
      if (!account || typeof original !== 'function') return;
      var previous = guarded.find(function(row) { return row.key === key; });
      if (previous) {
        if (previous.account !== account || previous.wrapper !== original) note('adjustment-owner-changed', 'conflict');
        return;
      }
      // Native inverse-floor quoting supplies only {cpm}; do not treat that
      // placeholder as a bid response, or apply a second currency conversion.
      var wrapper = function(cpm, bid) {
        var currency = value(bid, 'currency');
        var actual = currency !== undefined || value(bid, 'adId') !== undefined || value(bid, 'auctionId') !== undefined || value(bid, 'requestId') !== undefined;
        var valid = true;
        if (actual) {
          valid = typeof currency === 'string' && /^[A-Z]{3}$/.test(currency);
          if (valid && currency !== saved.currency) {
            try {
              var converted = typeof pb.convertCurrency === 'function' ? pb.convertCurrency(cpm, currency, saved.currency) : null;
              valid = finite(converted) && converted > 0;
            } catch (_) { valid = false; }
          }
        }
        if (!valid) {
          note('currency-unavailable', model && model.expires > now() ? 'model' : 'manual', {currency: saved.currency});
          return 0;
        }
        return original.apply(this, arguments);
      };
      try {
        account.bidCpmAdjustment = wrapper;
        if (value(account, 'bidCpmAdjustment') === wrapper) guarded.push({key: key, account: account, wrapper: wrapper});
        else note('adjustment-guard-unavailable', 'conflict');
      } catch (_) { note('adjustment-guard-unavailable', 'conflict'); }
    });
  }
  function consentChanged() {
    if (!enabled || stopped) return;
    cancel('consent-changed'); model = null; epoch = null; phase = configured ? 'manual' : phase;
  }
  function stop() {
    if (!enabled || stopped) return;
    stopped = true; cancel('page-stopped'); model = null; phase = 'stopped';
    try { if (typeof win.removeEventListener === 'function') win.removeEventListener('pagehide', stop); } catch (_) {}
  }
  function snapshot() {
    return {schemaVersion: 1, enabled: enabled, configured: configured, stopped: stopped, phase: phase,
      source: phase === 'conflict' ? 'conflict' : model && model.expires > now() ? 'model' : 'manual', pending: !!pending,
      modelVersion: model && model.expires > now() ? model.version : null, currency: saved ? saved.currency : null,
      expiresAt: model && model.expires > now() ? model.expiresAt : null,
      events: events.map(function(row) { return Object.assign({}, row); })};
  }
  if (enabled) try { if (typeof win.addEventListener === 'function') win.addEventListener('pagehide', stop); } catch (_) {}
  return Object.freeze({configure: configure, configuration: configuration, prepare: prepare, owned: ownership, guardAdjustments: guardAdjustments, consentChanged: consentChanged, stop: stop, snapshot: snapshot});
}
