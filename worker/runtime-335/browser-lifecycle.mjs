/** Managed instances around the inherited full demand engine. No bidder input is rebuilt here. */
export function createAdLifecycle(win, config, engine) {
  var doc=win.document,current=null,epoch=0,serial=0,timer=null,defining=false,wired=false,service=null;
  var pages=new Map(),handles=new Map(),records=new Map(),bySlot=new Map(),listeners=new Set(),events=[],documentSlots=new Map(),documentStarted=false;
  var totals={registered:0,disposed:0,requests:0,staleCallbacks:0,errors:0};
  function note(reason){events.push({at:Date.now(),reason:reason});if(events.length>50)events.shift();publish();}
  function active(page){return !!page&&!page.dead&&page===current&&pages.get(page.handle)===page;}
  function alive(record){return !!record&&!record.dead&&active(record.page)&&(record.scope==='document'?documentSlots.get(record.id)===record:records.get(record.id)===record&&record.element.isConnected!==false&&doc.documentElement.contains(record.element)&&doc.getElementById(record.id)===record.element);}
  function signalCopy(value){
    if(!value||typeof value!=='object'||Array.isArray(value))throw new TypeError('Keywords must be a plain object.');
    var result=Object.create(null),keys=Object.keys(value);if(keys.length>100)throw new TypeError('Too many publisher keywords.');
    keys.forEach(function(key){
      if(!key||key.length>100||/^(?:__proto__|prototype|constructor)$/.test(key)||/[\u0000-\u001f\u007f]/.test(key))throw new TypeError('Invalid publisher keyword.');
      var property=Object.getOwnPropertyDescriptor(value,key);if(!property||!Object.prototype.hasOwnProperty.call(property,'value'))throw new TypeError('Keyword accessors are unsupported.');
      var list=Array.isArray(property.value)?property.value:[property.value];if(list.length>100)throw new TypeError('Too many keyword values.');
      result[key]=list.map(function(item){if(typeof item!=='string'&&typeof item!=='number'&&typeof item!=='boolean')throw new TypeError('Keyword values must be strings, numbers or booleans.');var text=String(item);if(text.length>500||/[\u0000-\u001f\u007f]/.test(text))throw new TypeError('Invalid keyword value.');return text;});
    });return result;
  }
  function inspect(){var state=engine.consent();return {protocol:'managed-display-v1',runtimeVersion:'3.35.0',siteId:config.siteId,phase:!current?'idle':!current.ready?'signals-pending':!state.ready?state.phase:!wired?'gpt-pending':'ready',pageEpoch:epoch,
    resources:{activePages:current?1:0,activeSlots:records.size,activeTimers:timer===null?0:1,observedElements:0,pendingGptCallbacks:defining?1:0,pendingConsentCallbacks:0},totals:Object.assign({},totals),events:events.slice(),capabilities:config.capabilities.slice()};}
  function publish(){if(!listeners.size)return;var state=inspect();listeners.forEach(function(listener){try{listener(state);}catch(_){}});}
  function subscribeStatus(listener){if(typeof listener!=='function')throw new TypeError('A status callback is required.');listeners.add(listener);try{listener(inspect());}catch(_){}return function(){listeners.delete(listener);};}
  function schedule(delay){if(timer!==null||!current)return;timer=win.setTimeout(function(){timer=null;pump();},delay==null?0:delay);}
  function context(){return !!current&&current.ready;}
  function capture(codes){var page=current,revision=page&&page.revision,leases=(codes||[]).map(function(code){var record=records.get(code)||documentSlots.get(code);return {code:code,record:record,slot:record&&record.slot};});return {page:page,revision:revision,leases:leases};}
  function valid(token){return !!token&&active(token.page)&&token.page.ready&&token.page.revision===token.revision&&token.leases.every(function(lease){return alive(lease.record)&&lease.record.slot===lease.slot;});}
  function slotAlive(slot){var record=bySlot.get(slot);return !!record&&alive(record)&&record.slot===slot&&record.page.ready;}
  function view(record){
    if(doc.visibilityState==='hidden'||doc.hidden)return {pct:0,distance:Infinity};
    var node=record.element,style=win.getComputedStyle?win.getComputedStyle(node):null;
    if(style&&(style.display==='none'||style.visibility==='hidden'||style.visibility==='collapse'))return {pct:0,distance:Infinity};
    var rect=node.getBoundingClientRect(),width=win.innerWidth||doc.documentElement.clientWidth,height=win.innerHeight||doc.documentElement.clientHeight;
    if(!rect.width||!rect.height)return {pct:0,distance:Math.max(0,rect.top-height,-rect.bottom)};
    var visible=Math.max(0,Math.min(rect.right,width)-Math.max(rect.left,0))*Math.max(0,Math.min(rect.bottom,height)-Math.max(rect.top,0));
    return {pct:visible/(rect.width*rect.height)*100,distance:Math.max(0,rect.top-height,-rect.bottom)};
  }
  function rendered(event){var record=event&&bySlot.get(event.slot);if(!alive(record))return;record.rendered=true;record.empty=!!event.isEmpty;record.viewable=false;engine.rendered(record.id,event);schedule();}
  function viewable(event){var record=event&&bySlot.get(event.slot);if(!alive(record))return;record.viewable=true;engine.viewable(record.id,event);schedule();}
  function requested(event){var record=event&&bySlot.get(event.slot);if(!alive(record))return;record.requests++;record.lastSent=Date.now();record.pending=false;record.dwell=0;record.lastDwell=null;totals.requests++;note('request-sent');}
  function wire(){
    if(wired)return true;var tag=win.googletag;if(!tag||typeof tag.pubads!=='function')return false;
    service=tag.pubads();if(!service||typeof service.addEventListener!=='function')return false;
    service.addEventListener('slotRequested',requested);service.addEventListener('slotRenderEnded',rendered);service.addEventListener('impressionViewable',viewable);wired=true;return true;
  }
  function send(list,automatic){
    list=list.filter(function(record){return alive(record)&&record.slot&&!record.pending;});if(!list.length)return;
    var token=capture(list.map(function(record){return record.id;}));if(!valid(token)||!engine.consent().ready)return;
    list.forEach(function(record){record.pending=true;record.pendingToken=token;record.lastDwell=null;});
    engine.request(list.map(function(record){return record.slot;}),token,automatic,function(sent){
      if(!valid(token))totals.staleCallbacks++;
      list.forEach(function(record){if(!alive(record)||record.pendingToken!==token)return;record.pending=false;record.pendingToken=null;if(!sent)record.failedUntil=Date.now()+1000;});schedule(100);
    });
  }
  function defined(slot,id,element){var record=records.get(id);if(!alive(record)||record.element!==element)return false;record.slot=slot;bySlot.set(slot,record);engine.defined(slot,id);schedule();return true;}
  function pump(){
    if(!current)return;if(!wire()){schedule(50);return;}
    var pending=Array.from(records.values()).filter(function(record){return alive(record)&&!record.slot;});
    if(pending.length&&!defining){defining=true;engine.define(pending.map(function(record){return record.element;}),function(){defining=false;schedule();});}
    var consent=engine.consent();if(!current.ready||!consent.ready){records.forEach(function(record){record.lastDwell=null;});schedule(250);return;}
    if(!documentStarted){documentStarted=true;if(engine.documentStart)engine.documentStart();}
    var initial=[],automatic=[],at=Date.now();
    records.forEach(function(record){
      if(!alive(record)||!record.slot||record.pending||record.failedUntil>at||!engine.sizes(record.id))return;
      var visibility=view(record),rule=engine.refreshRule(record.id),lazy=engine.lazyRule(record.id),threshold=lazy&&lazy.enabled?Number(lazy.renderMarginPx)||0:record.type==='BTF'?200:Infinity;
      if(!record.requests){if(record.type==='ATF'&&!(lazy&&lazy.enabled)||visibility.distance<=threshold)initial.push(record);return;}
      if(!rule.enabled||!record.rendered||rule.maxRefreshes>=0&&record.requests-1>=rule.maxRefreshes||rule.requirePreviousViewable&&!record.empty&&!record.viewable||engine.pauseRefresh(record.id)){record.lastDwell=null;return;}
      if(doc.hidden||doc.visibilityState==='hidden'||visibility.pct<rule.minViewPct){record.lastDwell=null;if(!rule.accumulateViewTime||visibility.pct<rule.exitViewPct)record.dwell=0;return;}
      if(record.lastDwell!==null)record.dwell+=Math.max(0,Math.min(1000,at-record.lastDwell));record.lastDwell=at;
      if(record.dwell>=rule.minSeconds*1000&&at-record.lastSent>=Math.max(rule.minSeconds,rule.minGapSeconds||0)*1000)automatic.push(record);
    });
    if(initial.length)send(initial,false);if(automatic.length)send(automatic,true);publish();schedule(250);
  }
  function retire(list){
    var slots=[];
    list.forEach(function(record){if(!record||record.dead)return;record.dead=true;records.delete(record.id);handles.delete(record.handle);record.page.slots.delete(record);if(record.slot){bySlot.delete(record.slot);slots.push(record.slot);}engine.retire(record.id,record.slot);totals.disposed++;});
    // Every record is invalid before destroySlots: reentrant callbacks cannot
    // target a replacement or let stale cleanup delete its internal state.
    if(slots.length&&win.googletag&&typeof win.googletag.destroySlots==='function')try{win.googletag.destroySlots(slots);}catch(_){totals.errors++;}
    note('positions-disposed');
  }
  function beginPage(options){
    if(!options||typeof options.key!=='string'||!options.key||options.key.length>500)throw new TypeError('A local page key is required.');
    var values=signalCopy(options.keywords||{}),ready=options.signalsReady===true,previous=current,handle=Object.freeze({});
    var page={handle:handle,epoch:++epoch,revision:0,keywords:values,ready:ready,dead:false,slots:new Set()};current=page;pages.set(handle,page);
    if(previous){previous.dead=true;pages.delete(previous.handle);retire(Array.from(previous.slots));previous.keywords=null;}
    documentSlots.forEach(function(record){record.page=page;});engine.signals(ready?values:{});engine.invalidate();note('page-begun');schedule();return handle;
  }
  function setSignals(handle,options){var page=pages.get(handle);if(!active(page))return false;if(!options||typeof options.signalsReady!=='boolean')throw new TypeError('Explicit signal readiness is required.');var values=signalCopy(options.keywords||{});if(page.ready===options.signalsReady&&JSON.stringify(page.keywords)===JSON.stringify(values))return true;page.keywords=values;page.ready=options.signalsReady;page.revision++;engine.signals(page.ready?values:{});engine.invalidate();records.forEach(function(record){record.pending=false;record.lastDwell=null;});note('signals-updated');schedule();return true;}
  function registerSlot(handle,options){
    var page=pages.get(handle);if(!active(page))return null;var id=options&&options.id,node=options&&options.element,unit=engine.unit(id);
    if(!unit)throw new TypeError('The position is not configured in this package.');
    if(!node||node.nodeType!==1||node.ownerDocument!==doc||node.id!==id||doc.getElementById(id)!==node||!doc.documentElement.contains(node))throw new TypeError('Register the connected configured element with its exact ID.');
    var duplicates=Array.prototype.filter.call(doc.querySelectorAll('[id]'),function(element){return element.id===id;});if(duplicates.length!==1)throw new TypeError('Duplicate ad element IDs are unsupported.');
    var old=records.get(id);if(old){if(old.page===page&&old.element===node)return old.handle;throw new TypeError('Dispose the previous instance before registering this position.');}
    var slotHandle=Object.freeze({}),record={handle:slotHandle,id:id,type:unit.type,element:node,page:page,instance:++serial,slot:null,dead:false,pending:false,requests:0,rendered:false,empty:false,viewable:false,dwell:0,lastDwell:null,lastSent:0,failedUntil:0};records.set(id,record);handles.set(slotHandle,record);page.slots.add(record);totals.registered++;note('position-registered');schedule();return slotHandle;
  }
  function disposeSlot(handle){var record=handles.get(handle);if(!record)return false;retire([record]);schedule();return true;}
  function disposePage(handle){var page=pages.get(handle);if(!active(page))return false;page.dead=true;current=null;epoch++;pages.delete(handle);retire(Array.from(page.slots));engine.invalidate();if(timer!==null){win.clearTimeout(timer);timer=null;}page.keywords=null;note('page-disposed');return true;}
  function visibility(){records.forEach(function(record){record.lastDwell=null;});schedule();}
  doc.addEventListener('visibilitychange',visibility);win.addEventListener('pagehide',function(event){visibility();if(!event.persisted&&current)disposePage(current.handle);});win.addEventListener('pageshow',visibility);
  var api=Object.freeze({protocol:'managed-display-v1',beginPage:beginPage,setSignals:setSignals,registerSlot:registerSlot,disposeSlot:disposeSlot,disposePage:disposePage,inspect:inspect,subscribeStatus:subscribeStatus});
  Object.defineProperty(win,'adRuntime',{value:api,writable:false,configurable:false});
  note('installed');return {api:api,capture:capture,valid:valid,alive:slotAlive,context:context,defined:defined,
    adoptDocumentSlot:function(slot,id){if(!slot||!context())return false;var record={id:id,scope:'document',page:current,slot:slot,dead:false};documentSlots.set(id,record);bySlot.set(slot,record);return true;},
    refreshCode:function(id){var record=records.get(id);if(alive(record))send([record],true);},elements:function(){return Array.from(records.values()).filter(alive).map(function(record){return record.element;});}};
}
