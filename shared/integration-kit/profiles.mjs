/** Mutable application policy. Frozen generators keep their own immutable kit builders. */
import {validateAdUnitCode} from '../gam/ad-unit-code.mjs';
const profiles = Object.freeze([
  Object.freeze({id: 'ad-runtime-3.34.0', version: '3.34.0', kitVersion: 1, demand: 'gam'}),
  Object.freeze({id: 'ad-runtime-3.34.1', version: '3.34.1', kitVersion: 2, demand: 'gam'}),
  Object.freeze({id: 'ad-runtime-3.35.0', version: '3.35.0', kitVersion: 2, demand: 'full'}),
  Object.freeze({id: 'ad-runtime-3.35.1', version: '3.35.1', kitVersion: 2, demand: 'full'}),
  Object.freeze({id: 'ad-runtime-3.35.2', version: '3.35.2', kitVersion: 2, demand: 'full'}),
  Object.freeze({id: 'ad-runtime-3.35.3', version: '3.35.3', kitVersion: 2, demand: 'full'}),
  Object.freeze({id: 'ad-runtime-3.35.4', version: '3.35.4', kitVersion: 2, demand: 'full'}),
  Object.freeze({id: 'ad-runtime-3.36.0', version: '3.36.0', kitVersion: 3, demand: 'full'}),
  Object.freeze({id: 'ad-runtime-3.36.1', version: '3.36.1', kitVersion: 3, demand: 'full'}),
]);
export const INTEGRATION_KIT_FORMATS = Object.freeze(['html', 'react', 'both']);
export function normalizeIntegrationKitFormat(value) {
  if (value === undefined) return 'both';
  if (!INTEGRATION_KIT_FORMATS.includes(value)) throw new TypeError('Choose HTML, React or both for the integration kit.');
  return value;
}
/** Classification is not pin validation: storage must also verify registered source and capabilities. */
export function integrationRuntimeProfile(pin) {
  return profiles.find(profile => profile.id === pin?.runtimeId && profile.version === pin?.runtimeVersion) ?? null;
}
export function isManagedIntegrationRuntime(pin) { return integrationRuntimeProfile(pin) !== null; }
/** Empty display handoffs need the exact saved document-owned format inventory. */
export function hasManagedDocumentOnlyInventory(config, profile) {
  if (profile?.demand !== 'full') return false;
  const rows=config?.managedDisplay?.documentUnits,expected=[],code=config?.adPosition?.code;
  if (!Array.isArray(rows) || !rows.length) return false;
  if (code !== undefined && code !== null) {
    if (validateAdUnitCode(code).length || config.options?.takeOver?.enabled !== true || config.options.takeOver.adUnitCode !== code) return false;
    expected.push({id:code,format:'takeover'});
  }
  if (config.options?.takeOver?.enabled === true) expected.push({id:'Interstitial',format:'interstitial-fallback'});
  return expected.length > 0 && new Set(expected.map(row=>row.id)).size === expected.length && JSON.stringify(rows) === JSON.stringify(expected);
}
export function expectedIntegrationKitFiles(value) {
  const format = normalizeIntegrationKitFormat(value);
  return ['integration/README.txt', 'integration/manifest.json',
    'integration/shared/ad-runtime-loader.js', 'integration/shared/ad-runtime-loader.d.ts',
    ...(format === 'html' || format === 'both' ? ['integration/html/index.html'] : []),
    ...(format === 'react' || format === 'both' ? ['integration/react/AdRuntime.tsx', 'integration/react/Example.tsx', 'integration/react/README.txt'] : [])].sort();
}
export function managedPackageInventory(runtime, format, {prebidEnabled = false, includeManifest = true} = {}) {
  const profile = integrationRuntimeProfile(runtime);
  if (!profile) return null;
  if (typeof prebidEnabled !== 'boolean' || (profile.demand === 'gam' && prebidEnabled)) throw new TypeError('This integration package does not support the selected Prebid mode.');
  return ['README.txt', 'ads.js', 'ads.min.js', 'config.json', 'div-export.csv', 'gam-reporting.json',
    'implementation.html', 'min-height.css', 'sticky.css', ...expectedIntegrationKitFiles(format),
    ...(profile.demand === 'full' ? ['deals-plan.json'] : []), ...(prebidEnabled ? ['prebid.js'] : []),
    ...(includeManifest ? ['manifest.json'] : [])].sort();
}
