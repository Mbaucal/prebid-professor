// Specialize only the validated demand choice. Idle auctions, a missing library,
// a narrow viewport or a temporarily ineligible bidder are never opt-outs.
export function specializeDemand({body, source, edit, walk, read, helper, check, one}, input) {
  const prebid = read('HAS_PREBID').value;
  check(typeof prebid === 'boolean' && prebid === input.options.enablePrebid);
  const text = node => source.slice(node.start, node.end);
  const declaration = (name, scope = body) => one(scope, n =>
    n.type === 'VariableDeclaration' && n.declarations[0].id.name === name);
  const omit = (name, scope = body) => {
    const node = declaration(name, scope);
    check(node.declarations.length === 1);
    edit(node);
  };
  const contents = (name, scope) => helper(name, scope).body.body;
  const property = (obj, key) => one(obj.properties, n => (n.key.name ?? n.key.value) === key).value;
  const keep = (obj, keys) => edit(obj, '{' + keys.map(key => key + ':' + text(property(obj, key))).join(',') + '}');
  const between = (first, last, replacement) => edit({start:first.start, end:last.end}, replacement);
  const find = (root, predicate) => {
    const matches = [];
    walk(root, node => { if (predicate(node)) matches.push(node); });
    return one(matches, () => true);
  };
  const returned = scope => one(scope, n => n.type === 'ReturnStatement').argument;
  const call = (scope, name) => one(scope, n => (n.expression?.callee?.property?.name ?? n.expression?.callee?.name) === name).expression;
  const configured = contents('startATFConfigured');

  // ID5 ESP and the general identity wait are independent. Other active ID
  // modules still use the original wait and consent-aware Prebid setup.
  const hasId5 = read('ID5_PARTNER_ID').value > 0;
  if (!hasId5) {
    // Include the two compiler comments when readable output keeps comments.
    for (const node of [declaration('ID5_PARTNER_ID'), helper('setPPIDFromID5')]) {
      const start = body[body.indexOf(node) - 1].end;
      const gap = source.slice(start, node.start);
      check(!gap.trim() || ['// ID5', '/* ====== PPID iz ID5 ====== */'].includes(gap.trim()));
      edit({start, end:node.end}, '\n');
    }
    edit(one(body, n => n.type === 'IfStatement' && n.test.left?.name === 'ID5_PARTNER_ID'));
  }
  if (prebid) {
    check(read('ENABLE_CURRENCY_CONVERSION').value === true && read('CURRENCY_CONVERSION_URL').value.startsWith('https://'));
    // Preserve the simulator and snapshot used by the cache eligibility
    // check. With no bidder rules, the native auction already passes through
    // untouched and the wrapper must not install a second cache filter.
    const policy = read('_adBidderRules').arguments[1];
    if (property(policy, 'enabled').value === false) {
      const rules = contents('createBidderRules');
      for (const name of ['note', 'observeAuction', 'installCacheFilter', 'remember']) edit(helper(name, rules));
      edit(helper('configurePrebid', rules).body, '{}');
      edit(helper('request', rules).body, '{return options.request(pb,input);}');
    }
    const users = declaration('userIds', configured);
    check(users.declarations[0].init.type === 'ArrayExpression');
    // This old local copy was never passed to pbjs. Its canonical userSync
    // configuration still belongs to configurePrebidReady.
    edit(users);
    edit(helper('normalizeUserIds', configured));
    if (!hasId5) {
      const queue = call(configured, 'push').arguments[0].body.body;
      const then = call(queue, 'then');
      check(then.callee.object.callee.name === 'waitForUserIds');
      const ready = then.arguments[0].body.body;
      edit(one(ready, n => n.block?.body[0]?.expression?.callee?.name === 'setPPIDFromID5'));
      if (!users.declarations[0].init.elements.length) {
        edit(helper('waitForUserIds', queue));
        // Keep the asynchronous boundary even without a publisher identity module.
        edit(then.callee.object, 'Promise.resolve(false)');
        edit(one(ready, n => n.test?.name === 'DEBUG_MODE'));
      }
    }
    return;
  }

  check(!hasId5 && !input.bidCache);
  for (const name of ['AD_SERVER_CURRENCY', 'ENABLE_CURRENCY_CONVERSION', 'CURRENCY_CONVERSION_URL',
    'BIDDERS', 'BIDDER_SLOT_PARAMS', 'BIDDER_DEVICE_PARAMS', 'BIDDER_ADUNIT_PARAMS', 'BIDDER_FLOORS',
    'VIDEO_BIDDERS', 'VIDEO_BIDDER_ALIASES', 'PUC_VERSION', 'HARD_FLOOR_EUR', 'HAS_PREBID',
    'pbjs', '_adConfiguredPb', '_auctionLock', '_adBidderRules', '_adaptiveAuctionTimeout']) omit(name);
  for (const name of ['createAdAuctionId', 'adUnitFromCode', 'buildPrebidSizeConfigFromMap',
    'buildPrebidSizeConfigFromName', 'sizesFromPrebidConfigName', 'applyPrebidTargetingToSlots',
    'applyHbVerTargetingForSlots', 'configurePrebidReady', 'createBidderRules', 'createAdaptiveAuctionTimeout',
    'createAdPlacementSignals']) edit(helper(name));
  edit(one(body, n => n.expression?.left?.object?.name === 'pbjs' && n.expression.left.property.name === 'que'));
  edit(one(body, n => n.expression?.left?.property?.name === '__AD_AUCTION_TIMEOUT'));
  edit(read('_adPlacement'), '{snapshot:function(){return {schemaVersion:1,attempts:0,decorated:0,unavailable:0,positions:[]};}}');

  // Leave the CMP event listener, pending-slot deduplication, liveness check,
  // clearing of stale hb_* targeting and finally cleanup in the delivery path.
  const gate = contents('createAdReadiness');
  omit('_adNextAuctionId', gate);
  edit(declaration('libraryWaiters', gate));
  for (const name of ['prebid', 'request', 'targeting']) edit(helper(name, gate));
  const delivery = call(contents('deliver', gate), 'whenConsent').arguments[0].body.body;
  const send = one(delivery, n => n.type === 'TryStatement' && n.finalizer);
  edit({start:declaration('expired', delivery).start, end:send.start});
  const dispatch = one(send.block.body, n => n.expression?.callee?.property?.name === 'rawDispatch');
  edit(send.block, '{active.forEach(function(slot){options.clear(slot);});' + text(dispatch) + '}');
  keep(returned(gate), ['whenConsent','snapshot','dispatch']);
  keep(read('_adReady').arguments[1], ['requestMetrics','rawDispatch','clear','alive']);

  // Bid evidence can never exist here. Keep the timing buckets and clear the
  // same reserved keys on every slot, including after a failed native request.
  const metrics = contents('createAdRequestMetrics');
  for (const name of ['retain', 'prune', 'data', 'scalarNumber', 'tuple', 'same', 'auction', 'single',
    'originQuery', 'resolve']) edit(helper(name, metrics));
  const before = contents('before', metrics);
  edit({start:declaration('queries', before).start, end:declaration('created', before).start},
    'slots.forEach(function(slot){setSlot(slot,{aq_bid_origin:null,aq_first_request:null,aq_consent_wait:null});});');
  keep(returned(metrics), ['enter','consent','before','snapshot','commit','rollback']);
  const reporting = contents('createGamReporting');
  edit(helper('request', reporting).body, '{}');
  keep(read('_gamReporting').arguments[0], ['pageRequestCountable','consentDeadline','code','owns']);
  const batch = call(contents('send', reporting), 'forEach').arguments[0].body.body;
  const values = one(batch, n => n.type === 'TryStatement').block.body;
  between(declaration('id', values), declaration('prebid', values), 'var s=state(slot);');
  const policy = one(values, n => n.expression?.left?.property?.name === 'refresh_policy');
  const enrich = values[values.indexOf(policy) + 1];
  check(enrich.type === 'IfStatement');
  between(policy, enrich, 'values.refresh_policy=s.sent===0?"initial":"gam_only";');
  edit(one(values, n => n.expression?.argument?.object?.name === 'auctions'));

  // Use the original GAM branches for initial requests and refreshes.
  const atf = call(contents('startATF'), 'whenConsent').arguments[0].body.body;
  const gamBranch = scope => one(scope, n => n.type === 'IfStatement' && n.consequent.body?.at(-1)?.type === 'ReturnStatement');
  for (const scope of [atf, configured, contents('fetchBidsAndRefresh')]) {
    const branch = gamBranch(scope);
    between(branch, scope.at(-1), text(branch.consequent));
  }
  const refresh = contents('fetchBidsAndRefresh');
  edit(declaration('codes', refresh), 'var filteredSlots=[];');
  const filter = call(refresh, 'forEach').arguments[0].body.body;
  const lock = one(filter, n => n.test?.object?.name === '_auctionLock');
  between(lock, filter.at(-1), 'filteredSlots.push(s);');

  // Configured lazy loading keeps its render threshold. The legacy BTF
  // observer previously ran a no-op prefetch before the visible-slot request.
  const lazy = call(contents('adWireConfiguredLazy'), 'forEach').arguments[0].body.body;
  const fetch = contents('fetch', lazy);
  between(declaration('unit', fetch), fetch.at(-1), 'done(false);');
  edit(one(contents('done', lazy), n => n.test?.name === 'withBids'));
  const btf = contents('wireLazyBtf');
  for (const name of ['prefetched', 'bidsReady', 'pendingDisplay', 'prefetchMargin', '_prefetchQueue',
    '_prefetchTimer', 'prefetchIO']) omit(name, btf);
  edit(helper('flushPrefetchQueue', btf));
  const display = declaration('displayIO', btf).declarations[0].init.arguments[0].body.body;
  const visible = call(display, 'forEach').arguments[0].body.body;
  const prefetch = one(visible, n => n.test?.argument?.object?.name === 'prefetched');
  between(prefetch, visible.at(-1), 'displayed[id]=true;obs.unobserve(el);fetchBidsAndRefresh([slot]);');
  edit(find(btf, n => n.expression?.callee?.object?.name === 'prefetchIO' && n.expression.callee.property.name === 'observe'));

  // A mapped overlay also has a native GAM-only branch. The codeless guard,
  // expiry timer, frequency cap and size checks remain under TakeOver control.
  if (body.some(n => n.id?.name === 'adRequestOverlay')) {
    const overlay = contents('adRequestOverlay');
    between(declaration('unit', overlay), overlay.at(-1), 'requestGam(false);');
    edit(one(contents('requestGam', overlay), n => n.test?.name === 'withBids'));
    const stop = contents('adStopOverlayAuction').at(-1);
    check(stop.test?.right?.property?.name === 'offEvent');
    edit(stop);
    edit(helper('adConfirmOverlayRender'));
    const onRender = contents('takeOverOnSlotRenderEnded')[0];
    check(onRender.test?.left?.right?.name === 'HAS_PREBID');
    edit(onRender);
  }

  // A GAM-only page must not initialize, observe or use a publisher's pbjs
  // queue. Retain the public diagnostics with empty demand results.
  const debug = one(body, n => n.expression?.callee?.body?.body?.[0]?.declarations?.[0]?.id.name === 'ADOPS_DEBUG_ENABLED')
    .expression.callee.body.body;
  const api = one(debug, n => n.expression?.left?.property?.name === 'adopsDebug').expression.right;
  omit('MODULE_HINTS', debug);
  for (const name of ['configuredBidders','installedModules','getPbEvents','bidderSummary'])
    edit(helper(name,debug).body, '{return [];}');
  for (const name of ['getBidResponses','getNoBids']) edit(helper(name,debug).body, '{return {};}');
  for (const name of ['adapterInstalledFor','bidderFromEvent','eventText','ensureBidderRow','addExample','installPbjsEvents'])
    edit(helper(name, debug));
  edit(helper('explainBidder',debug).body, '{return {bidder:bidder,diagnosis:"not_configured"};}');
  edit(property(api,'bidders').body, '{return [];}');
  const summary = property(api,'check').body.body;
  edit(one(summary, n => n.type === 'ForStatement'));
  const result = declaration('result', summary).declarations[0].init;
  edit(property(result, 'pbjsExists'), 'false');
  edit(property(result, 'pbjsVersion'), 'void 0');
  for (const node of debug) {
    const fn = node.expression;
    if (fn?.callee?.name === 'installPbjsEvents' || fn?.arguments?.[0]?.name === 'installPbjsEvents') edit(node);
  }
  const slotDebug = contents('adUnitsDebug',debug);
  const slots = find(slotDebug, n => n.type === 'BlockStatement' &&
    n.body.some(row => row.block?.body[0]?.expression?.right?.callee?.name === 'adUnitFromCode')).body;
  const query = one(slots, n => n.block?.body[0]?.expression?.right?.callee?.name === 'adUnitFromCode');
  const row = call(slots, 'push');
  edit({start:query.start, end:row.start},
    'var sizes="";try{if(cfg)sizes=safeStringify(cfg.sizeMapName?sizesFromSizeMapName(cfg.sizeMapName):cfg.sizes,250);}catch(_){}');
  edit(property(row.arguments[0], 'bidders'), '""');
  const inspect = [contents('consentSummary',debug), summary, property(api,'slot').body, contents('installAdopsViewabilityTracking')];
  walk(inspect, n => {
    const test = n.block?.body[0]?.test;
    if (test?.property?.name === 'pbjs' || test?.left?.property?.name === 'pbjs') edit(n);
  });
}
