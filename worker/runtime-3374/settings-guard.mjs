import {hasPublisherCompatibility} from '../../shared/publisher-compatibility/settings.mjs';
import {hasContainerLayoutSettings} from '../../shared/container-layout/settings.mjs';
export function requirePublisherCompatibilityRuntime(config,descriptor){
  if(hasPublisherCompatibility(config)&&!descriptor?.capabilities?.includes('publisher-compatibility'))throw Object.assign(new Error('Saved publisher integration settings require a compatible publisher integration script. Select it explicitly before generating; existing packages stay unchanged.'),{status:422});
}
export function requireContainerLayoutRuntime(config,descriptor){
  if(hasContainerLayoutSettings(config)&&!(descriptor?.capabilities?.includes('container-recovery')&&descriptor?.capabilities?.includes('layout-policies')))throw Object.assign(new Error('Saved container layout settings require script 3.37.4. Select it explicitly before generating; existing packages stay unchanged.'),{status:422});
}
