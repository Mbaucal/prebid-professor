/** Platform-only dormant SDK preference; never an active/verified SDK pin. */
import {isHtml341Runtime} from '../../shared/runtime-html/artifact-profile.mjs';
import {RuntimeSelectionError} from '../runtime/site-runtime-selection.mjs';
const KEY='builtinRuntimePrebidIntent';
const fail=(code,message,status=422)=>{throw new RuntimeSelectionError(code,message,status);};
const plain=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
export function checkedBuildIntentId(value){
 if(value!==null&&(typeof value!=='string'||!/^[A-Za-z0-9_-]{1,120}$/.test(value)))fail('invalid_selection','Choose an exact saved Prebid build or leave setup pending.');
 return value;
}
export function storedPrebidBuildIntent(config){
 if(!Object.hasOwn(config,KEY))return {present:false,id:null};
 const memo=config[KEY];
 const keys=Object.keys(memo??{}).sort().join('|');
 if(!plain(memo)||!['requestedPrebidBuildId|schemaVersion','legacyPrebidBuildId|requestedPrebidBuildId|schemaVersion'].includes(keys)||memo.schemaVersion!==1)fail('invalid_selection','Saved Prebid preference needs review.');
 const id=checkedBuildIntentId(memo.requestedPrebidBuildId);
 return {present:true,id,legacyId:Object.hasOwn(memo,'legacyPrebidBuildId')?checkedBuildIntentId(memo.legacyPrebidBuildId):id};
}
export function savedPrebidBuildIntent(config){
 const selection=config?.builtinRuntimeSelection;
 if(selection?.schemaVersion===2&&isHtml341Runtime(selection.runtime))return {present:true,id:checkedBuildIntentId(selection.requestedPrebidBuildId)};
 if(selection?.schemaVersion===1&&selection.prebid!==null&&selection.prebid!==undefined)return {present:true,id:checkedBuildIntentId(selection.prebid.id)};
 const memo=storedPrebidBuildIntent(config);
 return {present:memo.present,id:memo.present?memo.legacyId:null};
}
export function runtimeVersionPrebidBuildIntent(config,target){
 if(isHtml341Runtime(target)&&!isHtml341Runtime(config.builtinRuntimeSelection?.runtime)){
  const memo=storedPrebidBuildIntent(config);if(memo.present)return {present:true,id:memo.id};
 }
 return savedPrebidBuildIntent(config);
}
export function rememberPrebidBuildIntent(config,id){
 return {...config,[KEY]:{schemaVersion:1,requestedPrebidBuildId:checkedBuildIntentId(id)}};
}
export function rememberLegacyPrebidBuildIntent(config,id){
 const memo=storedPrebidBuildIntent(config),legacy=checkedBuildIntentId(id);
 if(!memo.present)return rememberPrebidBuildIntent(config,legacy);
 return {...config,[KEY]:{schemaVersion:1,requestedPrebidBuildId:memo.id,...(legacy!==memo.id?{legacyPrebidBuildId:legacy}:{})}};
}
export function ownedCurrentBuildIntent(snapshot,siteId,id){
 const builds=snapshot.prebidBuilds;
 if(id===null||!Array.isArray(builds)||builds.length!==1||builds[0]?.id!==id)return false;
 const row=builds[0];
 // OFF consumes no object. The frozen ON readers still own path, byte,
 // version and module verification, including historical key conventions.
 return row.publisher_id===siteId&&row.status==='current'&&typeof row.file_key==='string'&&!!row.file_key;
}
/** Capture caller data before awaits; do not invoke accessors or lose fields. */
export function captureSelectionData(value){
 let count=0;
 function copy(item,depth){
  if(++count>20000||depth>32)fail('invalid_input','Selection input exceeds the supported structure.');
  if(item===null||typeof item==='boolean'||typeof item==='string'||typeof item==='number'&&Number.isFinite(item))return item;
  const array=Array.isArray(item);
  if(!item||typeof item!=='object'||(!array&&!plain(item))||array&&Object.getPrototypeOf(item)!==Array.prototype||Object.getOwnPropertySymbols(item).length)fail('invalid_input','Selection input must contain plain JSON data.');
  const result=array?[]:{};
  for(const key of Object.getOwnPropertyNames(item)){
   if(array&&key==='length')continue;
   const property=Object.getOwnPropertyDescriptor(item,key);
   if(['__proto__','prototype','constructor'].includes(key)||!property.enumerable||!Object.hasOwn(property,'value')||array&&!/^(0|[1-9][0-9]*)$/.test(key))fail('invalid_input','Selection input contains an unsupported property.');
   Object.defineProperty(result,key,{value:copy(property.value,depth+1),enumerable:true,writable:true,configurable:true});
  }
  if(array&&Object.keys(item).length!==item.length)fail('invalid_input','Sparse arrays are not accepted.');
  return result;
 }
 const result=copy(value,0);
 if(new TextEncoder().encode(JSON.stringify(result)).byteLength>1024*1024)fail('invalid_input','Selection input is too large.');
 return result;
}
