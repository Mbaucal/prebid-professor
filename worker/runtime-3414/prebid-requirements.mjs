import {compilationInput3414} from './snapshot.mjs';
import {prebidRequirements as parentRequirements} from '../runtime-3413/prebid-requirements.mjs';
export function prebidRequirements(input,config,nativeVersion) {
  return parentRequirements(compilationInput3414(input).inherited,config,nativeVersion);
}
