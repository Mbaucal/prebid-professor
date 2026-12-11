import {expectedIntegrationKitFiles} from './build.mjs';
const kitNames=new Set(expectedIntegrationKitFiles('both'));
/** Decode only one time; permit the exact known kit files, never an arbitrary path. */
export function packageFileName(raw,{testOnly=false}={}){
 if(typeof raw!=='string'||raw.length>512)return null;
 const legacy=testOnly?/^[A-Za-z0-9.-]+$/:/^[A-Za-z][A-Za-z0-9.-]*$/;
 if(legacy.test(raw))return raw;
 let name;try{name=decodeURIComponent(raw);}catch{return null;}
 return kitNames.has(name)?name:null;
}
