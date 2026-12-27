import {requireRevenueRuntime as parentGuard,requireBidViewabilityRuntime as viewabilityGuard,requireDynamicFloorsRuntime as dynamicGuard} from '../runtime-332/settings-guard.mjs';
import {normalizeKeywordGate} from '../../shared/keyword-gate/settings.mjs';
export {hasRevenueSettings,requireCountryRules} from '../runtime-332/settings-guard.mjs';

const exact=descriptor=>descriptor?.id==='ad-runtime-3.33.0'&&descriptor.version==='3.33.0';
const inherited=descriptor=>exact(descriptor)?{...descriptor,id:'ad-runtime-3.32.0',version:'3.32.0'}:descriptor;
export function requireRevenueRuntime(config,descriptor){if(exact(descriptor))return;parentGuard(config,descriptor);}
export function requireBidViewabilityRuntime(config,descriptor){viewabilityGuard(config,inherited(descriptor));}
export function requireDynamicFloorsRuntime(config,descriptor){dynamicGuard(config,inherited(descriptor));}
export function requireKeywordGateRuntime(config,descriptor){
  if(!normalizeKeywordGate(config?.runtimeControls?.keywordGate).enabled)return;
  if(!exact(descriptor)||!descriptor.capabilities?.includes('keyword-prebid-gate'))throw Error('Key-value Prebid control requires the explicitly selected 3.33.0 runtime.');
  if(config.enablePrebid!==true)throw Error('Enable Prebid before enabling key-value Prebid control.');
}
