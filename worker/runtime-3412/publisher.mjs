import {parse} from 'acorn';
import {createNativeIdentity3412} from './browser-identity.mjs';
import {createPublisher3412} from './browser-publisher.mjs';
import {createContainerRecovery} from '../runtime-339/browser-container.mjs';
import {createLayoutReadiness} from '../runtime-339/browser-layout.mjs';
import {readPublisherKeywords} from '../runtime-339/browser-publisher.mjs';
import {createAuctionOperations3412} from './browser-operations.mjs';
import {createAutomaticLazy3412} from './browser-legacy-lazy.mjs';
import {reservationStyles3412,stickyStyles3412} from './styles.mjs';
export const literal3412=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
export function walk3412(node,visit,parent=null){if(!node||typeof node!=='object')return;if(node.type&&visit(node,parent)===false)return;for(const child of Object.values(node))if(Array.isArray(child))child.forEach(value=>walk3412(value,visit,node));else if(child&&typeof child==='object')walk3412(child,visit,node);}
export function rewrite3412(source,visit){const edits=[];walk3412(parse(source,{ecmaVersion:2015}),(node,parent)=>visit(node,parent,(target,text)=>edits.push({start:target.start,end:target.end,text})));let end=0,out='';for(const e of edits.sort((a,b)=>a.start-b.start||a.end-b.end)){if(e.start<end)throw Error('HTML3412 compiler edits overlap.');out+=source.slice(end,e.start)+e.text;end=e.end;}out+=source.slice(end);parse(out,{ecmaVersion:2015});return out;}
export function once3412(source,before,after){if(source.split(before).length!==2)throw Error('HTML3412 source boundary changed: '+before.slice(0,90));return source.replace(before,()=>after);}
export function changeFunction3412(source,name,change,optional=false){let count=0;const result=rewrite3412(source,(node,parent,edit)=>{if(node.type==='FunctionDeclaration'&&node.id.name===name){count++;edit(node,change(source.slice(node.start,node.end),node));return false;}});if(count!==1&&!(optional&&!count))throw Error('HTML3412 expected one '+name+' ('+count+').');return result;}
export function runtimeBody3412(source){const ast=parse(source,{ecmaVersion:2015}),roots=[];walk3412(ast,node=>{if(node.type==='FunctionExpression'&&node.body.body.some(n=>n.test?.argument?.callee?.name==='initializeAdRuntimeMetadata'))roots.push(node.body.body);});if(roots.length!==1)throw Error('HTML3412 owned runtime boundary changed.');return roots[0];}
function initializer(input){
 const bindings=input.publisherBindings,byDom=Object.fromEntries(Object.values(bindings).map(row=>[row.domId,row]));
 return `
 var AD_PUBLISHER_SETTINGS=${literal3412(input.publisherCompatibility)},AD_PUBLISHER_BINDINGS=${literal3412(bindings)},AD_PUBLISHER_DOM_BINDINGS=${literal3412(byDom)};
 ${createNativeIdentity3412.toString()}
 ${createPublisher3412.toString()}
 ${createContainerRecovery.toString()}
 ${createLayoutReadiness.toString()}
 ${readPublisherKeywords.toString()}
 ${createAuctionOperations3412.toString()}
 ${createAutomaticLazy3412.toString()}
 var _adIdentity3412=createNativeIdentity3412(window,AD_PUBLISHER_BINDINGS);
 var _adAutomaticLazy3412=null;
 var _adStaticHost3412=null,_adStaticOuter3412=null,_adStaticGeneration3412=0,_adStaticRows3412=new WeakMap();
 function adStaticRow3412(slot){
  if(!slot||slot!==_takeOverSlot||!AD_OVERLAY||!_adStaticHost3412||!_adStaticOuter3412)return null;
  var row=_adStaticRows3412.get(slot);
  if(!row||row.generation!==_adStaticGeneration3412){row={logicalId:AD_OVERLAY.code,domId:_adStaticHost3412.id,nativeId:slot.getSlotElementId(),slot:slot,host:_adStaticHost3412,outer:_adStaticOuter3412,generation:_adStaticGeneration3412,static:true};_adStaticRows3412.set(slot,row);}
  return row;
 }
 function adStaticCurrent3412(row){return !!(row&&row.static&&row.slot===_takeOverSlot&&row.generation===_adStaticGeneration3412&&row.host===_adStaticHost3412&&row.outer===_adStaticOuter3412&&row.host.isConnected!==false&&row.outer.isConnected!==false&&row.slot.getSlotElementId()===row.nativeId&&document.getElementById(row.nativeId)===row.host&&row.slot.getAdUnitPath()===AD_PUBLISHER_BINDINGS[row.logicalId].gamPath);}
 var _adOperationIdentity3412={forSlot:function(slot){return _adIdentity3412.forSlot(slot)||adStaticRow3412(slot);},forNative:function(id){var row=_adIdentity3412.forNative(id);if(row)return row;row=adStaticRow3412(_takeOverSlot);return row&&row.nativeId===id?row:null;},current:function(row){return row&&row.static?adStaticCurrent3412(row):_adIdentity3412.current(row);}};
 function adDom3412(code){return AD_PUBLISHER_BINDINGS[code]?AD_PUBLISHER_BINDINGS[code].domId:code;}
 function adLogicalDom3412(id){return AD_PUBLISHER_DOM_BINDINGS[id]?AD_PUBLISHER_DOM_BINDINGS[id].code:null;}
 function adLogicalNative3412(id){var row=_adOperationIdentity3412.forNative(id);return row?row.logicalId:null;}
 function adNativeLogical3412(code){var row=_adIdentity3412.forLogical(code);if(row)return row.nativeId;row=adStaticRow3412(_takeOverSlot);return row&&row.logicalId===code?row.nativeId:code;}
 function adSlotNative3412(code,retired){var row=_adOperationIdentity3412.forNative(code);return row&&(retired||_adOperationIdentity3412.current(row))?row.slot:null;}
 var _adNativeUnits3412=new WeakMap();
 function adOwnNativeUnit3412(unit,logical){
  if(!unit)return null;var row=_adIdentity3412.forLogical(logical);if(!row){var special=adStaticRow3412(_takeOverSlot);if(special&&special.logicalId===logical)row=special;}
  if(!row||!_adOperationIdentity3412.current(row))return null;
  var next=Object.assign({},unit,{code:row.nativeId});_adNativeUnits3412.set(next,row);return next;
 }
 function adNativeUnits3412(units){return (units||[]).map(function(unit){var row=unit&&_adNativeUnits3412.get(unit);if(row)return _adOperationIdentity3412.current(row)&&unit.code===row.nativeId?unit:null;return unit&&Object.prototype.hasOwnProperty.call(AD_PUBLISHER_BINDINGS,unit.code)?adOwnNativeUnit3412(unit,unit.code):null;}).filter(Boolean);}
 function adRefreshNativeUnits3412(units){return (units||[]).map(function(unit){var row=_adOperationIdentity3412.forNative(unit.code);if(!row||!_adOperationIdentity3412.current(row))return null;var fresh=adUnitFromCode(row.logicalId);if(!fresh)return null;var next=Object.assign({},unit,{code:fresh.code,mediaTypes:fresh.mediaTypes,bids:fresh.bids});if(Object.prototype.hasOwnProperty.call(fresh,'sizes'))next.sizes=fresh.sizes;_adNativeUnits3412.set(next,row);return next;}).filter(Boolean);}
 function adNativeUnitEligible3412(unit){
  var row=unit&&_adOperationIdentity3412.forNative(unit.code);if(!row||!_adOperationIdentity3412.current(row))return false;
  var fresh=adUnitFromCode(row.logicalId);if(!fresh)return false;
  var current=fresh.mediaTypes||{},actual=unit.mediaTypes||{};
  if(actual.banner&&JSON.stringify(actual.banner.sizes)!==JSON.stringify(current.banner&&current.banner.sizes))return false;
  if(actual.video&&JSON.stringify(actual.video.playerSize)!==JSON.stringify(current.video&&current.video.playerSize))return false;
  return !!(actual.banner||actual.video||actual.native);
 }
 function adContainerSticky(code){return typeof STICKY_TARGET_ID!=='undefined'&&code===STICKY_TARGET_ID;}
 function adContainerWake(){if(!_adInitialScanDone)return;defineAllSlots();if(_adAutomaticLazy3412)_adAutomaticLazy3412.observeAll();if(typeof AD_LAZY_STARTED!=='undefined'&&AD_LAZY_STARTED&&typeof adWireConfiguredLazy==='function')adWireConfiguredLazy();if(AD_VIEWPORT_INITIAL_LISTENER&&AD_VIEWPORT_INITIAL_LISTENER.resume)AD_VIEWPORT_INITIAL_LISTENER.resume();}
 function adContainerEligible3412(code){var cfg=baseUnitConfigById(code);if(!cfg)return false;var setting=AD_CONDITIONAL_UNITS[code];if(setting){if(setting.usesGeo&&!AD_GEO_STATE.settled)return false;var decision=AD_CONDITIONAL_DECISIONS[code];if(!decision){var selected=adGeoSelect(setting);decision={map:selected&&selected.sizeMapKey||cfg.sizeMapName,prebidMap:selected&&selected.sizeMapKey||cfg.prebidSizeConfigName,disabled:!!selected&&selected.slotAction==='disable'};AD_CONDITIONAL_DECISIONS[code]=decision;}if(decision.disabled)return false;cfg.sizeMapName=decision.map;}var sizes=cfg.sizeMapName?sizesFromSizeMapName(cfg.sizeMapName):cfg.sizes;return sizes==null||sizes==='fluid'||Array.isArray(sizes)&&sizes.length>0;}
 var _adContainerRaw3412=createContainerRecovery(window,${literal3412({...input.containerRecovery,duplicateDomIds:input.publisherCompatibility.duplicateDomIds,legacySelector:input.options.adContainerSelector,policies:input.layoutPolicies})},AD_PUBLISHER_DOM_BINDINGS,{
 sticky:function(id){return adContainerSticky(adLogicalDom3412(id));},registered:function(id){var code=adLogicalDom3412(id);return !!(window.adSlots&&window.adSlots[code]&&_adPublisher.current(window.adSlots[code]));},
 closed:function(id){return adContainerSticky(adLogicalDom3412(id))&&typeof _sticky!=='undefined'&&_sticky.closed;},eligible:function(id){return adContainerEligible3412(adLogicalDom3412(id));},wake:adContainerWake});
 var _adContainerRecovery={start:_adContainerRaw3412.start,stop:_adContainerRaw3412.stop,wake:_adContainerRaw3412.wake,prepare:_adContainerRaw3412.prepare,
 provisionalParent:function(id,parent){return _adContainerRaw3412.provisionalParent(adDom3412(id),parent);},
 inspect:function(code){var result=_adContainerRaw3412.inspect(code?adDom3412(code):undefined);result.candidates.forEach(function(row){row.logicalId=row.code;});return result;}};
 var _adPublisher=createPublisher3412(window,AD_PUBLISHER_SETTINGS,AD_PUBLISHER_BINDINGS,${literal3412(input.conditionalCss)},{
 logicalForSlot:function(slot){var row=adStaticRow3412(slot);return row?row.logicalId:null;},nativeForLogical:adNativeLogical3412,specialCurrent:function(slot){return adStaticCurrent3412(adStaticRow3412(slot));},
 sticky:adContainerSticky,closed:function(code){return adContainerSticky(code)&&typeof _sticky!=='undefined'&&_sticky.closed;},
 special:function(code){return typeof AD_OVERLAY!=='undefined'&&AD_OVERLAY&&code===AD_OVERLAY.code;},
 keywords:function(){return readPublisherKeywords(window,AD_PUBLISHER_SETTINGS);},
 prepare:_adContainerRaw3412.prepare,visible:function(node,code){return _adContainerRaw3412.visible(node,adDom3412(code));},prefer:_adContainerRaw3412.prefer,
 hold:function(node,code){return _adContainerRaw3412.hold(node,adDom3412(code));},select:function(code,node){_adContainerRaw3412.select(adDom3412(code),node);},
 close:function(code){_adContainerRaw3412.close(adDom3412(code));},wake:adContainerWake,stop:function(){if(_adAutomaticLazy3412)_adAutomaticLazy3412.stop();_adContainerRaw3412.stop();_adLayoutReadiness.stop();},
 retire:function(code,host,slot){
  if(!slot)return;if(window.adSlots[code]===slot)delete window.adSlots[code];
  if(_adAutomaticLazy3412)_adAutomaticLazy3412.retire(code,host,slot);
  if(typeof _auctionLock!=='undefined'&&_auctionLock[code]&&_auctionLock[code].slot===slot)delete _auctionLock[code];
  _adOperations3412.retire(slot);
  if(slot.__AD_PUBLISHER_LAZY_STOP)slot.__AD_PUBLISHER_LAZY_STOP();_adInitialStarted.delete(slot);
  if(typeof adRefresh340!=='undefined'&&adRefresh340)adRefresh340.retire(code);
  delete _adRefreshPending[code];delete _adLastRefreshSentAt[code];
  var state=_slotState[code];if(state)Object.keys(state).forEach(function(key){if(/Timer$/.test(key)&&state[key]!=null)clearTimeout(state[key]);});
  delete _slotState[code];delete _slotMeta[code];delete _lastRefreshAt[code];delete _refreshCounts[code];
  if(adContainerSticky(code)){if(typeof clearStickyTimer==='function')clearStickyTimer();if(typeof clearStickyEmptyRetryTimer==='function')clearStickyEmptyRetryTimer();}
  googletag.destroySlots([slot]);
 },changed:function(){defineAllSlots();if(_adAutomaticLazy3412)_adAutomaticLazy3412.observeAll();},sizes:function(code){return slotHasCurrentViewportSizes(code);}
 },_adIdentity3412);
 var _adLayoutRaw3412=createLayoutReadiness(window,${literal3412({bindings:Object.values(bindings),policies:input.layoutPolicies,centeringManaged:Object.values(input.layoutPolicies).some(row=>row.centering!=='inherit')})},{
 outer:function(id){return _adPublisher.presentation(adLogicalDom3412(id));},element:function(id){return _adPublisher.element(adLogicalDom3412(id));},
 code:function(slot){return adDom3412(_adPublisher.slotCode(slot));},current:_adPublisher.current,
 sticky:function(id){return adContainerSticky(adLogicalDom3412(id));},publisherRequestable:_adPublisher.requestable,
 config:function(id){return getUnitConfigById(adLogicalDom3412(id));},currentSizes:sizesFromSizeMapName,rows:function(name){return SIZE_MAPS_RAW[name];},
 provisionalParent:function(id,parent){return _adContainerRaw3412.provisionalParent(id,parent);},
 defer:function(slot){var code=_adPublisher.slotCode(slot);if(!_adPublisher.current(slot)||_adLastRefreshSentAt[code]!=null)return;_adInitialStarted.delete(slot);if(slot.__AD_PUBLISHER_LAZY_STOP)slot.__AD_PUBLISHER_LAZY_STOP();delete slot.__AD_PUBLISHER_LAZY_STOP;delete slot.__AD_LAZY_WIRED;delete slot.__AD_INITIAL_ATF;},wake:adContainerWake});
 var _adLayoutReadiness={start:_adLayoutRaw3412.start,stop:_adLayoutRaw3412.stop,requestable:_adLayoutRaw3412.requestable,defer:_adLayoutRaw3412.defer,rendered:_adLayoutRaw3412.rendered,inspect:_adLayoutRaw3412.inspect,
 has:function(code){return _adLayoutRaw3412.has(adDom3412(code));},filter:function(code,sizes){return _adLayoutRaw3412.filter(adDom3412(code),sizes);},mapping:function(code,name,map){return _adLayoutRaw3412.mapping(adDom3412(code),name,map);},budget:function(code){return _adLayoutRaw3412.budget(adDom3412(code));}};
 var _adOperations3412=createAuctionOperations3412(window,{identity:_adOperationIdentity3412,consent:function(){return _adReady?_adReady.snapshot().consent:{ready:false,epoch:0};},
 cancel:function(slot,reason,operation){if(typeof adRefresh340!=='undefined'&&adRefresh340)adRefresh340.cancel(slot,reason,operation);},
 eligible:function(slot){if(!pageActive())return 'inactive';if(!_adPublisher.current(slot))return 'retired';if(!_adLayoutReadiness.requestable(slot))return 'layout';return typeof adRefresh340!=='undefined'&&adRefresh340?adRefresh340.check(slot):'stale';},
 context:function(unit,row){return JSON.parse(JSON.stringify({logicalId:row.logicalId,sizes:unit.mediaTypes||{},bidders:(unit.bids||[]).map(function(bid){return {bidder:bid.bidder,params:bid.params||{}};}),floors:unit.floors||null,placement:unit.ortb2Imp||null,currency:typeof BID_CURRENCY==='undefined'?null:BID_CURRENCY}));}});
 try{if(!Object.prototype.hasOwnProperty.call(window,'__AD_REQUEST_OPERATIONS'))Object.defineProperty(window,'__AD_REQUEST_OPERATIONS',{value:Object.freeze({snapshot:_adOperations3412.snapshot}),writable:false,configurable:false});}catch(_){}
 window.__AD_PUBLISHER_INTEGRATION={snapshot:function(){var value=_adPublisher.inspect(),row=adStaticRow3412(_takeOverSlot);if(row)value.slots.push({logicalId:row.logicalId,domId:row.outer.id,nativeId:row.nativeId,generation:row.generation,current:adStaticCurrent3412(row),static:true});return value;}};window.__AD_CONTAINER_READINESS={inspect:_adContainerRecovery.inspect};window.__AD_LAYOUT_READINESS={inspect:_adLayoutReadiness.inspect};
 window.addEventListener('pxAdClosed',function(){if(typeof STICKY_TARGET_ID!=='undefined'&&STICKY_TARGET_ID&&typeof _sticky!=='undefined'){_sticky.closed=true;if(typeof hideSticky==='function')hideSticky();_adPublisher.close(STICKY_TARGET_ID);}});
 `;
}
/** Compose presentation into333 without rewriting native proof factories. */
export function patchPublisher3412(source,input){
 const css=reservationStyles3412(input),stickyCss=stickyStyles3412(input);
 source=rewrite3412(source,(node,parent,edit)=>{
  if(node.type==='AssignmentExpression'&&node.left.object?.name==='adRuleStyle'&&node.left.property.name==='textContent')edit(node.right,literal3412(css));
  if(node.type==='CallExpression'&&node.callee.property?.name==='appendChild'&&node.arguments[0]?.name==='adRuleStyle')edit(node,'(document.head||document.documentElement).insertBefore(adRuleStyle,(document.head||document.documentElement).firstChild)');
 });
 source=changeFunction3412(source,'ensureStickyCss',()=>`function ensureStickyCss(){if(!STICKY_TARGET_ID)return;var tag=document.getElementById('adsx-sticky-css');if(!tag){tag=document.createElement('style');tag.id='adsx-sticky-css';document.head.appendChild(tag);}tag.textContent=${literal3412(stickyCss)};}`);
 source=changeFunction3412(source,'ensureStickyHostsExist',()=>`function ensureStickyHostsExist(){try{[STICKY_TOP_TARGET_ID,STICKY_TARGET_ID].forEach(function(code){if(!code)return;var id=adDom3412(code);if(!document.getElementById(id)){var host=document.createElement('div');host.id=id;host.className='wrapperAd';document.body.appendChild(host);}});}catch(_){}}`);
 source=changeFunction3412(source,'adUnitFromCode',text=>text.replace('function adUnitFromCode(','function adLogicalUnit3412('));
 source+='\n';
 const metadataBody=runtimeBody3412(source),metadata=metadataBody.find(node=>node.test?.argument?.callee?.name==='initializeAdRuntimeMetadata');
 source=source.slice(0,metadata.end)+'\nfunction adUnitFromCode(code){return adOwnNativeUnit3412(adLogicalUnit3412(code),code);}\n'+source.slice(metadata.end);
 source=changeFunction3412(source,'takeOverBuildDom',text=>once3412(text,'document.body.appendChild(overlay);','document.body.appendChild(overlay);_adStaticHost3412=slot;_adStaticOuter3412=overlay;_adStaticGeneration3412++;'),true);
 source=changeFunction3412(source,'initTakeOver',text=>once3412(text,'if (_takeOver.initialized) return;',"if (_takeOver.initialized) return;if(document.getElementById('adsx-takeover-slot')||document.getElementById('adsx-takeover-overlay')){_takeOver.status='skipped-host-collision';return;}"),true);
 source=changeFunction3412(source,'defineAllSlots',text=>{
  text=once3412(text,'wrappers = Array.prototype.slice.call(document.querySelectorAll(AD_CONTAINER_SELECTOR));','wrappers = _adPublisher.containers();');
  text=once3412(text,'var id = extractId(el);','var id = _adPublisher.codeForElement(el);');
  text=once3412(text,'googletag.defineSlot(adUnitPath + id, gptSizes, id)','googletag.defineSlot(_adPublisher.path(id,adUnitPath + id), gptSizes, _adPublisher.nativeId(id))');
  text=once3412(text,'slot.addService(googletag.pubads());','_adPublisher.bind(slot,id);slot.addService(googletag.pubads());');
  text=once3412(text,'if (Array.isArray(gptSizes) && !gptSizes.length){','gptSizes=_adLayoutReadiness.filter(id,gptSizes);if (Array.isArray(gptSizes) && !gptSizes.length){');
  text=once3412(text,'slot.defineSizeMapping(window.__adsSizeMaps[cfg.sizeMapName]);','slot.defineSizeMapping(_adLayoutReadiness.mapping(id,cfg.sizeMapName,window.__adsSizeMaps[cfg.sizeMapName]));');
  let collapse=0,missing=0;
  text=rewrite3412(text,(node,parent,edit)=>{
   if(node.type==='ExpressionStatement'&&node.expression.callee?.property?.name==='collapseEmptyDivs'&&node.expression.arguments[0]?.name==='COLLAPSE_EMPTY_SLOTS'){
    edit(node,"if(COLLAPSE_EMPTY_SLOTS){if(typeof googletag.setConfig==='function')googletag.setConfig({collapseDiv:'BEFORE_FETCH'});else googletag.pubads().collapseEmptyDivs(true);}");collapse++;return false;
   }
   if(node.type==='CallExpression'&&node.callee.object?.name==='console'&&node.callee.property?.name==='error'&&node.arguments[0]?.value?.startsWith('Nema DOM kontejnera za oglase')){edit(node.callee,'log');missing++;}
  });
  if(collapse!==1||missing!==1)throw Error('HTML3412 display reservation policy boundary changed.');return text;
 });
 source=changeFunction3412(source,'getStickyHost',text=>{const brace=text.indexOf('{');return text.slice(0,brace+1)+'return _adPublisher.presentation(STICKY_TARGET_ID);'+text.slice(brace+1);},true);
 source=changeFunction3412(source,'lateMergeTargeting',()=>`function lateMergeTargeting(totalMs,pollMs){var deadline=Date.now()+(totalMs||2500),step=pollMs||250;(function tick(){googletag.cmd.push(function(){applyImmediateTargeting();});if(Date.now()<deadline)setTimeout(tick,step);})();}`);
 const startup=runtimeBody3412(source).some(node=>node.type==='FunctionDeclaration'&&node.id.name==='initAfterTakeOverCap')?'initAfterTakeOverCap':'init';
 source=changeFunction3412(source,startup,text=>{text=once3412(text,'adViewportInstallInitialResume();','adViewportInstallInitialResume();_adContainerRecovery.start();_adLayoutReadiness.start();_adPublisher.containers();_adPublisher.start();');if(text.includes('ensureStickyHostsExist();'))text=once3412(text,'ensureStickyHostsExist();','ensureStickyHostsExist();_adPublisher.containers();');return text;});
 source=changeFunction3412(source,'slotHasCurrentViewportSizes',text=>{const brace=text.indexOf('{');return text.slice(0,brace+1)+'if(!_adLayoutReadiness.has(code))return false;'+text.slice(brace+1);});
 source=changeFunction3412(source,'createGamReporting',text=>{
  text=once3412(text,'function send(original, service, list, options) {','function send(original, service, list, options) {list=(list||[]).filter(_adLayoutReadiness.requestable);if(!list.length)return;applyImmediateTargeting();');
  text=once3412(text,"values.refresh_bucket = s.sent === 0 ? 'initial' : s.sent <= 3 ? 'r1_3' : 'r4_plus';","values.refresh_bucket=AD_PUBLISHER_SETTINGS.enabled&&AD_PUBLISHER_SETTINGS.legacyRefreshBucket?_adPublisher.bucket(s.sent):s.sent===0?'initial':s.sent<=3?'r1_3':'r4_plus';");
  return once3412(text,'set(slot, values);\n        // Consume','set(slot, values);_adPublisher.target(slot);\n        // Consume');
 });
 // Only legacy wrapper ownership uses L. Native factories keep honest N.
 source=rewrite3412(source,(node,parent,edit)=>{
  if(node.type==='FunctionDeclaration'&&node.id.name==='ensureStickyHostsExist')return false;
  if(node.type==='FunctionDeclaration'&&/^create/.test(node.id.name)&&node.id.name!=='createGamReporting')return false;
  if(node.type==='CallExpression'&&node.callee.type==='MemberExpression'&&node.callee.property.name==='getSlotElementId'){edit(node,'_adPublisher.slotCode('+source.slice(node.callee.object.start,node.callee.object.end)+')');return false;}
  if(node.type==='CallExpression'&&['getAdserverTargetingForAdUnitCode','getBidResponsesForAdUnitCode','removeAdUnit'].includes(node.callee.property?.name)&&node.arguments.length===1){edit(node.arguments[0],'adNativeLogical3412('+source.slice(node.arguments[0].start,node.arguments[0].end)+')');return false;}
  if(node.type==='CallExpression'&&node.callee.object?.name==='document'&&node.callee.property?.name==='getElementById'){edit(node,'_adPublisher.element('+node.arguments.map(arg=>source.slice(arg.start,arg.end)).join(',')+')');return false;}
  if(node.type==='CallExpression'&&node.callee.object?.name==='googletag'&&node.callee.property?.name==='display'&&node.arguments.length===1){edit(node.arguments[0],'_adPublisher.nativeId('+source.slice(node.arguments[0].start,node.arguments[0].end)+')');return false;}
  if(node.type==='MemberExpression'&&node.object.name==='window'&&node.property.name==='adsKeywords'){if(parent.type==='AssignmentExpression'&&parent.left===node)throw Error('Unexpected publisher keyword assignment.');edit(node,'_adPublisher.keywords()');return false;}
 });
 // An inherited display-first auction also owns a physical generation. Its
 // completion may neither unlock nor target a replacement with the same code.
 if(input.options.enablePrebid===true)source=changeFunction3412(source,'fetchBidsAndRefresh',text=>{
  const ast=parse(text,{ecmaVersion:2015});let callback=null;
  walk3412(ast,node=>{
   if(node.type!=='FunctionDeclaration'||node.id.name!=='doRefresh')return;
   walk3412(node,child=>{if(child.type==='CallExpression'&&child.callee.object?.object?.name==='googletag'&&child.callee.object.property?.name==='cmd'&&child.callee.property?.name==='push'){if(callback)throw Error('HTML3412 initial completion is ambiguous.');callback=child.arguments[0];}});
   return false;
  });
  if(!callback||callback.type!=='FunctionExpression')throw Error('HTML3412 initial completion boundary changed.');
  let declarations=0,locks=0,unlocks=0;
  const result=rewrite3412(text,(node,parent,edit)=>{
   if(node.type==='VariableDeclaration'&&node.declarations[0]?.id.name==='codeList'){
    edit({start:node.end,end:node.end},'var _adPhysicalLocks3412=[];');declarations++;
   }
   if(node.type==='AssignmentExpression'&&node.left.object?.name==='_auctionLock'){
    if(node.right.value!==true||node.left.property.object?.name!=='codeList')throw Error('HTML3412 initial lock boundary changed.');
    edit(node.right,'(_adPhysicalLocks3412['+text.slice(node.left.property.property.start,node.left.property.property.end)+']={slot:filteredSlots['+text.slice(node.left.property.property.start,node.left.property.property.end)+']})');locks++;
   }
   if(node.type==='UnaryExpression'&&node.operator==='delete'&&node.argument.object?.name==='_auctionLock'){
    const key=node.argument.property;if(key.object?.name!=='codeList')throw Error('HTML3412 initial unlock boundary changed.');
    edit(node,'(_auctionLock['+text.slice(key.start,key.end)+']===_adPhysicalLocks3412['+text.slice(key.property.start,key.property.end)+']&&'+text.slice(node.start,node.end)+')');unlocks++;
   }
   if(node.type==='BlockStatement'&&node.start===callback.body.start&&node.end===callback.body.end)edit({start:node.start+1,end:node.start+1},'var _adLiveSlots3412=filteredSlots.filter(_adPublisher.current),_adLiveCodes3412=_adLiveSlots3412.map(_adPublisher.slotCode);if(!_adLiveSlots3412.length)return;');
   if(node.type==='Identifier'&&node.start>callback.body.start&&node.end<callback.body.end&&['codeList','filteredSlots'].includes(node.name))edit(node,node.name==='codeList'?'_adLiveCodes3412':'_adLiveSlots3412');
  });
  if(declarations!==1||locks!==1||unlocks!==1)throw Error('HTML3412 physical initial locks are ambiguous.');return result;
 },true);
 // Automatic loading keeps the inherited prefetch/display policy, with state
 // bound to the physical slot generation rather than only its logical code.
 source=changeFunction3412(source,'wireLazyBtf',()=>`function wireLazyBtf(){
  if(_adAutomaticLazy3412)return;
  _adAutomaticLazy3412=createAutomaticLazy3412(window,{
   margin:normalizePx(isMobile()?LAZY_PREFETCH_PIXELS_MOBILE:LAZY_PREFETCH_PIXELS_DESKTOP),
   displayPct:Math.max(0.01,(LAZY_DISPLAY_IN_VIEW_PCT||50)/100),timeout:PREBID_TIMEOUT_BTF
  },{
   current:_adPublisher.current,element:_adPublisher.element,
   requestable:function(slot,code){return _adLayoutReadiness.requestable(slot)&&slotHasCurrentViewportSizes(code);},
   rule:function(code){return typeof adLazyRule==='function'?adLazyRule(code):null;},
   config:getUnitConfigById,excluded:function(code){return typeof STICKY_TARGET_ID!=='undefined'&&code===STICKY_TARGET_ID||typeof STICKY_TOP_TARGET_ID!=='undefined'&&code===STICKY_TOP_TARGET_ID;},
   handed:function(code){return _adLastRefreshSentAt[code]!=null;},
   locks:typeof _auctionLock==='undefined'?{}:_auctionLock,hasDemand:function(){return HAS_PREBID&&BIDDERS&&BIDDERS.length;},
   unit:adUnitFromCode,timeout:getAdUnitTimeoutMs,
   request:function(units,timeout,done){_adReady.request(window.pbjs,{adUnits:units,timeout:timeout,bidsBackHandler:done});},
   applyTargeting:applyPrebidTargetingToSlots,fetch:fetchBidsAndRefresh,
   enqueue:function(callback){googletag.cmd.push(callback);},
   dispatch:function(slots){try{applyHbVerTargetingForSlots(slots);}catch(_){}_adReady.dispatch(googletag.pubads(),slots);}
  });
  _adObserveLegacyLazy=_adAutomaticLazy3412.observe;
  _adAutomaticLazy3412.observeAll();
 }`,true);
 // Rewrite the owned callback body before wrapping its registration. Replacing
 // the parent callback in the same traversal skips all directional child edits.
 source=rewrite3412(source,(node,parent,edit)=>{
  if(node.type==='FunctionDeclaration'&&/^create/.test(node.id.name)&&node.id.name!=='createGamReporting')return false;
  if(node.type==='CallExpression'&&node.callee.property?.name==='addEventListener'&&node.arguments.length>=2){const event=node.arguments[0];if(event.type==='Literal'&&/^(slot|impressionViewable)/.test(event.value)||event.type==='Identifier'&&event.name==='ev'){const callback=node.arguments[1];edit(callback,'_adPublisher.event('+source.slice(callback.start,callback.end)+')');return false;}}
 });
 source=changeFunction3412(source,'adRequestOverlay',text=>{
  text=once3412(text,'bid.adUnitCode!==code','bid.adUnitCode!==adNativeLogical3412(code)');
  text=once3412(text,'_adReady.prebid(function(){','_adReady.whenConsent(function(){if(!alive())return;_adReady.prebid(function(){');
  return once3412(text,'},function(){requestGam(false);});','},function(){requestGam(false);});});');
 },true);
 source=rewrite3412(source,(node,parent,edit)=>{
  if(node.type==='CallExpression'&&node.callee.object?.name==='element'&&node.callee.property?.name==='setAttribute'&&['data-ad-size-map','data-ad-rule-map'].includes(node.arguments[0]?.value)){
   const code='id';
   edit(node,'(function(){'+source.slice(node.start,node.end)+';var outer=_adPublisher.presentation('+code+');if(outer)outer.setAttribute('+node.arguments.map(arg=>source.slice(arg.start,arg.end)).join(',')+');})()');return false;
  }
 });
 source=rewrite3412(source,(node,parent,edit)=>{if(node.type==='IfStatement'&&node.test?.argument?.callee?.name==='initializeAdRuntimeMetadata')edit({start:node.end,end:node.end},initializer(input));});
 // Event delivery uses current physical generation before presentation updates.
 source=changeFunction3412(source,'installAdopsViewabilityTracking',text=>{
  let count=0;
  const result=rewrite3412(text,(node,parent,edit)=>{
   if(node.type!=='CallExpression'||node.callee.property?.name!=='addEventListener'||node.arguments[0]?.value!=='slotRenderEnded')return;
   const callback=node.arguments[1]?.arguments?.[0];
   if(callback?.type!=='FunctionExpression'||callback.params.length!==1||callback.params[0].type!=='Identifier')throw Error('HTML3412 render listener changed.');
   edit({start:callback.body.start+1,end:callback.body.start+1},'_adLayoutReadiness.rendered('+callback.params[0].name+');');count++;
  });
  if(count!==1)throw Error('HTML3412 expected one owned render listener.');return result;
 },true);
 return source;
}
