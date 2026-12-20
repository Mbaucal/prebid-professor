import {parse} from 'acorn';
import {compileRuntime339} from '../runtime-339/compiler.mjs';
import {compilationInput340} from './snapshot.mjs';
import {patchRefresh340} from './refresh.mjs';
import {installRevenue} from './loading.mjs';

export function patchRuntime340(source,input){
  const guarded=patchRefresh340(source,input);
  const result=installRevenue(guarded,input);
  parse(result,{ecmaVersion:2015});
  return result;
}
export function compileRuntime340(input){
  const original=compileRuntime339(compilationInput340(input).input);
  const adsJs=patchRuntime340(original.adsJs,input);
  return {...original,adsJs,adsMinJs:adsJs,patches:[...original.patches,'3.40.0: guard automatic refresh at handoff, configure loading and expose local outcomes']};
}
