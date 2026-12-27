import {requireRevenueRuntime as parentGuard} from '../runtime-330/settings-guard.mjs';
import {normalizeBidViewability} from '../../shared/bid-viewability/settings.mjs';
export {hasRevenueSettings,requireCountryRules} from '../runtime-330/settings-guard.mjs';

export function requireRevenueRuntime(config,descriptor){
  if(descriptor?.id==='ad-runtime-3.31.0'&&descriptor.version==='3.31.0')return;
  parentGuard(config,descriptor);
}

/** A saved opt-in is never silently ignored by an older or incompatible runtime. */
export function requireBidViewabilityRuntime(config,descriptor){
  const settings=normalizeBidViewability(config?.runtimeControls?.bidViewability);
  if(!settings.enabled)return;
  if(descriptor?.id!=='ad-runtime-3.31.0'||descriptor.version!=='3.31.0'||!descriptor.capabilities?.includes('bid-viewability')){
    throw Error('Bid viewability requires the explicitly selected 3.31.0 runtime.');
  }
  if(config.enablePrebid!==true)throw Error('Bid viewability requires Prebid to be enabled.');
}
