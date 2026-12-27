/* Browser bid cache policy for HTML 3.41.1. scripts/prepare-runtime3411.mjs
 * copies the exact source text of the exported function into
 * .generated/runtime-3411-browser-source.mjs after the source hash check. The
 * function uses only its arguments and browser built-ins, and it is written in
 * ES5 syntax like the rest of ads.js. */

/**
 * Reuse of earlier Prebid banner bids on one page, per position.
 *
 * settings: {version, defaultEnabled, maxAgeSeconds, positions: [[code, true|false]]},
 *   each position already resolved at Generate (its override, else the site default).
 * options.sizes(code): the banner sizes that position may request now, as [[w, h]].
 *
 * Native Prebid keeps its bid pool. This policy only decides, through Prebid's
 * bidCacheFilterFunction, which earlier bids may compete again: banner bids of
 * the same position, from an auction Ad completed in the current consent
 * epoch with the same Prebid consent data, never sent to GAM before, of a size
 * the position may request now, and younger than the saved age and the bidder
 * TTL (minus one second). A bidder with a fresh deal bid in the current auction
 * keeps that deal: none of its earlier bids competes there. Every refresh still
 * runs a new auction; a cached bid only competes with its fresh bids. Nothing
 * is stored outside page memory.
 * Missing Prebid features or a filter Prebid does not honor switch the page to
 * fresh bids only (status 'fresh-only'); no position is ever dropped.
 */
export function createAdBidCache3411(win, settings, options) {
  var MAX_AUCTIONS = 64, MAX_REQUESTS = 128, MAX_DECISIONS = 4096;
  var positions = Object.create(null), rows = [];
  (settings.positions || []).forEach(function(row) {
    positions[row[0]] = row[1] === true;
    rows.push([row[0], row[1] === true]);
  });
  function logical(code) { return typeof options.logicalCode === 'function' ? options.logicalCode(code) : null; }
  function positionEnabled(code) { var id=logical(code); return typeof id==='string' && positions[id]===true; }
  var maxAgeMs = settings.maxAgeSeconds * 1000;
  var pb = null, active = false, configured = false;
  var status = 'waiting-prebid', reason = null, prebidVersion = null;
  var floorAdjustments = Object.create(null), zeroFloorOwner = null, zeroFloorPrint = null, zeroFloorFields = null;
  var consentReady = false, consentEpoch = 0;
  var known = Object.create(null), auctions = [], latest = Object.create(null);
  var started = Object.create(null), requested = Object.create(null), requestOrder = [];
  var admissions = Object.create(null), nativeRequests = Object.create(null), placementRequests = Object.create(null), ownedRequests = Object.create(null), admissionOrder = [], extended = Object.create(null);
  var decisions = Object.create(null), decisionCount = 0;
  var unknownRejections = Object.create(null), unknownCount = 0, unknownKeyUnits = 0;
  var rejectionDiagnostics = {contract:'unique-reason-per-retained-owned-bid', untrackedScope:'consent-epoch',
    untrackedLimit:4096, untrackedKeyUnitsLimit:524288, untrackedKeyUnits:0, identityMaxLengths:{adId:256,code:256,bidder:128,auction:256}, untrackedEntries:0, truncated:false, suppressed:0, unidentifiable:0, saturated:false};
  var rejectionReasons = ['disabled','untracked','position-off','identity','context','bidder-not-requested',
    'native-bidder-not-requested','bidder-ineligible','consent','format','used','deal','size','expired',
    'floor','floor-unavailable','floor-adjustment-unsupported','placement-changed','placement-unavailable'];
  var counters = {auctions:0, cachedWins:0, freshWins:0, noBid:0, filterRejections:Object.create(null)};
  var lastSelection = null;

  function adIds(map) {
    var ids = [];
    Object.keys(map || {}).forEach(function(key) {
      if (key !== 'hb_adid' && key.indexOf('hb_adid_') !== 0) return;
      (Array.isArray(map[key]) ? map[key] : [map[key]]).forEach(function(value) {
        if (value === undefined || value === null || value === '') return;
        value = String(value);
        if (ids.indexOf(value) < 0) ids.push(value);
      });
    });
    return ids;
  }
  function text(value) { return typeof value === 'string' ? value : null; }
  // Consent data exactly as native Prebid sent it to bidders. Kept only in
  // this closure for comparison; never exposed in diagnostics.
  function consentPrint(request) {
    var gdpr = request.gdprConsent, gpp = request.gppConsent;
    return JSON.stringify([
      gdpr && typeof gdpr === 'object' ? [typeof gdpr.gdprApplies === 'boolean' ? gdpr.gdprApplies : null, text(gdpr.consentString), text(gdpr.addtlConsent)] : null,
      text(request.uspConsent),
      gpp && typeof gpp === 'object' ? [text(gpp.gppString), Array.isArray(gpp.applicableSections) ? gpp.applicableSections.map(Number) : null] : null
    ]);
  }
  function drop() {
    known = Object.create(null); auctions = []; latest = Object.create(null);
    requested = Object.create(null); requestOrder = [];
    admissions = Object.create(null); nativeRequests = Object.create(null); placementRequests = Object.create(null); ownedRequests = Object.create(null); admissionOrder = [];
    decisions = Object.create(null); decisionCount = 0;
    unknownRejections = Object.create(null); unknownCount = 0; unknownKeyUnits = 0; rejectionDiagnostics.untrackedEntries = 0; rejectionDiagnostics.untrackedKeyUnits = 0;
  }
  function fresh(why) {
    active = false; status = 'fresh-only'; reason = why;
    drop();
    if (configured && pb) {
      configured = false;
      try { pb.setConfig({useBidCache:false}); } catch (_) {}
    }
  }
  // Placement evidence is auction-owned and immutable. TIDs deliberately do not
  // belong here: every natural auction has new transaction IDs even when this
  // physical placement is unchanged and its earlier unused bid is eligible.
  function placementValue(object, key) {
    if (!object || typeof object !== 'object' || Array.isArray(object)) throw Error('Unknown placement record');
    var property = Object.getOwnPropertyDescriptor(object,key);
    if (!property) { if (key in object) throw Error('Inherited placement field'); return undefined; }
    if (!Object.prototype.hasOwnProperty.call(property,'value')) throw Error('Accessor placement field');
    return property.value;
  }
  function placementChild(object,key) {
    if (object === undefined) return undefined;
    var value=placementValue(object,key);
    if (value!==undefined && (!value || typeof value!=='object' || Array.isArray(value))) throw Error('Unknown placement branch');
    return value;
  }
  function placementText(object,key,limit) {
    if(object===undefined)return null;
    var value=placementValue(object,key);
    if(value===undefined)return null;
    if(typeof value!=='string'||!value||value.length>limit||/[\u0000-\u001f\u007f]/.test(value))throw Error('Unknown placement text');
    return value;
  }
  function placementPrint(bid) {
    try {
      var media=placementChild(bid,'mediaTypes'),banner=placementChild(media,'banner');
      var imp=placementChild(bid,'ortb2Imp'),impBanner=placementChild(imp,'banner');
      var ext=placementChild(imp,'ext'),data=placementChild(ext,'data'),server=placementChild(data,'adserver');
      var pos=impBanner===undefined?undefined:placementValue(impBanner,'pos');
      if(pos===undefined)pos=banner===undefined?undefined:placementValue(banner,'pos');
      if(pos===undefined)pos=0;
      if(typeof pos!=='number'||[0,1,3,4,5,6,7].indexOf(pos)<0)throw Error('Unknown placement position');
      return JSON.stringify([pos,placementText(ext,'gpid',2048),placementText(server,'name',64),placementText(server,'adslot',2048)]);
    } catch (_) { return null; }
  }
  function ownedPlacement(code) {
    try {
      if(typeof options.placementContext!=='function')return null;
      var value=options.placementContext(code),copy={};
      if(!value||typeof value!=='object'||Array.isArray(value))return null;
      ['pos','slot','path','id','mode','custom','gpid','mcm'].forEach(function(key){copy[key]=placementValue(value,key);});
      if(typeof copy.pos!=='number'||[0,1,3,4,5,6,7].indexOf(copy.pos)<0||!copy.slot||typeof copy.slot!=='object'||
        typeof copy.path!=='string'||!copy.path||copy.path.length>2048||typeof copy.id!=='string'||!copy.id||copy.id.length>512||
        ['auto','custom','disabled','no-default'].indexOf(copy.mode)<0||typeof copy.mcm!=='boolean'||
        !(copy.custom===null||typeof copy.custom==='function')||!(copy.gpid===null||typeof copy.gpid==='string'&&copy.gpid.length<=512))return null;
      return copy;
    }catch(_){return null;}
  }
  function sameOwned(a,b) {
    return !!a&&!!b&&['pos','slot','path','id','mode','custom','gpid','mcm'].every(function(key){return a[key]===b[key];});
  }
  function copyPlacements(value) {
    var result=Object.create(null);
    Object.keys(value||{}).forEach(function(code){
      var bidders=result[code]=Object.create(null);
      Object.keys(value[code]).forEach(function(bidder){var row=value[code][bidder];bidders[bidder]={print:row.print,owned:row.owned,native:row.native,ambiguous:row.ambiguous};});
    });
    return result;
  }
  function placementRejection(row,current,nativeRequest) {
    var old=row.entry.placements&&row.entry.placements[row.code],next=current.placements&&current.placements[row.code];
    old=old&&old[row.bidder];next=next&&next[row.bidder];
    if(!old||!next||old.ambiguous||next.ambiguous||old.print===null||next.print===null||!old.owned||!next.owned)return 'placement-unavailable';
    if(placementPrint(old.native)!==old.print||placementPrint(next.native)!==next.print||placementPrint(nativeRequest)!==next.print)return 'placement-unavailable';
    if(old.print!==next.print||!sameOwned(old.owned,next.owned)||!sameOwned(next.owned,ownedPlacement(row.code)))return 'placement-changed';
    return null;
  }
  /** Final native request, after account/rule/responsive-format filtering. */
  function request(units, auctionId) {
    var id = typeof auctionId === 'string' && auctionId ? auctionId : null;
    if (!id) return;
    var codes = Object.create(null);
    (Array.isArray(units) ? units : []).forEach(function(unit) {
      if (!unit || typeof unit.code !== 'string') return;
      var bidders = Object.create(null);
      (Array.isArray(unit.bids) ? unit.bids : []).forEach(function(bid) {
        if (bid && typeof bid.bidder === 'string') bidders[bid.bidder] = true;
      });
      codes[unit.code] = bidders;
    });
    if (!Object.prototype.hasOwnProperty.call(admissions, id)) admissionOrder.push(id);
    admissions[id] = codes; nativeRequests[id] = Object.create(null); placementRequests[id] = Object.create(null); ownedRequests[id] = Object.create(null);
    Object.keys(codes).forEach(function(code){ownedRequests[id][code]=ownedPlacement(code);});
    while (admissionOrder.length > MAX_REQUESTS) {
      var removed = admissionOrder.shift(); delete admissions[removed]; delete nativeRequests[removed]; delete placementRequests[removed]; delete ownedRequests[removed];
    }
  }
  function clearExtended(code, allowed) {
    var previous = extended[code];
    if (previous) Object.keys(previous).forEach(function(id) { delete allowed[id]; });
    extended[code] = Object.create(null);
  }
  function onInit(event) {
    if (!event || event.auctionId === undefined || event.auctionId === null || !Array.isArray(event.adUnitCodes)) return;
    event.adUnitCodes.forEach(function(code) { started[code] = String(event.auctionId); });
  }
  function onRequested(request) {
    if (!active || !request || typeof request !== 'object' || request.auctionId === undefined || request.auctionId === null) return;
    var id = String(request.auctionId), print;
    try { print = consentPrint(request); } catch (_) { print = false; }
    if (!(id in requested)) {
      requestOrder.push(id);
      while (requestOrder.length > MAX_REQUESTS) delete requested[requestOrder.shift()];
    } else if (requested[id] !== print) print = false;
    requested[id] = print;
    // Native Prebid may remove a bidder through activity controls or validation
    // after our final request boundary. Only a real exact bidder/position
    // request may admit that bidder's earlier bids to the current auction.
    var incoming = nativeRequests[id], admitted = admissions[id], bidder = request.bidderCode;
    if (incoming && admitted && typeof bidder === 'string' && Array.isArray(request.bids)) {
      request.bids.forEach(function(bid) {
        var code = bid && bid.adUnitCode;
        if (typeof code !== 'string' || !admitted[code] || admitted[code][bidder] !== true) return;
        if (!incoming[code]) incoming[code] = Object.create(null);
        incoming[code][bidder] = bid;
        var context=placementRequests[id],owned=ownedRequests[id]&&ownedRequests[id][code];
        if(context){
          if(!context[code])context[code]=Object.create(null);
          var evidence=context[code][bidder],proof=placementPrint(bid);
          if(evidence){
            if(evidence.print!==proof||!sameOwned(evidence.owned,owned))evidence.ambiguous=true;
          }else context[code][bidder]={print:proof,owned:owned,native:bid,ambiguous:false};
        }
      });
    }
  }
  function onWon(bid) {
    var row = bid && bid.adId !== undefined && bid.adId !== null ? known[String(bid.adId)] : null;
    if (row) row.won = true;
  }
  function increment(value) {
    if (value >= 9007199254740991) { rejectionDiagnostics.saturated = true; return 9007199254740991; }
    return value + 1;
  }
  function suppressed(unidentifiable) {
    rejectionDiagnostics.truncated = true;
    rejectionDiagnostics.suppressed = increment(rejectionDiagnostics.suppressed);
    if (unidentifiable) rejectionDiagnostics.unidentifiable = increment(rejectionDiagnostics.unidentifiable);
  }
  function rejected(id, why, bid, row) {
    if (why === null) return;
    try {
      if (rejectionReasons.indexOf(why) < 0) { suppressed(true); return; }
      var seen;
      // Diagnostic deduplication is separate from native filterDecision/context.
      // A -> B -> A counts each reason once for this retained owned instance.
      if (row && row.bid === bid) {
        if (!row.rejectedReasons) row.rejectedReasons = Object.create(null);
        seen = row.rejectedReasons;
      } else {
        if (id === null || id === '' || id.length > 256 || typeof bid.adUnitCode !== 'string' || bid.adUnitCode.length > 256 ||
            typeof bid.bidderCode !== 'string' || bid.bidderCode.length > 128 ||
            typeof bid.auctionId !== 'string' || bid.auctionId.length > 256) { suppressed(true); return; }
        var key = JSON.stringify([id,bid.adUnitCode,bid.bidderCode,bid.auctionId]);
        if (!Object.prototype.hasOwnProperty.call(unknownRejections,key)) {
          // Never reset and recount the old window. New unknown identities are
          // omitted after saturation and this loss remains explicit in diagnostics.
          if (unknownCount >= MAX_DECISIONS || unknownKeyUnits + key.length > 524288) { suppressed(false); return; }
          unknownRejections[key] = Object.create(null); unknownCount++; unknownKeyUnits += key.length;
          rejectionDiagnostics.untrackedKeyUnits = unknownKeyUnits;
          rejectionDiagnostics.untrackedEntries = unknownCount;
        }
        seen = unknownRejections[key];
      }
      if (seen[why] === true) return;
      seen[why] = true;
      counters.filterRejections[why] = increment(counters.filterRejections[why] || 0);
    } catch (_) { suppressed(true); }
  }
  /** Preserve the native filter evidence; diagnostics cannot affect admission. */
  function remember(id, why, bid) {
    var row = known[id];
    if (row) { row.filterDecision = why === null; row.filterContext = latest[row.code]; }
    if (!(id in decisions) && ++decisionCount > MAX_DECISIONS) { decisions = Object.create(null); decisionCount = 1; }
    decisions[id] = why === null;
    rejected(id, why, bid, row);
  }
  function sizeAllowed(code, width, height) {
    var sizes = options.sizes(code) || [];
    if (sizes.length === 2 && typeof sizes[0] === 'number') sizes = [sizes];
    for (var i = 0; i < sizes.length; i++) {
      if (Array.isArray(sizes[i]) && Number(sizes[i][0]) === width && Number(sizes[i][1]) === height) return true;
    }
    return false;
  }
  function zeroFloorModel(floors) {
    if (!options.zeroFloorModel || !floors || typeof floors !== 'object' || floors.floorMin !== 0) return false;
    if (floors.endpoint && (typeof floors.endpoint !== 'object' || Object.keys(floors.endpoint).length)) return false;
    var data = floors.data, schema = data && data.schema, values = data && data.values;
    if (!data || typeof data !== 'object' || !['currency,schema,values','currency,floorsSchemaVersion,schema,values'].includes(Object.keys(data).sort().join(',')) ||
      (Object.prototype.hasOwnProperty.call(data,'floorsSchemaVersion') && data.floorsSchemaVersion !== 1) ||
      typeof data.currency !== 'string' || data.currency.toUpperCase() !== options.floorCurrency ||
      !schema || schema.delimiter !== '|' || !Array.isArray(schema.fields) ||
      schema.fields.join(',') !== 'mediaType,size,deviceType,dayType,timeOfDay' ||
      !values || typeof values !== 'object' || Array.isArray(values)) return false;
    var keys = Object.keys(values);
    return keys.length >= 4 && ['banner|*|desktop|*|*','banner|*|mobile|*|*','banner|*|tablet|*|*','*|*|*|*|*'].every(function(key) {
      return Object.prototype.hasOwnProperty.call(values,key) && values[key] === 0;
    }) && keys.every(function(key) { return values[key] === 0; });
  }
  function zeroFloorProof(floors, nativeRequest) {
    if (floors !== zeroFloorOwner || !zeroFloorModel(floors) || JSON.stringify(floors.data) !== zeroFloorPrint) return false;
    var fields = floors.additionalSchemaFields || {};
    if (!zeroFloorFields || ['deviceType','dayType','timeOfDay'].some(function(key) { return fields[key] !== zeroFloorFields[key]; })) return false;
    var data = nativeRequest && nativeRequest.floorData;
    if (!data || data.location !== 'setConfig' || data.floorMin !== 0 || nativeRequest.floors != null) return false;
    var imp = nativeRequest.ortb2Imp, ext = imp && imp.ext, prebid = ext && ext.prebid;
    return !prebid || prebid.floors == null;
  }
  /** The current native floor contract, in the original adapter bid currency.
   * getFloor inversely adjusts bidder floors; comparing an already adjusted
   * cached CPM would undercut floors when a bidder multiplier is above one. */
  function floorRejection(row, nativeRequest) {
    var floors;
    try { floors = pb && pb.getConfig('floors'); } catch (_) { return 'floor-unavailable'; }
    if (!floors || typeof floors !== 'object') return options.floorsRequired ? 'floor-unavailable' : null;
    if (floors.enabled === false) return null;
    var enforcement = floors.enforcement || {};
    if (enforcement.enforceJS === false) return null;
    var bidders = enforcement.enforceBidders;
    if (Array.isArray(bidders) && bidders.length && bidders.indexOf('*') < 0 && bidders.indexOf(row.adapter) < 0) return null;
    if (row.deal && enforcement.floorDeals !== true) return null;
    if (nativeRequest && nativeRequest.floorData && nativeRequest.floorData.skipped === true) return null;
    if(typeof options.floorContextOwned==='function'&&options.floorContextOwned()!==true)return 'floor-unavailable';
    // The wrapper owns standard hard-floor and saved per-bidder zeroing
    // adjustments. Arbitrary publisher functions can be nonlinear, while
    // native getFloor's inverse adjustment is approximate; keep them fresh.
    var bidderSettings = pb.bidderSettings || {}, standard = bidderSettings.standard || {};
    var exact = bidderSettings[row.bidder] || {}, base = pb.aliasRegistry && pb.aliasRegistry[row.bidder];
    var inherited = base && bidderSettings[base] && bidderSettings[base].adjustAlternateBids === true ? bidderSettings[base] : {};
    if (standard.bidCpmAdjustment !== floorAdjustments.standard || typeof standard.inverseBidAdjustment === 'function' ||
      typeof exact.inverseBidAdjustment === 'function' || typeof inherited.inverseBidAdjustment === 'function' ||
      (typeof exact.bidCpmAdjustment === 'function' && exact.bidCpmAdjustment !== floorAdjustments[row.bidder]) ||
      (typeof exact.bidCpmAdjustment !== 'function' && typeof inherited.bidCpmAdjustment === 'function' && inherited.bidCpmAdjustment !== floorAdjustments[base])) return 'floor-adjustment-unsupported';
    if (!nativeRequest || typeof nativeRequest.getFloor !== 'function' || !Number.isFinite(row.originalCpm) || row.originalCpm < 0 ||
      typeof row.originalCurrency !== 'string' || !/^[A-Z]{3}$/.test(row.originalCurrency)) return 'floor-unavailable';
    try {
      var value = nativeRequest.getFloor({currency:row.originalCurrency, mediaType:'banner', size:[row.width,row.height]});
      // A literal null is the module's explicit no-floor rule.
      if (value === null) return null;
      // Native priceFloors also returns {} after deleting an auction's floor
      // context (3 seconds after completion). That is never permission unless
      // the saved and still-owned static model proves every floor is zero.
      if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 0)
        return zeroFloorProof(floors,nativeRequest) ? null : 'floor-unavailable';
      if (!value || typeof value !== 'object' || typeof value.floor !== 'number' || !Number.isFinite(value.floor) || value.floor < 0 ||
        typeof value.currency !== 'string' || value.currency.toUpperCase() !== row.originalCurrency) return 'floor-unavailable';
      if(row.originalCpm < value.floor)return 'floor';
      // The inverse quote in the original currency can round to equality even
      // though native conversion already admitted a lower server-currency CPM.
      // Keep the original quote proof AND check that exact retained converted
      // value against the current server-currency floor. Unknown multipliers
      // were rejected above, so only owned identity/zero minima reach here.
      if(typeof row.currency!=='string'||row.currency!==options.floorCurrency)return 'floor-unavailable';
      var current=nativeRequest.getFloor({currency:row.currency,mediaType:'banner',size:[row.width,row.height]});
      if(!current||typeof current!=='object'||typeof current.floor!=='number'||!Number.isFinite(current.floor)||current.floor<0||
        typeof current.currency!=='string'||current.currency.toUpperCase()!==row.currency)return 'floor-unavailable';
      return row.cpm < current.floor ? 'floor' : null;
    } catch (_) { return 'floor-unavailable'; }
  }
  function currentDeal(bid,entry,code){
    try{
      if(!bid||!bid.adId||typeof bid.cpm!=='number'||!Number.isFinite(bid.cpm)||bid.cpm<0||
        typeof bid.dealId!=='string'||!bid.dealId.trim()||bid.auctionId!==entry.id||bid.adUnitCode!==code)return false;
      var captured=typeof options.bidContext==='function'?options.bidContext(bid):null;
      if(!captured||!captured.current||captured.epoch!==entry.epoch||captured.auctionId!==entry.id||captured.nativeId!==code)return false;
      var ttl=Number(bid.ttl),received=Number(bid.responseTimestamp);
      return Number.isFinite(ttl)&&ttl>0&&Number.isFinite(received)&&received>0&&
        received+Math.max(0,ttl-1)*1000>Date.now()&&(!options.bidCurrent||options.bidCurrent(bid,captured));
    }catch(_){return false;}
  }
  /** null when this earlier bid may compete now, else the reason it may not. */
  function rejection(bid) {
    if (!active) return 'disabled';
    if (!bid || typeof bid !== 'object' || bid.adId === undefined || bid.adId === null) return 'untracked';
    var code = bid.adUnitCode;
    if (typeof code !== 'string' || !positionEnabled(code)) return 'position-off';
    var row = known[String(bid.adId)];
    if (!row || row.code !== code || row.auctionId !== String(bid.auctionId)) return 'untracked';
    if (typeof bid.bidderCode !== 'string' || bid.bidderCode !== row.bidder) return 'identity';
    var current = latest[code];
    if (!current || current.id !== started[code] || row.entry === current) return 'context';
    var admitted = current.admitted && current.admitted[code];
    if (!admitted || admitted[row.bidder] !== true) return 'bidder-not-requested';
    var native = current.native && current.native[code];
    if (!native || !native[row.bidder]) return 'native-bidder-not-requested';
    try { if (!options.currentAllows(row.bidder, code)) return 'bidder-ineligible'; }
    catch (_) { return 'bidder-ineligible'; }
    if (!consentReady || row.entry.epoch !== consentEpoch || current.epoch !== consentEpoch) return 'consent';
    if (typeof row.entry.consent !== 'string' || row.entry.consent !== current.consent) return 'consent';
    if (row.mediaType !== 'banner' || !(row.cpm > 0) || !Number.isFinite(row.cpm) ||
      !(row.width >= 1) || !(row.height >= 1) || Math.floor(row.width) !== row.width || Math.floor(row.height) !== row.height) return 'format';
    if (row.submitted || row.won || bid.status === 'rendered' || bid.status === 'targetingSet') return 'used';
    // Prebid keeps one bid per bidder and position before it sets hb_*_<bidder> and
    // hb_deal_<bidder>: a fresh deal of this bidder keeps that place, as in 3.21.2.
    var deals = current.deals[code];
    if (deals && (deals[row.bidder] || []).some(function(value){return currentDeal(value,current,code);})) return 'deal';
    if (!sizeAllowed(code, row.width, row.height)) return 'size';
    var placementReason=placementRejection(row,current,native[row.bidder]);
    if(placementReason)return placementReason;
    var now = Date.now();
    if (now < row.received || now >= row.expires) return 'expired';
    return floorRejection(row, native[row.bidder]);
  }
  /** Prebid bidCacheFilterFunction: consulted for bids of earlier auctions. */
  function filter(bid) {
    try {
      if (!bid || typeof bid !== 'object') return false;
      if (active && (!pb || pb.getConfig('bidCacheFilterFunction') !== filter)) { fresh('filter-replaced'); return false; }
      var why = rejection(bid);
      if (bid.adId !== undefined && bid.adId !== null) remember(String(bid.adId), why, bid);
      else if (why !== null) rejected(null, why, bid, null);
      return why === null;
    } catch (_) { return false; }
  }
  function install(instance) {
    if (pb) { if (pb !== instance) fresh('prebid-replaced'); return; }
    pb = instance;
    try {
      if (!instance || typeof instance.setConfig !== 'function' || typeof instance.getConfig !== 'function' ||
        typeof instance.onEvent !== 'function' || typeof instance.getAdserverTargetingForAdUnitCode !== 'function') { fresh('prebid-api-missing'); return; }
      prebidVersion = typeof instance.version === 'string' ? instance.version.slice(0, 40) : null;
      var bidderSettings = instance.bidderSettings || {};
      floorAdjustments.standard = bidderSettings.standard && bidderSettings.standard.bidCpmAdjustment;
      (options.floorOwnedBidders || []).forEach(function(code) {
        floorAdjustments[code] = bidderSettings[code] && bidderSettings[code].bidCpmAdjustment;
      });
      var ownedFloors = instance.getConfig('floors');
      if (zeroFloorModel(ownedFloors)) {
        zeroFloorOwner = ownedFloors; zeroFloorPrint = JSON.stringify(ownedFloors.data);
        var fields = ownedFloors.additionalSchemaFields || {};
        zeroFloorFields = {deviceType:fields.deviceType, dayType:fields.dayType, timeOfDay:fields.timeOfDay};
      }
      var existing = instance.getConfig('bidCacheFilterFunction');
      if (existing !== undefined && existing !== null) { fresh('publisher-filter-present'); return; }
      instance.onEvent('auctionInit', onInit);
      instance.onEvent('bidRequested', onRequested);
      instance.onEvent('bidWon', onWon);
      configured = true;
      // Targeting controls stay as 3.21.2 set them. The read-back is a sanity check
      // only (Prebid stores any setting it is given); whether Prebid honors the
      // filter is checked for every cached bid in extend() ('filter-not-honored').
      instance.setConfig({useBidCache:true, bidCacheFilterFunction:filter});
      if (instance.getConfig('useBidCache') !== true || instance.getConfig('bidCacheFilterFunction') !== filter) { fresh('bid-cache-unsupported'); return; }
      active = true; status = 'active'; reason = null;
    } catch (_) { fresh('install-error'); }
  }
  /** A Prebid auction that Ad completed in the current consent epoch. */
  function auction(codes, bids, auctionId, epoch) {
    if (!active) return;
    var id = String(auctionId);
    var entry = {id:id, epoch:epoch, consent:typeof requested[id] === 'string' ? requested[id] : null, deals:Object.create(null), admitted:admissions[id] || Object.create(null), native:nativeRequests[id] || Object.create(null), placements:copyPlacements(placementRequests[id])};
    counters.auctions++;
    (codes || []).forEach(function(code) {
      latest[code] = entry;
      if (!positionEnabled(code)) return;
      var row = bids && bids[code], deals = entry.deals[code] = Object.create(null);
      (row && Array.isArray(row.bids) ? row.bids : []).forEach(function(bid) {
        if (!bid || typeof bid !== 'object' || bid.auctionId !== auctionId || bid.adUnitCode !== code) return;
        var captured=typeof options.bidContext==='function'?options.bidContext(bid):null;
        if(!captured||!captured.current||captured.epoch!==epoch||captured.auctionId!==auctionId||captured.nativeId!==code)return;
        // Keep native references: current eligibility may change after completion.
        // Valid fresh deals retain priority at any CPM, including zero CPM.
        if (bid.dealId !== undefined && bid.dealId !== null && bid.dealId !== '') {
          var bidder=String(bid.bidderCode);if(!deals[bidder])deals[bidder]=[];deals[bidder].push(bid);
        }
        if (bid.adId === undefined || bid.adId === null || bid.adId === '') return;
        var ttl = Number(bid.ttl), received = Number(bid.responseTimestamp);
        if (!Number.isFinite(ttl) || ttl <= 0 || !Number.isFinite(received) || received <= 0) return;
        known[String(bid.adId)] = {code:code, entry:entry, auctionId:id, bid:bid, bidder:String(bid.bidderCode), adapter:String(bid.adapterCode || bid.bidderCode),
          originalCpm:Number(bid.originalCpm), originalCurrency:typeof bid.originalCurrency === 'string' ? bid.originalCurrency.toUpperCase() : null,
          currency:typeof bid.currency === 'string' ? bid.currency.toUpperCase() : null,
          deal:bid.dealId !== undefined && bid.dealId !== null && bid.dealId !== '',
          mediaType:bid.mediaType, cpm:Number(bid.cpm), width:Number(bid.width), height:Number(bid.height),
          received:received, expires:received + Math.min(maxAgeMs, Math.max(0, ttl - 1) * 1000),
          submitted:false, won:false};
      });
    });
    auctions.push(entry);
    // Rows stay until their auction is one of more than MAX_AUCTIONS, so an
    // expired or used bid is still refused with its own reason ('expired', 'used').
    while (auctions.length > MAX_AUCTIONS) {
      var old = auctions.shift();
      Object.keys(known).forEach(function(key) { if (known[key].entry === old) delete known[key]; });
    }
  }
  /**
   * Targeting from native Prebid for one position, checked again here. A cached
   * bid that passes is added to the readiness allow-list with its own expiry.
   * A cached bid the filter refused, or never saw, means Prebid did not honor
   * the filter: the page switches to fresh bids only and the targeting is read
   * again without cached bids.
   */
  function extend(instance, code, candidate, allowed) {
    // Cached IDs are never grandfathered into readiness's allow-list. The live
    // rules/account/size/consent decision is re-evaluated before every dispatch.
    clearExtended(code, allowed);
    if (!active) return candidate;
    try {
      if (instance !== pb || instance.getConfig('bidCacheFilterFunction') !== filter) {
        fresh(instance !== pb ? 'prebid-replaced' : 'filter-replaced');
        return instance.getAdserverTargetingForAdUnitCode(code) || {};
      }
      for (var round = 0; round < 3; round++) {
        // Every retry has a new native candidate. None of a previous candidate's
        // cache permissions may survive if that bid expired or became ineligible.
        if (round) clearExtended(code, allowed);
        var ids = adIds(candidate), retry = false;
        for (var i = 0; i < ids.length; i++) {
          var id = ids[i], row = known[id];
          var cached = !!row && row.auctionId !== started[code];
          var decision = cached ? (row.filterContext === latest[code] ? row.filterDecision : undefined) : decisions[id];
          if (!cached && typeof allowed[id] === 'number') continue;
          if (cached && rejection(row.bid) === null && decision === true) {
            allowed[id] = row.expires; extended[code][id] = true; continue;
          }
          if (decision === false || (cached && decision !== true)) {
            clearExtended(code, allowed);
            fresh('filter-not-honored');
            return instance.getAdserverTargetingForAdUnitCode(code) || {};
          }
          // Native filtering accepted this bid for this completed auction, but
          // a live rule (for example TTL) changed before this check. Read native
          // targeting again so it can remove that bid without disabling reuse.
          if (cached) retry = true;
        }
        if (!retry) return candidate;
        if (round < 2) candidate = instance.getAdserverTargetingForAdUnitCode(code) || {};
      }
      clearExtended(code, allowed);
      fresh('filter-unstable');
      return instance.getAdserverTargetingForAdUnitCode(code) || {};
    } catch (_) {
      clearExtended(code, allowed);
      fresh('cache-error');
      try { return instance.getAdserverTargetingForAdUnitCode(code) || {}; } catch (error) { return {}; }
    }
  }
  /** Targeting set on the slot just before its GAM request: every bid in it is used. */
  function applied(code, map) {
    if (!active || !positionEnabled(code)) return;
    var ids = adIds(map), now = Date.now(), cachedBids = 0;
    ids.forEach(function(id) {
      var row = known[id];
      if (!row) return;
      row.submitted = true;
      if (row.auctionId !== started[code]) cachedBids++;
    });
    var winner = map && map.hb_adid !== undefined && map.hb_adid !== null ? known[String(Array.isArray(map.hb_adid) ? map.hb_adid[0] : map.hb_adid)] : null;
    var origin = !ids.length ? 'none' : winner && winner.auctionId !== started[code] ? 'cached' : 'fresh';
    if (origin === 'cached') counters.cachedWins++; else if (origin === 'fresh') counters.freshWins++; else counters.noBid++;
    lastSelection = {code:logical(code), nativeId:code, winner:origin, cachedBids:cachedBids, winnerAgeMs:origin === 'cached' ? now - winner.received : null, at:now};
  }
  /** Readiness consent change (new epoch): every earlier bid is dropped. */
  function consent(ready, epoch) {
    consentReady = ready === true; consentEpoch = epoch;
    drop();
  }
  function snapshot() {
    var rejections = {};
    Object.keys(counters.filterRejections).forEach(function(key) { rejections[key] = counters.filterRejections[key]; });
    return {version:settings.version, status:status, reason:reason, prebidVersion:prebidVersion,
      defaultEnabled:settings.defaultEnabled === true, maxAgeSeconds:settings.maxAgeSeconds,
      positions:rows.map(function(row) { return {code:row[0], enabled:row[1]}; }),
      consentReady:consentReady, trackedAuctions:auctions.length, trackedBids:Object.keys(known).length,
      counters:{auctions:counters.auctions, cachedWins:counters.cachedWins, freshWins:counters.freshWins, noBid:counters.noBid, filterRejections:rejections},
      lastSelection:lastSelection ? Object.assign({}, lastSelection) : null,
      rejectionDiagnostics:Object.assign({}, rejectionDiagnostics, {identityMaxLengths:Object.assign({},rejectionDiagnostics.identityMaxLengths)})};
  }
  if (win.__AD_BID_CACHE === undefined) {
    try { win.__AD_BID_CACHE = {snapshot:snapshot}; } catch (_) {}
  }
  return {install:install, request:request, filter:filter, auction:auction, extend:extend, applied:applied, consent:consent, snapshot:snapshot};
}
