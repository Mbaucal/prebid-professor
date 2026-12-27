import {compilationInput3414Preview3} from './snapshot.mjs';
import {prebidRequirements as parentRequirements} from '../runtime-3414-preview2/prebid-requirements.mjs';
export function prebidRequirements(input,config,nativeVersion) {
  return parentRequirements(compilationInput3414Preview3(input).inherited,config,nativeVersion);
}
