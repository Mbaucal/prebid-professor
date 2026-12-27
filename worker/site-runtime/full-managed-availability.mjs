import {bidViewabilityAvailability as previousViewability} from '../runtime-333/controls-availability.mjs';
import {dynamicFloorsAvailability as previousDynamic} from '../runtime-333/dynamic-availability.mjs';
import {bidViewabilityAvailability as fullViewability} from './full-managed-controls-availability.mjs';
import {dynamicFloorsAvailability as fullDynamic} from './full-managed-dynamic-availability.mjs';
import {isHtml341Intent,html341ControlAvailability} from './html341-controls-availability.mjs';

function fullProfile(config){
  const pin=config?.builtinRuntimeSelection?.runtime;
  return ['3.35.0','3.35.1','3.35.2','3.35.3','3.35.4','3.38.1','3.38.2'].some(version=>pin?.runtimeId==='ad-runtime-'+version&&pin.runtimeVersion===version);
}

// The versioned runtime source owns behavior; this mutable adapter only lets
// operators verify its saved native build before enabling an existing control.
// A different/older/future pin keeps the historical readiness behavior.
export function bidViewabilityAvailability(env,siteId,config,options){
  if(isHtml341Intent(config))return html341ControlAvailability('bidViewability',env,siteId,config,options);
  return (fullProfile(config)?fullViewability:previousViewability)(env,siteId,config,options);
}
export function dynamicFloorsAvailability(env,siteId,config,options){
  if(isHtml341Intent(config))return html341ControlAvailability('dynamicFloors',env,siteId,config,options);
  return (fullProfile(config)?fullDynamic:previousDynamic)(env,siteId,config,options);
}
