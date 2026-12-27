import {previewInput as baseInput} from '../runtime/preview-snapshot.mjs';
import {normalizeLazy} from '../runtime-next/position-settings.mjs';
import {normalizeKeywordGate} from '../../shared/keyword-gate/settings.mjs';
import {managedDisplayConfiguration,validateManagedDisplayConfig,validateManagedDisplayInput} from './configuration.mjs';
import {encodeSnapshot,decodeValue} from '../runtime-3191/identity.mjs';

export {validateManagedDisplayConfig,validateManagedDisplayInput};

/** Snapshot only. No publisher, GAM or storage writes, and no implicit migration. */
export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false}){
  if(descriptor?.id!=='ad-runtime-3.34.0'||descriptor.version!=='3.34.0')throw Error('Select managed display 3.34.0 explicitly.');
  const config=JSON.parse(snapshot.config.config_json);
  const integrationKitFormat=validateManagedDisplayConfig(config,takeOver,snapshot.units);
  const copy=structuredClone(snapshot),clean=JSON.parse(copy.config.config_json),lazy=Object.create(null);
  function extract(key,rule){
    if(!rule||typeof rule!=='object'||Array.isArray(rule))throw Error('Invalid position rule.');
    if(Object.hasOwn(rule,'conditionalMappings')){
      const mappings=rule.conditionalMappings;
      if(!Array.isArray(mappings)||mappings.some(mapping=>!mapping||typeof mapping!=='object'||typeof mapping.enabled!=='boolean'))throw Error('Invalid conditional size-map rules.');
      if(mappings.some(mapping=>mapping.enabled))throw Error('Managed display 3.34.0 does not support active conditional or country size-map rules.');
      delete rule.conditionalMappings;
    }
    for(const field of Object.keys(rule))if(!['timeout','cmpTimeout','refresh','lazy'].includes(field))throw Error(`Managed display does not support active rule field ${field}.`);
    if(Object.hasOwn(rule,'lazy')){lazy[key]=rule.lazy===null?null:{...(lazy[key]??{}),...rule.lazy};delete rule.lazy;}
    return rule;
  }
  copy.rules=(copy.rules??[]).map(row=>({...row,rule_json:JSON.stringify(extract(row.rule_key,JSON.parse(row.rule_json)))})).filter(row=>row.rule_key!=='__INTERSTITIAL__');
  for(const [key,rule]of Object.entries(clean.advancedUnitRules??{})){extract(key,rule);if(key==='__INTERSTITIAL__')delete clean.advancedUnitRules[key];}
  copy.config.config_json=JSON.stringify(clean);
  const identity=encodeSnapshot(copy,{enabled:false});
  const input=decodeValue(baseInput(identity.snapshot,descriptor,timestamp,identity.takeOver),identity.reverse);
  input.core.engine='managed-display-v1';
  input.lazyRules=Object.create(null);
  for(const unit of input.core.explicitUnits){
    const keys=['__DEFAULT__',unit.type==='ATF'?'__ATF__':'__BTF__',unit.id];let rule;
    for(const key of keys)if(Object.hasOwn(lazy,key))rule=lazy[key]===null?null:{...(rule??{}),...lazy[key]};
    if(rule)input.lazyRules[unit.id]=normalizeLazy(rule);
  }
  input.keywordGate=normalizeKeywordGate(config.runtimeControls?.keywordGate);
  input.integrationKitFormat=integrationKitFormat;
  input.managedDisplay=managedDisplayConfiguration(input);
  validateManagedDisplayInput(input);
  return input;
}
