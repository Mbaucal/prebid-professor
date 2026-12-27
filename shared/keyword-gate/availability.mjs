import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {assertPinnedRuntime} from '../../worker/runtime/version-pin.mjs';
import {integrationRuntimeProfile} from '../integration-kit/profiles.mjs';
import {readSavedKeywordGate} from './settings.mjs';
import {isHtml341Intent,html341ControlAvailability} from '../../worker/site-runtime/html341-controls-availability.mjs';

/** Read-only feature availability. No network, storage write or publisher change. */
export async function keywordGateAvailability(_env, _siteId, config) {
  if(isHtml341Intent(config))return html341ControlAvailability('keywordGate',_env,_siteId,config);
  const saved = readSavedKeywordGate(config?.runtimeControls?.keywordGate);
  if (saved.validationIssue) return {eligible: false, reason: `Saved key-value Prebid settings need review. ${saved.validationIssue}`};
  const pin = config?.builtinRuntimeSelection?.runtime;
  let managed = false;
  try {
    const descriptor = runtimeCatalog.find(row => row.id === pin?.runtimeId && row.version === pin?.runtimeVersion);
    const profile = integrationRuntimeProfile(pin);
    managed = profile?.demand === 'gam' || profile?.demand === 'full' && config.enablePrebid === false;
    const prebid = ['3.33.0','3.38.2'].some(version => descriptor?.id === 'ad-runtime-' + version && descriptor.version === version) || profile?.demand === 'full';
    if (!managed && !prebid) throw new Error('unsupported');
    assertPinnedRuntime(pin, descriptor, {configSchemaVersion: 1, capabilities: [managed ? 'keyword-gam-control' : 'keyword-prebid-gate']});
  } catch {
    return {eligible: false, reason: 'Choose and save a supported script with key-value controls before enabling this rule.'};
  }
  if (managed) {
    if (config.enablePrebid !== false) return {eligible: false, reason: 'The selected managed display script requires GAM / AdX only. Save that demand mode in Script setup.', mode: 'managed-gam'};
    return {eligible: true, reason: null, mode: 'managed-gam'};
  }
  if (config.enablePrebid !== true) return {eligible: false, reason: 'Enable Prebid before enabling a key-value Prebid rule. GAM-only scripts already skip Prebid.'};
  return {eligible: true, reason: null};
}
