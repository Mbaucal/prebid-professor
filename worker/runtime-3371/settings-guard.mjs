import {hasPublisherCompatibility} from '../../shared/publisher-compatibility/settings.mjs';
export function requirePublisherCompatibilityRuntime(config,descriptor){
  if(hasPublisherCompatibility(config)&&!descriptor?.capabilities?.includes('publisher-compatibility'))throw Object.assign(new Error('Saved publisher integration settings require script 3.37.1. Select it explicitly before generating; existing packages stay unchanged.'),{status:422});
}
