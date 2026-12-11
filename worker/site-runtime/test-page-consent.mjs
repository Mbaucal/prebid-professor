/** Diagnostic driver only: never import from runtime, generator or saved-kit code. */
const receipts = new WeakSet();
const mainTestPath = /^\/api\/publishers\/[a-z0-9][a-z0-9-]{0,97}\/builtin-releases\/builtin-release-[a-f0-9]{64}\/test-page$/;
const isolatedTestPath = /^\/test-api\/site-test-page\/builtin-draft-[a-f0-9]{64}$/;

export function installManualTestConsent(win, explicitlyRequested) {
  if (explicitlyRequested !== true) throw new TypeError('Choose the CMP test override explicitly before starting.');
  const path = win?.location?.pathname;
  if (!win || win.top !== win || win.origin !== 'null' ||
      !(mainTestPath.test(path) || isolatedTestPath.test(path)) ||
      win.document?.querySelectorAll('[data-manual-gam-test-page]').length !== 1) {
    throw new Error('The CMP test override is available only on an isolated saved-package test page.');
  }
  if (typeof win.__tcfapi !== 'undefined') throw new Error('A CMP API already exists. Restart without the test override.');
  let serial = 0;
  const listeners = new Set();
  const snapshot = listenerId => ({cmpStatus:'loaded',eventStatus:'tcloaded',gdprApplies:false,tcString:'',...(listenerId ? {listenerId} : {})});
  const api = (command, _version, callback, parameter) => {
    if (typeof callback !== 'function') return;
    if (command === 'ping') callback({cmpLoaded:true,cmpStatus:'loaded',gdprApplies:false,apiVersion:'2.2'}, true);
    else if (command === 'getTCData') callback(snapshot(), true);
    else if (command === 'addEventListener') { const id = ++serial; listeners.add(id); callback(snapshot(id), true); }
    else if (command === 'removeEventListener') callback(listeners.delete(parameter), true);
    else callback(null, false);
  };
  Object.defineProperty(win, '__tcfapi', {value:api,writable:false,configurable:false});
  const receipt = Object.freeze({scope:'test-page-only',synthetic:true,publisherConsentVerified:false});
  receipts.add(receipt);
  return receipt;
}

export function manualTestConsentReport(requested, receipt) {
  const active = !!receipt && receipts.has(receipt);
  return {requested:requested === true,active,mode:active ? 'test-page-only-override' : 'publisher-cmp',synthetic:active,publisherConsentVerified:false};
}
