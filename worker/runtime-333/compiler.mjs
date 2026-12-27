import {parse} from 'acorn';
import {compileRuntime332} from '../runtime-332/compiler.mjs';
import {browserSources} from '../../.generated/runtime-333-browser-source.mjs';
import {normalizeKeywordGate} from '../../shared/keyword-gate/settings.mjs';
import {compilationInput,rememberInput} from '../runtime-3191/identity.mjs';
export {idempotentStickyStyles} from '../runtime-332/compiler.mjs';

const literal=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
function once(source,before,after){if(source.split(before).length!==2)throw Error('3.33 expected one insertion boundary: '+before.trim());return source.replace(before,()=>after);}
function walk(node,visitor,ancestors=[]){
  if(!node||typeof node!=='object')return;
  visitor(node,ancestors);
  for(const value of Object.values(node))if(Array.isArray(value))value.forEach(child=>walk(child,visitor,[...ancestors,node]));else if(value&&typeof value==='object')walk(value,visitor,[...ancestors,node]);
}
const key=node=>node?.key?.name??node?.key?.value;
/** Only owned version labels change when the optional rule is disabled. */
function reprofile(source){
  const edits=[];let metadata=0,cache=0;
  walk(parse(source,{ecmaVersion:2015}),(node,parents)=>{
    if(node.type==='CallExpression'&&node.callee?.name==='initializeAdRuntimeMetadata'){
      const profile=node.arguments[1]?.elements?.[3];
      if(profile?.value!=='ad-runtime-3.32.0')throw Error('3.33 inherited metadata changed.');
      edits.push({start:profile.start,end:profile.end,text:literal('ad-runtime-3.33.0')});metadata++;
    }
    if(node.type==='Property'&&!node.computed&&key(node)==='version'&&node.value?.value==='3.32.0'&&parents.some(parent=>parent.type==='VariableDeclarator'&&parent.id?.name==='AD_BID_CACHE')){
      edits.push({start:node.value.start,end:node.value.end,text:literal('3.33.0')});cache++;
    }
    if(node.type==='Property'&&!node.computed&&key(node)==='runtimeVersion'&&node.value?.value==='3.32.0'&&parents.some(parent=>parent.type==='CallExpression'&&parent.callee?.property?.name==='defineProperty'&&['__AD_VIEWABILITY','__AD_FLOORS'].includes(parent.arguments[1]?.value)))edits.push({start:node.value.start,end:node.value.end,text:literal('3.33.0')});
  });
  if(metadata!==1||cache>1)throw Error('3.33 owned metadata is ambiguous.');
  for(const edit of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,edit.start)+edit.text+source.slice(edit.end);
  return source;
}

/** New explicit program; the rule never modifies an older runtime or package. */
export function compileRuntime333(input){
  if(input.core?.generatorProfileId!=='ad-runtime-3.33.0')throw Error('Key-value Prebid control requires the explicit 3.33 snapshot.');
  const settings=normalizeKeywordGate(input.keywordGate);
  const inherited={...input,core:{...input.core,generatorProfileId:'ad-runtime-3.32.0'}};
  const validated=compilationInput(input);rememberInput(inherited,validated.safeInput,validated.identity);
  const previous=compileRuntime332(inherited);let source=reprofile(previous.adsJs);
  if(settings.enabled){
    if(input.options.enablePrebid!==true)throw Error('Key-value Prebid control requires Prebid to be enabled.');
    const factory=browserSources.createKeywordPrebidGate;
    if(typeof factory!=='string')throw Error('3.33 canonical key-value controller is unavailable.');
    const setup=factory+'\n  var _adKeywordGate=createKeywordPrebidGate(window,'+literal(settings)+`,{
    restrict:function(){if(_adReady&&typeof _adReady.keywordDiscard==='function')_adReady.keywordDiscard();},
    automatic:function(slot){var id=slot&&slot.getSlotElementId&&slot.getSlotElementId();return !!(id&&_adRefreshPending[id]===slot);},
    cancelAutomatic:function(slot){var id=slot&&slot.getSlotElementId&&slot.getSlotElementId();if(id&&_adRefreshPending[id]===slot)delete _adRefreshPending[id];if(_gamReporting)_gamReporting.discard([slot]);if(id===STICKY_TARGET_ID)adKeywordRestoreStickyRetry();},
    sent:function(slot){if(slot&&slot.getSlotElementId&&slot.getSlotElementId()===STICKY_TARGET_ID)_sticky.keywordRetryDelayMs=null;}
  });
  try{if(!Object.prototype.hasOwnProperty.call(window,'__AD_KEYWORD_GATE'))Object.defineProperty(window,'__AD_KEYWORD_GATE',{value:Object.freeze({snapshot:_adKeywordGate.snapshot}),writable:false,configurable:false});}catch(_){}
`;
    source=once(source,'  var _gamReporting=createGamReporting({\n',setup+'  var _gamReporting=createGamReporting({\n    keywordGate:_adKeywordGate,\n');
    source=once(source,'  var _adReady=createAdReadiness(window,{\n','  var _adReady=createAdReadiness(window,{\n    keywordGate:_adKeywordGate,\n');
    source=once(source,'    whenConsent:whenConsent, prebid:prebid, request:request, targeting:targeting,\n',
      '    keywordDiscard:function(){if(options.discard)options.discard(Object.keys(targets));targets=Object.create(null);if(options.cacheConsent)options.cacheConsent(consent.ready,consent.epoch);},\n    whenConsent:whenConsent, prebid:prebid, request:request, targeting:targeting,\n');
    // Starting in the matching segment needs no library wait or identity setup.
    source=once(source,'  function prebid(fn, fallback) {\n','  function prebid(fn, fallback) {\n    if(options.keywordGate&&options.keywordGate.matches()){options.keywordGate.bypass();fallback();return;}\n');
    source=once(source,'    function check() {\n      var current = win.pbjs;','    function check() {\n      if(options.keywordGate&&options.keywordGate.matches()){options.keywordGate.bypass();finish(null,false);return;}\n      var current = win.pbjs;');
    const start='    whenConsent(function(){\n      var timeoutRecord=options.auctionTimeout.resolve(input);';
    source=once(source,start,`    whenConsent(function(){
      if(options.keywordGate&&options.keywordGate.matches()){
        if(options.discard)options.discard(codes);
        if(options.cacheConsent)options.cacheConsent(consent.ready,consent.epoch);
        options.keywordGate.bypass();
        if(typeof input.bidsBackHandler==='function')input.bidsBackHandler();
        return;
      }
      var keywordRevision=options.keywordGate?options.keywordGate.revision():0;
      var timeoutRecord=options.auctionTimeout.resolve(input);`);
    // Catch changes during a pending library wait, native hooks or response wait.
    source=once(source,'        if (settled) return; pb = readyPb;','        if (settled) return; pb = readyPb;\n        if(options.keywordGate&&options.keywordGate.matches()){finish(null,null,null,\'key-value-bypass\');return;}');
    source=once(source,'            if(options.placementUnits)next=Object.assign({},next,{adUnits:options.placementUnits(next.adUnits,input.adUnits)});\n',
      '            if(options.keywordGate&&options.keywordGate.matches()){finish(null,null,null,\'key-value-bypass\');return;}\n            if(options.placementUnits)next=Object.assign({},next,{adUnits:options.placementUnits(next.adUnits,input.adUnits)});\n');
    source=once(source,'            return pb.requestBids(Object.assign({},next,{bidsBackHandler:function(){\n',
      '            if(options.keywordGate&&(options.keywordGate.matches()||options.keywordGate.revision()!==keywordRevision)){finish(null,null,null,\'key-value-bypass\');return;}\n            return pb.requestBids(Object.assign({},next,{bidsBackHandler:function(){\n');
    const completed="        var completed = started && consent.ready && consent.epoch === epoch && id === auctionId && bids && typeof bids === 'object' && typeof timedOut === 'boolean';\n";
    source=once(source,completed,`        var keywordBypass=!!(options.keywordGate&&options.keywordGate.matches());
        if(keywordBypass){if(options.cacheConsent)options.cacheConsent(consent.ready,consent.epoch);options.keywordGate.discard();}
`+completed.replace('started &&','!keywordBypass && (!options.keywordGate||options.keywordGate.revision()===keywordRevision) && started &&'));
    source=once(source,'  function targeting(code) {\n','  function targeting(code) {\n    if(options.keywordGate&&options.keywordGate.matches())return {};\n');
    source=once(source,'      var expired = active.filter(function(slot){','      var keywordBypass=!!(options.keywordGate&&options.keywordGate.matches());\n      if(keywordBypass){active.forEach(function(slot){delete targets[options.code(slot)];});if(options.discard)options.discard(active.map(options.code));if(options.cacheConsent)options.cacheConsent(consent.ready,consent.epoch);}\n      var expired = active.filter(function(slot){');
    // Do not schedule an expired-cache replacement auction for the promo path.
    source=once(source,'      if (!retried && expired.length && options.unit) {','      if (!keywordBypass && !retried && expired.length && options.unit) {');
    source=once(source,'  function tryRefresh(id, slot, minGapSec){\n','  function tryRefresh(id, slot, minGapSec){\n  if(_adKeywordGate.pauseRefresh())return;\n');
    // Empty Sticky has a one-shot retry rather than the filled recurring timer.
    // Park that SAME step while paused; never consume retryIdx/gap deferrals.
    // A hidden-page resume can carry d=1ms, so park at the original step delay.
    source=once(source,'function scheduleStickyEmptyRetryDelay(delayMs){',`function adKeywordStickyRetryDelay(fallback){
  var index=Math.max(0,Number(_sticky.retryIdx||1)-1),saved=Number(STICKY_EMPTY_RETRY_DELAYS[index]);
  var rule=getAdUnitRefreshRule(STICKY_TARGET_ID),cadence=Math.max(Number(rule&&rule.minSeconds||30),Number(rule&&rule.minGapSeconds||0))*1000;
  return Math.max(1000,Number.isFinite(cadence)&&cadence>0?cadence:30000,Number.isFinite(saved)&&saved>0?saved:Number(fallback)||30000);
}
function adKeywordRestoreStickyRetry(){
  if(_sticky.closed||!(_sticky.keywordRetryDelayMs>0)||_sticky.emptyTimer||_sticky.emptyRemainingMs!=null)return;
  var delay=adKeywordStickyRetryDelay(_sticky.keywordRetryDelayMs);
  if(pageActive())scheduleStickyEmptyRetryDelay(delay);else _sticky.emptyRemainingMs=delay;
}
function scheduleStickyEmptyRetryDelay(delayMs){`);
    source=once(source,"    log('[STICKY] empty-retry after', d,'ms');\n    tryRefresh(STICKY_TARGET_ID, slot, 0);\n    adDeferStickyEmptyRetry();",`    if(_adKeywordGate.pauseRefresh()){
      scheduleStickyEmptyRetryDelay(adKeywordStickyRetryDelay(d));return;
    }
    _sticky.keywordRetryDelayMs=adKeywordStickyRetryDelay(d);
    log('[STICKY] empty-retry after', d,'ms');
    var keywordRetryQueued=tryRefresh(STICKY_TARGET_ID, slot, 0)===true;
    if(!keywordRetryQueued&&_adKeywordGate.pauseRefresh()){
      scheduleStickyEmptyRetryDelay(adKeywordStickyRetryDelay(d));return;
    }
    adDeferStickyEmptyRetry();`);
    // A queued automatic opportunity is checked before cap/schedule counters.
    source=once(source,'          var countedRefreshes=[],previousSendTimes=[];',
      '          allow=_adKeywordGate.filterAutomatic(allow);\n          if(!allow.length)return;\n          if(!_adKeywordGate.prepare(pa,allow,false))return;\n          var countedRefreshes=[],previousSendTimes=[];');
    // Targeting APIs can be reentrant. A final refusal must roll counters back
    // without throwing a fabricated native GPT error or retrying an ad request.
    source=once(source,'          try{return _gamReporting.send(orig,pa,allow,opts);}',`          try{
            var keywordResult=_gamReporting.send(orig,pa,allow,opts);
            if(keywordResult===_adKeywordGate.blocked){
              previousSendTimes.forEach(function(item){if(item.present)_adLastRefreshSentAt[item.id]=item.at;else delete _adLastRefreshSentAt[item.id];});
              countedRefreshes.forEach(function(item){_refreshCounts[item.id]=Math.max(0,(_refreshCounts[item.id]||0)-1);});
            }
            return keywordResult;
          }`);
    source=once(source,'  function send(original, service, list, options) {\n    var pending = [];',`  function send(original, service, list, options) {
    var keywordOwned=(list||[]).filter(function(slot){return config.owns(slot);});
    if(keywordOwned.length&&config.keywordGate){
      if(!config.keywordGate.prepare(service,keywordOwned,false))return config.keywordGate.blocked;
      if(config.keywordGate.matches())discard(keywordOwned);
    }
    var pending = [];`);
    source=once(source,'        var prebid = config.prebid(slot);','        var prebid = config.prebid(slot) && !(config.keywordGate&&config.keywordGate.matches());');
    const native='      var result = pageRequestMarker ? pageRequestMarker.dispatch(original,service,list,options) : original.call(service, list, options);';
    source=once(source,native,`      var keywordNative=original;
      if(keywordOwned.length&&config.keywordGate)keywordNative=function(finalList,finalOptions){
        if(config.keywordGate.matches()){
          discard(keywordOwned);
          keywordOwned.forEach(function(slot){var values=clearValues();var s=state(slot);if(s.sent>1)values.refresh_policy='gam_only';set(slot,values);});
        }
        if(!config.keywordGate.prepare(service,keywordOwned,true))return config.keywordGate.blocked;
        var keywordNativeResult=original.call(service,finalList,finalOptions);
        config.keywordGate.sent(keywordOwned);
        return keywordNativeResult;
      };
      var result = pageRequestMarker ? pageRequestMarker.dispatch(keywordNative,service,list,options) : keywordNative.call(service, list, options);
      if(config.keywordGate&&result===config.keywordGate.blocked){
        try{metrics.rollback(service,measurement);}catch(_){}
        pending.forEach(function(item){
          item.state.sent--;var values=clearValues();
          values.refresh_count=String(Math.max(0,item.state.sent-1));values.refresh_bucket=null;values.refresh_interval=null;values.refresh_policy=null;set(item.slot,values);
        });
        return result;
      }`);
    source=once(source,'    reportingPrebid:function(code){var unit=', '    reportingPrebid:function(code){if(_adKeywordGate.matches())return false;var unit=');
  }
  parse(source,{ecmaVersion:2015});
  return {...previous,adsJs:source,adsMinJs:source,patches:[...previous.patches,settings.enabled?
    '3.33.0: an explicit exact publisher key-value rule skips owned Prebid demand and cached targeting while retaining consent-gated GAM; current managed-key targeting replaces old values at dispatch and matching automatic refresh pauses when selected':
    '3.33.0: key-value Prebid control is OFF; inherited delivery adds no keyword gate or refresh policy']};
}
