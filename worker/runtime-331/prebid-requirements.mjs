import {prebidRequirements as parentRequirements} from '../runtime/prebid-artifact-check-v2.mjs';
import {normalizeBidViewability} from '../../shared/bid-viewability/settings.mjs';

/** This version maps Adform to the actual checked 11.34 module, not a fabricated alias module. */
export function prebidRequirements(input, config = {}, nativeVersion = config.builtinRuntimeSelection?.prebid?.version) {
  const result = parentRequirements(input, config);
  const settings = normalizeBidViewability(input?.bidViewability);
  if (!result.required) return result;
  if (nativeVersion === '11.34.0') result.modules = result.modules.map(name => name === 'adformBidAdapter' ? 'adfBidAdapter' : name);
  if (settings.enabled) {
    result.viewabilityRequired = true;
    result.modules.push('adViewability', 'consentManagementTcf', 'tcfControl', 'allowActivities');
    if (nativeVersion !== '11.34.0') result.issues.push({code: 'bid_viewability_native_version',
      message: 'Bid viewability requires the verified Prebid 11.34.0 display build. Other versions remain available with feedback off.'});
  }
  result.modules = [...new Set(result.modules)].sort();
  return result;
}
