import {prebidRequirements as parentRequirements} from '../runtime-331/prebid-requirements.mjs';
import {normalizeDynamicFloors} from '../../shared/dynamic-floors/settings.mjs';

export function prebidRequirements(input,config={},nativeVersion=config.builtinRuntimeSelection?.prebid?.version){
  const result=parentRequirements(input,config,nativeVersion);
  if(normalizeDynamicFloors(input?.dynamicFloors).enabled){
    result.dynamicFloorsRequired=true;
    result.modules=[...new Set([...result.modules,'priceFloors','currency'])].sort();
    if(!['11.11.0','11.34.0'].includes(nativeVersion))result.issues.push({code:'dynamic_floors_native_version',message:'Dynamic floors require a checked Prebid 11.11.0 or 11.34.0 build with priceFloors and currency.'});
  }
  return result;
}
