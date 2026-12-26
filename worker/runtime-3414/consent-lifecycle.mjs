import {parse} from 'acorn';
import {createConsentLifecycle} from '../runtime-338/browser-readiness.mjs';
import {createReadiness3412} from '../runtime-3412/browser-readiness.mjs';
import {createConsentLifecycle3414} from './browser-consent-lifecycle.mjs';

const projections=new Set(['gam-only','extended-gam','native']);
function walk(node,visit,parent=null){
  if(!node||typeof node!=='object')return;
  if(typeof node.type==='string')visit(node,parent);
  for(const [key,value]of Object.entries(node)){
    if(['start','end','loc','raw'].includes(key))continue;
    if(Array.isArray(value))for(const child of value)walk(child,visit,node);
    else if(value&&typeof value==='object')walk(value,visit,node);
  }
}
function canonical(node){
  if(Array.isArray(node))return node.map(canonical);
  if(!node||typeof node!=='object')return node;
  const result=Object.fromEntries(Object.entries(node).filter(([key])=>!['start','end','loc','raw'].includes(key))
    .map(([key,value])=>[key,canonical(value)]));
  // The checked non-compressing printer can turn {api: api} into {api}.
  // Preserve every key/value and binding node while treating that spelling
  // alone as equivalent to its unchanged inherited source.
  if(result.type==='Property'&&result.kind==='init'&&!result.method&&!result.computed&&
      result.key?.type==='Identifier'&&result.value?.type==='Identifier'&&result.key.name===result.value.name)result.shorthand=false;
  return result;
}
const parsedFunction=source=>parse('('+source+')',{ecmaVersion:2015}).body[0].expression;
const key=node=>node.key?.name??node.key?.value;
const inheritedLifecycle=parse(createConsentLifecycle.toString(),{ecmaVersion:2015}).body[0];
const nativeHooks=[];
walk(parsedFunction(createReadiness3412.toString()),node=>{
  if(node.type==='Property'&&key(node)==='nativeStarted')nativeHooks.push(node.value);
});
if(nativeHooks.length!==1)throw Error('The inherited native controller must have one native observation hook.');
const legacyGamHook=parsedFunction("function(){try{var sdk=win.pbjs;return !!(win.googletag&&win.googletag.apiReady)||!!(sdk&&(sdk.libLoaded===true||typeof sdk.requestBids==='function'&&typeof sdk.setConfig==='function'&&typeof sdk.onEvent==='function'||typeof sdk.getConfig==='function'&&sdk.getConfig('consentManagement')));}catch(_){return true;}}");

/** Replace only the explicitly inherited lifecycle and its observation hook. */
export function patchConsentLifecycle3414(source,projection){
  if(typeof source!=='string'||!projections.has(projection))throw Error('HTML3414 requires an explicit inherited HTML projection.');
  const tree=parse(source,{ecmaVersion:2015}),factories=[],references=[],hooks=[];
  walk(tree,(node,parent)=>{
    if(node.type==='FunctionDeclaration'&&node.id?.name==='createConsentLifecycle')factories.push(node);
    if(node.type==='Identifier'&&node.name==='createConsentLifecycle'&&!(parent?.type==='FunctionDeclaration'&&parent.id===node))references.push(node);
    if(node.type==='Property'&&key(node)==='nativeStarted'&&node.value?.type==='FunctionExpression')hooks.push(node.value);
  });
  if(factories.length!==1||references.length!==1||hooks.length!==1)throw Error('HTML3414 inherited lifecycle boundaries changed.');
  if(JSON.stringify(canonical(factories[0]))!==JSON.stringify(canonical(inheritedLifecycle)))throw Error('HTML3414 requires the unchanged inherited CMP lifecycle.');
  const expectedHook=projection==='gam-only'?legacyGamHook:nativeHooks[0];
  if(JSON.stringify(canonical(hooks[0]))!==JSON.stringify(canonical(expectedHook)))throw Error('HTML3414 inherited native observation hook changed.');
  const nativeHook=projection==='native'?
    "function(){try{var field=Object.getOwnPropertyDescriptor(win,'pbjs');return !!(win.googletag&&win.googletag.apiReady)||!!(sdk&&typeof sdk.owns==='function'&&field&&Object.prototype.hasOwnProperty.call(field,'value')&&sdk.owns(field.value));}catch(_){return true;}}":
    "function(){try{return !!(win.googletag&&win.googletag.apiReady);}catch(_){return true;}}";
  const edits=[{node:factories[0],value:createConsentLifecycle3414.toString()},
    {node:references[0],value:'createConsentLifecycle3414'},{node:hooks[0],value:nativeHook}];
  edits.sort((a,b)=>b.node.start-a.node.start);
  let output=source;
  for(const {node,value}of edits)output=output.slice(0,node.start)+value+output.slice(node.end);
  parse(output,{ecmaVersion:2015});
  return output;
}
