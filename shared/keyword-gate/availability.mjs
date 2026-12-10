import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {assertPinnedRuntime} from '../../worker/runtime/version-pin.mjs';
import {readSavedKeywordGate} from './settings.mjs';

/** Read-only feature availability. No network, storage write or publisher change. */
export async function keywordGateAvailability(_env, _siteId, config) {
  const saved = readSavedKeywordGate(config?.runtimeControls?.keywordGate);
  if (saved.validationIssue) return {eligible: false, reason: `Saved key-value Prebid settings need review. ${saved.validationIssue}`};
  const pin = config?.builtinRuntimeSelection?.runtime;
  try {
    const descriptor = runtimeCatalog.find(row => row.id === pin?.runtimeId && row.version === pin?.runtimeVersion);
    if (descriptor?.id !== 'ad-runtime-3.33.0' || descriptor.version !== '3.33.0') throw new Error('unsupported');
    assertPinnedRuntime(pin, descriptor, {configSchemaVersion: 1, capabilities: ['keyword-prebid-gate']});
  } catch {
    return {eligible: false, reason: 'Choose and save script 3.33.0 in Script setup before enabling a key-value Prebid rule.'};
  }
  if (config.enablePrebid !== true) return {eligible: false, reason: 'Enable Prebid before enabling a key-value Prebid rule. GAM-only scripts already skip Prebid.'};
  return {eligible: true, reason: null};
}
