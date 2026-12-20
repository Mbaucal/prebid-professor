/** New tag formatting is opt-in; legacy formatting and source selection stay unchanged. */
import {defaultPublisherCompatibility as legacyDefault,normalizePublisherCompatibility as legacyNormalize,hasPublisherCompatibility} from './settings.mjs';
export {hasPublisherCompatibility};
export function defaultPublisherCompatibility(){return {...legacyDefault(),articleTagsMode:'legacy',fallbackToTags:false};}
/** Projection is only for a validated frozen-parent compilation, never a feature fallback. */
export function legacyPublisherCompatibility(value){
  if(!value||typeof value!=='object'||Array.isArray(value))return value;
  const {articleTagsMode,fallbackToTags,...legacy}=value;return legacy;
}
export function normalizePublisherCompatibility(value,units=[]){
  if(value===undefined)return defaultPublisherCompatibility();
  if(!value||typeof value!=='object'||Array.isArray(value)||![Object.prototype,null].includes(Object.getPrototypeOf(value)))throw Error('Publisher compatibility must be a plain object.');
  for(const key of Reflect.ownKeys(value)){
    const property=Object.getOwnPropertyDescriptor(value,key);
    if(typeof key!=='string'||!property.enumerable||!Object.hasOwn(property,'value'))throw Error('Publisher compatibility contains an unsupported field.');
  }
  if(value.articleTagsMode!==undefined&&!['legacy','multiple'].includes(value.articleTagsMode))throw Error('articleTagsMode must be legacy or multiple.');
  if(value.fallbackToTags!==undefined&&typeof value.fallbackToTags!=='boolean')throw Error('fallbackToTags must be a boolean.');
  return {...legacyNormalize(legacyPublisherCompatibility(value),units),articleTagsMode:value.articleTagsMode??'legacy',fallbackToTags:value.fallbackToTags??false};
}
export function hasAdvancedPublisherCompatibility(config){
  const value=config?.runtimeControls?.publisherCompatibility;
  return !!value&&typeof value==='object'&&((value.articleTagsMode!==undefined&&value.articleTagsMode!=='legacy')||(value.fallbackToTags!==undefined&&value.fallbackToTags!==false));
}
