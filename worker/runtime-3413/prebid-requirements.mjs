import {compilationInput3413} from './snapshot.mjs';
import {prebidRequirements as parentRequirements} from '../runtime-3412/prebid-requirements.mjs';
export function prebidRequirements(input,config,nativeVersion) {
  return parentRequirements(compilationInput3413(input).inherited,config,nativeVersion);
}
