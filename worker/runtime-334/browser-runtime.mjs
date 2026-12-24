/** Serialized as canonical source. Framework-neutral; no SDK/script loading or telemetry. */
export function createManagedDisplayRuntime(win, config, deps) {
  'use strict';
  var doc=win.document,protocol='managed-display-v1';
  var prior=Object.getOwnPropertyDescriptor(win,'adRuntime');
  if(prior){
    if(Object.prototype.hasOwnProperty.call(prior,'value')&&prior.value&&prior.value.protocol===protocol&&prior.value.inspect().siteId===config.siteId&&prior.value.inspect().runtimeVersion===config.runtimeVersion)return prior.value;
    throw new Error('An incompatible ad runtime already owns this document.');
  }
  if(win.__AD_RUNTIME_STARTED||(deps.existingRuntime&&deps.existingRuntime(win)))throw new Error('Another ad runtime is already active.');
  var pages=new WeakMap(),handles=new WeakMap(),records=new Map(),slotOwners=new WeakMap(),elementOwners=new WeakMap(),observed=new Set();
  var current=null,epoch=0,serial=0,service=null,gptReady=false,gptQueued=false,servicesReady=false,failed=false;
  var pumpTimer=null,tickTimer=null,consentWaiting=false,consent=null,io=null,listening=false,gptListening=false;
  var managedKeys=new Set(),assignment=Object.create(null),contextDirty=true,events=[],lastTick=null,suspended=false;
  var totals={registered:0,disposed:0,requests:0,canceled:0,errors:0};
  var units=new Map();config.units.forEach(function(unit){units.set(unit.id,unit);});
  var own=Object.prototype.hasOwnProperty;
  var blocked=/^(?:__proto__|prototype|constructor|refresh_count|refresh_bucket|refresh_interval|refresh_policy)$/i;
  function stamp(){try{return win.performance.now();}catch(_){return Date.now();}}
  function note(phase){events.push({at:stamp(),phase:phase,epoch:epoch});if(events.length>50)events.shift();}
  function visible(){return !suspended&&(!doc.visibilityState||doc.visibilityState==='visible');}
  function descriptor(value,key){return Object.getOwnPropertyDescriptor(value,key);}
  function valueOf(value,key,fallback){var item=descriptor(value,key);if(!item)return fallback;if(!own.call(item,'value'))throw new TypeError('Signals must be plain data.');return item.value;}
  function plain(value){return !!value&&typeof value==='object'&&!Array.isArray(value)&&(Object.getPrototypeOf(value)===Object.prototype||Object.getPrototypeOf(value)===null);}
  function keywords(value){
    if(value===undefined)value={};if(!plain(value))throw new TypeError('Keywords must be plain data.');
    var keys=Reflect.ownKeys(value),result=Object.create(null);if(keys.length>128)throw new TypeError('Too many keyword keys.');
    keys.forEach(function(key){
      if(typeof key!=='string'||!/^[A-Za-z0-9_-]{1,20}$/.test(key)||blocked.test(key)||/^(?:hb_|aq_)/i.test(key))throw new TypeError('Unsupported or reserved keyword key.');
      var raw=valueOf(value,key),values=Array.isArray(raw)?raw:[raw];if(!values.length||values.length>32)throw new TypeError('Keyword values need 1–32 entries.');
      var out=[];for(var i=0;i<values.length;i++){
        var item=Array.isArray(raw)?valueOf(raw,String(i)):raw;
        if(typeof item!=='string'&&typeof item!=='number'&&typeof item!=='boolean'||typeof item==='number'&&!Number.isFinite(item))throw new TypeError('Keyword values must be strings or finite scalar values.');
        item=String(item);if(!item||item.length>40||/[\u0000-\u001f\u007f]/.test(item))throw new TypeError('Invalid keyword value.');
        if(out.indexOf(item)<0)out.push(item);
      }
      result[key]=out;
    });return result;
  }
  function sameKeywords(left,right){
    var keys=Object.keys(left),other=Object.keys(right);if(keys.length!==other.length)return false;
    return keys.every(function(key){return own.call(right,key)&&left[key].length===right[key].length&&left[key].every(function(value,index){return value===right[key][index];});});
  }
  function active(page){return !!page&&page===current&&!page.dead;}
  function connected(record){
    try{return record.element&&record.element.ownerDocument===doc&&record.element.id===record.id&&doc.getElementById(record.id)===record.element&&doc.documentElement.contains(record.element);}catch(_){return false;}
  }
  function valid(record,revision,consentEpoch){
    if(!record||record.dead||!active(record.page)||records.get(record.id)!==record)return false;
    if(revision!==undefined&&record.page.revision!==revision)return false;
    if(!connected(record))return false;
    if(consentEpoch!==undefined){var state=consent.snapshot().consent;if(!state.ready||state.epoch!==consentEpoch||!record.page.ready||!visible())return false;}
    return !record.dead&&active(record.page)&&records.get(record.id)===record;
  }
  function consentState(){return consent?consent.snapshot().consent:{ready:false,epoch:0,phase:'cmp-loading'};}
  var metrics=deps.createMetrics(win,{prebid:function(){return false;},code:function(slot){return slot.getSlotElementId();},consentDeadline:function(codes){
    var budgets=[];(codes||[]).forEach(function(code){var unit=units.get(code);if(unit)budgets.push(unit.cmpTimeoutMs||config.cmpTimeoutMs);});
    return budgets.length?Math.max.apply(null,budgets):config.cmpTimeoutMs;
  }});
  var marker=deps.createPageMarker(win,{owns:function(slot){return !!slotOwners.get(slot);},countable:function(slot){var record=slotOwners.get(slot);return !!record&&record.initialSent===false;}});
  function schedule(){if(pumpTimer===null){pumpTimer=win.setTimeout(function(){pumpTimer=null;pump();},0);}}
  function changedConsent(){var state=consentState();metrics.consent(state.ready,state.epoch);records.forEach(function(record){record.lastDwellAt=null;});schedule();}
  function armConsent(){
    if(consentWaiting)return;consentWaiting=true;
    consent.whenConsent(function(){consentWaiting=false;changedConsent();});
  }
  function requestGpt(){
    if(gptReady||gptQueued||failed)return;
    var gt=win.googletag=win.googletag||{};gt.cmd=gt.cmd||[];gptQueued=true;
    gt.cmd.push(function(){
      gptQueued=false;
      if(typeof gt.defineSlot!=='function'||typeof gt.pubads!=='function'||typeof gt.getConfig!=='function'){note('gpt-unavailable');return;}
      service=gt.pubads();gptReady=true;schedule();
    });
  }
  function disabledInitialLoad(){try{return win.googletag.getConfig('disableInitialLoad').disableInitialLoad===true;}catch(_){return false;}}
  function boot(){
    if(servicesReady)return true;if(failed)return false;
    var gt=win.googletag;
    try{
      var alreadyEnabled=gt.pubadsReady===true||win.__ADS_GPT_SERVICES_ENABLED===true;
      if(alreadyEnabled&&!disabledInitialLoad())throw new Error('Existing GPT services do not have initial load disabled.');
      if(!disabledInitialLoad()){
        if((service.getSlots&&service.getSlots().length)||win.__ADS_GPT_SERVICES_ENABLED)throw new Error('Existing GPT services do not have initial load disabled.');
        gt.setConfig({disableInitialLoad:true});
        if(!disabledInitialLoad())throw new Error('GPT initial-load ownership could not be verified.');
      }
      if(!alreadyEnabled)gt.enableServices();servicesReady=true;note('gpt-services-ready');return true;
    }catch(_){failed=true;totals.errors++;note('gpt-ownership-error');return false;}
  }
  function setTarget(target,key,value){
    if(value===null){if(typeof target.clearTargeting==='function'){target.clearTargeting(key);return;}if(typeof target.setConfig==='function'){var cleared={};cleared[key]=null;target.setConfig({targeting:cleared});return;}}
    if(typeof target.setTargeting==='function'){target.setTargeting(key,value);return;}
    if(typeof target.setConfig==='function'){var next={};next[key]=value;target.setConfig({targeting:next});return;}
    throw new Error('GPT targeting mutation is unavailable.');
  }
  function promo(page){var gate=config.keywordGate;if(!gate.enabled)return false;var value=page.keywords[gate.key]||[];return value.some(function(item){return gate.values.indexOf(item)>=0;});}
  function syncContext(page,revision){
    if(!active(page)||page.revision!==revision)return false;
    var next=page.keywords;
    // Assignment belongs to the document. Route context never silently deletes it.
    ['Variant','VersionId'].forEach(function(key){if(next[key]&&!assignment[key])assignment[key]=next[key].slice();});
    var list=Array.from(managedKeys);
    for(var i=0;i<list.length;i++){
      var key=list[i];if(!own.call(next,key)&&!own.call(assignment,key)){setTarget(service,key,null);managedKeys.delete(key);if(!active(page)||page.revision!==revision)return false;}
    }
    var keys=Object.keys(next).concat(Object.keys(assignment).filter(function(key){return !own.call(next,key);}));
    for(var j=0;j<keys.length;j++){
      var name=keys[j],values=assignment[name]||next[name];setTarget(service,name,values);managedKeys.add(name);
      if(!active(page)||page.revision!==revision)return false;
    }
    contextDirty=false;return true;
  }
  function clearContext(){
    if(!service)return;
    Array.from(managedKeys).forEach(function(key){if(!own.call(assignment,key)){try{setTarget(service,key,null);}catch(_){totals.errors++;}managedKeys.delete(key);}});
  }
  function mapping(unit){var builder=win.googletag.sizeMapping();unit.sizeMap.forEach(function(row){builder=builder.addSize(row.viewport,row.sizes);});return builder.build();}
  function define(record,revision,consentEpoch){
    if(record.slot)return valid(record,revision,consentEpoch);
    var slot=null;
    try{
      if(!valid(record,revision,consentEpoch))return false;
      slot=win.googletag.defineSlot(config.gamPath+record.id,record.unit.sizes,record.id);
      if(!slot)throw new Error('GPT slot definition failed.');
      if(!valid(record,revision,consentEpoch)){win.googletag.destroySlots([slot]);return false;}
      record.slot=slot;slotOwners.set(slot,record);
      slot.defineSizeMapping(mapping(record.unit));if(!valid(record,revision,consentEpoch))return false;
      slot.addService(service);if(!valid(record,revision,consentEpoch))return false;
      return true;
    }catch(_){totals.errors++;note('slot-definition-error');if(slot&&record.slot!==slot)try{win.googletag.destroySlots([slot]);}catch(__){}return false;}
  }
  function viewport(){return [Number(win.innerWidth||doc.documentElement.clientWidth||0),Number(win.innerHeight||doc.documentElement.clientHeight||0)];}
  function sizes(record){var vp=viewport(),best=null;record.unit.sizeMap.forEach(function(row){if(row.viewport[0]<=vp[0]&&row.viewport[1]<=vp[1]&&(!best||row.viewport[0]>best.viewport[0]||row.viewport[0]===best.viewport[0]&&row.viewport[1]>=best.viewport[1]))best=row;});return best?best.sizes:[];}
  function geometry(record){
    try{
      var rect=record.element.getBoundingClientRect(),vp=viewport(),area=rect.width*rect.height;
      var width=Math.max(0,Math.min(rect.right,vp[0])-Math.max(rect.left,0)),height=Math.max(0,Math.min(rect.bottom,vp[1])-Math.max(rect.top,0));
      var margin=record.unit.lazy.renderMarginPx||0;
      return {pct:area>0?Math.min(100,width*height/area*100):0,near:area>0&&rect.bottom>=-margin&&rect.top<=vp[1]+margin&&rect.right>=0&&rect.left<=vp[0]};
    }catch(_){return {pct:0,near:false};}
  }
  function interval(record){
    var refresh=record.unit.refresh,schedule=refresh.schedule||{},value=refresh.minSeconds||30,n=record.refreshes;
    if(schedule.mode==='firstThenFixed')value=n>0?(schedule.nextSeconds||value):(schedule.firstSeconds||value);
    else if(schedule.mode==='percentage')value=Math.min(schedule.maxSeconds||120,Math.round((schedule.firstSeconds||value)*Math.pow(1+(schedule.growthPercent||0)/100,n)));
    else if(schedule.mode==='sequence'&&schedule.sequenceSeconds&&schedule.sequenceSeconds.length)value=schedule.sequenceSeconds[Math.min(n,schedule.sequenceSeconds.length-1)];
    else if(schedule.fixedSeconds)value=schedule.fixedSeconds;
    return Math.max(1,Number(value)||30);
  }
  function sequenceComplete(record){var schedule=record.unit.refresh.schedule||{};return schedule.mode==='sequence'&&schedule.repeatLast===false&&Array.isArray(schedule.sequenceSeconds)&&record.refreshes>=schedule.sequenceSeconds.length;}
  function dispatch(record,automatic){
    var page=record.page,revision=page.revision,state=consentState(),ce=state.epoch;
    if(!state.ready||!valid(record,revision,ce)||!sizes(record).length)return false;
    if(automatic&&config.keywordGate.pauseRefresh&&promo(page))return false;
    if(!syncContext(page,revision)||!valid(record,revision,ce)||!define(record,revision,ce))return false;
    var slot=record.slot;
    var measurement=null;
    try{
      // Do not inherit stale bidder targeting from a previous owner or route.
      var stale=slot.getTargetingKeys?slot.getTargetingKeys():[];
      for(var i=0;i<stale.length;i++)if(/^hb_/i.test(stale[i])){setTarget(slot,stale[i],null);if(!valid(record,revision,ce))return false;}
      if(!record.displayed){
        if(!disabledInitialLoad())throw new Error('GPT initial load was changed by another owner.');
        record.displayed=true;win.googletag.display(record.id);
        if(!valid(record,revision,ce))return false;
      }
      var requestCount=record.initialSent?record.refreshes+1:0;
      var values={refresh_count:String(requestCount),refresh_bucket:record.initialSent?(requestCount<=3?'r1_3':'r4_plus'):'initial',
        refresh_interval:record.initialSent?String(Math.max(interval(record),record.unit.refresh.minGapSeconds||0)):'initial',refresh_policy:record.initialSent?'gam_only':'initial',
        aq_bid_origin:null,aq_bidder_count:null,aq_bid_count:null,aq_timed_out:null};
      var keys=Object.keys(values);
      for(var j=0;j<keys.length;j++){setTarget(slot,keys[j],values[keys[j]]);if(!valid(record,revision,ce))return false;}
      measurement=metrics.before(service,[slot]);
      if(!valid(record,revision,ce)){metrics.rollback(service,measurement);return false;}
      var sent=false,blocked={};
      var result=marker.dispatch(function(list,options){
        if(!valid(record,revision,ce)||!sizes(record).length||automatic&&config.keywordGate.pauseRefresh&&promo(page))return blocked;
        // This check is immediately adjacent to the native call, after every setter.
        sent=true;return service.refresh.call(service,list,options);
      },service,[slot],{});
      if(!sent||result===blocked){metrics.rollback(service,measurement);totals.canceled++;return false;}
      metrics.commit(measurement);
      if(!valid(record,revision)){totals.requests++;return true;}
      record.initialSent=true;record.lastSentAt=stamp();record.dwell=0;record.lastDwellAt=record.lastSentAt;
      if(automatic)record.refreshes++;
      totals.requests++;note(automatic?'refresh-sent':'initial-sent');return true;
    }catch(_){if(measurement)metrics.rollback(service,measurement);record.failed=true;totals.errors++;note('gam-dispatch-error');return false;}
  }
  function tickRecord(record,at){
    if(!valid(record)){if(!connected(record))disposeRecord(record);return;}
    if(record.failed)return;
    var geo=geometry(record);
    if(!record.initialSent){if(!record.unit.lazy.enabled||geo.near)dispatch(record,false);return;}
    var rule=record.unit.refresh,canDwell=visible()&&record.page.ready&&consentState().ready;
    var paused=config.keywordGate.pauseRefresh&&promo(record.page);
    if(!rule.enabled||record.refreshes>=rule.maxRefreshes||sequenceComplete(record)||paused||!canDwell){record.lastDwellAt=null;return;}
    if(!record.inView&&geo.pct>=rule.minViewPct)record.inView=true;
    if(record.inView&&geo.pct<rule.exitViewPct)record.inView=false;
    if(!record.inView){if(!rule.accumulateViewTime)record.dwell=0;record.lastDwellAt=null;return;}
    if(record.lastDwellAt!==null)record.dwell+=Math.max(0,at-record.lastDwellAt);
    record.lastDwellAt=at;
    var seconds=interval(record),gap=Math.max(seconds,rule.minGapSeconds||0)*1000;
    if(record.dwell<seconds*1000||at-record.lastSentAt<gap||geo.pct<rule.minViewPct||rule.requirePreviousViewable&&record.hasRendered&&!record.viewable||!sizes(record).length)return;
    dispatch(record,true);
  }
  function armTick(){
    if(tickTimer!==null){win.clearTimeout(tickTimer);tickTimer=null;}
    if(!current||!current.ready||!visible()||!consentState().ready||!records.size)return;
    var delay=60000,needed=false;
    records.forEach(function(record){if(!record.initialSent||record.unit.refresh.enabled&&record.refreshes<record.unit.refresh.maxRefreshes&&!sequenceComplete(record)){needed=true;delay=Math.min(delay,record.unit.refresh.checkEveryMs||1000);}});
    if(needed)tickTimer=win.setTimeout(function(){tickTimer=null;schedule();},Math.max(100,delay));
  }
  function onRender(event){var record=event&&slotOwners.get(event.slot);if(!valid(record))return;record.hasRendered=event.isEmpty===false;record.viewable=false;}
  function onViewable(event){var record=event&&slotOwners.get(event.slot);if(valid(record))record.viewable=true;}
  function observeRecord(record){if(io&&!record.dead&&record.element&&!observed.has(record.element)){observed.add(record.element);io.observe(record.element);}}
  function suspend(){suspended=true;if(pumpTimer!==null){win.clearTimeout(pumpTimer);pumpTimer=null;}if(tickTimer!==null){win.clearTimeout(tickTimer);tickTimer=null;}records.forEach(function(record){record.lastDwellAt=null;});}
  function resume(){suspended=false;records.forEach(function(record){record.lastDwellAt=null;});schedule();}
  function listen(){
    if(!listening){win.addEventListener('resize',schedule);win.addEventListener('pagehide',suspend);win.addEventListener('pageshow',resume);doc.addEventListener('scroll',schedule,true);doc.addEventListener('visibilitychange',schedule);listening=true;}
    if(!io&&typeof win.IntersectionObserver==='function'){
      io=new win.IntersectionObserver(function(){schedule();},{threshold:[0,0.01,0.1,0.5,1]});records.forEach(observeRecord);
    }
    if(service&&!gptListening){service.addEventListener('slotRenderEnded',onRender);service.addEventListener('impressionViewable',onViewable);gptListening=true;}
  }
  function idle(){
    if(tickTimer!==null){win.clearTimeout(tickTimer);tickTimer=null;}
    if(io){io.disconnect();io=null;}observed.clear();
    if(listening){win.removeEventListener('resize',schedule);win.removeEventListener('pagehide',suspend);win.removeEventListener('pageshow',resume);doc.removeEventListener('scroll',schedule,true);doc.removeEventListener('visibilitychange',schedule);listening=false;}
    if(gptListening&&service){service.removeEventListener('slotRenderEnded',onRender);service.removeEventListener('impressionViewable',onViewable);gptListening=false;}
    lastTick=null;
  }
  function pump(){
    if(failed)return;
    if(!current||!records.size){idle();if(gptReady)clearContext();return;}
    var state=consentState();metrics.consent(state.ready,state.epoch);
    if(!current.ready||!visible()){armTick();return;}
    var demand=Array.from(records.values()).some(function(record){return valid(record)&&!record.failed&&sizes(record).length&&(record.initialSent||!record.unit.lazy.enabled||geometry(record).near);});
    if(!demand){armTick();return;}
    metrics.enter(state.ready);
    if(!state.ready){armConsent();armTick();return;}
    if(!gptReady){requestGpt();return;}
    if(!boot())return;
    listen();
    var at=stamp();Array.from(records.values()).forEach(function(record){tickRecord(record,at);});lastTick=at;armTick();
  }
  function retireRecords(list){
    var retired=[];
    // Revoke EVERY old lease before entering any foreign/native cleanup call.
    // A destroy callback may immediately mount the next page using any old ID.
    list.forEach(function(record){
      if(!record||record.dead)return;
      record.dead=true;handles.delete(record.handle);if(records.get(record.id)===record)records.delete(record.id);record.page.slots.delete(record);
      if(record.element&&elementOwners.get(record.element)===record)elementOwners.delete(record.element);
      if(record.slot)slotOwners.delete(record.slot);
      retired.push({slot:record.slot,element:record.element});record.slot=null;record.element=null;record.page=null;totals.disposed++;
    });
    // Finish observation cleanup for the old batch before native destruction.
    // The element-lease check also protects a new mount from reentrant IO hooks.
    retired.forEach(function(item){if(io&&item.element&&!elementOwners.has(item.element)){observed.delete(item.element);io.unobserve(item.element);}});
    retired.forEach(function(item){
      if(item.slot&&win.googletag&&typeof win.googletag.destroySlots==='function')try{win.googletag.destroySlots([item.slot]);}catch(_){totals.errors++;note('slot-destroy-error');}
    });
    if(!records.size)idle();return retired.length>0;
  }
  function disposeRecord(record){return retireRecords([record]);}
  function beginPage(options){
    if(!plain(options))throw new TypeError('Page options are required.');
    var key=valueOf(options,'key');if(typeof key!=='string'||!key||key.length>500||/[\u0000-\u001f\u007f]/.test(key))throw new TypeError('A local page key is required.');
    var nextKeywords=keywords(valueOf(options,'keywords',{})),ready=valueOf(options,'signalsReady',false);if(typeof ready!=='boolean')throw new TypeError('signalsReady must be boolean.');
    var previous=current,handle=Object.freeze({}),page={handle:handle,epoch:++epoch,revision:0,keywords:nextKeywords,ready:ready,dead:false,slots:new Set()};
    current=page;pages.set(handle,page);contextDirty=true;
    if(previous){previous.dead=true;pages.delete(previous.handle);retireRecords(Array.from(previous.slots));previous.keywords=null;}
    note('page-begun');schedule();return handle;
  }
  function setSignals(handle,options){
    var page=pages.get(handle);if(!active(page))return false;if(!plain(options))throw new TypeError('Signal options are required.');
    var next=keywords(valueOf(options,'keywords',{})),ready=valueOf(options,'signalsReady',false);if(typeof ready!=='boolean')throw new TypeError('signalsReady must be boolean.');
    if(page.ready===ready&&sameKeywords(page.keywords,next))return true;
    page.keywords=next;page.ready=ready;page.revision++;contextDirty=true;
    records.forEach(function(record){record.lastDwellAt=null;record.failed=false;});schedule();return true;
  }
  function registerSlot(handle,options){
    var page=pages.get(handle);if(!active(page))return null;if(!plain(options))throw new TypeError('Position options are required.');
    var id=valueOf(options,'id'),element=valueOf(options,'element'),unit=units.get(id);
    if(!unit)throw new TypeError('The position is not configured in this package.');
    if(!element||element.nodeType!==1||element.ownerDocument!==doc||element.id!==id||typeof element.getBoundingClientRect!=='function'||doc.getElementById(id)!==element||!doc.documentElement.contains(element))throw new TypeError('Register the connected configured ad element with its exact ID.');
    var matching=Array.prototype.filter.call(doc.querySelectorAll('[id]'),function(node){return node.id===id;});if(matching.length!==1)throw new TypeError('Duplicate ad element IDs are not supported.');
    var existing=records.get(id);if(existing){if(existing.page===page&&existing.element===element&&!existing.dead)return existing.handle;throw new TypeError('Dispose the previous instance before registering this position again.');}
    var slotHandle=Object.freeze({}),record={handle:slotHandle,id:id,instance:++serial,page:page,element:element,unit:unit,dead:false,slot:null,displayed:false,initialSent:false,refreshes:0,lastSentAt:0,dwell:0,lastDwellAt:null,inView:false,hasRendered:false,viewable:false};
    handles.set(slotHandle,record);records.set(id,record);elementOwners.set(element,record);page.slots.add(record);totals.registered++;
    listen();observeRecord(record);schedule();return slotHandle;
  }
  function disposeSlot(handle){var record=handles.get(handle);return disposeRecord(record);}
  function disposePage(handle){
    var page=pages.get(handle);if(!active(page))return false;page.dead=true;pages.delete(handle);current=null;var disposedEpoch=++epoch;
    retireRecords(Array.from(page.slots));page.keywords=null;contextDirty=true;
    if(current!==null||epoch!==disposedEpoch)return true;
    if(pumpTimer!==null){win.clearTimeout(pumpTimer);pumpTimer=null;}idle();if(gptReady)clearContext();return true;
  }
  var api=Object.freeze({protocol:protocol,beginPage:beginPage,setSignals:setSignals,registerSlot:registerSlot,disposeSlot:disposeSlot,disposePage:disposePage,
    inspect:function(){var state=consentState();return {protocol:protocol,runtimeVersion:config.runtimeVersion,siteId:config.siteId,phase:failed?'failed':!current?'idle':!current.ready?'signals-pending':!state.ready?state.phase:!gptReady?'gpt-pending':'ready',pageEpoch:epoch,
      resources:{activePages:current?1:0,activeSlots:records.size,activeTimers:(pumpTimer!==null?1:0)+(tickTimer!==null?1:0),observedElements:observed.size,pendingGptCallbacks:gptQueued?1:0,pendingConsentCallbacks:consentWaiting?1:0},
      totals:Object.assign({},totals),events:events.map(function(event){return Object.assign({},event);}),marker:marker.snapshot()};}});
  Object.defineProperty(win,'adRuntime',{value:api,writable:false,configurable:false});
  Object.defineProperty(win,'__AD_RUNTIME_STARTED',{value:{protocol:protocol,version:config.runtimeVersion,siteId:config.siteId},writable:false,configurable:false});
  consent=deps.createConsent(win,{discard:function(){changedConsent();}});
  metrics.consent(consentState().ready,consentState().epoch);
  note('installed');return api;
}
