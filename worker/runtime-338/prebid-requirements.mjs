import {prebidRequirements as staticRequirements} from '../runtime-333/prebid-requirements.mjs';
import {prebidRequirements as fullRequirements} from '../runtime-3354/prebid-requirements.mjs';
import {prebidRequirements as publisherRequirements} from '../runtime-3374/prebid-requirements.mjs';
import {compilationInput338} from './snapshot.mjs';
export function prebidRequirements(input,config,nativeVersion){
  const prepared=compilationInput338(input);
  return (prepared.parent.id==='ad-runtime-3.33.0'?staticRequirements:prepared.parent.id==='ad-runtime-3.37.4'?publisherRequirements:fullRequirements)(prepared.input,config,nativeVersion);
}
