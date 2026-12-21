import {parse} from 'acorn';
import {createNativeIdentity341} from './browser-identity.mjs';
import {createPublisher341} from './browser-publisher.mjs';
import {createContainerRecovery} from '../runtime-339/browser-container.mjs';
import {createLayoutReadiness} from '../runtime-339/browser-layout.mjs';
import {readPublisherKeywords} from '../runtime-339/browser-publisher.mjs';
import {createAuctionOperations341} from './browser-operations.mjs';
import {reservationStyles341,stickyStyles341} from './styles.mjs';
export const literal341=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
export function walk341(node,visit,parent=null){if(!node||typeof node!=='object')return;if(node.type&&visit(node,parent)===false)return;for(const child of Object.values(node))if(Array.isArray(child))child.forEach(value=>walk341(value,visit,node));else if(child&&typeof child==='object')walk341(child,visit,node);}
export function rewrite341(source,visit){const edits=[];walk341(parse(source,{ecmaVersion:2015}),(node,parent)=>visit(node,parent,(target,text)=>edits.push({start:target.start,end:target.end,text})));let end=0,out='';for(const e of edits.sort((a,b)=>a.start-b.start||a.end-b.end)){if(e.start<end)throw Error('HTML341 compiler edits overlap.');out+=source.slice(end,e.start)+e.text;end=e.end;}out+=source.slice(end);parse(out,{ecmaVersion:2015});return out;}
export function once341(source,before,after){if(source.split(before).length!==2)throw Error('HTML341 source boundary changed: '+before.slice(0,90));return source.replace(before,()=>after);}
export function changeFunction341(source,name,change,optional=false){let count=0;const result=rewrite341(source,(node,parent,edit)=>{if(node.type==='FunctionDeclaration'&&node.id.name===name){count++;edit(node,change(source.slice(node.start,node.end),node));return false;}});if(count!==1&&!(optional&&!count))throw Error('HTML341 expected one '+name+' ('+count+').');return result;}
export function runtimeBody341(source){const ast=parse(source,{ecmaVersion:2015}),roots=[];walk341(ast,node=>{if(node.type==='FunctionExpression'&&node.body.body.some(n=>n.test?.argument?.callee?.name==='initializeAdRuntimeMetadata'))roots.push(node.body.body);});if(roots.length!==1)throw Error('HTML341 owned runtime boundary changed.');return roots[0];}
function initializer(input){
 const bindings=input.publisherBindings,byDom=Object.fromEntries(Object.values(bindings).map(row=>[row.domId,row]));
 return `
 var AD_PUBLISHER_SETTINGS=${literal341(input.publisherCompatibility)},AD_PUBLISHER_BINDINGS=${literal341(bindings)},AD_PUBLISHER_DOM_BINDINGS=${literal341(byDom)};
 ${createNativeIdentity341.toString()}
 ${createPublisher341.toString()}
 ${createContainerRecovery.toString()}
 ${createLayoutReadiness.toString()}
 ${readPublisherKeywords.toString()}
 ${createAuctionOperations341.toString()}
 var _adIdentity341=createNativeIdentity341(window,AD_PUBLISHER_BINDINGS);
 var _adStaticHost341=null,_adStaticOuter341=null,_adStaticGeneration341=0,_adStaticRows341=new WeakMap();
 function adStaticRow341(slot){
  if(!slot||slot!==_takeOverSlot||!AD_OVERLAY||!_adStaticHost341||!_adStaticOuter341)return null;
  var row=_adStaticRows341.get(slot);
  if(!row||row.generation!==_adStaticGeneration341){row={logicalId:AD_OVERLAY.code,domId:_adStaticHost341.id,nativeId:slot.getSlotElementId(),slot:slot,host:_adStaticHost341,outer:_adStaticOuter341,generation:_adStaticGeneration341,static:true};_adStaticRows341.set(slot,row);}
  return row;
 }
 function adStaticCurrent341(row){return !!(row&&row.static&&row.slot===_takeOverSlot&&row.generation===_adStaticGeneration341&&row.host===_adStaticHost341&&row.outer===_adStaticOuter341&&row.host.isConnected!==false&&row.outer.isConnected!==false&&row.slot.getSlotElementId()===row.nativeId&&document.getElementById(row.nativeId)===row.host&&row.slot.getAdUnitPath()===AD_PUBLISHER_BINDINGS[row.logicalId].gamPath);}
 var _adOperationIdentity341={forSlot:function(slot){return _adIdentity341.forSlot(slot)||adStaticRow341(slot);},forNative:function(id){var row=_adIdentity341.forNative(id);if(row)return row;row=adStaticRow341(_takeOverSlot);return row&&row.nativeId===id?row:null;},current:function(row){return row&&row.static?adStaticCurrent341(row):_adIdentity341.current(row);}};
 function adDom341(code){return AD_PUBLISHER_BINDINGS[code]?AD_PUBLISHER_BINDINGS[code].domId:code;}
 function adLogicalDom341(id){return AD_PUBLISHER_DOM_BINDINGS[id]?AD_PUBLISHER_DOM_BINDINGS[id].code:null;}
 function adLogicalNative341(id){var row=_adOperationIdentity341.forNative(id);return row?row.logicalId:null;}
 function adNativeLogical341(code){var row=_adIdentity341.forLogical(code);if(row)return row.nativeId;row=adStaticRow341(_takeOverSlot);return row&&row.logicalId===code?row.nativeId:code;}
 function adSlotNative341(code,retired){var row=_adOperationIdentity341.forNative(code);return row&&(retired||_adOperationIdentity341.current(row))?row.slot:null;}
 var _adNativeUnits341=new WeakMap();
 function adOwnNativeUnit341(unit,logical){
  if(!unit)return null;var row=_adIdentity341.forLogical(logical);if(!row){var special=adStaticRow341(_takeOverSlot);if(special&&special.logicalId===logical)row=special;}
  if(!row||!_adOperationIdentity341.current(row))return null;
  var next=Object.assign({},unit,{code:row.nativeId});_adNativeUnits341.set(next,row);return next;
 }
 function adNativeUnits341(units){return (units||[]).map(function(unit){var row=unit&&_adNativeUnits341.get(unit);if(row)return _adOperationIdentity341.current(row)&&unit.code===row.nativeId?unit:null;return unit&&Object.prototype.hasOwnProperty.call(AD_PUBLISHER_BINDINGS,unit.code)?adOwnNativeUnit341(unit,unit.code):null;}).filter(Boolean);}
 function adRefreshNativeUnits341(units){return (units||[]).map(function(unit){var row=_adOperationIdentity341.forNative(unit.code);if(!row||!_adOperationIdentity341.current(row))return null;var fresh=adUnitFromCode(row.logicalId);if(!fresh)return null;var next=Object.assign({},unit,{code:fresh.code,mediaTypes:fresh.mediaTypes,bids:fresh.bids});if(Object.prototype.hasOwnProperty.call(fresh,'sizes'))next.sizes=fresh.sizes;_adNativeUnits341.set(next,row);return next;}).filter(Boolean);}
 function adNativeUnitEligible341(unit){
  var row=unit&&_adOperationIdentity341.forNative(unit.code);if(!row||!_adOperationIdentity341.current(row))return false;
  var fresh=adUnitFromCode(row.logicalId);if(!fresh)return false;
  var current=fresh.mediaTypes||{},actual=unit.mediaTypes||{};
  if(actual.banner&&JSON.stringify(actual.banner.sizes)!==JSON.stringify(current.banner&&current.banner.sizes))return false;
  if(actual.video&&JSON.stringify(actual.video.playerSize)!==JSON.stringify(current.video&&current.video.playerSize))return false;
  return !!(actual.banner||actual.video||actual.native);
 }
 function adContainerSticky(code){return typeof STICKY_TARGET_ID!=='undefined'&&code===STICKY_TARGET_ID;}
 function adContainerWake(){if(!_adInitialScanDone)return;defineAllSlots();if(typeof AD_LAZY_STARTED!=='undefined'&&AD_LAZY_STARTED&&typeof adWireConfiguredLazy==='function')adWireConfiguredLazy();if(AD_VIEWPORT_INITIAL_LISTENER&&AD_VIEWPORT_INITIAL_LISTENER.resume)AD_VIEWPORT_INITIAL_LISTENER.resume();}
 function adContainerEligible341(code){var cfg=baseUnitConfigById(code);if(!cfg)return false;var setting=AD_CONDITIONAL_UNITS[code];if(setting){if(setting.usesGeo&&!AD_GEO_STATE.settled)return false;var decision=AD_CONDITIONAL_DECISIONS[code];if(!decision){var selected=adGeoSelect(setting);decision={map:selected&&selected.sizeMapKey||cfg.sizeMapName,prebidMap:selected&&selected.sizeMapKey||cfg.prebidSizeConfigName,disabled:!!selected&&selected.slotAction==='disable'};AD_CONDITIONAL_DECISIONS[code]=decision;}if(decision.disabled)return false;cfg.sizeMapName=decision.map;}var sizes=cfg.sizeMapName?sizesFromSizeMapName(cfg.sizeMapName):cfg.sizes;return sizes==null||sizes==='fluid'||Array.isArray(sizes)&&sizes.length>0;}
 var _adContainerRaw341=createContainerRecovery(window,${literal341({...input.containerRecovery,duplicateDomIds:input.publisherCompatibility.duplicateDomIds,legacySelector:input.options.adContainerSelector,policies:input.layoutPolicies})},AD_PUBLISHER_DOM_BINDINGS,{
 sticky:function(id){return adContainerSticky(adLogicalDom341(id));},registered:function(id){var code=adLogicalDom341(id);return !!(window.adSlots&&window.adSlots[code]&&_adPublisher.current(window.adSlots[code]));},
 closed:function(id){return adContainerSticky(adLogicalDom341(id))&&typeof _sticky!=='undefined'&&_sticky.closed;},eligible:function(id){return adContainerEligible341(adLogicalDom341(id));},wake:adContainerWake});
 var _adContainerRecovery={start:_adContainerRaw341.start,stop:_adContainerRaw341.stop,wake:_adContainerRaw341.wake,prepare:_adContainerRaw341.prepare,
 provisionalParent:function(id,parent){return _adContainerRaw341.provisionalParent(adDom341(id),parent);},
 inspect:function(code){var result=_adContainerRaw341.inspect(code?adDom341(code):undefined);result.candidates.forEach(function(row){row.logicalId=row.code;});return result;}};
 var _adPublisher=createPublisher341(window,AD_PUBLISHER_SETTINGS,AD_PUBLISHER_BINDINGS,${literal341(input.conditionalCss)},{
 logicalForSlot:function(slot){var row=adStaticRow341(slot);return row?row.logicalId:null;},nativeForLogical:adNativeLogical341,specialCurrent:function(slot){return adStaticCurrent341(adStaticRow341(slot));},
 sticky:adContainerSticky,closed:function(code){return adContainerSticky(code)&&typeof _sticky!=='undefined'&&_sticky.closed;},
 special:function(code){return typeof AD_OVERLAY!=='undefined'&&AD_OVERLAY&&code===AD_OVERLAY.code;},
 keywords:function(){return readPublisherKeywords(window,AD_PUBLISHER_SETTINGS);},
 prepare:_adContainerRaw341.prepare,visible:function(node,code){return _adContainerRaw341.visible(node,adDom341(code));},prefer:_adContainerRaw341.prefer,
 hold:function(node,code){return _adContainerRaw341.hold(node,adDom341(code));},select:function(code,node){_adContainerRaw341.select(adDom341(code),node);},
 close:function(code){_adContainerRaw341.close(adDom341(code));},wake:adContainerWake,stop:function(){_adContainerRaw341.stop();_adLayoutReadiness.stop();},
 retire:function(code,host,slot){
  if(!slot)return;if(window.adSlots[code]===slot)delete window.adSlots[code];
  _adOperations341.retire(slot);
  if(slot.__AD_PUBLISHER_LAZY_STOP)slot.__AD_PUBLISHER_LAZY_STOP();_adInitialStarted.delete(slot);
  if(typeof adRefresh340!=='undefined'&&adRefresh340)adRefresh340.retire(code);
  delete _adRefreshPending[code];delete _adLastRefreshSentAt[code];
  var state=_slotState[code];if(state)Object.keys(state).forEach(function(key){if(/Timer$/.test(key)&&state[key]!=null)clearTimeout(state[key]);});
  delete _slotState[code];delete _slotMeta[code];delete _lastRefreshAt[code];delete _refreshCounts[code];
  if(adContainerSticky(code)){if(typeof clearStickyTimer==='function')clearStickyTimer();if(typeof clearStickyEmptyRetryTimer==='function')clearStickyEmptyRetryTimer();}
  googletag.destroySlots([slot]);
 },changed:function(){defineAllSlots();},sizes:function(code){return slotHasCurrentViewportSizes(code);}
 },_adIdentity341);
 var _adLayoutRaw341=createLayoutReadiness(window,${literal341({bindings:Object.values(bindings),policies:input.layoutPolicies,centeringManaged:Object.values(input.layoutPolicies).some(row=>row.centering!=='inherit')})},{
 outer:function(id){return _adPublisher.presentation(adLogicalDom341(id));},element:function(id){return _adPublisher.element(adLogicalDom341(id));},
 code:function(slot){return adDom341(_adPublisher.slotCode(slot));},current:_adPublisher.current,
 sticky:function(id){return adContainerSticky(adLogicalDom341(id));},publisherRequestable:_adPublisher.requestable,
 config:function(id){return getUnitConfigById(adLogicalDom341(id));},currentSizes:sizesFromSizeMapName,rows:function(name){return SIZE_MAPS_RAW[name];},
 provisionalParent:function(id,parent){return _adContainerRaw341.provisionalParent(id,parent);},
 defer:function(slot){var code=_adPublisher.slotCode(slot);if(!_adPublisher.current(slot)||_adLastRefreshSentAt[code]!=null)return;_adInitialStarted.delete(slot);if(slot.__AD_PUBLISHER_LAZY_STOP)slot.__AD_PUBLISHER_LAZY_STOP();delete slot.__AD_PUBLISHER_LAZY_STOP;delete slot.__AD_LAZY_WIRED;delete slot.__AD_INITIAL_ATF;},wake:adContainerWake});
 var _adLayoutReadiness={start:_adLayoutRaw341.start,stop:_adLayoutRaw341.stop,requestable:_adLayoutRaw341.requestable,defer:_adLayoutRaw341.defer,rendered:_adLayoutRaw341.rendered,inspect:_adLayoutRaw341.inspect,
 has:function(code){return _adLayoutRaw341.has(adDom341(code));},filter:function(code,sizes){return _adLayoutRaw341.filter(adDom341(code),sizes);},mapping:function(code,name,map){return _adLayoutRaw341.mapping(adDom341(code),name,map);},budget:function(code){return _adLayoutRaw341.budget(adDom341(code));}};
 var _adOperations341=createAuctionOperations341(window,{identity:_adOperationIdentity341,consent:function(){return _adReady?_adReady.snapshot().consent:{ready:false,epoch:0};},
 cancel:function(slot,reason,operation){if(typeof adRefresh340!=='undefined'&&adRefresh340)adRefresh340.cancel(slot,reason,operation);},
 eligible:function(slot){if(!pageActive())return 'inactive';if(!_adPublisher.current(slot))return 'retired';if(!_adLayoutReadiness.requestable(slot))return 'layout';return typeof adRefresh340!=='undefined'&&adRefresh340?adRefresh340.check(slot):'stale';},
 context:function(unit,row){return JSON.parse(JSON.stringify({logicalId:row.logicalId,sizes:unit.mediaTypes||{},bidders:(unit.bids||[]).map(function(bid){return {bidder:bid.bidder,params:bid.params||{}};}),floors:unit.floors||null,placement:unit.ortb2Imp||null,currency:typeof BID_CURRENCY==='undefined'?null:BID_CURRENCY}));}});
 try{if(!Object.prototype.hasOwnProperty.call(window,'__AD_REQUEST_OPERATIONS'))Object.defineProperty(window,'__AD_REQUEST_OPERATIONS',{value:Object.freeze({snapshot:_adOperations341.snapshot}),writable:false,configurable:false});}catch(_){}
 window.__AD_PUBLISHER_INTEGRATION={snapshot:function(){var value=_adPublisher.inspect(),row=adStaticRow341(_takeOverSlot);if(row)value.slots.push({logicalId:row.logicalId,domId:row.outer.id,nativeId:row.nativeId,generation:row.generation,current:adStaticCurrent341(row),static:true});return value;}};window.__AD_CONTAINER_READINESS={inspect:_adContainerRecovery.inspect};window.__AD_LAYOUT_READINESS={inspect:_adLayoutReadiness.inspect};
 window.addEventListener('pxAdClosed',function(){if(typeof STICKY_TARGET_ID!=='undefined'&&STICKY_TARGET_ID&&typeof _sticky!=='undefined'){_sticky.closed=true;if(typeof hideSticky==='function')hideSticky();_adPublisher.close(STICKY_TARGET_ID);}});
 `;
}
/** Compose presentation into333 without rewriting native proof factories. */
export function patchPublisher341(source,input){
 const css=reservationStyles341(input),stickyCss=stickyStyles341(input);
 source=rewrite341(source,(node,parent,edit)=>{
  if(node.type==='AssignmentExpression'&&node.left.object?.name==='adRuleStyle'&&node.left.property.name==='textContent')edit(node.right,literal341(css));
  if(node.type==='CallExpression'&&node.callee.property?.name==='appendChild'&&node.arguments[0]?.name==='adRuleStyle')edit(node,'(document.head||document.documentElement).insertBefore(adRuleStyle,(document.head||document.documentElement).firstChild)');
 });
 source=changeFunction341(source,'ensureStickyCss',()=>`function ensureStickyCss(){if(!STICKY_TARGET_ID)return;var tag=document.getElementById('adsx-sticky-css');if(!tag){tag=document.createElement('style');tag.id='adsx-sticky-css';document.head.appendChild(tag);}tag.textContent=${literal341(stickyCss)};}`);
 source=changeFunction341(source,'ensureStickyHostsExist',()=>`function ensureStickyHostsExist(){try{[STICKY_TOP_TARGET_ID,STICKY_TARGET_ID].forEach(function(code){if(!code)return;var id=adDom341(code);if(!document.getElementById(id)){var host=document.createElement('div');host.id=id;host.className='wrapperAd';document.body.appendChild(host);}});}catch(_){}}`);
 source=changeFunction341(source,'adUnitFromCode',text=>text.replace('function adUnitFromCode(','function adLogicalUnit341('));
 source+='\n';
 const metadataBody=runtimeBody341(source),metadata=metadataBody.find(node=>node.test?.argument?.callee?.name==='initializeAdRuntimeMetadata');
 source=source.slice(0,metadata.end)+'\nfunction adUnitFromCode(code){return adOwnNativeUnit341(adLogicalUnit341(code),code);}\n'+source.slice(metadata.end);
 source=changeFunction341(source,'takeOverBuildDom',text=>once341(text,'document.body.appendChild(overlay);','document.body.appendChild(overlay);_adStaticHost341=slot;_adStaticOuter341=overlay;_adStaticGeneration341++;'),true);
 source=changeFunction341(source,'initTakeOver',text=>once341(text,'if (_takeOver.initialized) return;',"if (_takeOver.initialized) return;if(document.getElementById('adsx-takeover-slot')||document.getElementById('adsx-takeover-overlay')){_takeOver.status='skipped-host-collision';return;}"),true);
 source=changeFunction341(source,'defineAllSlots',text=>{
  text=once341(text,'wrappers = Array.prototype.slice.call(document.querySelectorAll(AD_CONTAINER_SELECTOR));','wrappers = _adPublisher.containers();');
  text=once341(text,'var id = extractId(el);','var id = _adPublisher.codeForElement(el);');
  text=once341(text,'googletag.defineSlot(adUnitPath + id, gptSizes, id)','googletag.defineSlot(_adPublisher.path(id,adUnitPath + id), gptSizes, _adPublisher.nativeId(id))');
  text=once341(text,'slot.addService(googletag.pubads());','_adPublisher.bind(slot,id);slot.addService(googletag.pubads());');
  text=once341(text,'if (Array.isArray(gptSizes) && !gptSizes.length){','gptSizes=_adLayoutReadiness.filter(id,gptSizes);if (Array.isArray(gptSizes) && !gptSizes.length){');
  text=once341(text,'slot.defineSizeMapping(window.__adsSizeMaps[cfg.sizeMapName]);','slot.defineSizeMapping(_adLayoutReadiness.mapping(id,cfg.sizeMapName,window.__adsSizeMaps[cfg.sizeMapName]));');
  let collapse=0,missing=0;
  text=rewrite341(text,(node,parent,edit)=>{
   if(node.type==='ExpressionStatement'&&node.expression.callee?.property?.name==='collapseEmptyDivs'&&node.expression.arguments[0]?.name==='COLLAPSE_EMPTY_SLOTS'){
    edit(node,"if(COLLAPSE_EMPTY_SLOTS){if(typeof googletag.setConfig==='function')googletag.setConfig({collapseDiv:'BEFORE_FETCH'});else googletag.pubads().collapseEmptyDivs(true);}");collapse++;return false;
   }
   if(node.type==='CallExpression'&&node.callee.object?.name==='console'&&node.callee.property?.name==='error'&&node.arguments[0]?.value?.startsWith('Nema DOM kontejnera za oglase')){edit(node.callee,'log');missing++;}
  });
  if(collapse!==1||missing!==1)throw Error('HTML341 display reservation policy boundary changed.');return text;
 });
 source=changeFunction341(source,'getStickyHost',text=>{const brace=text.indexOf('{');return text.slice(0,brace+1)+'return _adPublisher.presentation(STICKY_TARGET_ID);'+text.slice(brace+1);},true);
 source=changeFunction341(source,'lateMergeTargeting',()=>`function lateMergeTargeting(totalMs,pollMs){var deadline=Date.now()+(totalMs||2500),step=pollMs||250;(function tick(){googletag.cmd.push(function(){applyImmediateTargeting();});if(Date.now()<deadline)setTimeout(tick,step);})();}`);
 const startup=runtimeBody341(source).some(node=>node.type==='FunctionDeclaration'&&node.id.name==='initAfterTakeOverCap')?'initAfterTakeOverCap':'init';
 source=changeFunction341(source,startup,text=>{text=once341(text,'adViewportInstallInitialResume();','adViewportInstallInitialResume();_adContainerRecovery.start();_adLayoutReadiness.start();_adPublisher.containers();_adPublisher.start();');if(text.includes('ensureStickyHostsExist();'))text=once341(text,'ensureStickyHostsExist();','ensureStickyHostsExist();_adPublisher.containers();');return text;});
 source=changeFunction341(source,'slotHasCurrentViewportSizes',text=>{const brace=text.indexOf('{');return text.slice(0,brace+1)+'if(!_adLayoutReadiness.has(code))return false;'+text.slice(brace+1);});
 source=changeFunction341(source,'createGamReporting',text=>{
  text=once341(text,'function send(original, service, list, options) {','function send(original, service, list, options) {list=(list||[]).filter(_adLayoutReadiness.requestable);if(!list.length)return;applyImmediateTargeting();');
  text=once341(text,"values.refresh_bucket = s.sent === 0 ? 'initial' : s.sent <= 3 ? 'r1_3' : 'r4_plus';","values.refresh_bucket=AD_PUBLISHER_SETTINGS.enabled&&AD_PUBLISHER_SETTINGS.legacyRefreshBucket?_adPublisher.bucket(s.sent):s.sent===0?'initial':s.sent<=3?'r1_3':'r4_plus';");
  return once341(text,'set(slot, values);\n        // Consume','set(slot, values);_adPublisher.target(slot);\n        // Consume');
 });
 // Only legacy wrapper ownership uses L. Native factories keep honest N.
 source=rewrite341(source,(node,parent,edit)=>{
  if(node.type==='FunctionDeclaration'&&node.id.name==='ensureStickyHostsExist')return false;
  if(node.type==='FunctionDeclaration'&&/^create/.test(node.id.name)&&node.id.name!=='createGamReporting')return false;
  if(node.type==='CallExpression'&&node.callee.type==='MemberExpression'&&node.callee.property.name==='getSlotElementId'){edit(node,'_adPublisher.slotCode('+source.slice(node.callee.object.start,node.callee.object.end)+')');return false;}
  if(node.type==='CallExpression'&&['getAdserverTargetingForAdUnitCode','getBidResponsesForAdUnitCode','removeAdUnit'].includes(node.callee.property?.name)&&node.arguments.length===1){edit(node.arguments[0],'adNativeLogical341('+source.slice(node.arguments[0].start,node.arguments[0].end)+')');return false;}
  if(node.type==='CallExpression'&&node.callee.object?.name==='document'&&node.callee.property?.name==='getElementById'){edit(node,'_adPublisher.element('+node.arguments.map(arg=>source.slice(arg.start,arg.end)).join(',')+')');return false;}
  if(node.type==='CallExpression'&&node.callee.object?.name==='googletag'&&node.callee.property?.name==='display'&&node.arguments.length===1){edit(node.arguments[0],'_adPublisher.nativeId('+source.slice(node.arguments[0].start,node.arguments[0].end)+')');return false;}
  if(node.type==='MemberExpression'&&node.object.name==='window'&&node.property.name==='adsKeywords'){if(parent.type==='AssignmentExpression'&&parent.left===node)throw Error('Unexpected publisher keyword assignment.');edit(node,'_adPublisher.keywords()');return false;}
 });
 // Rewrite the owned callback body before wrapping its registration. Replacing
 // the parent callback in the same traversal skips all directional child edits.
 source=rewrite341(source,(node,parent,edit)=>{
  if(node.type==='FunctionDeclaration'&&/^create/.test(node.id.name)&&node.id.name!=='createGamReporting')return false;
  if(node.type==='CallExpression'&&node.callee.property?.name==='addEventListener'&&node.arguments.length>=2){const event=node.arguments[0];if(event.type==='Literal'&&/^(slot|impressionViewable)/.test(event.value)||event.type==='Identifier'&&event.name==='ev'){const callback=node.arguments[1];edit(callback,'_adPublisher.event('+source.slice(callback.start,callback.end)+')');return false;}}
 });
 source=changeFunction341(source,'adRequestOverlay',text=>{
  text=once341(text,'bid.adUnitCode!==code','bid.adUnitCode!==adNativeLogical341(code)');
  text=once341(text,'_adReady.prebid(function(){','_adReady.whenConsent(function(){if(!alive())return;_adReady.prebid(function(){');
  return once341(text,'},function(){requestGam(false);});','},function(){requestGam(false);});});');
 },true);
 source=rewrite341(source,(node,parent,edit)=>{
  if(node.type==='CallExpression'&&node.callee.object?.name==='element'&&node.callee.property?.name==='setAttribute'&&['data-ad-size-map','data-ad-rule-map'].includes(node.arguments[0]?.value)){
   const code='id';
   edit(node,'(function(){'+source.slice(node.start,node.end)+';var outer=_adPublisher.presentation('+code+');if(outer)outer.setAttribute('+node.arguments.map(arg=>source.slice(arg.start,arg.end)).join(',')+');})()');return false;
  }
 });
 source=rewrite341(source,(node,parent,edit)=>{if(node.type==='IfStatement'&&node.test?.argument?.callee?.name==='initializeAdRuntimeMetadata')edit({start:node.end,end:node.end},initializer(input));});
 // Event delivery uses current physical generation before presentation updates.
 source=changeFunction341(source,'installAdopsViewabilityTracking',text=>{
  let count=0;
  const result=rewrite341(text,(node,parent,edit)=>{
   if(node.type!=='CallExpression'||node.callee.property?.name!=='addEventListener'||node.arguments[0]?.value!=='slotRenderEnded')return;
   const callback=node.arguments[1]?.arguments?.[0];
   if(callback?.type!=='FunctionExpression'||callback.params.length!==1||callback.params[0].type!=='Identifier')throw Error('HTML341 render listener changed.');
   edit({start:callback.body.start+1,end:callback.body.start+1},'_adLayoutReadiness.rendered('+callback.params[0].name+');');count++;
  });
  if(count!==1)throw Error('HTML341 expected one owned render listener.');return result;
 },true);
 return source;
}
