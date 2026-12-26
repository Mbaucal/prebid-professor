import {parse} from 'acorn';
import {compileRuntime3414} from '../runtime-3414/compiler.mjs';
import {runtimeBody3412,rewrite3412,walk3412} from '../runtime-3412/publisher.mjs';
import {compilationInput3414Preview2} from './snapshot.mjs';
import {createContainerRecovery3414Preview2} from './browser-container.mjs';
import {createPublisherIntegration3414Preview2} from './browser-publisher-legacy.mjs';
import {createPublisher3414Preview2} from './browser-publisher.mjs';
import {createGamAutomaticLazy3414Preview2} from './browser-gam-lazy.mjs';

const ID='ad-runtime-3.41.4-preview.2',VERSION='3.41.4-preview.2';
function serializedFactory(factory,binding,canonicalName) {
  const source=factory.toString(),tree=parse(source,{ecmaVersion:2015});
  const declaration=tree.body[0];
  // Worker bundling may rename Function.name. The installed canonical source,
  // rather than that mutable/renamed property, owns this serialization boundary.
  if(tree.body.length!==1||declaration.type!=='FunctionDeclaration'||declaration.id.name!==canonicalName)
    throw Error('HTML3414 Preview2 requires its canonical function source.');
  return source.slice(0,declaration.id.start)+binding+source.slice(declaration.id.end);
}
/** The optional Automatic BTF owner exists only in a GAM-only program without saved lazy rules covering BTF. */
export function automaticGamOwner3414Preview2(source) {
  return runtimeBody3412(source).some(node=>node.type==='FunctionDeclaration'&&node.id.name==='createGamAutomaticLazy3413');
}
/** A read-only admission scan must not consume deferred discovery delivery. */
export function patchRuntime3414Preview2(source,projection) {
  if(!['gam-only','extended-gam','native'].includes(projection))throw Error('HTML3414 Preview2 requires its explicit projection.');
  const body=runtimeBody3412(source),markers=body.filter(node=>node.test?.argument?.callee?.name==='initializeAdRuntimeMetadata');
  const identity=markers.length===1?markers[0].test.argument.arguments[1]?.elements?.[3]:null;
  if(identity?.value!=='ad-runtime-3.41.4')throw Error('HTML3414 Preview2 inherited runtime identity changed.');
  const publisher=projection==='gam-only'?'createPublisherIntegration':'createPublisher3412';
  const factories={createContainerRecovery:[createContainerRecovery3414Preview2,'createContainerRecovery3414Preview2'],[publisher]:projection==='gam-only'?[createPublisherIntegration3414Preview2,'createPublisherIntegration3414Preview2']:[createPublisher3414Preview2,'createPublisher3414Preview2']};
  // The optional Automatic BTF owner exists only in a GAM-only program without
  // saved lazy rules. Where it exists, Preview2 owns its handed-job readiness.
  const automatic=automaticGamOwner3414Preview2(source);
  if(automatic&&projection!=='gam-only')throw Error('HTML3414 Preview2 Automatic BTF owner left its GAM-only projection.');
  if(automatic)factories.createGamAutomaticLazy3413=[createGamAutomaticLazy3414Preview2,'createGamAutomaticLazy3414Preview2'];
  const counts={createContainerRecovery:0,[publisher]:0,metadata:0,...(automatic?{createGamAutomaticLazy3413:0}:{})};
  source=rewrite3412(source,(node,_parent,edit)=>{
    if(node.type==='FunctionDeclaration'&&Object.hasOwn(factories,node.id.name)){
      if(!body.includes(node)&&!body.some(entry=>entry.start===node.start&&entry.end===node.end))throw Error('HTML3414 Preview2 factory left its owned runtime.');
      edit(node,serializedFactory(factories[node.id.name][0],node.id.name,factories[node.id.name][1]));counts[node.id.name]++;return false;
    }
    if(node.type==='Literal'&&node.start===identity.start&&node.end===identity.end){edit(node,JSON.stringify(ID));counts.metadata++;return false;}
    if(node.type==='CallExpression'&&node.callee.object?.name==='Object'&&node.callee.property?.name==='getOwnPropertyDescriptor'&&node.arguments[0]?.name==='window'&&node.arguments[1]?.value==='__AD_AB_SDK_3414'){
      edit(node.arguments[1],'"__AD_AB_SDK_3414_PREVIEW2"');return false;
    }
    if(node.type==='BinaryExpression'&&node.operator==='!=='&&node.left.object?.name==='context'&&node.left.property?.name==='runtimeId'&&node.right.value==='ad-runtime-3.41.4'){
      edit(node.right,JSON.stringify(ID));return false;
    }
    const owned=node.type==='FunctionDeclaration'&&node.id.name==='createAdLifecycle'||
      node.type==='VariableDeclarator'&&node.id.name==='AD_BID_CACHE'||
      node.type==='VariableDeclarator'&&node.id.name==='snapshot'&&node.init?.type==='FunctionExpression'||
      node.type==='CallExpression'&&node.callee.property?.name==='defineProperty'&&['__AD_VIEWABILITY','__AD_FLOORS','__AD_RUNTIME_DIAGNOSTICS'].includes(node.arguments[1]?.value);
    if(owned){
      walk3412(node,child=>{if(child.type==='Property'&&['version','runtimeVersion'].includes(child.key.name??child.key.value)&&child.value.value==='3.41.4')edit(child.value,JSON.stringify(VERSION));});
      return false;
    }
  });
  for(const [name,count]of Object.entries(counts))if(count!==1)throw Error('HTML3414 Preview2 expected one '+name+' ('+count+').');
  return source;
}
export function compileRuntime3414Preview2(input,bootstrapToken) {
  const value=compilationInput3414Preview2(input),previous=compileRuntime3414(value.inherited,bootstrapToken);
  const adsJs=patchRuntime3414Preview2(previous.adsJs,value.mode.projection);
  return {...previous,adsJs,adsMinJs:adsJs,patches:[...previous.patches,
    '3.41.4-preview.2: retain publisher discovery changes across non-notifying admission scans; container recovery wakes only from its own deferred checkpoint']};
}
