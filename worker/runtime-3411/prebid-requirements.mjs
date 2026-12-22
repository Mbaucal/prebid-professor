import {compilationInput3411} from './snapshot.mjs';
import {prebidRequirements as gamRequirements} from '../runtime-3401/prebid-requirements.mjs';
import {prebidRequirements as nativeRequirements} from '../runtime-333/prebid-requirements.mjs';
export function prebidRequirements(input,_config,nativeVersion){
  const value=compilationInput3411(input);
  if(value.inactive)return {required:false,modules:[],issues:[]};
  return (value.mode.projection==='gam-only'?gamRequirements:nativeRequirements)(value.input,value.config,nativeVersion);
}
