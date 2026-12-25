import {compilationInput3414Preview2} from './snapshot.mjs';
import {prebidRequirements as parentRequirements} from '../runtime-3414/prebid-requirements.mjs';
export function prebidRequirements(input,config,nativeVersion) {
  return parentRequirements(compilationInput3414Preview2(input).inherited,config,nativeVersion);
}
