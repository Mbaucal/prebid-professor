/** TEST ONLY: compile solely into the separately flagged native QA artifact. */
import {getGlobal} from '../src/prebidGlobal.js';
import {config} from '../src/config.js';
import {gdprDataHandler, GDPR_GVLIDS} from '../src/consentHandler.js';
import {activityParams} from '../src/activities/activityParams.js';
import {isActivityAllowed, registerActivityControl} from '../src/activities/rules.js';
import {MODULE_TYPE_BIDDER, MODULE_TYPE_ANALYTICS} from '../src/activities/modules.js';
import {ACTIVITY_REPORT_ANALYTICS} from '../src/activities/activities.js';
import {setEnforcementConfig, getGvlid, reportAnalyticsRule, uninstall} from './tcfControl.js';
import adapterManager from '../src/adapterManager.js';
import {registerBidder} from '../src/adapters/bidderFactory.js';
import * as events from '../src/events.js';
import {EVENTS} from '../src/constants.js';

const log = [], responses = new WeakMap();
let onNextViewable = null, onNextRender = null, onNextPolicy = null;
const record = value => { log.push(value); if (log.length > 200) log.shift(); };
const identity = bid => ({adId: bid.adId, auctionId: bid.auctionId,
  requestId: bid.requestId, bidder: bid.bidder, adapterCode: bid.adapterCode,
  adUnitCode: bid.adUnitCode});
function applyAction(action, bid) {
  if (action?.consent !== undefined) gdprDataHandler.setConsentData(action.consent);
  if (action?.uninstall === true) uninstall();
  if (action?.identity && bid) {
    for (const key of ['adId', 'auctionId', 'requestId', 'bidder', 'adapterCode', 'adUnitCode', 'deferBilling']) {
      if (Object.hasOwn(action.identity, key)) bid[key] = action.identity[key];
    }
  }
}

events.on(EVENTS.BID_RESPONSE, bid => {
  const proof = identity(bid);
  responses.set(bid, proof);
  record({type: 'bidResponse', ...proof});
});
events.on(EVENTS.AD_RENDER_SUCCEEDED, event => {
  const captured = responses.get(event.bid), current = identity(event.bid);
  record({type: 'adRenderSucceeded', adId: event.adId,
    nativeObjectIsResponseObject: captured !== undefined,
    identityUnchanged: captured !== undefined && Object.keys(captured).every(key => captured[key] === current[key]),
    docAvailable: event.doc != null, ...current});
});

registerBidder({
  code: 'qaFeedback401',
  gvlid: 69,
  supportedMediaTypes: ['banner'],
  isBidRequestValid: () => true,
  buildRequests(bids) {
    return {method: 'POST', url: 'https://bid401.example.invalid/bid',
      data: JSON.stringify({ids: bids.map(bid => bid.bidId), currency: bids[0]?.params?.currency || 'EUR'})};
  },
  interpretResponse(response, request) {
    const data = JSON.parse(request.data);
    return data.ids.map(requestId => ({requestId, cpm: 1.25, creativeId: 'qa-creative-401',
      width: 300, height: 250, currency: data.currency, netRevenue: true, ttl: 600,
      ad: '<div data-native401="creative" style="width:300px;height:250px">Synthetic native bid</div>',
      eventtrackers: [
        {event: 1, method: 1, url: 'https://track401.example.invalid/bill'},
        {event: 2, method: 1, url: 'https://track401.example.invalid/view.png'},
        {event: 2, method: 2, url: 'https://track401.example.invalid/view.js'},
      ]}));
  },
  onBidViewable(bid) {
    record({type: 'adapterViewable', ...identity(bid)});
    const action = onNextViewable;
    onNextViewable = null;
    applyAction(action, bid);
  },
  onAdRenderSucceeded(bid) {const action=onNextRender;onNextRender=null;applyAction(action,bid);},
  onBidBillable(bid) { record({type: 'adapterBillable', ...identity(bid)}); },
});

function policy(code, componentType = MODULE_TYPE_BIDDER) {
  const params = activityParams(componentType, code);
  const cd = gdprDataHandler.getConsentData();
  const gvl = GDPR_GVLIDS.get(code);
  return {params, allowed: isActivityAllowed(ACTIVITY_REPORT_ANALYTICS, params),
    directTcfAllowed: reportAnalyticsRule(params)?.allow !== false,
    bidderGvl: gvl.modules[MODULE_TYPE_BIDDER] ?? null,
    analyticsGvl: gvl.modules[MODULE_TYPE_ANALYTICS] ?? null,
    resolvedGvl: getGvlid(componentType, code) ?? null,
    enabled: gdprDataHandler.enabled, ready: gdprDataHandler.ready,
    scope: cd?.gdprApplies === true ? 'applies' : cd?.gdprApplies === false ? 'does-not-apply' : 'unknown'};
}

getGlobal().viewability401Qa = Object.freeze({
  protocol: 'TEST-ONLY-ad-viewability-401',
  policy,
  configurePolicy(options = {}) {
    setEnforcementConfig({gdpr: {defaultLegalBasis: {purposes: [1, 2, 4, 7],
      legIntPurposes: [], flexiblePurposes: [], specialFeatures: []},
      rules: [{purpose: 'measurement', enforcePurpose: true, enforceVendor: true,
        vendorExceptions: [], ...options}]}});
  },
  setConsent(data, enabled = true) {
    if (enabled) gdprDataHandler.enable();
    gdprDataHandler.setConsentData(data);
  },
  registerGvl(type, code, id) { GDPR_GVLIDS.register(type, code, id); },
  addActivityRule(allow, priority = 10) {
    return registerActivityControl(ACTIVITY_REPORT_ANALYTICS, 'QA401', () => ({allow}), priority);
  },
  setMapping(mapping) { config.setConfig({gvlMapping: mapping}); },
  uninstallTcf: uninstall,
  log: () => log.map(value => ({...value})),
  clearLog: () => { log.length = 0; },
  mutateOnNextViewable(action) { onNextViewable = action; },
  mutateOnNextRender(action) { onNextRender = action; },
  mutateOnNextPolicy(action, code = 'qaFeedback401') {
    onNextPolicy = action;
    adapterManager.registerAnalyticsAdapter({code, adapter:{enableAnalytics() {},gvlid() {
      const action = onNextPolicy;onNextPolicy = null;
      if(action)record({type:'policyMutation',code});
      applyAction(action);
      return 69;
    }}});
  },
  callbackAvailable(code) { return typeof adapterManager.getBidAdapter(code)?.getSpec?.().onBidViewable === 'function'; },
});
