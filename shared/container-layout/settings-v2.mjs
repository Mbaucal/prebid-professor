/** Versioned layout options for the explicitly selected 3.39 profile. */
import {defaultLayoutPolicy as legacyPolicy, normalizeContainerLayoutSettings as legacyNormalize, hasContainerLayoutSettings} from './settings.mjs';
export {hasContainerLayoutSettings};
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const fail=message=>{throw Error(message);};
export function defaultLayoutPolicy(){return {...legacyPolicy(),centering:'inherit',recoverEmptyFixedParent:false};}
export function defaultContainerLayoutSettings(){return {containerRecovery:{enabled:true},layoutPolicies:{}};}
/** Projection is only for a validated frozen-parent compilation, never a feature fallback. */
export function legacyContainerLayoutControls(runtimeControls){
  if(!record(runtimeControls))return runtimeControls;
  const result={...runtimeControls};
  if(record(result.layoutPolicies))result.layoutPolicies=Object.fromEntries(Object.entries(result.layoutPolicies).map(([code,value])=>{
    if(!record(value))return [code,value];
    const {centering,recoverEmptyFixedParent,...policy}=value;return [code,policy];
  }));
  return result;
}
export function normalizeContainerLayoutSettings(runtimeControls,units){
  if(runtimeControls!==undefined&&!record(runtimeControls))fail('Runtime controls must be an object.');
  const runtime=runtimeControls??{};
  if(record(runtime.layoutPolicies))for(const [code,policy]of Object.entries(runtime.layoutPolicies)){
    if(!record(policy))fail(`Layout policy ${code} must be an object.`);
    for(const key of Reflect.ownKeys(policy)){
      const property=Object.getOwnPropertyDescriptor(policy,key);
      if(typeof key!=='string'||!property.enumerable||!Object.hasOwn(property,'value'))fail(`Layout policy ${code} contains an unsupported field.`);
    }
    if(policy.centering!==undefined&&!['inherit','center','publisher-css'].includes(policy.centering))fail(`Centering for ${code} must be inherit, center or publisher-css.`);
    if(policy.recoverEmptyFixedParent!==undefined&&typeof policy.recoverEmptyFixedParent!=='boolean')fail(`Fixed parent measurement for ${code} must be a boolean.`);
  }
  const result=legacyNormalize(legacyContainerLayoutControls(runtime),units);
  for(const [code,policy]of Object.entries(result.layoutPolicies))Object.assign(policy,{centering:runtime.layoutPolicies[code].centering??'inherit',recoverEmptyFixedParent:runtime.layoutPolicies[code].recoverEmptyFixedParent??false});
  return result;
}
export function hasAdvancedContainerLayoutSettings(config){
  const policies=config?.runtimeControls?.layoutPolicies;
  return record(policies)&&Object.values(policies).some(policy=>record(policy)&&((policy.centering!==undefined&&policy.centering!=='inherit')||(policy.recoverEmptyFixedParent!==undefined&&policy.recoverEmptyFixedParent!==false)));
}
export function readSavedContainerLayoutSettings(config,units){
  try{return {settings:normalizeContainerLayoutSettings(config?.runtimeControls,units),validationIssue:null};}
  catch(error){return {settings:defaultContainerLayoutSettings(),validationIssue:error instanceof Error?error.message:'Saved container layout settings need review.'};}
}
