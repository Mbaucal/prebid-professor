import {compilationInput3401} from './snapshot.mjs';
import {prebidRequirements as parentRequirements} from '../runtime-340/prebid-requirements.mjs';

export function prebidRequirements(input,config,nativeVersion) {
  return parentRequirements(compilationInput3401(input),config,nativeVersion);
}
