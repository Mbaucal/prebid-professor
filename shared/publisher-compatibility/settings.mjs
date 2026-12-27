import {validateAdUnitCode} from '../gam/ad-unit-code.mjs';

const blocked=new Set(['__proto__','constructor','prototype']);
const fields=['schemaVersion','enabled','keywordSource','duplicateDomIds','sendPosition','legacyRefreshBucket','units'];
const unitFields=['domId','gamCode','gamPath','position'];
const own=(value,key)=>Object.hasOwn(value,key);

function record(value,label,allowed){
  if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw Error(`${label} must be a plain object.`);
  for(const key of Reflect.ownKeys(value)){
    const property=Object.getOwnPropertyDescriptor(value,key);
    if(typeof key!=='string'||blocked.has(key)||!property.enumerable||!own(property,'value')||(allowed&&!allowed.includes(key)))throw Error(`${label} contains an unsupported field.`);
  }
  return value;
}
function boolean(value,fallback,label){
  if(value===undefined)return fallback;
  if(typeof value!=='boolean')throw Error(`${label} must be a boolean.`);
  return value;
}
function choice(value,fallback,values,label){
  if(value===undefined)return fallback;
  if(!values.includes(value))throw Error(`${label} is not supported.`);
  return value;
}
function text(value,label,max){
  if(typeof value!=='string'||!value.length||value!==value.trim()||value.length>max||/[\u0000-\u001f\u007f\u2028\u2029]/.test(value))throw Error(`${label} must be a non-empty string of at most ${max} characters without leading or trailing whitespace.`);
  return value;
}

export function defaultPublisherCompatibility(){
  return {schemaVersion:1,enabled:false,keywordSource:'window',duplicateDomIds:'first',sendPosition:false,legacyRefreshBucket:false,units:{}};
}

/** Public data only. Inventory keys keep their saved identity; no runtime selection or mutation. */
export function normalizePublisherCompatibility(value,units=[]){
  if(value===undefined)return defaultPublisherCompatibility();
  const input=record(value,'Publisher compatibility',fields);
  if(input.schemaVersion!==undefined&&input.schemaVersion!==1)throw Error('Publisher compatibility schemaVersion must be 1.');
  if(!Array.isArray(units))throw Error('Publisher compatibility needs the saved ad units.');
  const codes=new Set(units.map(unit=>typeof unit==='string'?unit:unit?.code));
  if([...codes].some(code=>typeof code!=='string'||!code.length||blocked.has(code)))throw Error('Publisher compatibility ad unit codes must be safe, non-empty strings.');
  const mappings=record(input.units===undefined?{}:input.units,'Publisher compatibility units');
  const result=defaultPublisherCompatibility();
  result.enabled=boolean(input.enabled,false,'Enabled');
  result.keywordSource=choice(input.keywordSource,'window',['window','global-binding'],'Keyword source');
  result.duplicateDomIds=choice(input.duplicateDomIds,'first',['first','visible-only'],'Duplicate DOM ID handling');
  result.sendPosition=boolean(input.sendPosition,false,'Send position');
  result.legacyRefreshBucket=boolean(input.legacyRefreshBucket,false,'Legacy refresh bucket');
  for(const code of Object.keys(mappings)){
    if(!codes.has(code))throw Error('Publisher compatibility refers to an ad unit that is not saved on this site.');
    const source=record(mappings[code],`Integration for ${code}`,unitFields),target={};
    if(own(source,'gamCode')&&own(source,'gamPath'))throw Error(`Choose a GAM code or a full GAM path for ${code}, not both.`);
    for(const field of Object.keys(source)){
      const entry=text(source[field],`${code}: ${field}`,field==='gamPath'?512:128);
      if(field==='domId'&&(/\s/u.test(entry)||blocked.has(entry)))throw Error(`${code}: DOM ID must not contain whitespace or reserved object names.`);
      if(field==='gamCode'){
        const errors=validateAdUnitCode(entry);
        if(errors.length)throw Error(`${code}: ${errors.join(' ')}`);
      }
      if(field==='gamPath'){
        const segments=entry.split('/');
        if(segments.length<3||segments[0]!==''||!/^\d+$/.test(segments[1])||segments.slice(2).some(part=>validateAdUnitCode(part).length))throw Error(`${code}: GAM path must be an absolute /network/ad-unit path without empty segments.`);
      }
      target[field]=entry;
    }
    if(Object.keys(target).length)result.units[code]=target;
  }
  const used=new Map();
  for(const code of codes){
    const domId=result.units[code]?.domId??code;
    if(used.has(domId))throw Error(`DOM ID ${domId} is assigned to more than one saved ad unit.`);
    used.set(domId,code);
  }
  return result;
}

export function hasPublisherCompatibility(config){return config?.runtimeControls?.publisherCompatibility?.enabled===true;}
