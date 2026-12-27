import { isHtml341Runtime } from '../../shared/runtime-html/artifact-profile.mjs';

const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const same = (left, right) => JSON.stringify(left) === JSON.stringify(right);
const sha256 = /^[a-f0-9]{64}$/;
const requireThat = (value, message) => { if (!value) throw Error(message); };
const invalid = 'The selected saved package metadata is incomplete or inconsistent. Reopen its saved package.';

/** Capabilities select the saved handoff protocol, never a newer site preference. */
export function savedExportProfile(config) {
  requireThat(record(config), invalid);
  const runtime = config.runtime;
  const legacy = { cmp: false, selfOwnedSdk: false, runtimeVersion: typeof runtime?.runtimeVersion === 'string' ? runtime.runtimeVersion : null, prebidEnabled: null };
  if (runtime === undefined || runtime === null) return legacy;
  requireThat(record(runtime), invalid);
  const capabilities = runtime.capabilities;
  const validCapabilities = Array.isArray(capabilities) && capabilities.every(value => typeof value === 'string') &&
    new Set(capabilities).size === capabilities.length;
  const cmp = validCapabilities && capabilities.includes('consent-lifecycle');
  const selfOwnedSdk = validCapabilities && capabilities.includes('native-sdk-bootstrap');
  // A damaged known HTML pin or bootstrap must not silently become legacy tags.
  if (!cmp && !selfOwnedSdk && !isHtml341Runtime(runtime) && config.nativeBootstrap == null) return legacy;
  requireThat(validCapabilities && cmp && runtime.schemaVersion === 1 && runtime.configSchemaVersion === 1 &&
    typeof runtime.runtimeVersion === 'string' && /^\d+\.\d+\.\d+(?:[-+][A-Za-z0-9._-]+)?$/.test(runtime.runtimeVersion) &&
    runtime.runtimeId === 'ad-runtime-' + runtime.runtimeVersion && sha256.test(runtime.runtimeSha256 ?? '') &&
    config.schemaVersion === 1 && typeof config.options?.enablePrebid === 'boolean', invalid);
  return { cmp: true, selfOwnedSdk, runtimeVersion: runtime.runtimeVersion, prebidEnabled: config.options.enablePrebid };
}

/** Metadata check; callers also verify the actual config/handoff bytes below. */
export function validateSavedExportSetup({ config, manifest, siteId, releaseId, sourceKind = 'release' }) {
  const profile = savedExportProfile(config);
  requireThat(profile.cmp && record(manifest) && ['release', 'candidate'].includes(sourceKind), invalid);
  requireThat(manifest.schemaVersion === 1 && manifest.siteId === siteId && config.siteId === siteId &&
    same(manifest.runtime, config.runtime) && record(manifest.files), invalid);
  if (sourceKind === 'release') {
    requireThat(typeof releaseId === 'string' && /^builtin-release-[a-f0-9]{64}$/.test(releaseId) &&
      manifest.kind === 'builtin-runtime-release' && manifest.completeRelease === true &&
      manifest.releaseId === releaseId && manifest.version === releaseId, invalid);
  } else {
    requireThat(manifest.kind === 'builtin-runtime-candidate' && manifest.completeRelease === false &&
      (releaseId === undefined || /^builtin-draft-[a-f0-9]{64}$/.test(releaseId)), invalid);
  }
  for (const name of ['config.json', 'implementation.html', 'README.txt']) {
    const pin = manifest.files[name];
    requireThat(record(pin) && sha256.test(pin.sha256 ?? '') && Number.isSafeInteger(pin.byteSize) && pin.byteSize > 0, invalid);
  }
  requireThat(Boolean(manifest.prebidBuild) === profile.prebidEnabled &&
    Object.hasOwn(manifest.files, 'prebid.js') === profile.prebidEnabled &&
    same(manifest.prebidBuild, config.prebidBuild), invalid);
  if (manifest.mode !== undefined || profile.selfOwnedSdk) {
    const mode = manifest.mode;
    requireThat(record(mode) && mode.schemaVersion === 1 && mode.requestedPrebid === profile.prebidEnabled &&
      mode.effectivePrebid === profile.prebidEnabled &&
      (profile.prebidEnabled ? mode.projection === 'native' : ['gam-only', 'extended-gam'].includes(mode.projection)), invalid);
  }
  if (profile.selfOwnedSdk) {
    requireThat(same(manifest.nativeBootstrap, config.nativeBootstrap), invalid);
    const bootstrap = manifest.nativeBootstrap;
    if (profile.prebidEnabled) {
      requireThat(record(bootstrap) && bootstrap.schemaVersion === 1 && bootstrap.protocol === 'ad-sdk-bootstrap-1' &&
        typeof bootstrap.namespace === 'string' && /^[A-Za-z_$][A-Za-z0-9_$]{0,95}$/.test(bootstrap.namespace) &&
        !['__proto__', 'prototype', 'constructor'].includes(bootstrap.namespace) && bootstrap.asset === 'prebid.js' &&
        bootstrap.version === manifest.prebidBuild.version && bootstrap.sha256 === manifest.prebidBuild.sha256 &&
        bootstrap.byteSize === manifest.prebidBuild.byteSize &&
        bootstrap.sha256 === manifest.files['prebid.js']?.sha256 && bootstrap.byteSize === manifest.files['prebid.js']?.byteSize &&
        /^sha384-[A-Za-z0-9+/]{64}$/.test(bootstrap.integrity ?? ''), invalid);
    } else requireThat(bootstrap === null, invalid);
  }
  const build = manifest.prebidBuild;
  if (build) {
    requireThat(record(build) && typeof build.version === 'string' && build.version.length > 0 &&
      (build.modules === undefined || Array.isArray(build.modules) && build.modules.every(value => typeof value === 'string')), invalid);
  }
  return { ...profile, prebidBuild: build ?? null };
}

export async function verifySavedExportMember(manifest, name, bytes) {
  const pin = manifest?.files?.[name];
  requireThat(record(pin) && bytes instanceof Uint8Array && pin.byteSize === bytes.byteLength && sha256.test(pin.sha256 ?? ''),
    'Saved file checksum differs: ' + name);
  const actual = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', bytes)), value => value.toString(16).padStart(2, '0')).join('');
  requireThat(actual === pin.sha256, 'Saved file checksum differs: ' + name);
}
