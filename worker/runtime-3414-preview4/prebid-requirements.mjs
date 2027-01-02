import {compilationInput3414Preview4} from './snapshot.mjs';
import {prebidRequirements as parentRequirements} from '../runtime-3414-preview3/prebid-requirements.mjs';
export function prebidRequirements(input,config,nativeVersion) {
  return parentRequirements(compilationInput3414Preview4(input).inherited,config,nativeVersion);
}
