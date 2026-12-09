import {runtimeCatalog} from '../test-workspace/runtime-catalog.mjs';
import {assertPinnedRuntime} from '../runtime/version-pin.mjs';
import {inspectViewabilityBuild} from '../../shared/bid-viewability/build-proof.mjs';
import {readSavedBidViewability} from '../../shared/bid-viewability/settings.mjs';

const MAX_BUILD_BYTES = 8 * 1024 * 1024;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const unavailable = reason => ({eligible: false, reason});
function modules(value) {
  if (!Array.isArray(value) || value.length > 512 || value.some(item => typeof item !== 'string' || !item || item.length > 128)) return null;
  const unique = [...new Set(value)].sort();
  return unique.length === value.length ? unique : null;
}

/** Read-only readiness check; a module name or editable manifest is not proof. */
export async function bidViewabilityAvailability(env, siteId, config) {
  const runtimeControls = record(config?.runtimeControls) ? config.runtimeControls : {};
  const saved = readSavedBidViewability(runtimeControls.bidViewability);
  if (saved.validationIssue) return unavailable(`Saved bid viewability settings need review. ${saved.validationIssue}`);
  const selection = record(config?.builtinRuntimeSelection) ? config.builtinRuntimeSelection : {};
  const pin = selection.runtime;
  try {
    const descriptor = runtimeCatalog.find(row => row.id === pin?.runtimeId && row.version === pin?.runtimeVersion);
    if (descriptor?.id !== 'ad-runtime-3.31.0' || descriptor.version !== '3.31.0') throw new Error('unsupported');
    assertPinnedRuntime(pin, descriptor, {configSchemaVersion: 1, capabilities: ['bid-viewability']});
  } catch {
    return unavailable('Choose and save script 3.31.0 in Script setup before enabling bid viewability feedback.');
  }
  if (config.enablePrebid !== true) return unavailable('Enable Prebid before enabling bid viewability feedback.');
  const selected = selection.prebid;
  const selectedModules = modules(selected?.modules);
  if (!record(selected) || typeof selected.id !== 'string' || !selected.id || typeof selected.version !== 'string'
      || typeof selected.sha256 !== 'string' || selected.sha256.length !== 64 || !/^[a-f0-9]{64}$/.test(selected.sha256) || !Number.isSafeInteger(selected.byteSize)
      || selected.byteSize < 1 || selected.byteSize > MAX_BUILD_BYTES || !selectedModules) {
    return unavailable('Select a checked Prebid build with bid viewability support.');
  }
  if (!env.DB || !env.BUILDS) return unavailable('The selected Prebid build cannot be verified because build storage is unavailable.');
  try {
    const db = env.DB.withSession ? env.DB.withSession('first-primary') : env.DB;
    const row = await db.prepare(`SELECT id, version, file_key, modules_json, status FROM prebid_builds
      WHERE publisher_id = ? AND id = ? LIMIT 1`).bind(siteId, selected.id).first();
    let rowModules;
    try { rowModules = modules(JSON.parse(row?.modules_json)); } catch { rowModules = null; }
    if (!row || row.status !== 'current' || row.version !== selected.version || !rowModules
        || JSON.stringify(rowModules) !== JSON.stringify(selectedModules)) {
      return unavailable('The selected Prebid build changed. Select a checked current build before enabling feedback.');
    }
    const object = await env.BUILDS.get(row.file_key);
    if (!object || object.size !== selected.byteSize || object.size > MAX_BUILD_BYTES
        || (object.customMetadata?.sha256 && object.customMetadata.sha256 !== selected.sha256)) {
      return unavailable('The selected Prebid file is missing or changed. Select a checked build before enabling feedback.');
    }
    const bytes = new Uint8Array(await object.arrayBuffer());
    if (bytes.byteLength !== selected.byteSize) return unavailable('The selected Prebid file changed. Select a checked build before enabling feedback.');
    const proof = await inspectViewabilityBuild(bytes, {version: selected.version, modules: selectedModules, sha256: selected.sha256});
    return proof.supported === true ? {eligible: true, reason: null}
      : unavailable(proof.reason || 'The selected Prebid build does not support verified bid viewability feedback.');
  } catch {
    return unavailable('The selected Prebid build could not be verified. Retry or choose a checked build.');
  }
}
