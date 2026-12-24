import {parse} from 'acorn';
import {compileRuntime3413} from '../runtime-3413/compiler.mjs';
import {runtimeBody3412 as runtimeBody3413,rewrite3412 as rewrite3413,walk3412 as walk3413} from '../runtime-3412/publisher.mjs';
import {compilationInput3414} from './snapshot.mjs';
import {patchConsentLifecycle3414} from './consent-lifecycle.mjs';

/** Keep inherited physical ownership while selecting the new CMP lifecycle. */
export function reprofileRuntime3414(source) {
  const body=runtimeBody3413(source),markers=body.filter(node=>node.test?.argument?.callee?.name==='initializeAdRuntimeMetadata');
  const identity=markers.length===1?markers[0].test.argument.arguments[1]?.elements?.[3]:null;
  if(identity?.value!=='ad-runtime-3.41.3')throw Error('HTML3414 inherited runtime identity changed.');
  let metadata=0;
  source=rewrite3413(source,(node,_parent,edit)=>{
    if(node.type==='Literal'&&node.start===identity.start&&node.end===identity.end){edit(node,'"ad-runtime-3.41.4"');metadata++;return false;}
    // Native child IDs and canonical factories stay inherited. The new AB
    // context nevertheless must name the explicitly selected version.
    if(node.type==='CallExpression'&&node.callee.object?.name==='Object'&&node.callee.property?.name==='getOwnPropertyDescriptor'&&node.arguments[0]?.name==='window'&&node.arguments[1]?.value==='__AD_AB_SDK_3413'){
      edit(node.arguments[1],'"__AD_AB_SDK_3414"');return false;
    }
    if(node.type==='BinaryExpression'&&node.operator==='!=='&&node.left.object?.name==='context'&&node.left.property?.name==='runtimeId'&&node.right.value==='ad-runtime-3.41.3'){
      edit(node.right,'"ad-runtime-3.41.4"');return false;
    }
    const owned=node.type==='FunctionDeclaration'&&['createPublisher3412','createAdLifecycle'].includes(node.id.name)||
      node.type==='VariableDeclarator'&&node.id.name==='AD_BID_CACHE'||
      node.type==='VariableDeclarator'&&node.id.name==='snapshot'&&node.init?.type==='FunctionExpression'||
      node.type==='CallExpression'&&node.callee.property?.name==='defineProperty'&&['__AD_VIEWABILITY','__AD_FLOORS','__AD_RUNTIME_DIAGNOSTICS'].includes(node.arguments[1]?.value);
    if(owned){
      walk3413(node,child=>{if(child.type==='Property'&&['version','runtimeVersion'].includes(child.key.name??child.key.value)&&child.value.value==='3.41.3')edit(child.value,'"3.41.4"');});
      return false;
    }
  });
  // rewrite3413 reparses: match the marker by its stable range, not AST identity.
  if(metadata!==1)throw Error('HTML3414 requires one inherited metadata identity.');
  parse(source,{ecmaVersion:2015});
  return source;
}
export function patchRuntime3414(source,projection) {
  if(!['gam-only','extended-gam','native'].includes(projection))throw Error('HTML3414 requires its explicit projection.');
  return reprofileRuntime3414(patchConsentLifecycle3414(source,projection));
}
export function compileRuntime3414(input,bootstrapToken) {
  const value=compilationInput3414(input),previous=compileRuntime3413(value.inherited,bootstrapToken);
  const adsJs=patchRuntime3414(previous.adsJs,value.mode.projection);
  return {...previous,adsJs,adsMinJs:adsJs,patches:[...previous.patches,
    '3.41.4: authoritative late CMP startup can recover before an owned consent decision; inherited Automatic BTF ownership is preserved']};
}
