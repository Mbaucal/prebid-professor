import {previewInput} from './snapshot.mjs';
import {prebidRequirements} from './prebid-requirements.mjs';
import {normalizeBidViewability} from '../../shared/bid-viewability/settings.mjs';
import {inspectViewabilityBuild} from '../../shared/bid-viewability/build-proof.mjs';

/** Server-owned fresh snapshot and checked pin only; never writes settings or stored artifacts. */
export async function inspectViewabilitySite(snapshot, bytes, {runtime, prebidPin}) {
  if (runtime?.id !== 'ad-runtime-3.31.0' || runtime.version !== '3.31.0' || !runtime.capabilities?.includes('bid-viewability')) {
    return {compatible: false, reason: 'Choose and save script 3.31.0 before enabling feedback.'};
  }
  const proof = await inspectViewabilityBuild(bytes, prebidPin);
  if (!proof.supported) return {compatible: false, reason: proof.reason};
  try {
    const copy = structuredClone(snapshot), config = JSON.parse(copy.config.config_json);
    if (config.enablePrebid !== true) return {compatible: false, reason: 'Enable Prebid before enabling feedback.'};
    const settings = normalizeBidViewability(config.runtimeControls?.bidViewability);
    config.runtimeControls = {...config.runtimeControls, bidViewability: {...settings, enabled: true}};
    copy.config.config_json = JSON.stringify(config);
    const input = previewInput(copy, runtime, '20000101_000000');
    const requirements = prebidRequirements(input, config, prebidPin?.version);
    if (requirements.issues.length) return {compatible: false, reason: 'Review the site Prebid settings before enabling feedback.'};
    const installed = Array.isArray(prebidPin?.modules) ? prebidPin.modules : [];
    const missing = requirements.modules.filter(name => !installed.includes(name));
    if (missing.length) return {compatible: false, reason: 'The selected build is missing required site modules: ' + missing.join(', ') + '.'};
    return {compatible: true, reason: null};
  } catch {
    return {compatible: false, reason: 'Review the saved site settings before enabling bid viewability feedback.'};
  }
}
