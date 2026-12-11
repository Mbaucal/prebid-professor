import {parse} from 'acorn';
import {compileRuntime335} from '../runtime-335/compiler.mjs';
import {compilationInput,rememberInput} from '../runtime-3191/identity.mjs';
export {idempotentStickyStyles} from '../runtime-335/compiler.mjs';

const literal=value=>JSON.stringify(value);
function nodes(root,predicate){const found=[];(function walk(node,parents=[]){if(!node||typeof node!=='object')return;if(predicate(node,parents))found.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(child=>walk(child,[...parents,node]));else if(value&&typeof value==='object')walk(value,[...parents,node]);})(root);return found;}
function once(source,before,after){if(source.split(before).length!==2)throw Error('3.35.1 expected one cleanup boundary: '+before.trim());return source.replace(before,()=>after);}
function replaceFunction(source,name,transform){const matches=nodes(parse(source,{ecmaVersion:2015}),node=>node.type==='FunctionDeclaration'&&node.id?.name===name);if(matches.length!==1)throw Error('3.35.1 expected one '+name);const node=matches[0];return source.slice(0,node.start)+transform(source.slice(node.start,node.end))+source.slice(node.end);}
function reprofile(source){
  const edits=nodes(parse(source,{ecmaVersion:2015}),(node,parents)=>node.type==='Literal'&&(
    node.value==='ad-runtime-3.35.0'&&parents.some(parent=>parent.type==='CallExpression'&&parent.callee?.name==='initializeAdRuntimeMetadata')||
    node.value==='3.35.0'&&parents.at(-1)?.type==='Property'&&['version','runtimeVersion'].includes(parents.at(-1)?.key?.name??parents.at(-1)?.key?.value)&&parents.some(parent=>
      parent.type==='VariableDeclarator'&&parent.id?.name==='AD_BID_CACHE'||parent.type==='FunctionDeclaration'&&parent.id?.name==='createAdLifecycle'||
      parent.type==='CallExpression'&&parent.callee?.property?.name==='defineProperty'&&['__AD_VIEWABILITY','__AD_FLOORS'].includes(parent.arguments[1]?.value))));
  for(const edit of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,edit.start)+literal(edit.value==='ad-runtime-3.35.0'?'ad-runtime-3.35.1':'3.35.1')+source.slice(edit.end);
  return source;
}

/** Immutable3350 remains the full engine. This explicitly selected patch only
 * releases completed/cancelled readiness operations and their caller locks. */
export function compileRuntime3351(input){
  if(input.core?.generatorProfileId!=='ad-runtime-3.35.1')throw Error('Select the explicit full managed patch3.35.1.');
  const inherited={...input,core:{...input.core,generatorProfileId:'ad-runtime-3.35.0'}};
  const identity=compilationInput(input);rememberInput(inherited,identity.safeInput,identity.identity);
  const previous=compileRuntime335(inherited);let source=reprofile(previous.adsJs);
  source=replaceFunction(source,'createAdReadiness',text=>{
    text=once(text,'function managedWaiter(fn,lease){fn.managedLease=lease;return fn;}','function managedWaiter(fn,lease,cancel){fn.managedLease=lease;fn.managedCancel=cancel;return fn;}');
    text=once(text,"    function managedCancel(){if(managedCancelled)return;managedCancelled=true;if(managedAbort)managedAbort();if(typeof input.onManagedCancel==='function')input.onManagedCancel();}","    function managedForget(){var index=managedOperations.indexOf(managedCancel);if(index>=0)managedOperations.splice(index,1);}\n    function managedCancel(){if(managedCancelled)return;managedCancelled=true;managedForget();if(managedAbort)managedAbort();if(typeof input.onManagedCancel==='function')input.onManagedCancel();}");
    text=once(text,'        var managedIndex=managedOperations.indexOf(managedCancel);if(managedIndex>=0)managedOperations.splice(managedIndex,1);','        managedForget();');
    text=once(text,"        if(!managedValid()){note('disposed-auction');return;}","        if(!managedValid()){managedCancel();note('disposed-auction');return;}");
    text=once(text,'        if (settled||!managedValid())return; pb = readyPb;','        if(settled)return;if(!managedValid()){managedCancel();return;} pb = readyPb;');
    text=replaceFunction(text,'request',request=>{
      request=request.replaceAll('if(!managedValid())return;','if(!managedValid()){managedCancel();return;}').replaceAll(',managedLease)',',managedLease,managedCancel)');
      if(input.keywordGate?.enabled)request=once(request,"        options.keywordGate.bypass();\n        if(typeof input.bidsBackHandler==='function')input.bidsBackHandler();","        options.keywordGate.bypass();\n        managedForget();\n        if(typeof input.bidsBackHandler==='function')input.bidsBackHandler();");
      return request;
    });
    text=once(text,'+managedOperations.length,cmpTimers:', '+managedOperations.length,pendingOperations:managedOperations.length,cmpTimers:');
    return replaceFunction(text,'whenConsent',fn=>fn.replaceAll('if(fn.managedLease&&!_adLifecycle.valid(fn.managedLease))return;','if(fn.managedLease&&!_adLifecycle.valid(fn.managedLease)){if(fn.managedCancel)fn.managedCancel();return;}'));
  });
  parse(source,{ecmaVersion:2015});
  return {...previous,adsJs:source,adsMinJs:source,patches:[...previous.patches,'3.35.1 releases matching-keyword bypass operations and cancels invalid deferred work without keeping an instance pending']};
}
