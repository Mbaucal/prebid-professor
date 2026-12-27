import {requireRevenueRuntime as parentGuard} from '../runtime-331/settings-guard.mjs';
import {normalizeBidViewability} from '../../shared/bid-viewability/settings.mjs';
import {normalizeDynamicFloors} from '../../shared/dynamic-floors/settings.mjs';
export {hasRevenueSettings,requireCountryRules} from '../runtime-331/settings-guard.mjs';

export function requireRevenueRuntime(config,descriptor){
  if(descriptor?.id==='ad-runtime-3.32.0'&&descriptor.version==='3.32.0')return;
  parentGuard(config,descriptor);
}
export function requireBidViewabilityRuntime(config,descriptor){
  if(!normalizeBidViewability(config?.runtimeControls?.bidViewability).enabled)return;
  if(descriptor?.id!=='ad-runtime-3.32.0'||descriptor.version!=='3.32.0'||!descriptor.capabilities?.includes('bid-viewability'))throw Error('Bid viewability requires an explicitly supported runtime.');
  if(config.enablePrebid!==true)throw Error('Bid viewability requires Prebid to be enabled.');
}
export function requireDynamicFloorsRuntime(config,descriptor){
  if(!normalizeDynamicFloors(config?.runtimeControls?.dynamicFloors).enabled)return;
  if(descriptor?.id!=='ad-runtime-3.32.0'||descriptor.version!=='3.32.0'||!descriptor.capabilities?.includes('dynamic-price-floors'))throw Error('Dynamic floors require the explicitly selected 3.32.0 runtime.');
  if(config.enablePrebid!==true)throw Error('Dynamic floors require Prebid to be enabled.');
  if(config.runtimeControls?.floors?.enabled!==true)throw Error('Enable and save manual floors before enabling the dynamic model. They provide its fallback.');
  if(!['EUR','USD'].includes(config.runtimeControls?.floors?.currency))throw Error('Dynamic floors require manual floor currency EUR or USD.');
}
