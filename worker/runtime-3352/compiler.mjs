import {parse} from 'acorn';
import {compileRuntime3351} from '../runtime-3351/compiler.mjs';
import {compilationInput,rememberInput} from '../runtime-3191/identity.mjs';
export {idempotentStickyStyles} from '../runtime-3351/compiler.mjs';
function nodes(root,predicate){const result=[];(function walk(node,parents=[]){if(!node||typeof node!=='object')return;if(predicate(node,parents))result.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(child=>walk(child,[...parents,node]));else if(value&&typeof value==='object')walk(value,[...parents,node]);})(root);return result;}
function once(source,before,after){if(source.split(before).length!==2)throw Error('3.35.2 expected one submission boundary: '+before.trim());return source.replace(before,()=>after);}
function changeFunction(source,name,transform){const found=nodes(parse(source,{ecmaVersion:2015}),node=>node.type==='FunctionDeclaration'&&node.id?.name===name);if(found.length!==1)throw Error('3.35.2 expected one '+name);const node=found[0];return source.slice(0,node.start)+transform(source.slice(node.start,node.end))+source.slice(node.end);}
function reprofile(source){const edits=nodes(parse(source,{ecmaVersion:2015}),(node,parents)=>node.type==='Literal'&&(
  node.value==='ad-runtime-3.35.1'&&parents.some(parent=>parent.type==='CallExpression'&&parent.callee?.name==='initializeAdRuntimeMetadata')||
  node.value==='3.35.1'&&parents.at(-1)?.type==='Property'&&['version','runtimeVersion'].includes(parents.at(-1)?.key?.name??parents.at(-1)?.key?.value)&&parents.some(parent=>parent.type==='VariableDeclarator'&&parent.id?.name==='AD_BID_CACHE'||parent.type==='FunctionDeclaration'&&parent.id?.name==='createAdLifecycle'||parent.type==='CallExpression'&&parent.callee?.property?.name==='defineProperty'&&['__AD_VIEWABILITY','__AD_FLOORS'].includes(parent.arguments[1]?.value))));for(const edit of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,edit.start)+JSON.stringify(edit.value==='3.35.1'?'3.35.2':'ad-runtime-3.35.2')+source.slice(edit.end);return source;}

/** Same full engine and SDK; native acknowledgement owns an accepted attempt. */
export function compileRuntime3352(input){
  if(input.core?.generatorProfileId!=='ad-runtime-3.35.2')throw Error('Select full managed patch 3.35.2.');
  const inherited={...input,core:{...input.core,generatorProfileId:'ad-runtime-3.35.1'}},identity=compilationInput(input);rememberInput(inherited,identity.safeInput,identity.identity);
  const previous=compileRuntime3351(inherited);let source=reprofile(previous.adsJs);
  source=changeFunction(source,'createAdLifecycle',text=>{
    text=changeFunction(text,'requested',fn=>once(fn,'record.pending=false;record.dwell=0;','record.pending=false;record.pendingToken=null;record.nativeSubmitted=false;record.dwell=0;'));
    text=changeFunction(text,'send',fn=>once(fn,'if(!alive(record)||record.pendingToken!==token)return;record.pending=false;','if(!alive(record)||record.pendingToken!==token)return;if(sent)return;record.pending=false;'));
    text=once(text,'defining=false;schedule();','defining=false;pending.forEach(function(record){if(alive(record)&&record.slot&&record.previousSlot&&engine.restoreInstance){engine.restoreInstance(record.previousSlot,record.slot,record.id,record.requests,record.lastSent,record.preservedState);record.previousSlot=null;record.preservedState=null;}});schedule();');
    text=changeFunction(text,'setSignals',fn=>once(fn,'page.revision++;engine.signals(', 'page.revision++;var signalRevision=page.revision;rebindPending(page);if(!active(page)||page.revision!==signalRevision)return false;engine.signals('));
    text=once(text,'  function setSignals(handle,options){',`  function rebindPending(page){
    var retired=Array.from(records.values()).filter(function(record){return alive(record)&&record.page===page&&record.pending&&record.nativeSubmitted&&record.slot;}).map(function(record){return {record:record,slot:record.slot};});
    retired.forEach(function(item){var record=item.record;record.previousSlot=true;record.preservedState=engine.captureState?engine.captureState(record.id):null;bySlot.delete(item.slot);record.slot=null;record.pending=false;record.pendingToken=null;record.nativeSubmitted=false;});
    retired.forEach(function(item){engine.retire(item.record.id,item.slot);try{if(win.googletag&&typeof win.googletag.destroySlots==='function')win.googletag.destroySlots([item.slot]);}catch(_){totals.errors++;}});
  }
  function submissionFailed(token){
    (token&&token.managedAttempts||[]).forEach(function(item){var record=item.record;if(!alive(record)||record.slot!==item.slot||!record.nativeSubmitted||record.pendingToken!==item.attempt)return;record.pending=false;record.pendingToken=null;record.nativeSubmitted=false;record.failedUntil=Date.now()+1000;});schedule(100);
  }
  function setSignals(handle,options){`);
    text=once(text,'api:api,capture:capture,','api:api,submissionFailed:submissionFailed,capture:capture,');
    text=once(text,"if(token)token.leases.forEach(function(lease){if(lease.record&&lease.record.scope==='document')lease.record.presentationLease=token;});", "if(token){token.managedAttempts=[];token.leases.forEach(function(lease){var record=lease.record;if(!record)return;if(record.scope==='document')record.presentationLease=token;else if(record.pending&&record.pendingToken){record.nativeSubmitted=true;token.managedAttempts.push({record:record,slot:lease.slot,attempt:record.pendingToken});}});}");
    text=once(text,'cmpTimers:cmpTimers,observedElements:0,','cmpTimers:cmpTimers,pendingNativeRequests:Array.from(records.values()).filter(function(record){return record.pending&&record.nativeSubmitted;}).length,observedElements:0,');
    return text;
  });
  source=changeFunction(source,'createGamReporting',text=>{
    text=once(text,'return managedOriginal.call(this,finalList,_adLifecycle.nativeOptions(managedNativeLease,finalOptions));',"try{return managedOriginal.call(this,finalList,_adLifecycle.nativeOptions(managedNativeLease,finalOptions));}catch(error){_adLifecycle.submissionFailed(managedNativeLease);throw error;}");
    return once(text,'    request: request, send: send, discard: discard, metrics:metrics,','    managedRestore:function(slot,sent){var record=state(slot);record.sent=Math.max(0,Number(sent)||0);record.interval=null;},\n    request: request, send: send, discard: discard, metrics:metrics,');
  });
  const calls=nodes(parse(source,{ecmaVersion:2015}),node=>node.type==='CallExpression'&&node.callee?.name==='createAdLifecycle');if(calls.length!==1)throw Error('3.35.2 expected one managed engine binding.');const engine=calls[0].arguments[2];
  source=source.slice(0,engine.end-1)+`,
    captureState:function(id){return {meta:_slotMeta[id],state:_slotState[id]};},
    restoreInstance:function(previous,slot,id,count,lastSent,saved){if(window.adSlots[id]!==slot)return;_gamReporting.managedRestore(slot,count);_refreshCounts[id]=Math.max(0,count-1);_adLastRefreshSentAt[id]=lastSent;_lastRefreshAt[id]=lastSent;if(saved&&saved.meta)_slotMeta[id]=saved.meta;if(saved&&saved.state)_slotState[id]=saved.state;try{slot.setConfig({targeting:{refresh_count:String(Math.max(0,count-1))}});}catch(_){} }
  `+source.slice(engine.end-1);
  parse(source,{ecmaVersion:2015});return {...previous,adsJs:source,adsMinJs:source,patches:[...previous.patches,'3.35.2 keeps native submissions owned through delayed GPT acknowledgement and retires queued instances before changed signals can serve']};
}
