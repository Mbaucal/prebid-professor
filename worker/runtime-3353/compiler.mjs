import {parse} from 'acorn';
import {compileRuntime3352} from '../runtime-3352/compiler.mjs';
import {compilationInput,rememberInput} from '../runtime-3191/identity.mjs';
export {idempotentStickyStyles} from '../runtime-3352/compiler.mjs';
function nodes(root,predicate){const result=[];(function walk(node,parents=[]){if(!node||typeof node!=='object')return;if(predicate(node,parents))result.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(child=>walk(child,[...parents,node]));else if(value&&typeof value==='object')walk(value,[...parents,node]);})(root);return result;}
function once(source,before,after){if(source.split(before).length!==2)throw Error('3.35.3 expected one service boot boundary: '+before.trim());return source.replace(before,()=>after);}
function changeFunction(source,name,transform){const found=nodes(parse(source,{ecmaVersion:2015}),node=>node.type==='FunctionDeclaration'&&node.id?.name===name);if(found.length!==1)throw Error('3.35.3 expected one '+name);const node=found[0];return source.slice(0,node.start)+transform(source.slice(node.start,node.end))+source.slice(node.end);}
function reprofile(source){const edits=nodes(parse(source,{ecmaVersion:2015}),(node,parents)=>node.type==='Literal'&&(
  node.value==='ad-runtime-3.35.2'&&parents.some(parent=>parent.type==='CallExpression'&&parent.callee?.name==='initializeAdRuntimeMetadata')||
  node.value==='3.35.2'&&parents.at(-1)?.type==='Property'&&['version','runtimeVersion'].includes(parents.at(-1)?.key?.name??parents.at(-1)?.key?.value)&&parents.some(parent=>parent.type==='VariableDeclarator'&&parent.id?.name==='AD_BID_CACHE'||parent.type==='FunctionDeclaration'&&parent.id?.name==='createAdLifecycle'||parent.type==='CallExpression'&&parent.callee?.property?.name==='defineProperty'&&['__AD_VIEWABILITY','__AD_FLOORS'].includes(parent.arguments[1]?.value))));for(const edit of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,edit.start)+JSON.stringify(edit.value==='3.35.2'?'3.35.3':'ad-runtime-3.35.3')+source.slice(edit.end);return source;}

/** Preserve the full engine; document-owned formats also boot native services
 * when the host has no mounted ordinary display components. */
export function compileRuntime3353(input){
  if(input.core?.generatorProfileId!=='ad-runtime-3.35.3')throw Error('Select full managed patch 3.35.3.');
  const inherited={...input,core:{...input.core,generatorProfileId:'ad-runtime-3.35.2'}},identity=compilationInput(input);rememberInput(inherited,identity.safeInput,identity.identity);
  const previous=compileRuntime3352(inherited);let source=reprofile(previous.adsJs);
  source=changeFunction(source,'createAdLifecycle',text=>changeFunction(text,'pump',fn=>once(fn,'    if(!documentStarted){documentStarted=true;',`    if(!documentStarted){
      try{engine.services();}catch(_){failed=true;failure={code:'gpt-services-error',message:'The wrapper could not start its owned GPT services.'};totals.errors++;note('gpt-services-error');publish();return;}
      documentStarted=true;`)));
  const calls=nodes(parse(source,{ecmaVersion:2015}),node=>node.type==='CallExpression'&&node.callee?.name==='createAdLifecycle');if(calls.length!==1)throw Error('3.35.3 expected one managed engine binding.');const engine=calls[0].arguments[2];
  source=source.slice(0,engine.end-1)+`,
    services:function(){if(window.__ADS_GPT_SERVICES_ENABLED===true)return;if(googletag.pubadsReady===true)throw Error('GPT services were enabled by another owner.');googletag.enableServices();window.__ADS_GPT_SERVICES_ENABLED=true;}
  `+source.slice(engine.end-1);
  parse(source,{ecmaVersion:2015});return {...previous,adsJs:source,adsMinJs:source,patches:[...previous.patches,'3.35.3 starts owned GPT services once after consent and business readiness even when only document-owned formats are configured']};
}
