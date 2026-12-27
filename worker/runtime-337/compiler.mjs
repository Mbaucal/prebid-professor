import {parse} from 'acorn';
import {compileRuntime3303} from '../runtime-3303/compiler.mjs';
import {compilationInput,rememberInput} from '../runtime-3191/identity.mjs';
import {createPublisherIntegration} from './browser-publisher.mjs';
export {idempotentStickyStyles} from '../runtime-3211/compiler.mjs';

function walk(node, visit, parent=null) {
  if (!node || typeof node !== 'object') return;
  if (node.type && visit(node,parent) === false) return;
  for (const child of Object.values(node)) {
    if (Array.isArray(child)) child.forEach(item => walk(item,visit,node));
    else if (child && typeof child === 'object') walk(child,visit,node);
  }
}
function rewrite(source, visit) {
  const edits=[];walk(parse(source,{ecmaVersion:2015}), (node,parent) => visit(node,parent,(target,text)=>edits.push({start:target.start,end:target.end,text})));
  let end=0, result='';
  for (const edit of edits.sort((a,b)=>a.start-b.start)) {
    if (edit.start<end) throw Error('Publisher integration compiler edits overlap.');
    result+=source.slice(end,edit.start)+edit.text;end=edit.end;
  }
  return result+source.slice(end);
}
function changeFunction(source,name,change,optional=false) {
  let count=0;
  const result=rewrite(source,(node,parent,edit)=>{
    if (node.type==='FunctionDeclaration'&&node.id.name===name) {count++;edit(node,change(source.slice(node.start,node.end)));return false;}
  });
  if(count!==1&&!(optional&&count===0))throw Error('Publisher integration expected one '+name+'.');
  return result;
}
function once(source,before,after) {
  if(source.split(before).length!==2)throw Error('Publisher integration boundary changed: '+before.slice(0,90));
  return source.replace(before,()=>after);
}
const literal=value=>JSON.stringify(value).replace(/</g,'\\u003c');

export function compileRuntime337(input) {
  if(input.core?.generatorProfileId!=='ad-runtime-3.37.0')throw Error('Select Publisher integration 3.37.0.');
  const inherited={...input,core:{...input.core,generatorProfileId:'ad-runtime-3.30.3'}};
  const identity=compilationInput(input);rememberInput(inherited,identity.safeInput,identity.identity);
  const previous=compileRuntime3303(inherited);
  let source=previous.adsJs;
  source=rewrite(source,(node,parent,edit)=>{
    if(node.type==='CallExpression'&&node.callee.name==='initializeAdRuntimeMetadata'){
      const profile=node.arguments[1]?.elements?.[3];
      if(profile?.value!=='ad-runtime-3.30.3')throw Error('Inherited runtime metadata changed.');
      edit(profile,'"ad-runtime-3.37.0"');return false;
    }
  });
  if(input.options.sticky.bottomAdUnitId)source=changeFunction(source,'getStickyHost',text=>{
    const brace=text.indexOf('{');return text.slice(0,brace+1)+'\n    if(AD_PUBLISHER_SETTINGS.enabled)return _adPublisher.presentation(STICKY_TARGET_ID);\n'+text.slice(brace+1);
  });
  source=changeFunction(source,'defineAllSlots',text=>{
    text=once(text,'wrappers = Array.prototype.slice.call(document.querySelectorAll(AD_CONTAINER_SELECTOR));','wrappers = AD_PUBLISHER_SETTINGS.enabled ? _adPublisher.containers() : Array.prototype.slice.call(document.querySelectorAll(AD_CONTAINER_SELECTOR));');
    text=once(text,'var id = el && el.id;','var id = el && (el.getAttribute("data-ad-publisher-code") || el.id);');
    text=once(text,'googletag.defineSlot(adUnitPath + id, gptSizes, id)','googletag.defineSlot(_adPublisher.path(id,adUnitPath + id), gptSizes, _adPublisher.nativeId(id))');
    text=once(text,'slot.addService(googletag.pubads());','_adPublisher.bind(slot,id);\n        slot.addService(googletag.pubads());');
    return text;
  });
  // The bounded early poll must continue after an initially partial keyword object.
  source=changeFunction(source,'lateMergeTargeting',()=>`function lateMergeTargeting(totalMs,pollMs){
    var deadline=Date.now()+(totalMs||2500),step=pollMs||250;
    (function tick(){googletag.cmd.push(function(){applyImmediateTargeting();});if(Date.now()<deadline)setTimeout(tick,step);})();
  }`);
  source=changeFunction(source,'setKV',text=>{
    const brace=text.indexOf('{');
    return text.slice(0,brace+1)+`\n    if(AD_PUBLISHER_SETTINGS.enabled){
      if(/^(?:hb_|aq_)|^(?:geo_country|position|refresh_count|refresh_bucket|refresh_interval|refresh_policy)$/.test(k))return;
      try{var values=(Array.isArray(v)?v:[v]).map(function(value){return String(value==null?'':value);}).filter(function(value){return value.trim().length;});
        if(values.length)googletag.pubads().setTargeting(k,values);
      }catch(ignored){}return;
    }\n`+text.slice(brace+1);
  });
  source=changeFunction(source,'adWireConfiguredLazy',text=>once(text,
    'var started=false,ready=false,wantsRender=false,displayed=false,timer=null,fetchIO=null,renderIO=null;',
    'var started=false,ready=false,wantsRender=false,displayed=false,timer=null,fetchIO=null,renderIO=null;\n    slot.__AD_PUBLISHER_LAZY_STOP=function(){displayed=true;clearTimeout(timer);if(fetchIO)fetchIO.disconnect();if(renderIO)renderIO.disconnect();};'),true);
  source=changeFunction(source,'createGamReporting',text=>{
    text=once(text,'function send(original, service, list, options) {','function send(original, service, list, options) {\n    list=(list||[]).filter(_adPublisher.requestable);if(!list.length)return;\n    applyImmediateTargeting();');
    text=once(text,"values.refresh_bucket = s.sent === 0 ? 'initial' : s.sent <= 3 ? 'r1_3' : 'r4_plus';",
      "values.refresh_bucket = AD_PUBLISHER_SETTINGS.enabled&&AD_PUBLISHER_SETTINGS.legacyRefreshBucket ? _adPublisher.bucket(s.sent) : s.sent === 0 ? 'initial' : s.sent <= 3 ? 'r1_3' : 'r4_plus';");
    return once(text,'set(slot, values);\n        // Consume','set(slot, values);\n        _adPublisher.target(slot);\n        // Consume');
  });
  source=changeFunction(source,'init',text=>{
    text=once(text,'adViewportInstallInitialResume();','adViewportInstallInitialResume();\n    if(AD_PUBLISHER_SETTINGS.enabled){_adPublisher.containers();_adPublisher.start();}');
    if(text.includes('ensureStickyHostsExist();'))text=once(text,'ensureStickyHostsExist();','if(!AD_PUBLISHER_SETTINGS.enabled)ensureStickyHostsExist();');
    return text;
  });
  // Slot IDs used by native GPT are unique inner hosts for duplicated containers.
  // The rest of the inherited scheduler retains the publisher's physical code.
  source=rewrite(source,(node,parent,edit)=>{
    if(node.type==='CallExpression'&&node.callee.type==='MemberExpression'&&node.callee.property.name==='getSlotElementId'){
      edit(node,'_adPublisher.slotCode('+source.slice(node.callee.object.start,node.callee.object.end)+')');return false;
    }
  });
  source=rewrite(source,(node,parent,edit)=>{
    if(node.type==='CallExpression'&&node.callee.type==='MemberExpression'&&node.callee.object.name==='document'&&node.callee.property.name==='getElementById'){
      edit(node,'_adPublisher.element('+node.arguments.map(arg=>source.slice(arg.start,arg.end)).join(',')+')');return false;
    }
    if(node.type==='CallExpression'&&node.callee.type==='MemberExpression'&&node.callee.object.name==='googletag'&&node.callee.property.name==='display'&&node.arguments.length===1){
      edit(node.arguments[0],'_adPublisher.nativeId('+source.slice(node.arguments[0].start,node.arguments[0].end)+')');return false;
    }
    if(node.type==='MemberExpression'&&node.object.name==='window'&&node.property.name==='adsKeywords'){
      if(parent.type==='AssignmentExpression'&&parent.left===node)throw Error('Inherited wrapper unexpectedly writes publisher keywords.');
      edit(node,'_adPublisher.keywords()');return false;
    }
  });
  source=rewrite(source,(node,parent,edit)=>{
    if(node.type!=='CallExpression'||node.callee.type!=='MemberExpression'||node.callee.property.name!=='addEventListener'||node.arguments.length<2)return;
    const name=node.arguments[0];
    if(name.type==='Literal'&&/^(slot|impressionViewable)/.test(String(name.value))||name.type==='Identifier'&&name.name==='ev'){
      const callback=node.arguments[1];edit(callback,'_adPublisher.event('+source.slice(callback.start,callback.end)+')');return false;
    }
  });
  // Final native boundary: a retired/hidden copy cannot advance request counters.
  source=once(source,'if (!allow.length) return;','allow=allow.filter(_adPublisher.requestable);if (!allow.length) return;');
  const initializer=`
  var AD_PUBLISHER_SETTINGS=${literal(input.publisherCompatibility)};
  var AD_PUBLISHER_BINDINGS=${literal(input.publisherBindings)};
  ${createPublisherIntegration.toString()}
  var _adPublisher=createPublisherIntegration(window,AD_PUBLISHER_SETTINGS,AD_PUBLISHER_BINDINGS,${literal(input.conditionalCss)},{
    sticky:function(code){return typeof STICKY_TARGET_ID!=='undefined'&&code===STICKY_TARGET_ID&&typeof _sticky!=='undefined'&&!_sticky.closed;},
    closed:function(code){return typeof STICKY_TARGET_ID!=='undefined'&&code===STICKY_TARGET_ID&&typeof _sticky!=='undefined'&&_sticky.closed;},
    retire:function(code){
      var slot=window.adSlots&&window.adSlots[code];if(!slot)return;
      delete window.adSlots[code];
      if(slot.__AD_PUBLISHER_LAZY_STOP)slot.__AD_PUBLISHER_LAZY_STOP();
      _adInitialStarted.delete(slot);delete _adRefreshPending[code];delete _adLastRefreshSentAt[code];
      var state=_slotState[code];if(state)Object.keys(state).forEach(function(key){if(/Timer$/.test(key)&&state[key]!=null)clearTimeout(state[key]);});
      delete _slotState[code];delete _slotMeta[code];delete _lastRefreshAt[code];delete _refreshCounts[code];
      if(typeof clearStickyTimer==='function'&&typeof STICKY_TARGET_ID!=='undefined'&&code===STICKY_TARGET_ID)clearStickyTimer();
      if(typeof clearStickyEmptyRetryTimer==='function'&&typeof STICKY_TARGET_ID!=='undefined'&&code===STICKY_TARGET_ID)clearStickyEmptyRetryTimer();
      googletag.destroySlots([slot]);
    },
    changed:function(){defineAllSlots();},sizes:function(code){return slotHasCurrentViewportSizes(code);}
  });
  window.__AD_PUBLISHER_INTEGRATION={snapshot:_adPublisher.inspect};
  if(AD_PUBLISHER_SETTINGS.enabled)window.addEventListener('pxAdClosed',function(){
    if(typeof STICKY_TARGET_ID!=='undefined'&&STICKY_TARGET_ID&&typeof _sticky!=='undefined'){
      _sticky.closed=true;if(typeof hideSticky==='function')hideSticky();_adPublisher.close(STICKY_TARGET_ID);
    }
  });
  `;
  source=rewrite(source,(node,parent,edit)=>{
    if(node.type==='IfStatement'&&node.test.type==='UnaryExpression'&&node.test.argument?.callee?.name==='initializeAdRuntimeMetadata')edit({start:node.end,end:node.end},initializer);
  });
  parse(source,{ecmaVersion:2015});
  return {...previous,adsJs:source,adsMinJs:source,patches:[...previous.patches,
    '3.37.0: optional saved publisher DOM/GAM/position mappings, lexical keywords and legacy request buckets',
    '3.37.0: unique native GPT children preserve duplicate publisher IDs and retire responsive copies safely']};
}
