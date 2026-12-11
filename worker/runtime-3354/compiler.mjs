import {parse} from 'acorn';
import {compileRuntime3353} from '../runtime-3353/compiler.mjs';
import {compilationInput,rememberInput} from '../runtime-3191/identity.mjs';
export {idempotentStickyStyles} from '../runtime-3353/compiler.mjs';
function nodes(root,predicate){const result=[];(function walk(node,parents=[]){if(!node||typeof node!=='object')return;if(predicate(node,parents))result.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(child=>walk(child,[...parents,node]));else if(value&&typeof value==='object')walk(value,[...parents,node]);})(root);return result;}
function once(source,before,after){if(source.split(before).length!==2)throw Error('3.35.4 expected one audit boundary: '+before.trim());return source.replace(before,()=>after);}
function changeFunction(source,name,transform){const found=nodes(parse(source,{ecmaVersion:2015}),node=>node.type==='FunctionDeclaration'&&node.id?.name===name);if(found.length!==1)throw Error('3.35.4 expected one '+name);const node=found[0];return source.slice(0,node.start)+transform(source.slice(node.start,node.end))+source.slice(node.end);}
function reprofile(source){const edits=nodes(parse(source,{ecmaVersion:2015}),(node,parents)=>node.type==='Literal'&&(
  node.value==='ad-runtime-3.35.3'&&parents.some(parent=>parent.type==='CallExpression'&&parent.callee?.name==='initializeAdRuntimeMetadata')||
  node.value==='3.35.3'&&parents.at(-1)?.type==='Property'&&['version','runtimeVersion'].includes(parents.at(-1)?.key?.name??parents.at(-1)?.key?.value)&&parents.some(parent=>parent.type==='VariableDeclarator'&&parent.id?.name==='AD_BID_CACHE'||parent.type==='FunctionDeclaration'&&parent.id?.name==='createAdLifecycle'||parent.type==='CallExpression'&&parent.callee?.property?.name==='defineProperty'&&['__AD_VIEWABILITY','__AD_FLOORS'].includes(parent.arguments[1]?.value))));for(const edit of edits.sort((a,b)=>b.start-a.start))source=source.slice(0,edit.start)+JSON.stringify(edit.value==='3.35.3'?'3.35.4':'ad-runtime-3.35.4')+source.slice(edit.end);return source;}

const viewSource=String.raw`function view(record){
    var absent={pct:0,distance:Infinity,requestable:false};
    if(doc.visibilityState==='hidden'||doc.hidden)return absent;
    var node=record.element,special=engine.special?engine.special(record.id):null;
    var prefill=!!(special&&special.sticky&&!special.closed&&(!record.rendered||record.empty)),presentationHidden=false;
    for(var parent=node;parent&&parent.nodeType===1;parent=parent.parentElement){
      var style=win.getComputedStyle?win.getComputedStyle(parent):null;
      if(parent.hidden===true||style&&(style.display==='none'||style.contentVisibility==='hidden'))return absent;
      if(style&&(style.visibility==='hidden'||style.visibility==='collapse')){
        // The wrapper's Sticky stylesheet intentionally hides the unfilled
        // presentation. Publisher-hidden ancestors and inline hiding still win.
        if(parent!==node||!prefill||node.style&&(node.style.visibility==='hidden'||node.style.visibility==='collapse'))return absent;
        presentationHidden=true;
      }
    }
    if(typeof node.getClientRects==='function'&&!node.getClientRects().length)return absent;
    var rect=node.getBoundingClientRect(),width=win.innerWidth||doc.documentElement.clientWidth,height=win.innerHeight||doc.documentElement.clientHeight;
    if(!(rect.width>0)||!(rect.height>=0))return absent;
    var distance=Math.max(0,rect.top-height,-rect.bottom);
    if(!rect.height)return {pct:0,distance:distance,requestable:true};
    var visible=Math.max(0,Math.min(rect.right,width)-Math.max(rect.left,0))*Math.max(0,Math.min(rect.bottom,height)-Math.max(rect.top,0));
    return {pct:presentationHidden?0:visible/(rect.width*rect.height)*100,distance:distance,requestable:true};
  }`;
const geometrySource=String.raw`function eligibleDemand(record){
    if(!alive(record)||!view(record).requestable||!engine.sizes(record.id))return false;
    if(record.requests)return true;
    var lazy=engine.lazyRule(record.id),threshold=lazy&&lazy.enabled?Number(lazy.fetchMarginPx)||0:record.type==='BTF'?200:Infinity;
    return record.type==='ATF'&&!(lazy&&lazy.enabled)||view(record).distance<=threshold;
  }
  function reconcileHidden(){
    if(!current||suspended||doc.hidden||doc.visibilityState==='hidden')return;
    var retired=Array.from(records.values()).filter(function(record){return alive(record)&&record.slot&&(record.pending||record.prefetched)&&!view(record).requestable;}).map(function(record){return {record:record,slot:record.slot};});
    retired.forEach(function(item){var record=item.record;record.previousSlot=true;record.preservedState=engine.captureState?engine.captureState(record.id):null;bySlot.delete(item.slot);record.slot=null;record.pending=false;record.pendingToken=null;record.nativeSubmitted=false;record.prefetched=false;record.lastDwell=null;record.inView=false;});
    retired.forEach(function(item){engine.retire(item.record.id,item.slot);try{if(win.googletag&&typeof win.googletag.destroySlots==='function')win.googletag.destroySlots([item.slot]);}catch(_){totals.errors++;}});
    if(retired.length)note('hidden-work-retired');
  }
  function geometryChanged(){reconcileHidden();schedule();}
  function watchGeometry(){
    if(!records.size){
      if(geometryObserver)geometryObserver.disconnect();geometryObserver=null;
      if(geometryListening&&typeof win.removeEventListener==='function')win.removeEventListener('resize',geometryChanged);geometryListening=false;return;
    }
    if(!geometryListening){win.addEventListener('resize',geometryChanged);geometryListening=true;}
    if(!geometryObserver&&typeof win.MutationObserver==='function')try{
      geometryObserver=new win.MutationObserver(geometryChanged);
      geometryObserver.observe(doc.documentElement,{attributes:true,attributeFilter:['style','class','hidden'],childList:true,characterData:true,subtree:true});
    }catch(_){if(geometryObserver)geometryObserver.disconnect();geometryObserver=null;}
  }
  `;
const publishSource=String.raw`function publish(){
    if(!listeners.size||statusTimer!==null)return;
    statusTimer=win.setTimeout(function(){
      statusTimer=null;var state=inspect(),last=state.events.length?state.events[state.events.length-1]:null;
      var key=JSON.stringify([state.phase,state.pageEpoch,state.stalled,state.failure,state.resources,state.totals,last,state.events.length]);
      Array.from(listeners).forEach(function(listener){
        if(!listeners.has(listener)||listenerKeys.get(listener)===key)return;
        listenerKeys.set(listener,key);
        try{listener(JSON.parse(JSON.stringify(state)));}catch(_){}
      });
    },0);
  }`;
const subscribeSource=String.raw`function subscribeStatus(listener){
    if(typeof listener!=='function')throw new TypeError('A status callback is required.');
    if(listeners.size>=50&&!listeners.has(listener))throw new TypeError('Too many status listeners.');
    listeners.add(listener);listenerKeys.delete(listener);inspect();publish();
    return function(){listeners.delete(listener);listenerKeys.delete(listener);if(!listeners.size&&statusTimer!==null){win.clearTimeout(statusTimer);statusTimer=null;}};
  }`;

/** Narrow corrections to the frozen full managed engine; no demand data rebuilt. */
export function compileRuntime3354(input){
  if(input.core?.generatorProfileId!=='ad-runtime-3.35.4')throw Error('Select full managed patch 3.35.4.');
  const inherited={...input,core:{...input.core,generatorProfileId:'ad-runtime-3.35.3'}},identity=compilationInput(input);rememberInput(inherited,identity.safeInput,identity.identity);
  const previous=compileRuntime3353(inherited);let source=reprofile(previous.adsJs);
  source=changeFunction(source,'createAdLifecycle',text=>{
    text=once(text,'var totals={registered:0,disposed:0,requests:0,staleCallbacks:0,errors:0};','var totals={registered:0,disposed:0,requests:0,staleCallbacks:0,errors:0},listenerKeys=new WeakMap(),geometryObserver=null,geometryListening=false;');
    text=once(text,"'Keyword values need1–32 entries.'","'Keyword values need 1–32 entries.'");
    text=changeFunction(text,'view',()=>viewSource);
    text=changeFunction(text,'publish',()=>publishSource);text=changeFunction(text,'subscribeStatus',()=>subscribeSource);
    text=changeFunction(text,'valid',fn=>once(fn,'alive(lease.record)&&lease.record.slot===lease.slot;','alive(lease.record)&&lease.record.slot===lease.slot&&(lease.record.scope===\'document\'||view(lease.record).requestable);'));
    text=changeFunction(text,'slotAlive',fn=>once(fn,'record.page.ready;','record.page.ready&&(record.scope===\'document\'||view(record).requestable);'));
    text=once(text,'  function rendered(event){',geometrySource+'function rendered(event){');
    text=once(text,'observedElements:0,','observedElements:geometryObserver?1:0,');
    text=changeFunction(text,'send',fn=>once(fn,'record.slot&&!record.pending;','record.slot&&!record.pending&&view(record).requestable;'));
    text=changeFunction(text,'pump',fn=>{
      fn=once(fn,"if(!wire()){if(!failed)schedule(50);return;}","var consent=engine.consent();\n    if(current.ready&&(Array.from(records.values()).some(eligibleDemand)||engine.documentDemand&&engine.documentDemand()))engine.consentWait(consent.ready);\n    reconcileHidden();\n    if(!wire()){if(!failed)schedule(50);return;}");
      fn=once(fn,'var consent=engine.consent();if(!current.ready||!consent.ready)', 'if(!current.ready||!consent.ready)');
      fn=once(fn,'alive(record)&&!record.slot&&engine.sizes(record.id);','alive(record)&&!record.slot&&view(record).requestable&&engine.sizes(record.id);');
      return once(fn,'var visibility=view(record),rule=', 'var visibility=view(record);if(!visibility.requestable){record.lastDwell=null;record.inView=false;return;}var rule=');
    });
    text=changeFunction(text,'registerSlot',fn=>once(fn,'totals.registered++;note(', 'totals.registered++;watchGeometry();note('));
    text=changeFunction(text,'retire',fn=>once(fn,'    // Every record is invalid before destroySlots:', '    watchGeometry();\n    // Every record is invalid before destroySlots:'));
    text=once(text,'if(!alive(record)||!special||!special.sticky', 'if(!alive(record)||!view(record).requestable||!special||!special.sticky');
    return text;
  });
  // Sticky owns its hidden/empty presentation and retry. Native GPT must not
  // independently collapse that host to display:none after an empty response.
  source=changeFunction(source,'defineAllSlots',text=>once(text,'slot.addService(googletag.pubads());',"slot.addService(googletag.pubads());\n        if(id===STICKY_TARGET_ID||id===STICKY_TOP_TARGET_ID)slot.setConfig({collapseDiv:'DISABLED'});"));
  const calls=nodes(parse(source,{ecmaVersion:2015}),node=>node.type==='CallExpression'&&node.callee?.name==='createAdLifecycle');if(calls.length!==1)throw Error('3.35.4 expected one managed engine binding.');const engine=calls[0].arguments[2];
  source=source.slice(0,engine.end-1)+`,
    consentWait:function(ready){_gamReporting.metrics.enter(ready);},
    documentDemand:function(){return ${input.options.takeOver?.enabled?'_adTakeOverEligible&&!_takeOver.initialized':'false'};}
  `+source.slice(engine.end-1);
  parse(source,{ecmaVersion:2015});return {...previous,adsJs:source,adsMinJs:source,patches:[...previous.patches,'3.35.4 enforces publisher-visible display leases, observes eligible CMP waiting and deduplicates meaningful status notifications']};
}
