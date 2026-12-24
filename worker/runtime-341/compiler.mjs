import {parse} from 'acorn';
import {compileRuntime3401} from '../runtime-3401/compiler.mjs';
import {compileRuntime333} from '../runtime-333/compiler.mjs';
import {compilationInput341} from './snapshot.mjs';
import {runtimeBody341,patchPublisher341,walk341,changeFunction341} from './publisher.mjs';
import {patchReadiness341} from './readiness.mjs';
import {patchNativeAdapters341} from './native-adapters.mjs';
import {patchRefresh341} from './refresh.mjs';
import {patchLoading341} from './loading.mjs';
import {installNativeBootstrap341,verifiedBootstrapMetadata341} from './native-bootstrap.mjs';
import {compileInactive341} from './inactive.mjs';

/** Only the owned metadata call changes in the qualified GAM-only path. */
export function reprofileRuntime341(source,oldId='ad-runtime-3.40.1'){
  const calls=runtimeBody341(source).filter(node=>node.test?.argument?.callee?.name==='initializeAdRuntimeMetadata');
  const identity=calls.length===1?calls[0].test.argument.arguments[1]?.elements?.[3]:null;
  if(identity?.value!==oldId)throw Error('Unexpected inherited HTML runtime identity.');
  const edits=[{start:identity.start,end:identity.end,text:'"ad-runtime-3.41.0"'}];
  if(oldId==='ad-runtime-3.33.0')walk341(parse(source,{ecmaVersion:2015}),node=>{
    const cache=node.type==='VariableDeclarator'&&node.id.name==='AD_BID_CACHE';
    const diagnostic=node.type==='CallExpression'&&node.callee.property?.name==='defineProperty'&&['__AD_VIEWABILITY','__AD_FLOORS'].includes(node.arguments[1]?.value);
    if(!cache&&!diagnostic)return;
    walk341(node,child=>{if(child.type==='Property'&&['version','runtimeVersion'].includes(child.key.name??child.key.value)&&child.value.value==='3.33.0')edits.push({start:child.value.start,end:child.value.end,text:'"3.41.0"'});});return false;
  });
  let result=source;for(const edit of edits.sort((a,b)=>b.start-a.start))result=result.slice(0,edit.start)+edit.text+result.slice(edit.end);
  parse(result,{ecmaVersion:2015});
  return result;
}
export function compileRuntime341(input,bootstrapToken){
  const prepared=compilationInput341(input);
  if(prepared.inactive){if(bootstrapToken!==undefined&&bootstrapToken!==null)throw Error('An inactive runtime cannot acquire a native SDK.');return compileInactive341(input);}
  if(prepared.mode.projection==='gam-only'){
    if(bootstrapToken!==undefined&&bootstrapToken!==null)throw Error('A GAM-only runtime cannot acquire a native SDK.');
    const result=compileRuntime3401(prepared.input),adsJs=reprofileRuntime341(result.adsJs);
    return {...result,adsJs,adsMinJs:adsJs,patches:[...result.patches,'3.41.0: qualified GAM-only behavior with retained native configuration']};
  }
  if(prepared.mode.effectivePrebid)verifiedBootstrapMetadata341(input,bootstrapToken);
  else if(bootstrapToken!==undefined&&bootstrapToken!==null)throw Error('A GAM-only runtime cannot acquire a native SDK.');
  const result=compileRuntime333(prepared.input);
  let adsJs=result.adsJs;
  if(!prepared.mode.effectivePrebid&&input.countrySignal===null){
    const countries=parse(adsJs,{ecmaVersion:2015}).body.filter(node=>{let found=false;walk341(node,child=>{if(child.type==='FunctionExpression'&&child.id?.name==='createCountrySignal')found=true;});return found;});
    if(countries.length!==1)throw Error('HTML341 optional country bootstrap boundary changed.');
    adsJs=adsJs.slice(0,countries[0].start)+adsJs.slice(countries[0].end);
    adsJs=changeFunction341(adsJs,'adGeoStart',()=>"function adGeoStart(){AD_GEO_STATE.settled=true;AD_GEO_STATE.country=null;}");
  }
  adsJs=patchPublisher341(adsJs,input);
  adsJs=patchReadiness341(adsJs,input);
  adsJs=patchNativeAdapters341(adsJs,input);
  adsJs=patchRefresh341(adsJs,input);
  adsJs=patchLoading341(adsJs,input);
  adsJs=reprofileRuntime341(adsJs,'ad-runtime-3.33.0');
  adsJs=installNativeBootstrap341(adsJs,input,bootstrapToken);
  parse(adsJs,{ecmaVersion:2015});
  return {...result,adsJs,adsMinJs:adsJs,patches:[...result.patches,'3.41.0: shared native identity, verified SDK, CMP lifecycle and per-position auction/handoff refresh ownership']};
}
