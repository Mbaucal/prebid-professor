/** Public protocol for newly generated neutral publisher packages. */
export const PUBLIC_RUNTIME_ID_PREFIX = 'ad-runtime-';
export const PUBLIC_STARTUP_FLAG = '__AD_RUNTIME_STARTED';
export const PUBLIC_EXISTING_RUNTIME_MARKER = 'ADS_BUILD_TS';
export const PUBLIC_RUNTIME_GLOBALS = Object.freeze({
  runtimeStarted: PUBLIC_STARTUP_FLAG,
  abLoader: '__AD_AB_LOADER',
  experimentOwner: '__AD_EXPERIMENT_OWNER',
  experiments: '__AD_EXPERIMENTS',
  runtimeDiagnostics: '__AD_RUNTIME_DIAGNOSTICS',
  gamMeasurement: '__AD_GAM_MEASUREMENT',
  bidCache: '__AD_BID_CACHE',
  readiness: '__AD_READINESS',
  overlayAuction: '__AD_OVERLAY_AUCTION',
  abDebug: '__AD_AB_DEBUG',
});
export const PUBLIC_RUNTIME_ELEMENT_PROPERTIES = Object.freeze({
  lazyWired: '__AD_LAZY_WIRED',
  initialAtf: '__AD_INITIAL_ATF',
});
export const PUBLIC_CACHE_OWNER = 'ad-cache-managed-v1';
export const PUBLIC_TAKEOVER_STORAGE_PREFIX = 'ad:takeover:';
export const PUBLIC_AB_LOADER_VERSION = '1.5.0';
export const PUBLIC_AB_CONFIG_SCHEMA = 'ad-ab-loader-config-1';
export const PUBLIC_AB_TEST_SCHEMA = 'ad-ab-test-1';
export const PUBLIC_AB_MEASUREMENT_KIND = 'ad-ab-memory-measurement';
export const PUBLIC_AB_MEASUREMENT_PREVIEW_KIND = 'ad-ab-memory-preview';
export const PUBLIC_AB_QA_PARAMETER = 'ad_variant';
export const PUBLIC_AB_TRUSTED_TYPES_POLICY = 'ad-ab-loader';
export const PUBLIC_AB_CONFIG_PLACEHOLDER = '__AD_AB_CONFIG__';

/** Hoisted into new publisher scripts verbatim; reads no marker accessor. */
export const PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE = `function existingAdRuntime(root) {
  try {
    var names = ['ADS_BUILD_TS', 'ADOPS_RELEASE', 'ADOPS_SITE_ID', 'ADOPS_GENERATOR_PROFILE'], values = [];
    for (var i = 0; i < names.length; i++) {
      var property = Object.getOwnPropertyDescriptor(root, names[i]);
      if (!property || !Object.prototype.hasOwnProperty.call(property, 'value')) return null;
      values.push(property.value);
    }
    if (typeof values[0] !== 'string' || !/^\\d{8}_\\d{6}$/.test(values[0]) || values[1] !== values[0]) return null;
    if (typeof values[2] !== 'string' || !values[2] || values[2].length > 128 || /[\\u0000-\\u001f\\u007f]/.test(values[2])) return null;
    if (typeof values[3] !== 'string' || !values[3] || values[3].length > 256 || /[\\u0000-\\u001f\\u007f]/.test(values[3])) return null;
    return {stamp: values[0], release: values[1], site: values[2], profile: values[3]};
  } catch (_) { return null; }
}`;
