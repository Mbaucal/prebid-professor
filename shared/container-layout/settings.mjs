/** Reusable 3.37.4 layout settings. Older runtime readers never import this module. */
import {validateAdUnitCode} from '../gam/ad-unit-code.mjs';
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const fail=message=>{throw new Error(message);};
const keys=(value,allowed,label)=>{if(!record(value))fail(`${label} must be an object.`);for(const key of Object.keys(value))if(!allowed.includes(key))fail(`${label} contains an unknown field: ${key}.`);};
const boolean=(value,fallback,label)=>value===undefined?fallback:typeof value==='boolean'?value:fail(`${label} must be a boolean.`);
const numeric=(value,fallback,min,max,label)=>value===undefined?fallback:typeof value==='number'&&Number.isFinite(value)&&value>=min&&value<=max?value:fail(`${label} must be a finite number between ${min} and ${max}.`);
const identifier='[-_A-Za-z][-_A-Za-z0-9]*';
const attribute=String.raw`\[\s*[-_A-Za-z][-_A-Za-z0-9:]*(?:\s*[~|^$*]?=\s*(?:"[^"\\\r\n]*"|'[^'\\\r\n]*'|[-_A-Za-z0-9:]+)\s*[iIsS]?)?\s*\]`;
const qualifier=`(?:[.#]${identifier}|${attribute})`;
const compound=`(?:(?:\\*|${identifier})${qualifier}*|${qualifier}+)`;
const chain=`${compound}(?:\\s*(?:>\\s*|\\s+)${compound})*`;
const structuralSelector=new RegExp(`^${chain}(?:\\s*,\\s*${chain})*$`);
function selector(value,label){
  if(value===undefined)return '';
  if(typeof value!=='string'||value.length>512||/[\u0000-\u001f\u007f\u2028\u2029]/.test(value))fail(`${label} must be a single-line selector of at most 512 characters.`);
  const result=value.trim();
  if(result&&!structuralSelector.test(result))fail(`${label} supports element, class, ID and attribute selectors, with spaces, > or commas.`);
  return result;
}
export function defaultLayoutPolicy(){return {
  availableSpace:{enabled:false,anchor:'center',carrierSelector:'',intrinsicCapSelector:''},
  contentAlignment:{enabled:false,side:'left',containerSelector:'',referenceOuterWidth:0,minViewportWidth:0,gapPx:0},
};}
export function defaultContainerLayoutSettings(){return {containerRecovery:{enabled:true},layoutPolicies:{}};}
export function normalizeContainerLayoutSettings(runtimeControls,units){
  if(runtimeControls!==undefined&&!record(runtimeControls))fail('Runtime controls must be an object.');
  const runtime=runtimeControls??{},result=defaultContainerLayoutSettings();
  if(Object.hasOwn(runtime,'containerRecovery')){
    keys(runtime.containerRecovery,['enabled'],'Container recovery');
    result.containerRecovery.enabled=boolean(runtime.containerRecovery.enabled,true,'Container recovery enabled');
  }
  if(!Object.hasOwn(runtime,'layoutPolicies'))return result;
  keys(runtime.layoutPolicies,Object.keys(runtime.layoutPolicies??{}),'Layout policies');
  if(Object.keys(runtime.layoutPolicies).length>500)fail('Use at most 500 layout policies.');
  const known=units===undefined?null:new Set(units.map(unit=>typeof unit==='string'?unit:unit.code));
  for(const [code,value] of Object.entries(runtime.layoutPolicies)){
    if(['__proto__','constructor','prototype'].includes(code)||validateAdUnitCode(code).length)fail(`Layout policy ad unit "${code}" is invalid.`);
    if(known&&!known.has(code))fail(`Layout policy ad unit "${code}" does not exist.`);
    keys(value,['availableSpace','contentAlignment'],`Layout policy ${code}`);
    const policy=defaultLayoutPolicy();
    if(Object.hasOwn(value,'availableSpace')){
      const input=value.availableSpace,label=`Available space for ${code}`;
      keys(input,['enabled','anchor','carrierSelector','intrinsicCapSelector'],label);
      policy.availableSpace.enabled=boolean(input.enabled,false,`${label} enabled`);
      if(input.anchor!==undefined&&!['center','carrier-left'].includes(input.anchor))fail(`${label} anchor must be center or carrier-left.`);
      policy.availableSpace.anchor=input.anchor??'center';
      policy.availableSpace.carrierSelector=selector(input.carrierSelector,`${label} carrier selector`);
      policy.availableSpace.intrinsicCapSelector=selector(input.intrinsicCapSelector,`${label} width limit selector`);
      if(policy.availableSpace.anchor==='carrier-left'&&!policy.availableSpace.carrierSelector)fail(`${label} needs a carrier selector for carrier-left anchoring.`);
    }
    if(Object.hasOwn(value,'contentAlignment')){
      const input=value.contentAlignment,label=`Content alignment for ${code}`;
      keys(input,['enabled','side','containerSelector','referenceOuterWidth','minViewportWidth','gapPx'],label);
      policy.contentAlignment.enabled=boolean(input.enabled,false,`${label} enabled`);
      if(input.side!==undefined&&!['left','right'].includes(input.side))fail(`${label} side must be left or right.`);
      policy.contentAlignment.side=input.side??'left';
      policy.contentAlignment.containerSelector=selector(input.containerSelector,`${label} container selector`);
      policy.contentAlignment.referenceOuterWidth=numeric(input.referenceOuterWidth,0,0,100000,`${label} reference width`);
      policy.contentAlignment.minViewportWidth=numeric(input.minViewportWidth,0,0,100000,`${label} minimum viewport width`);
      policy.contentAlignment.gapPx=numeric(input.gapPx,0,-100000,100000,`${label} gap adjustment`);
      if(policy.contentAlignment.enabled&&(!policy.contentAlignment.containerSelector||policy.contentAlignment.referenceOuterWidth<=0))fail(`${label} needs a container selector and a positive reference width.`);
    }
    result.layoutPolicies[code]=policy;
  }
  return result;
}
export function hasContainerLayoutSettings(config){
  const runtime=config?.runtimeControls;
  return record(runtime)&&(Object.hasOwn(runtime,'containerRecovery')||Object.hasOwn(runtime,'layoutPolicies'));
}
export function readSavedContainerLayoutSettings(config,units){
  try{return {settings:normalizeContainerLayoutSettings(config?.runtimeControls,units),validationIssue:null};}
  catch(error){return {settings:defaultContainerLayoutSettings(),validationIssue:error instanceof Error?error.message:'Saved container layout settings need review.'};}
}
