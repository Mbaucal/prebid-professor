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
