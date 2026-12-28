import {compileRuntime3414Preview2} from '../runtime-3414-preview2/compiler.mjs';
import {runtimeBody3412,rewrite3412,walk3412} from '../runtime-3412/publisher.mjs';
import {compilationInput3414Preview3} from './snapshot.mjs';
import {patchStickyRefresh3414Preview3} from './sticky-refresh.mjs';

const ID='ad-runtime-3.41.4-preview.3',VERSION='3.41.4-preview.3';
const PARENT_ID='ad-runtime-3.41.4-preview.2',PARENT_VERSION='3.41.4-preview.2';
/** Rebind the Preview2 identity, then apply the reviewed Sticky refresh change.
 * Every other inherited program byte, setting and publisher string is kept. */
export function patchRuntime3414Preview3(source,projection) {
  if(!['gam-only','extended-gam','native'].includes(projection))throw Error('HTML3414 Preview3 requires its explicit projection.');
  const body=runtimeBody3412(source),markers=body.filter(node=>node.test?.argument?.callee?.name==='initializeAdRuntimeMetadata');
  const identity=markers.length===1?markers[0].test.argument.arguments[1]?.elements?.[3]:null;
  if(identity?.value!==PARENT_ID)throw Error('HTML3414 Preview3 inherited runtime identity changed.');
  // The SDK context and its runtime check exist only in a native (Prebid) program.
  const native=projection==='native'?1:0;
  const counts={metadata:0,sdkContext:0,sdkRuntime:0,owned:0,version:0};
  source=rewrite3412(source,(node,_parent,edit)=>{
    if(node.type==='Literal'&&node.start===identity.start&&node.end===identity.end){edit(node,JSON.stringify(ID));counts.metadata++;return false;}
    if(node.type==='CallExpression'&&node.callee.object?.name==='Object'&&node.callee.property?.name==='getOwnPropertyDescriptor'&&node.arguments[0]?.name==='window'&&node.arguments[1]?.value==='__AD_AB_SDK_3414_PREVIEW2'){
      edit(node.arguments[1],'"__AD_AB_SDK_3414_PREVIEW3"');counts.sdkContext++;return false;
    }
    if(node.type==='BinaryExpression'&&node.operator==='!=='&&node.left.object?.name==='context'&&node.left.property?.name==='runtimeId'&&node.right.value===PARENT_ID){
      edit(node.right,JSON.stringify(ID));counts.sdkRuntime++;return false;
    }
    // Runtime-owned diagnostics report this selection. The reviewed Preview2
    // factories keep their own component version text unchanged.
    const owned=node.type==='FunctionDeclaration'&&node.id.name==='createAdLifecycle'||
      node.type==='VariableDeclarator'&&node.id.name==='AD_BID_CACHE'||
      node.type==='VariableDeclarator'&&node.id.name==='snapshot'&&node.init?.type==='FunctionExpression'||
      node.type==='CallExpression'&&node.callee.property?.name==='defineProperty'&&['__AD_VIEWABILITY','__AD_FLOORS','__AD_RUNTIME_DIAGNOSTICS'].includes(node.arguments[1]?.value);
    if(owned){
      counts.owned++;
      walk3412(node,child=>{if(child.type==='Property'&&['version','runtimeVersion'].includes(child.key.name??child.key.value)&&child.value.value===PARENT_VERSION){edit(child.value,JSON.stringify(VERSION));counts.version++;}});
      return false;
    }
  });
  if(counts.metadata!==1)throw Error('HTML3414 Preview3 expected one metadata identity ('+counts.metadata+').');
  if(counts.sdkContext!==native||counts.sdkRuntime!==native)throw Error('HTML3414 Preview3 SDK context identity changed ('+counts.sdkContext+'/'+counts.sdkRuntime+').');
  // Each runtime-owned diagnostic the saved settings emit (the bid cache
  // settings, the dynamic floors or bid viewability diagnostics) reports exactly
  // one Preview2 runtime version; programs without them report none. A missing
  // or repeated version would leave a mixed identity.
  if(counts.version!==counts.owned)throw Error('HTML3414 Preview3 expected one runtime version per owned diagnostic ('+counts.version+'/'+counts.owned+').');
  return patchStickyRefresh3414Preview3(source);
}
export function compileRuntime3414Preview3(input,bootstrapToken) {
  const value=compilationInput3414Preview3(input),previous=compileRuntime3414Preview2(value.inherited,bootstrapToken);
  const adsJs=patchRuntime3414Preview3(previous.adsJs,value.mode.projection);
  return {...previous,adsJs,adsMinJs:adsJs,patches:[...previous.patches,
    '3.41.4-preview.3: a geometry sample that pauses an in-view position measures it once more after its check interval, so the Sticky refreshes after its fade-in']};
}
