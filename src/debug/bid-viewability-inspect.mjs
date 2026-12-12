// Passive, self-contained command. The protocol is a collision contract, not an
// authentication boundary against other JavaScript in the publisher page.
export function inspectBidViewability() {
  function own(object, key) {
    try {
      if (!object || !['object', 'function'].includes(typeof object)) return undefined;
      const descriptor = Object.getOwnPropertyDescriptor(object, key);
      return descriptor && 'value' in descriptor ? descriptor.value : undefined;
    } catch { return undefined; }
  }
  const bool = value => typeof value === 'boolean' ? value : null;
  const count = value => Number.isSafeInteger(value) && value >= 0 ? value : null;
  const choice = (value, choices) => typeof value === 'string' && choices.includes(value) ? value : null;
  const code = value => typeof value === 'string' && /^[A-Za-z][A-Za-z0-9_.:-]{0,79}$/.test(value) ? value : null;
  function list(value, project) {
    if (!Array.isArray(value)) return [];
    const length = count(own(value, 'length'));
    const result = [];
    for (let index = 0; index < Math.min(length || 0, 50); index++) result.push(project(own(value, String(index))));
    return result;
  }
  const reasons = ['gpt-observation-unavailable', 'slot-history-unobserved', 'slot-definition-repeated',
    'slot-limit', 'prebid-instance-replaced', 'module-instance-replaced', 'module-initialization-refused',
    'module-unavailable', 'admission-refused', 'consent-invalidation-failed', 'consent-changed', 'stopped',
    'slot-replaced', 'ambiguous-bid-identity', 'slot-unproven', 'slot-capacity', 'unknown-slot-history',
    'slot-code-changed', 'multiple-prepares-before-request', 'ambiguous-prior-unviewed-cycle',
    'unprepared-request', 'requested', 'render-lifetime-invalidated', 'multiple-native-render-begins',
    'native-begin-unproven', 'multiple-native-frames', 'native-frame-unproven', 'native-frame-created',
    'native-success-unproven', 'native-render-succeeded', 'native-render-failed', 'sender-error',
    'gpt-api-unavailable', 'prepare-error', 'bid-already-notified', 'viewability-unproven-or-denied',
    'local-viewability-event', 'notification-interrupted'];
  function event(value, native) {
    const result = {reason: choice(own(value, 'reason'), reasons), code: code(own(value, native ? 'position' : 'code'))};
    if (native) {
      result.generation = count(own(value, 'generation'));
      for (const key of ['localEventEmitted', 'callbackDelegated', 'callbackAvailable', 'trackersEnabled', 'deferredBillingDelegated', 'interrupted']) result[key] = bool(own(value, key));
    }
    return result;
  }
  const report = {schemaVersion: 1, scope: 'entire-page', status: 'unavailable', runtimeVersion: null,
    enabled: null, available: null, phase: null, firePixels: null, events: [], native: null,
    notes: ['Reads existing local diagnostics only; does not start feedback, auctions, trackers or requests.',
      'Local events and delegated callbacks do not confirm SSP receipt, reporting or revenue.',
      'Tracking pixels OFF does not guarantee zero bidder callback or deferred-billing requests.',
      'The page protocol is a collision contract, not an authentication boundary.']};
  const owner = own(window, '__AD_VIEWABILITY');
  const read = own(owner, 'snapshot');
  const runtimeVersion = own(owner, 'runtimeVersion');
  if (own(owner, 'protocol') === 'ad-viewability-runtime-1' && ['3.31.0', '3.32.0', '3.33.0', '3.35.0', '3.35.1', '3.35.2', '3.35.3', '3.35.4', '3.36.0', '3.36.1'].includes(runtimeVersion) && typeof read === 'function') {
    try {
      const snapshot = Reflect.apply(read, owner, []);
      if (own(snapshot, 'schemaVersion') === 1) {
        report.status = 'available'; report.runtimeVersion = runtimeVersion;
        for (const key of ['enabled', 'available', 'firePixels']) report[key] = bool(own(snapshot, key));
        report.phase = choice(own(snapshot, 'phase'), ['waiting', 'disabled', 'module-unavailable', 'observing', 'stopped']);
        report.events = list(own(snapshot, 'events'), value => event(value, false));
        const native = own(snapshot, 'native');
        const nativeProtocol=own(native, 'protocol');
        if ((nativeProtocol === 'ad-viewability-1' || ['3.35.0','3.35.1','3.35.2','3.35.3','3.35.4','3.36.0','3.36.1'].includes(runtimeVersion) && nativeProtocol === 'ad-viewability-2') && own(native, 'prebidVersion') === '11.34.0') {
          const projected = {protocol: nativeProtocol, prebidVersion: '11.34.0', counts: {}, events: []};
          for (const key of ['active', 'stopped', 'gptReady', 'supported', 'firePixels', ...(nativeProtocol==='ad-viewability-2'?['suspended']:[])]) projected[key] = bool(own(native, key));
          for (const key of ['retainedBids', 'retainedSlots']) projected[key] = count(own(native, key));
          const counters = own(native, 'counts');
          for (const key of ['bidResponses', 'requests', 'nativeFrames', 'notifyAttempts', 'localEvents', 'callbackDelegations', 'availableCallbackDelegations', 'trackerDelegations', 'deferredBillingDelegations', 'interrupted']) projected.counts[key] = count(own(counters, key));
          projected.events = list(own(native, 'events'), value => event(value, true));
          report.native = projected;
        }
      } else report.status = 'unsupported-snapshot';
    } catch { report.status = 'snapshot-error'; }
  }
  console.group('[Ad runtime] Bid viewability inspect');
  console.log(report); console.groupEnd();
  try { if (typeof copy === 'function') copy(JSON.stringify(report, null, 2)); } catch { /* report remains available in Console */ }
  return report;
}
export const bidViewabilityInspectCommand = '(' + inspectBidViewability.toString() + ')();';
