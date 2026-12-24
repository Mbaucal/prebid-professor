import {createAdViewabilityEngine} from './native-engine.mjs';

export const AD_VIEWABILITY_LIFECYCLE_SOURCE = `// Private native lifecycle bridge. Construction installs no observer or sender.
let engine = null;
export function installAdViewabilityEngine(value) {
  if (engine && engine !== value) return false;
  engine = value;
  return true;
}
export function beginAdViewabilityRender(doc, bid, adId) {
  try { return engine ? engine.beginRender(doc, bid, adId) : null; } catch (_) { return null; }
}
export function adViewabilityFrameCreated(token, frame) {
  try { if (engine && token) engine.frameCreated(token, frame); } catch (_) {}
}
export function adViewabilityCommentCreated(token, node) {
  try { if (engine && token) engine.commentCreated(token, node); } catch (_) {}
}
`;

/** Compiled with the exact reviewed native core, never a global API monkey-patch. */
export function nativeAdViewabilityModuleSource() {
  return `import {getGlobal} from '../src/prebidGlobal.js';
import {config} from '../src/config.js';
import * as events from '../src/events.js';
import {EVENTS} from '../src/constants.js';
import adapterManager, {gdprDataHandler} from '../src/adapterManager.js';
import {GDPR_GVLIDS} from '../src/consentHandler.js';
import {ACTIVITY_REPORT_ANALYTICS} from '../src/activities/activities.js';
import {MODULE_TYPE_BIDDER} from '../src/activities/modules.js';
import {activityParams} from '../src/activities/activityParams.js';
import {isActivityAllowed} from '../src/activities/rules.js';
import {ACTIVE_RULES, reportAnalyticsRule, adViewabilityTcfInstalled} from './tcfControl.js';
import {fireViewabilityPixels} from '../libraries/bidViewabilityPixels/index.js';
import {installAdViewabilityEngine} from '../libraries/adViewability401/lifecycle.js';

${createAdViewabilityEngine.toString()}

function currentNativeConsent() {
  try {
    const value = gdprDataHandler.getConsentData();
    if (!gdprDataHandler.enabled || !gdprDataHandler.ready || !adViewabilityTcfInstalled() || !ACTIVE_RULES.purpose[7] ||
        !value || typeof value.gdprApplies !== 'boolean') return {known:false,key:null,data:null};
    if (value.gdprApplies && (typeof value.consentString !== 'string' || !value.consentString || value.consentString.length > 65536)) return {known:false,key:null,data:null};
    // Private ephemeral equality key only; never projected to diagnostics or storage.
    const key = value.gdprApplies ? JSON.stringify([true,value.consentString || '',value.addtlConsent || '']) : '[false]';
    return {known:true,key,data:value};
  } catch (_) { return {known:false,key:null,data:null}; }
}

function reportingAllowed(bid) {
  try {
    const nativeConsent = currentNativeConsent(), value = nativeConsent.data;
    const alias = bid.bidder;
    if (!nativeConsent.known || bid.source !== 'client' || typeof alias !== 'string' || !adapterManager.getBidAdapter(alias)) return false;
    const params = activityParams(MODULE_TYPE_BIDDER,alias);
    if (typeof bid.adapterCode === 'string' && bid.adapterCode !== alias) return false;
    if (value.gdprApplies) {
      const mapping = config.getConfig('gvlMapping');
      const explicit = mapping && Object.prototype.hasOwnProperty.call(mapping,alias) ? mapping[alias] : null;
      const registered = GDPR_GVLIDS.get(alias)?.modules?.[MODULE_TYPE_BIDDER];
      const gvl = explicit ?? registered;
      if (!Number.isSafeInteger(gvl) || gvl <= 0) return false;
    }
    // Feedback uses the intersection of native TCF P7 and the activity policy.
    // This intentionally does not override TCF denial using a higher-priority allow rule.
    if (reportAnalyticsRule(params)?.allow === false) return false;
    return isActivityAllowed(ACTIVITY_REPORT_ANALYTICS,params) === true;
  } catch (_) { return false; }
}

function notifyNativeBidViewable(bid,firePixels,stillAllowed) {
  const facts = {localEventEmitted:false,callbackDelegated:false,callbackAvailable:false,
    trackersEnabled:false,deferredBillingDelegated:false,interrupted:false};
  const permitted = () => { const allowed = stillAllowed(); if (!allowed) facts.interrupted = true; return allowed; };
  try {
    if (!permitted()) return facts;
    if (firePixels === true) { facts.trackersEnabled = true; fireViewabilityPixels(bid); }
    const recipient = bid.adapterCode || bid.bidder;
    facts.callbackAvailable = typeof adapterManager.getBidAdapter(recipient)?.getSpec?.()?.onBidViewable === 'function';
    if (!permitted()) return facts;
    facts.callbackDelegated = true;
    adapterManager.callBidViewableBidder(recipient,bid);
    if (!permitted()) return facts;
    if (bid.deferBilling) { facts.deferredBillingDelegated = true; adapterManager.triggerBilling(bid); }
    if (!permitted()) return facts;
    events.emit(EVENTS.BID_VIEWABLE,bid); facts.localEventEmitted = true;
  } catch (_) { facts.interrupted = true; }
  return facts;
}

const pb = getGlobal();
try {
  if (!Object.getOwnPropertyDescriptor(pb,'adViewability')) {
    const engine = createAdViewabilityEngine({win:window,events,eventTypes:EVENTS,
      getNativeConsent:currentNativeConsent,policy:reportingAllowed,notify:notifyNativeBidViewable});
    if (installAdViewabilityEngine(engine)) Object.defineProperty(pb,'adViewability',{
      value:engine.publicApi,writable:false,configurable:false,enumerable:false
    });
  }
} catch (_) {}
`;
}
