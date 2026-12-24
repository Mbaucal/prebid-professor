import {compileRuntime333} from '../runtime-333/compiler.mjs';
import {parse} from 'acorn';
import {compileRuntime3374} from '../runtime-3374/compiler.mjs';
import {compileRuntime3354} from '../runtime-3354/compiler.mjs';
import {compilationInput338} from './snapshot.mjs';
import {createConsentLifecycle} from './browser-readiness.mjs';
function walk(node,visit,parent=null){if(!node||typeof node!=='object')return;if(node.type&&visit(node,parent)===false)return;for(const child of Object.values(node)){if(Array.isArray(child))child.forEach(item=>walk(item,visit,node));else if(child&&typeof child==='object')walk(child,visit,node);}}
const literal=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
/** Patch only compiler-owned lifecycle nodes after the selected frozen parent. */
export function patchConsentRuntime(source,settings,profileId='ad-runtime-3.38.0'){
  const tree=parse(source,{ecmaVersion:2015}),gates=[],edits=[];
  walk(tree,node=>{if(node.type==='FunctionDeclaration'&&node.id.name==='createAdReadiness')gates.push(node);});
  if(gates.length!==1)throw Error('CMP lifecycle expected one readiness helper.');
  const gate=gates[0],functions=gate.body.body.filter(n=>n.type==='FunctionDeclaration');
  const fn=name=>{const rows=functions.filter(n=>n.id.name===name);if(rows.length!==1)throw Error('CMP lifecycle boundary changed: '+name);return rows[0];};
  const replace=(node,text)=>edits.push({start:node.start,end:node.end,text});
  const insert=(at,text)=>edits.push({start:at,end:at,text});
  insert(gate.start,createConsentLifecycle.toString()+'\n');
  replace(fn('discover'),'');
  const managedWait=source.slice(fn('whenConsent').start,fn('whenConsent').end).includes('fn.managedLease');
  const managedGuard=managedWait?'if(fn.managedLease&&!_adLifecycle.valid(fn.managedLease))return;':'';
  replace(fn('whenConsent'),`function whenConsent(fn){
    ${managedGuard}
    lifecycle.validate();
    try{if(options.requestMetrics)options.requestMetrics.enter(consent.ready,consent.epoch);}catch(_){}
    if(!consent.ready){waiters.push(fn);return;}
    win.setTimeout(function(){
      ${managedGuard}
      var valid=lifecycle.consume();
      try{if(options.requestMetrics)options.requestMetrics.enter(consent.ready,consent.epoch);}catch(_){}
      if(valid&&consent.ready)fn(consent);else waiters.push(fn);
    },0);
  }`);
  const start=gate.body.body.filter(n=>n.type==='ExpressionStatement'&&n.expression.callee?.name==='discover');
  if(start.length!==1)throw Error('CMP lifecycle startup boundary changed.');
  replace(start[0],`var lifecycle=createConsentLifecycle(win,{accept:accept,invalidate:function(){accept(null,false);},nativeStarted:function(){try{var sdk=win.pbjs;return !!(win.googletag&&win.googletag.apiReady)||!!(sdk&&(sdk.libLoaded===true||typeof sdk.requestBids==='function'&&typeof sdk.setConfig==='function'&&typeof sdk.onEvent==='function'||typeof sdk.getConfig==='function'&&sdk.getConfig('consentManagement')));}catch(_){return true;}}},${literal(settings)});
  try{if(!Object.prototype.hasOwnProperty.call(win,'__AD_CMP'))Object.defineProperty(win,'__AD_CMP',{value:Object.freeze({snapshot:lifecycle.snapshot}),writable:false,configurable:false});}catch(_){}
  lifecycle.start();`);
  for(const name of ['prebid','request','targeting']){
    const method=functions.find(n=>n.id.name===name);if(!method)continue;
    const failure=name==='targeting'?'return {};':name==='prebid'?'fallback();return;':'';
    insert(method.body.start+1,'\n'+(name==='prebid'?'if(!lifecycle.consume()){'+failure+'}':name==='targeting'?'if(!lifecycle.validate()){'+failure+'}':'lifecycle.validate();')+'\n');
    if(name==='request')walk(method,(node,parent)=>{
      if(node.type==='CallExpression'&&node.callee.object?.name==='pb'&&node.callee.property?.name==='requestBids'){
        if(parent.type!=='ReturnStatement')throw Error('CMP lifecycle native auction boundary changed.');
        insert(parent.start,'if(!lifecycle.consume()){finish(null,null,null,"consent-changed");return;}\n');
      }
      if(node.type==='CallExpression'&&node.callee.object?.name==='options'&&node.callee.property?.name==='rawRequest'){
        if(parent.type!=='ExpressionStatement')throw Error('CMP lifecycle request boundary changed.');
        insert(parent.start,'if(!lifecycle.consume()){finish(null,null,null,"consent-changed");return;}\n');
      }
      if(node.type==='IfStatement'&&source.slice(node.test.start,node.test.end).includes('!settled')&&source.slice(node.test.start,node.test.end).includes('consent.ready'))insert(node.test.start,'lifecycle.validate()&&');
    });
  }
  const delivery=fn('deliver');
  const deliveryCall=delivery.body.body.find(node=>node.type==='ExpressionStatement'&&node.expression.callee?.name==='whenConsent')?.expression;
  const deliveryCallback=deliveryCall?.arguments?.[0];
  if(deliveryCallback?.type!=='FunctionExpression')throw Error('CMP lifecycle delivery callback changed.');
  insert(deliveryCallback.body.start+1,'var deliveryEpoch=consent.epoch,deliveryHeld=false;');
  walk(delivery,(node,parent)=>{
    if(node.type==='TryStatement'&&node.finalizer){insert(node.finalizer.start+1,'if(!deliveryHeld){');insert(node.finalizer.end-1,'}');}

    if(node.type==='CallExpression'&&node.callee.object?.name==='options'&&node.callee.property?.name==='rawDispatch'){
      if(parent.type!=='ExpressionStatement')throw Error('CMP lifecycle dispatch boundary changed.');
      insert(parent.start,'if(!lifecycle.consume()||!consent.ready||consent.epoch!==deliveryEpoch){deliveryHeld=true;whenConsent(function(){deliver(service,pending,settings,retried);});return;}\n');
    }
  });
  const returned=gate.body.body.find(n=>n.type==='ReturnStatement');
  const snapshot=returned?.argument?.properties?.find(n=>(n.key.name??n.key.value)==='snapshot')?.value;
  const result=snapshot?.body?.body?.find(n=>n.type==='ReturnStatement')?.argument;
  if(result?.type!=='ObjectExpression')throw Error('CMP lifecycle diagnostics boundary changed.');
  const returnedConsent=result.properties.find(n=>(n.key.name??n.key.value)==='consent');
  if(!returnedConsent)throw Error('CMP lifecycle consent snapshot boundary changed.');
  // Outstream and managed consumers read this passive snapshot rather than a
  // request boundary. Never expose a cached ready decision after API identity
  // changes, including the interval before the next lifecycle poll.
  insert(snapshot.body.start+1,'var health=lifecycle.snapshot();');
  insert(result.start+1,'consentLifecycle:health,');
  replace(returnedConsent.value,'Object.assign({},consent,{ready:!!consent.ready&&health.ready,phase:health.ready?consent.phase:health.reloadRequired?"reload-required":health.apiChanged?"cmp-api-changed":health.phase})');
  const resources=result.properties.find(n=>(n.key.name??n.key.value)==='resources')?.value;
  if(resources)walk(resources,node=>{if(node.type==='ConditionalExpression'&&node.test?.type==='BinaryExpression'&&node.test.left?.name==='poll')replace(node,'health.activeTimers');});
  let metadata=0;
  walk(tree,node=>{
    if(node.type==='CallExpression'&&node.callee.name==='initializeAdRuntimeMetadata'){
      const profile=node.arguments[1]?.elements?.[3];
      if(!['ad-runtime-3.37.4','ad-runtime-3.35.4','ad-runtime-3.33.0'].includes(profile?.value))throw Error('CMP lifecycle parent metadata changed.');
      replace(profile,literal(profileId));metadata++;
    }
  });
  if(metadata!==1)throw Error('CMP lifecycle requires one metadata profile.');
  const version=profileId.replace('ad-runtime-','');
  walk(tree,node=>{
    const owned=node.type==='FunctionDeclaration'&&node.id.name==='createAdLifecycle'||
      node.type==='VariableDeclarator'&&node.id.name==='AD_BID_CACHE'||
      node.type==='CallExpression'&&node.callee.property?.name==='defineProperty'&&['__AD_VIEWABILITY','__AD_FLOORS'].includes(node.arguments[1]?.value);
    if(!owned)return;
    walk(node,child=>{if(child.type==='Property'&&['version','runtimeVersion'].includes(child.key.name??child.key.value)&&['3.35.4','3.33.0'].includes(child.value.value))replace(child.value,literal(version));});
    return false;
  });
  let cursor=0,output='';
  for(const edit of edits.sort((a,b)=>a.start-b.start||a.end-b.end)){
    if(edit.start<cursor)throw Error('CMP lifecycle compiler edits overlap.');
    output+=source.slice(cursor,edit.start)+edit.text;cursor=edit.end;
  }
  output+=source.slice(cursor);parse(output,{ecmaVersion:2015});return output;
}
export function compileRuntime338(input){
  const prepared=compilationInput338(input),previous=(prepared.parent.id==='ad-runtime-3.33.0'?compileRuntime333:prepared.parent.id==='ad-runtime-3.37.4'?compileRuntime3374:compileRuntime3354)(prepared.input);
  const adsJs=patchConsentRuntime(previous.adsJs,input.consentLifecycle,prepared.descriptor.id);
  return {...previous,adsJs,adsMinJs:adsJs,patches:[...previous.patches,prepared.descriptor.version+': shared CMP lifecycle diagnostics and controlled recovery preserve native consent authority']};
}
