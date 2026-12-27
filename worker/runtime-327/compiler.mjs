import {parse} from 'acorn';
import {compileRuntime326} from '../runtime-326/compiler.mjs';
import {once} from '../runtime-3161/compiler.mjs';
import {browserSources} from '../../.generated/runtime-327-browser-source.mjs';
export {idempotentStickyStyles} from '../runtime-326/compiler.mjs';

/** Request observation only, at the inherited final native GPT boundary. */
export function compileRuntime327(input) {
  const previous=compileRuntime326(input);
  let source=once(previous.adsJs,'function createGamReporting(config) {',browserSources.createGamPageRequestMarker+'\nfunction createGamReporting(config) {');
  source=once(source,'  var metrics = createTesseraRequestMetrics(window, config);',
    '  var metrics = createTesseraRequestMetrics(window, config);\n'+
    '  var pageRequestMarker=null;\n'+
    '  try { pageRequestMarker=createGamPageRequestMarker(window,{owns:config.owns,countable:config.pageRequestCountable}); } catch (_) {}\n'+
    '  try { window.__AD_PAGE_REQUEST={snapshot:function(){return pageRequestMarker?pageRequestMarker.snapshot():{schemaVersion:1,claimed:false,phase:"unavailable",initFailed:true,coverage:"unknown",serverReceipt:false};}}; } catch (_) {}');
  source=once(source,'  var _gamReporting=createGamReporting({\n',
    '  var _gamReporting=createGamReporting({\n'+
    '    pageRequestCountable:function(slot){if(!slot||slot===_takeOverSlot||slot===_takeOverCodelessGuardSlot)return false;var code=slot.getSlotElementId();return code!=="Interstitial"&&(!TESSERA_OVERLAY||code!==TESSERA_OVERLAY.code);},\n');
  source=once(source,'      var result = original.call(service, list, options);\n      try { metrics.commit(measurement); }',
    '      var result = pageRequestMarker ? pageRequestMarker.dispatch(original,service,list,options) : original.call(service, list, options);\n      try { metrics.commit(measurement); }');
  source=once(source,"if(k==='geo_country'||k==='aq_bid_origin'||k==='aq_first_request'||k==='aq_consent_wait')return;",
    "if(k==='geo_country'||k==='aq_bid_origin'||k==='aq_first_request'||k==='aq_consent_wait'||k==='aq_page_request')return;");
  source=once(source,'setPage(service, {aq_bid_origin:null, aq_first_request:first.navigation, aq_consent_wait:first.consent});',
    'setPage(service, {aq_bid_origin:null, aq_page_request:null, aq_first_request:first.navigation, aq_consent_wait:first.consent});');
  source=once(source,'setPage(service, {aq_bid_origin:null, aq_first_request:null, aq_consent_wait:null});',
    'setPage(service, {aq_bid_origin:null, aq_page_request:null, aq_first_request:null, aq_consent_wait:null});');
  parse(source,{ecmaVersion:2015});
  return {...previous,adsJs:source,adsMinJs:source,patches:[...previous.patches,
    '3.27.0: one document-owned initial attempt is marked at most once and cleared after the native call; cancellation may omit it, with unknown coverage; no new ad or collector request',
    '3.27.0: marker is slot scoped and reserved from publisher keywords; failed measurement preserves the original delivery and exposes bounded diagnostics']};
}
