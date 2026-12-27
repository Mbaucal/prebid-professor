import {parse} from 'acorn';
import {compileKeywordParent335 as compileRuntime333} from './keyword-parent-compiler.mjs';
import {compilationInput,rememberInput} from '../runtime-3191/identity.mjs';
import {createAdLifecycle} from './browser-lifecycle.mjs';
export {idempotentStickyStyles} from '../runtime-333/compiler.mjs';

const literal=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
function nodes(root,predicate){const result=[];(function walk(node,parents=[]){if(!node||typeof node!=='object')return;if(predicate(node,parents))result.push(node);for(const child of Object.values(node))if(Array.isArray(child))child.forEach(value=>walk(value,[...parents,node]));else if(child&&typeof child==='object')walk(child,[...parents,node]);})(root);return result;}
function changeFunction(source,name,transform){const matches=nodes(parse(source,{ecmaVersion:2015}),node=>node.type==='FunctionDeclaration'&&node.id?.name===name);if(matches.length!==1)throw Error('3.35 expected one function '+name);const node=matches[0];return source.slice(0,node.start)+transform(source.slice(node.start,node.end),node)+source.slice(node.end);}
function once(source,before,after){if(source.split(before).length!==2)throw Error('3.35 expected one lifecycle boundary: '+before.trim());return source.replace(before,()=>after);}
function optional(source,before,after){return source.includes(before)?once(source,before,after):source;}

/** Compose the full immutable demand engine; only ownership/scheduling changes. */
export function compileRuntime335(input){
  if(input.core?.generatorProfileId!=='ad-runtime-3.35.0')throw Error('Select the explicit full managed runtime 3.35.0.');
  const inherited={...input,core:{...input.core,generatorProfileId:'ad-runtime-3.33.0'}};
  const identity=compilationInput(input);rememberInput(inherited,identity.safeInput,identity.identity);
  const previous=compileRuntime333(inherited);let source=previous.adsJs;
  // Only compiler-owned labels are changed; publisher IDs and literal account
  // data may legitimately contain any product/version text.
  const edits=nodes(parse(source,{ecmaVersion:2015}),(node,parents)=>node.type==='Literal'&&(
    node.value==='ad-runtime-3.33.0'&&parents.at(-1)?.type==='ArrayExpression'&&parents.some(parent=>parent.type==='CallExpression'&&parent.callee?.name==='initializeAdRuntimeMetadata')||
    node.value==='3.33.0'&&parents.at(-1)?.type==='Property'&&['version','runtimeVersion'].includes(parents.at(-1)?.key?.name??parents.at(-1)?.key?.value)&&parents.some(parent=>parent.type==='VariableDeclarator'&&parent.id?.name==='AD_BID_CACHE'||parent.type==='CallExpression'&&parent.callee?.property?.name==='defineProperty'&&['__AD_VIEWABILITY','__AD_FLOORS'].includes(parent.arguments[1]?.value))));
  for(const node of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,node.start)+literal(node.value==='ad-runtime-3.33.0'?'ad-runtime-3.35.0':'3.35.0')+source.slice(node.end);
  source=changeFunction(source,'defineAllSlots',text=>{
    text=text.replace('function defineAllSlots(){','function defineAllSlots(wrappers,managedDone){');
    const start=text.indexOf('  var wrappers = [];'),end=text.indexOf('\n  function rawWrapperId');if(start<0||end<0)throw Error('3.35 supplied element boundary changed.');
    text=text.slice(0,start)+'  wrappers=(wrappers||[]).slice();\n'+text.slice(end);
    text=changeFunction(text,'scheduleDefineSlotsRetry',()=> 'function scheduleDefineSlotsRetry(){if(managedDone)managedDone();}');
    text=once(text,'      var id = extractId(el);','      var id = extractId(el);\n      var managedLease=_adLifecycle.capture([id]);\n      if(!_adLifecycle.valid(managedLease))return;');
    text=once(text,'        window.adSlots[id] = slot;','        if(!_adLifecycle.valid(managedLease)){try{googletag.destroySlots([slot]);}catch(_){}return;}\n        window.adSlots[id] = slot;\n        if(!_adLifecycle.defined(slot,id,el)){delete window.adSlots[id];try{googletag.destroySlots([slot]);}catch(_){}return;}');
    text=once(text,'googletag.setConfig({ disableInitialLoad: true });',"googletag.setConfig({ disableInitialLoad:true, singleRequest:true, autoRefresh:{backForwardCache:false,heavyAds:false} });");
    text=once(text,'    adHandleLateSlots(newlyDefinedSlots);','    if(managedDone)managedDone();');
    text=text.replace('    if(AD_LAZY_STARTED)adWireConfiguredLazy();','');
    return text;
  });
  // The legacy visibility IIFE retains code-keyed IO and rate-limit maps. The
  // managed scheduler now owns dwell and visibility; reporting wraps native GPT.
  const tree=parse(source,{ecmaVersion:2015});
  const gates=nodes(tree,node=>node.type==='ExpressionStatement'&&node.expression?.type==='CallExpression'&&node.expression.callee?.type==='FunctionExpression'&&node.expression.callee.body.body[0]?.declarations?.[0]?.id?.name==='S'&&source.slice(node.start,node.end).includes('pa.__ads_gate_wrapped = true;'));
  if(gates.length!==1)throw Error('3.35 expected one legacy visibility wrapper.');
  source=source.slice(0,gates[0].start)+source.slice(gates[0].end);
  // Late callbacks must be invalid before ANY code-keyed targeting, reporting,
  // floor/cache admission or native request, not merely before final GAM.
  source=changeFunction(source,'createAdReadiness',text=>{
    text=once(text,'  var targets = Object.create(null), sequence = 0, events = [], pendingSlots = new Set();','  var targets = Object.create(null), sequence = 0, events = [], pendingSlots = new Set(), managedOperations=[];\n  function managedWaiter(fn,lease){fn.managedLease=lease;return fn;}');
    text=once(text,'    codes.forEach(function(code){delete targets[code];});','    var managedLease=_adLifecycle.capture(codes),managedCancelled=false,managedAbort=null;\n    function managedCancel(){if(managedCancelled)return;managedCancelled=true;if(managedAbort)managedAbort();if(typeof input.onManagedCancel===\'function\')input.onManagedCancel();}\n    managedCancel.codes=codes;\n    function managedValid(){return !managedCancelled&&_adLifecycle.valid(managedLease);}\n    managedOperations.push(managedCancel);\n    if(!managedValid())return;\n    codes.forEach(function(code){delete targets[code];});');
    text=optional(text,'    whenConsent(function(){\n      var timeoutRecord=', '    whenConsent(function(){\n      if(!managedValid())return;\n      var timeoutRecord=');
    // Optional keyword gate puts its own checks before timeoutRecord.
    if(input.keywordGate?.enabled)text=optional(text,'    whenConsent(function(){\n      if(options.keywordGate&&options.keywordGate.matches())', '    whenConsent(function(){\n      if(!managedValid())return;\n      if(options.keywordGate&&options.keywordGate.matches())');
    text=once(text,'        if (settled) return; settled = true; cleanup();','        if (settled) return; settled = true; cleanup();\n        var managedIndex=managedOperations.indexOf(managedCancel);if(managedIndex>=0)managedOperations.splice(managedIndex,1);\n        if(!managedValid()){note(\'disposed-auction\');return;}');
    text=once(text,'      function changed() {','      managedAbort=function(){if(!settled){settled=true;cleanup();}};\n      function changed() {');
    text=once(text,'        if (settled) return; pb = readyPb;','        if (settled||!managedValid())return; pb = readyPb;');
    text=once(text,'          guardedPb.requestBids=function(next){','          guardedPb.requestBids=function(next){\n            if(!managedValid()){managedCancel();return;}');
    text=once(text,'            return pb.requestBids(Object.assign({},next,{bidsBackHandler:function(){','            if(!managedValid()){managedCancel();return;}\n            return pb.requestBids(Object.assign({},next,{bidsBackHandler:function(){\n              if(!managedValid()){managedCancel();return;}');
    text=once(text,'  function deliver(service, pending, settings, retried) {\n    whenConsent(function(){','  function deliver(service, pending, settings, retried) {\n    var managedDelivery=_adLifecycle.capture(pending.map(options.code));\n    whenConsent(function(){\n      if(!_adLifecycle.valid(managedDelivery)){pending.forEach(function(slot){pendingSlots.delete(slot);});return;}');
    text=once(text,'        options.rawDispatch(service, active, settings);','        if(!_adLifecycle.valid(managedDelivery))return;\n        options.rawDispatch(service, active, settings);');
    text=once(text,'  return {\n',"  return {\n    managedRetire:function(codes){var pending=managedOperations;managedOperations=[];pending.forEach(function(cancel){if(!codes||cancel.codes.some(function(code){return codes.indexOf(code)>=0;}))cancel();else managedOperations.push(cancel);});if(codes)codes.forEach(function(code){delete targets[code];});else targets=Object.create(null);waiters=waiters.filter(function(fn){return !fn.managedLease||_adLifecycle.valid(fn.managedLease);});libraryWaiters=libraryWaiters.filter(function(item){return !item.ready.managedLease||_adLifecycle.valid(item.ready.managedLease);});if(!libraryWaiters.length){win.clearTimeout(libraryTimer);win.clearTimeout(libraryDeadline);libraryTimer=null;libraryDeadline=null;}pendingSlots.forEach(function(slot){if(!_adLifecycle.alive(slot))pendingSlots.delete(slot);});if(!codes&&options.cacheConsent){options.cacheConsent(false,-1);options.cacheConsent(consent.ready,consent.epoch);}},\n");
    text=changeFunction(text,'request',request=>{
      const calls=nodes(parse(request,{ecmaVersion:2015}),node=>node.type==='CallExpression'&&['whenConsent','prebid'].includes(node.callee?.name));
      const argumentsToWrap=calls.flatMap(call=>call.arguments.filter(argument=>argument.type==='FunctionExpression'));
      const insertions=argumentsToWrap.flatMap(argument=>[{at:argument.start,text:'managedWaiter('},{at:argument.end,text:',managedLease)'}]);
      for(const edit of insertions.sort((a,b)=>b.at-a.at))request=request.slice(0,edit.at)+edit.text+request.slice(edit.at);
      return request;
    });
    text=once(text,'  function whenConsent(fn) {','  function whenConsent(fn) {\n    if(fn.managedLease&&!_adLifecycle.valid(fn.managedLease))return;');
    text=changeFunction(text,'whenConsent',fn=>once(fn,'win.setTimeout(function(){','win.setTimeout(function(){if(fn.managedLease&&!_adLifecycle.valid(fn.managedLease))return;'));
    text=once(text,'  function discover() {','  function discover() {\n    poll=null;');
    text=once(text,'snapshot:function(){return {consent:Object.assign({},consent),events:', 'snapshot:function(){return {resources:{activeTimers:(poll!==null?1:0)+(libraryTimer!==null?1:0)+(libraryDeadline!==null?1:0)+managedOperations.length,cmpTimers:poll!==null?1:0,pendingConsentCallbacks:waiters.length},consent:Object.assign({},consent),events:');
    return text;
  });
  if(nodes(parse(source,{ecmaVersion:2015}),node=>node.type==='FunctionDeclaration'&&node.id?.name==='createAdBidCache').length)source=changeFunction(source,'createAdBidCache',text=>once(text,'  return {install:install,',`  return {managedRetire:function(codes){
    var retired=Object.create(null);(codes||[]).forEach(function(code){retired[code]=true;delete latest[code];delete started[code];delete extended[code];});
    Object.keys(known).forEach(function(id){if(retired[known[id].code]){delete known[id];delete decisions[id];}});
    [admissions,nativeRequests,placementRequests,ownedRequests].forEach(function(registry){Object.keys(registry).forEach(function(id){(codes||[]).forEach(function(code){delete registry[id][code];});if(!Object.keys(registry[id]).length)delete registry[id];});});
    auctions.forEach(function(entry){[entry.deals,entry.admitted,entry.native,entry.placements].forEach(function(map){if(map)(codes||[]).forEach(function(code){delete map[code];});});});
    admissionOrder=admissionOrder.filter(function(id){return Object.prototype.hasOwnProperty.call(admissions,id);});
    requestOrder=requestOrder.filter(function(id){if(Object.prototype.hasOwnProperty.call(admissions,id))return true;delete requested[id];return false;});
  },install:install,`));
  // Catch reentrant keyword/targeting setters immediately at native dispatch.
  source=changeFunction(source,'createGamReporting',text=>{
    text=once(text,'  function send(original, service, list, options) {','  function send(original, service, list, options) {\n    var managedNativeLease=_adLifecycle.capture((list||[]).map(config.code));\n    var managedOriginal=original;original=function(finalList,finalOptions){if(!_adLifecycle.valid(managedNativeLease))throw Error(\'Managed request retired before native dispatch.\');return managedOriginal.call(this,finalList,_adLifecycle.nativeOptions(managedNativeLease,finalOptions));};');
    return text;
  });
  // The runtime's event handlers remain useful to diagnostics and special
  // presentation, but an old native GPT event must not mutate a same-code mount.
  source=source.replaceAll('if (!id) return;\n      var st = _slotState[id]', 'if (!id||!_adLifecycle||!_adLifecycle.alive(slot))return;\n      var st = _slotState[id]');
  source=source.replaceAll('    if (!id) return;\n\n    var el = document.getElementById(id);','    if (!id||!_adLifecycle||!_adLifecycle.alive(slot))return;\n\n    var el = document.getElementById(id);');
  source=changeFunction(source,'installAdopsViewabilityTracking',text=>text.replaceAll('if (!id) return;','if(!id||!_adLifecycle||!_adLifecycle.alive(slot))return;'));
  source=changeFunction(source,'configurePrebidReady',text=>once(text,'    if(_adConfiguredPb===pbjs)return;','    if(_adConfiguredPb===pbjs)return;\n    pbjs.setConfig({eventHistoryTTL:120,minBidCacheTTL:0,minTargetedBidCacheTTL:0});'));
  source=changeFunction(source,'tryRefresh',()=> 'function tryRefresh(id,slot){if(_adLifecycle&&_adLifecycle.alive(slot))return _adLifecycle.refreshCode(id);}');
  source=changeFunction(source,'showTakeOver',text=>text.replace(/(function showTakeOver\(\)\s*\{)/,'$1\n    if(!_adLifecycle||!_adLifecycle.presentable(_takeOverSlot))return;'));
  source=changeFunction(source,'closeTakeOver',text=>once(text,'    var oldSlot = _takeOverSlot;','    var oldSlot = _takeOverSlot;\n    if(_adLifecycle)_adLifecycle.forgetDocumentSlot(oldSlot);'));
  source=changeFunction(source,'takeOverReleaseCodelessSuppression',text=>{
    text=text.replace(/(function takeOverReleaseCodelessSuppression\(reason\)\s*\{)/,'$1\n    if(!_adLifecycle||!_adLifecycle.context()){_adManagedFallbackReason=reason||\'no-fill\';_takeOver.guardStatus=\'fallback-waiting-signals\';return false;}');
    return optional(text,'    _adReady.whenConsent(function(){\n      try{',"    _adReady.whenConsent(function(){\n      if(!_adLifecycle.context()){_takeOverCodelessReleased=false;_takeOver.codelessReleased=false;_adManagedFallbackReason=reason||'no-fill';_takeOver.guardStatus='fallback-waiting-signals';applyTakeOverCodelessLinkBlock();return;}\n      try{");
  });
  source=optional(source,'      _takeOverCodelessGuardSlot = guard;',"      _takeOverCodelessGuardSlot = guard;\n      _adLifecycle.adoptDocumentSlot(guard,guard.getSlotElementId());");
  source=optional(source,'        _takeOverSlot = slot;',"        _takeOverSlot = slot;\n        _adLifecycle.adoptDocumentSlot(slot,AD_OVERLAY.code);");
  if(input.bidViewability?.enabled)source=changeFunction(source,'createAdViewabilityController',text=>{
    text=once(text,"value(api, 'protocol') !== 'ad-viewability-1'", "value(api, 'protocol') !== 'ad-viewability-2'");
    text=once(text,"typeof value(api, 'createOwner') !== 'function')", "typeof value(api, 'createOwner') !== 'function' || !Array.isArray(value(api,'capabilities')) || ['retire-slots','bfcache-resume'].some(function(capability){return value(api,'capabilities').indexOf(capability)<0;}))");
    text=once(text,"typeof value(created, 'consentChanged') !== 'function' || typeof value(created, 'snapshot') !== 'function')", "typeof value(created, 'consentChanged') !== 'function' || typeof value(created, 'snapshot') !== 'function' || typeof value(created,'retireSlots')!=='function' || typeof value(created,'suspend')!=='function' || typeof value(created,'resume')!=='function')");
    text=once(text,'  function pagehide() { stop(); }',"  function pagehide(event) { if(event&&event.persisted){try{if(owner)owner.suspend();}catch(_){stop();}}else stop(); }\n  function pageshow(event){if(event&&event.persisted&&!terminal)try{if(owner)owner.resume();}catch(_){stop();}}");
    text=once(text,"win.addEventListener('pagehide', pagehide);", "win.addEventListener('pagehide', pagehide);win.addEventListener('pageshow',pageshow);");
    text=once(text,"win.removeEventListener('pagehide', pagehide);", "win.removeEventListener('pagehide', pagehide);win.removeEventListener('pageshow',pageshow);");
    return once(text,'  return {defined: defined,',"  return {managedRetire:function(list){slots=slots.filter(function(row){return (list||[]).indexOf(row.slot)<0;});try{if(owner)owner.retireSlots(list||[]);}catch(_){stop();note('retirement-invalidation-failed');}},defined: defined,");
  });
  source=changeFunction(source,'init',()=> 'function init(){}');
  source=once(source,"  adGeoStart();\n  if(document.readyState==='loading'){ document.addEventListener('DOMContentLoaded', init); } else { init(); }",setup(input));
  parse(source,{ecmaVersion:2015});
  return {...previous,adsJs:source,adsMinJs:source,patches:[...previous.patches,'3.35.0 full inherited demand engine with explicit page/element leases, stale-auction guards and managed refresh ownership']};
}

function setup(input){
  return `\n${createAdLifecycle.toString()}\nvar _adManagedKeywordKeys=[],_adManagedFallbackReason=null,_adManagedRegistrationUnits=Object.create(null);\n${literal((input.managedDisplay?.units??input.core.explicitUnits).map(unit=>[unit.id,{id:unit.id,type:unit.type}]))}.forEach(function(row){_adManagedRegistrationUnits[row[0]]=row[1];});\nvar _adLifecycle=createAdLifecycle(window,${literal({siteId:input.core.siteId,capabilities:['full-demand-engine','managed-display','prebid','bid-cache','managed-signals']})},{
    hasPrebid:HAS_PREBID,unit:function(id){return Object.prototype.hasOwnProperty.call(_adManagedRegistrationUnits,id)?_adManagedRegistrationUnits[id]:null;},consent:function(){return _adReady.snapshot().consent;},resources:function(){return _adReady.snapshot().resources;},sizes:function(id){var cfg=getUnitConfigById(id),slot=window.adSlots[id];if(!cfg)return false;if(slot&&cfg.sizeMapName&&window.__adsSizeMaps&&window.__adsSizeMaps[cfg.sizeMapName])slot.defineSizeMapping(window.__adsSizeMaps[cfg.sizeMapName]);return slotHasCurrentViewportSizes(id);},lazyRule:adLazyRule,refreshRule:getAdUnitRefreshRule,
    pauseRefresh:function(id){var adv=_slotMeta[id]&&_slotMeta[id].advertiserId;return REFRESH_EXCLUDE_IDS.indexOf(id)>=0||typeof AD_OUTSTREAM!=='undefined'&&AD_OUTSTREAM.disabledRefreshCodes.indexOf(id)>=0||!!(adv&&Array.isArray(GAM_NOREFRESH_ADVERTISER_IDS)&&GAM_NOREFRESH_ADVERTISER_IDS.indexOf(adv)>=0)||${input.keywordGate?.enabled?'_adKeywordGate.pauseRefresh()':'false'};},
    special:function(id){return {sticky:id===STICKY_TARGET_ID||id===STICKY_TOP_TARGET_ID,closed:id===STICKY_TARGET_ID?_sticky.closed:id===STICKY_TOP_TARGET_ID?_stickyTop.closed:false};},
    define:function(elements,done){defineAllSlots(elements,done);},defined:function(){},
    signals:function(values){window.adsKeywords=values;PAGE_TYPE_PREFIXES=computePageTypePrefixes();PAGE_TYPE=PAGE_TYPE_PREFIXES.length?PAGE_TYPE_PREFIXES[PAGE_TYPE_PREFIXES.length-1]:'';var token=_adLifecycle.capture([]);googletag.cmd.push(function(){if(!_adLifecycle.valid(token))return;var replacements={};_adManagedKeywordKeys.forEach(function(key){replacements[key]=null;});Object.keys(values).forEach(function(key){replacements[key]=values[key];if(_adManagedKeywordKeys.indexOf(key)<0)_adManagedKeywordKeys.push(key);});replacements.page_type=PAGE_TYPE||null;googletag.setConfig({targeting:replacements});if(!_adLifecycle.valid(token))return;_adManagedKeywordKeys=Object.keys(values);applyImmediateTargeting();});},
    invalidate:function(){AD_CONDITIONAL_DECISIONS=Object.create(null);if(_adReady&&_adReady.managedRetire)_adReady.managedRetire();if(_takeOverSlot&&!_takeOver.closed&&!_adLifecycle.presentable(_takeOverSlot)){var hadFill=_takeOver.filled;closeTakeOver('business-context-changed');if(!hadFill)takeOverReleaseCodelessSuppression('business-context-changed');}},
    retire:function(id,slot){if(window.adSlots[id]!==slot)return;if(_adReady&&_adReady.managedRetire)_adReady.managedRetire([id]);if(typeof _adBidCache!=='undefined'&&_adBidCache.managedRetire)_adBidCache.managedRetire([id]);delete window.adSlots[id];delete _slotMeta[id];delete _slotState[id];delete _refreshCounts[id];delete _lastRefreshAt[id];delete _adLastRefreshSentAt[id];delete _adRefreshPending[id];delete _auctionLock[id];delete _adDiscovery.failed[id];if(id===STICKY_TARGET_ID||id===STICKY_TOP_TARGET_ID){var stickyState=id===STICKY_TARGET_ID?_sticky:_stickyTop;Object.keys(stickyState).forEach(function(key){if(/timer$/i.test(key)&&stickyState[key]!=null)clearTimeout(stickyState[key]);});if(id===STICKY_TARGET_ID)_sticky={everFilled:false,closed:false,currentH:0,timer:null,retryIdx:0};else _stickyTop={everFilled:false,closed:false,currentH:0,timer:null,retryIdx:0};}${input.bidViewability?.enabled?'if(_adViewability)_adViewability.managedRetire([slot]);':''}try{if(window.pbjs&&typeof pbjs.removeAdUnit==='function')pbjs.removeAdUnit(id);}catch(_){}},
    requested:function(id,count){_refreshCounts[id]=count;_adLastRefreshSentAt[id]=Date.now();delete _adRefreshPending[id];},
    documentStart:function(){installAdopsViewabilityTracking();${input.options.takeOver?.enabled?'initTakeOver();':''}},
    documentResume:function(){if(_adManagedFallbackReason!==null&&_adLifecycle.context()){var reason=_adManagedFallbackReason;_adManagedFallbackReason=null;takeOverReleaseCodelessSuppression(reason);}},
    prefetch:function(slot,lease,complete){if(!_adLifecycle.valid(lease)){complete(false);return;}var unit=adUnitFromCode(slot.getSlotElementId());if(!unit){complete(false);return;}_adReady.request(window.pbjs,{adUnits:[unit],timeout:getAdUnitTimeoutMs(unit.code),bidsBackHandler:function(){complete(true);},onManagedCancel:function(){complete(false);}});},
    rendered:function(id,event){var st=_slotState[id]||(_slotState[id]={});st.lastRenderEmpty=!!event.isEmpty;st.lastRenderSize=event.size||null;st.hasRenderedNonEmpty=!event.isEmpty;st.lastImpressionViewable=false;try{var info=event.slot.getResponseInformation();if(info)_slotMeta[id]={advertiserId:info.advertiserId,lineItemId:info.lineItemId,campaignId:info.campaignId};}catch(_){}},
    viewable:function(id){var st=_slotState[id]||(_slotState[id]={});st.lastImpressionViewable=true;},
    request:function(slots,lease,automatic,complete,preloaded){
      if(!_adLifecycle.valid(lease)){complete(false);return;}
      var units=slots.map(function(slot){return adUnitFromCode(slot.getSlotElementId());}).filter(Boolean);
      function dispatch(){if(!_adLifecycle.valid(lease)){complete(false);return;}googletag.cmd.push(function(){
        if(!_adLifecycle.valid(lease)){complete(false);return;}
        if(automatic)slots.forEach(function(slot){var id=slot.getSlotElementId(),rule=getAdUnitRefreshRule(id);_gamReporting.plan(slot,Math.max(rule.minSeconds,rule.minGapSeconds||0));_adRefreshPending[id]=slot;});
        try{_adReady.dispatch(googletag.pubads(),slots);complete(true);}catch(_){complete(false);}
      });}
      if(preloaded||!HAS_PREBID||!BIDDERS||!BIDDERS.length||!units.length){dispatch();return;}
      _adReady.request(window.pbjs,{adUnits:units,timeout:Math.max.apply(null,units.map(function(unit){return getAdUnitTimeoutMs(unit.code);})),bidsBackHandler:dispatch,onManagedCancel:function(){complete(false);}});
    }
  });\nAD_GEO_STATE.initialized=true;adGeoStart();\n`;
}
