// This code runs inside the versioned display IIFE. A private operation token
// is carried through the existing CMP queue, never into GPT or targeting.
export function refreshBrowser3411(units, automatic) {
  const policies=[], indices=new Map();
  const options = Object.keys(units).map(id => {
    const {refreshBatchWindowMs = 2000, advertiserIds = [], lineItemIds = []} = units[id];
    const policy={refreshBatchWindowMs, advertiserIds, lineItemIds};
    const key=JSON.stringify(policy);
    if(!indices.has(key)){indices.set(key,policies.length);policies.push(policy);}
    return [id,indices.get(key)];
  });
  const encode = value => JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
  return String.raw`
var adRefresh340 = (function(){
  var policies=${encode(policies)}, units = new Map(${encode(options)});
  var automatic = ${automatic}, started = false, paused = false;
  var records = new Map(), batches = new Map(), token = {};
  var keys = ['refresh_count','refresh_bucket','refresh_policy','refresh_interval'];
  function note(id, reason, detail) {
    try { if (typeof adRevenueEvent === 'function') adRevenueEvent(id,reason,detail || {}); } catch (_) {}
  }
  function active() { return !paused && pageActive(); }
  function current(r) {
    return records.get(r.id) === r && window.adSlots[r.id] === r.slot &&
      (!r.sticky || !_sticky.closed) && r.host && r.host.isConnected !== false &&
      _adPublisher.element(r.id) === r.host;
  }
  function creative(r) {
    return r.host.querySelector('iframe[id^="google_ads_iframe_"]') ||
      r.host.querySelector('[id^="google_ads_"] iframe') || r.host.querySelector('iframe');
  }
  function geometry(r) {
    try {
      var frame=creative(r);
      // A reservation left behind after the creative was removed is not exposure.
      if(!frame && (r.hadFrame || (!r.empty && !r.host.firstElementChild && !(r.host.textContent||'').trim()))) return 0;
      if(frame) r.hadFrame=true;
      var el=frame || r.host;
      var box = el.getBoundingClientRect(), area = box.width*box.height;
      if (!(area>0) || !isFinite(area)) return 0;
      var left=Math.max(box.left,0), top=Math.max(box.top,0);
      var right=Math.min(box.right,window.innerWidth), bottom=Math.min(box.bottom,window.innerHeight);
      for(var node=el;node;node=node.parentElement){
        var css=window.getComputedStyle(node);
        if(node.hidden || css.display==='none' || css.visibility==='hidden' || css.visibility==='collapse' ||
          css.contentVisibility==='hidden' || Number(css.opacity)===0) return 0;
        if(node===el || node===document.documentElement) continue;
        var clipX=css.overflowX!=='visible', clipY=css.overflowY!=='visible';
        if(!clipX && !clipY) continue;
        var bounds=node.getBoundingClientRect();
        if(clipX){left=Math.max(left,bounds.left);right=Math.min(right,bounds.right);}
        if(clipY){top=Math.max(top,bounds.top);bottom=Math.min(bottom,bounds.bottom);}
      }
      var pct=100*Math.max(0,right-left)*Math.max(0,bottom-top)/area;
      return isFinite(pct)?Math.min(100,pct):0;
    } catch (_) {return 0;}
  }
  function observe(r) {
    if(r.observer || typeof IntersectionObserver!=='function' || r.emptyRetry) return;
    try {
      var target=creative(r)||r.host;
      r.observer=new IntersectionObserver(function(){
        if(current(r) && !r.awaitingRender) sample(r,geometry(r));
      },{threshold:[0,r.rule.exitViewPct/100,r.rule.minViewPct/100,1]});
      r.observer.observe(target);
    } catch (_) {}
  }
  function stopTimer(r) {
    clearTimeout(r.timer);
    r.timer=null;
    if(r.since!==null) r.remaining=Math.max(0,r.remaining-Math.max(0,now()-r.since));
    r.since=null;
  }
  function retire(id) {
    var r=records.get(id);
    if (!r) return;
    stopTimer(r);
    clearTimeout(r.retry);
    if(r.observer) r.observer.disconnect();
    if(r.pending && !r.pending.sending) note(id,'refresh-cancelled');
    records.delete(id);
  }
  function closed() {
    if(typeof STICKY_TARGET_ID!=='undefined') note(STICKY_TARGET_ID,'refresh-closed');
    if(typeof STICKY_TARGET_ID!=='undefined') retire(STICKY_TARGET_ID);
    if(typeof clearStickyTimer==='function') clearStickyTimer();
    if(typeof clearStickyEmptyRetryTimer==='function') clearStickyEmptyRetryTimer();
  }
  function gap(r) { return Math.max(30,r.rule.minSeconds,r.rule.minGapSeconds||0); }
  function allowed(r) {
    var id=r.id,rule=r.rule,conf=r.conf;
    if(typeof _adKeywordGate!=='undefined'&&_adKeywordGate.pauseRefresh())return 'keyword';
    if (!rule.enabled || typeof REFRESH_EXCLUDE_IDS!=='undefined' && REFRESH_EXCLUDE_IDS.indexOf(id)>=0)
      return 'disabled';
    if(rule.maxRefreshes>=0 && (_refreshCounts[id]||0)>=rule.maxRefreshes) return 'limit';
    var info=null;
    try { info=r.slot.getResponseInformation && r.slot.getResponseInformation(); } catch (_) {}
    var advertisers=(conf.advertiserIds||[]).concat(typeof GAM_NOREFRESH_ADVERTISER_IDS==='undefined'?[]:GAM_NOREFRESH_ADVERTISER_IDS);
    var lines=conf.lineItemIds||[];
    if(!r.unknownNoted && (advertisers.length && !r.advertiser && !(info && info.advertiserId) ||
       lines.length && !r.line && !(info && info.lineItemId))){
      r.unknownNoted=true;
      note(id,'refresh-campaign-unknown');
    }
    var advertiser=advertisers.indexOf(Number(r.advertiser))>=0 || info && advertisers.indexOf(Number(info.advertiserId))>=0;
    var line=lines.indexOf(Number(r.line))>=0 || info && lines.indexOf(Number(info.lineItemId))>=0;
    if(advertiser || line){
      note(id,advertiser?'refresh-excluded-advertiser':'refresh-excluded-line-item');
      return 'campaign';
    }
    return '';
  }
  function rendered(ev) {
    var slot=ev.slot,id=_adPublisher.slotCode(slot),old=records.get(id),sticky=adContainerSticky(id);
    if(!slot || !window.adSlots || window.adSlots[id]!==slot || !sticky && !automatic) return;
    retire(id);
    if((sticky && _sticky.closed) || _adLastRefreshSentAt[id]==null) return;
    var rule=getAdUnitRefreshRule(id),empty=!!ev.isEmpty;
    if(sticky && Array.isArray(ev.size) && ev.size[0]===1 && ev.size[1]===1) empty=true;
    var r={id:id,slot:slot,host:_adPublisher.element(id),sticky:sticky,empty:empty,rule:rule,
      conf:policies[units.get(id)]||{},advertiser:ev.advertiserId,line:ev.lineItemId,
      remaining:rule.minSeconds*1000,since:null,timer:null,retry:null,inView:false,pending:null};
    var block=allowed(r);
    if(block){note(id,'refresh-blocked-'+block);return;}
    records.set(id,r);
    note(id,'refresh-cycle',{entryPct:rule.minViewPct,remainingMs:r.remaining,count:_refreshCounts[id]||0});
    // First visibility event or the startup scan starts the first cycle.
    // GPT may not emit another visibility event when a creative is replaced.
    if(!sticky && started){
      if(old) sample(r,geometry(r));
      else retry(r,3000);
    }
  }
  function leave(r) {
    stopTimer(r);
    if(r.inView) note(r.id,'refresh-paused-visibility',{entryPct:r.rule.minViewPct,remainingMs:r.rule.accumulateViewTime?r.remaining:r.rule.minSeconds*1000});
    r.inView=false;
    if(!r.rule.accumulateViewTime){
      r.remaining=r.rule.minSeconds*1000;
      if(r.pending) r.pending.expired=true;
    }
  }
  function sample(r,pct) {
    if(!current(r) || !active() || r.emptyRetry || r.awaitingRender) return;
    observe(r);
    if(!(pct>0) || pct<=r.rule.exitViewPct) {
      leave(r);
      return;
    }
    if(!r.inView && pct<r.rule.minViewPct) return;
    r.inView=true;
    if(r.pending || r.timer!==null) return;
    clearTimeout(r.retry);
    r.retry=null;
    r.since=now();
    if(r.remaining>0) note(r.id,'refresh-timer',{entryPct:r.rule.minViewPct,pct:pct,remainingMs:r.remaining});
    r.timer=setTimeout(function(){
      stopTimer(r);
      if(!r.remaining) reserve(r);
      else sample(r,geometry(r));
    },r.remaining);
  }
  function retry(r,delay) {
    clearTimeout(r.retry);
    if(!active() || !current(r) || r.pending) return;
    r.retry=setTimeout(function(){
      r.retry=null;
      if(!current(r) || !active()) return;
      if(r.emptyRetry) reserve(r);
      else sample(r,geometry(r));
    },Math.max(1,delay));
  }
  function decision(item) {
    var r=item.record, rule=r.rule, last=_adLastRefreshSentAt[r.id];
    if(!current(r) || r.pending!==item) return 'stale';
    rule=r.rule=getAdUnitRefreshRule(r.id);
    var block=allowed(r);
    if(block) return block;
    if(!active()) return 'inactive';
    if(item.expired) return 'restart';
    if(!slotHasCurrentViewportSizes(r.id)) return 'sizes';
    if(last==null) return 'stale';
    if(now()-last<gap(r)*1000) return 'gap';
    if(!item.empty){
      if(item.frame && item.frame!==creative(r)) return 'stale';
      var pct=item.pct=geometry(r);
      if(!r.inView || !(pct>0) || pct<rule.minViewPct) return 'visibility';
      var st=_slotState[r.id];
      if(rule.requirePreviousViewable && !r.empty && !(st && st.lastImpressionViewable)) return 'viewable';
    }
    return '';
  }
  function defer(item,reason) {
    var r=item.record;
    if(r.pending!==item) return;
    r.pending=null;
    var terminal=!current(r) || (r.emptyRetry && reason==='gpt-error') || ['disabled','campaign','limit','stale'].indexOf(reason)>=0;
    if(r.lastReason!==reason || terminal) note(r.id,(terminal?'refresh-blocked-':'refresh-deferred-')+reason,{pct:item.pct,queueMs:now()-item.at,remainingMs:r.remaining});
    r.lastReason=reason;
    if(terminal){if(records.get(r.id)===r) retire(r.id);return;}
    if(reason==='visibility' && (!(item.pct>0) || item.pct<=r.rule.exitViewPct)) leave(r);
    var delay=reason==='gap'?Math.max(1,gap(r)*1000-(now()-_adLastRefreshSentAt[r.id])):Math.max(250,r.rule.checkEveryMs);
    if(reason==='restart') sample(r,geometry(r));
    else retry(r,delay);
  }
  function reserve(r) {
    if(r.pending || r.awaitingRender || !current(r)) return;
    var item={record:r,at:now(),pct:null,empty:!!r.emptyRetry,frame:creative(r)};
    r.pending=item;
    var reason=decision(item);
    if(reason){defer(item,reason);return;}
    r.lastReason='';
    var ms=r.sticky?0:r.conf.refreshBatchWindowMs;
    if(ms==null) ms=2000;
    note(r.id,item.empty?'refresh-empty-retry':'refresh-queued',{pct:item.pct,entryPct:r.rule.minViewPct,waitMs:ms,count:_refreshCounts[r.id]||0});
    if(!ms){flush([item]);return;}
    var key=ms+'/'+getAdUnitTimeoutMs(r.id), batch=batches.get(key);
    if(!batch){
      batch=[];
      batches.set(key,batch);
      setTimeout(function(){batches.delete(key);flush(batch);},ms);
    }
    batch.push(item);
  }
  function flush(batch) {
    googletag.cmd.push(function(){
      var operations=new Map();
      batch.forEach(function(item){
        var r=item.record;
        if(current(r) && r.pending===item) operations.set(r.slot,item);
        else defer(item,'stale');
      });
      if(!operations.size) return;
      var slots=Array.from(operations.keys()),operation=_adOperations3411.reserve(slots,'refresh',true);
      if(!operation){operations.forEach(function(item){defer(item,'consent');});return;}
      operations.forEach(function(item){item.operation3411=operation;});
      var settings={token:token,operations:operations,operation3411:operation};
      function dispatch(){_adReady.dispatch(googletag.pubads(),slots,settings);}
      try{
        var units=slots.map(function(slot){return adUnitFromCode(_adPublisher.slotCode(slot));}).filter(Boolean);
        if(HAS_PREBID&&BIDDERS&&BIDDERS.length&&units.length){
          var timeout=Math.max.apply(null,slots.map(function(slot){return getAdUnitTimeoutMs(_adPublisher.slotCode(slot));}));
          _adReady.request(window.pbjs,{adUnits:units,timeout:timeout,bidsBackHandler:dispatch},operation);
        }else dispatch();
      }catch(_){_adOperations3411.finish(operation,'auction-error');operations.forEach(function(item){defer(item,'gpt-error');});}
    });
  }
  function sticky() {
    var r=records.get(STICKY_TARGET_ID);
    if(!r || !current(r)) return;
    clearStickyEmptyRetryTimer();
    _sticky.emptyRemainingMs=null;
    sample(r,geometry(r));
    if(!r.inView) retry(r,Math.max(250,r.rule.checkEveryMs));
  }
  function emptyRetry(slot) {
    var r=records.get(_adPublisher.slotCode(slot));
    if(!r || !r.empty || !r.sticky || r.slot!==slot || !current(r)) return;
    r.emptyRetry=true;
    stopTimer(r);
    reserve(r);
  }
  function pause() {
    paused=true;
    records.forEach(function(r){
      stopTimer(r);clearTimeout(r.retry);r.retry=null;
      if(r.inView || r.pending) note(r.id,'refresh-paused-tab',{remainingMs:r.remaining});
    });
  }
  function resume() {
    if(!pageActive()) return;
    paused=false;
    records.forEach(function(r){
      if(r.emptyRetry) reserve(r);
      else if(!r.empty || !r.sticky) sample(r,geometry(r));
    });
  }
  function start() {
    if(started) return;
    started=true;
    window.__ADS_PAUSE_DWELL=pause;
    window.__ADS_RESUME_DWELL=resume;
    googletag.cmd.push(function(){
      googletag.pubads().addEventListener('slotVisibilityChanged',_adPublisher.event(function(ev){
        var r=records.get(_adPublisher.slotCode(ev.slot));
        if(!r || r.slot!==ev.slot || r.sticky && r.empty) return;
        sample(r,ev.inViewPercentage);
      }));
      setTimeout(function(){
        records.forEach(function(r){
          if(!r.inView && !r.sticky) sample(r,geometry(r));
        });
      },3000);
    });
  }

  // The old implementation patched the publisher's pubads().refresh. Dispatch
  // only this runtime's requests. Neither an absent render event nor a public
  // flag can convert an automatic refresh to an initial request.
  function dispatch(service,list,options,send,state) {
    var native=service.refresh;
    var operations=options && options.token===token ? options.operations : null;
    var epoch=operations ? _adReady.refreshEpoch() : null;
    var snapshots=new Map(), handed=new Set();
    var eligible=list.filter(function(slot){
      if(!operations) return true;
      var item=operations.get(slot);
      if(!item) return false;
      var reason=decision(item);
      if(reason){defer(item,reason);return false;}
      _gamReporting.plan(slot,gap(item.record));
      var previous={};
      keys.forEach(function(k){
        try{previous[k]=slot.getTargeting(k).slice();}catch(_){previous[k]=[];}
      });
      snapshots.set(slot,{sent:state(slot).sent,previous:previous});
      return true;
    });
    if(!eligible.length){if(options&&options.operation3411)_adOperations3411.finish(options.operation3411,'ineligible');return;}
    function restore(slot) {
      var saved=snapshots.get(slot);
      if(!saved) return;
      state(slot).sent=saved.sent;
      state(slot).interval=null;
      var values={};
      keys.forEach(function(k){
        var value=saved.previous[k];
        values[k]=value.length?value:null;
      });
      try{
        if(slot.setConfig) slot.setConfig({targeting:values});
        else keys.forEach(function(k){if(values[k])slot.setTargeting(k,values[k]);else slot.clearTargeting(k);});
      }catch(_){}
    }
    function handoff(slots,nativeOptions) {
      if(typeof _adSdk3411!=='undefined'&&_adSdk3411&&!_adSdk3411.owns(window.pbjs))_adReady.clearNative(slots);
      var ready=slots;
      if(operations) {
        ready=slots.filter(function(slot){
          var item=operations.get(slot), reason=decision(item);
          if(reason){defer(item,reason);return false;}
          return true;
        });
        if(!ready.length) return;
        if(epoch===null || epoch!==_adReady.refreshEpoch()){
          ready.forEach(function(slot){defer(operations.get(slot),'consent');});
          return;
        }
      }
      if(!ready.length) return;
      var before=[],sentAt=now();
      ready.forEach(function(slot){
        var id=_adPublisher.slotCode(slot);
        if(!window.adSlots || window.adSlots[id]!==slot) return;
        before.push({id:id,slot:slot,sent:_adLastRefreshSentAt[id],last:_lastRefreshAt[id],count:_refreshCounts[id]});
        _adLastRefreshSentAt[id]=sentAt;
        if(operations){
          operations.get(slot).sending=true;
          operations.get(slot).gap=sentAt-before[before.length-1].sent;
          _lastRefreshAt[id]=sentAt;
          _refreshCounts[id]=(_refreshCounts[id]||0)+1;
        }
      });
      var result;
      try{result=native.call(service,ready,nativeOptions);}
      catch(error){
        before.forEach(function(b){
          if(window.adSlots[b.id]!==b.slot) return;
          if(b.sent===undefined) delete _adLastRefreshSentAt[b.id];else _adLastRefreshSentAt[b.id]=b.sent;
          if(b.last===undefined) delete _lastRefreshAt[b.id];else _lastRefreshAt[b.id]=b.last;
          if(b.count===undefined) delete _refreshCounts[b.id];else _refreshCounts[b.id]=b.count;
        });
        throw error;
      }
      _adReady.commitCache(ready);
      if(options&&options.operation3411)_adOperations3411.commit(options.operation3411,ready);
      ready.forEach(function(slot){
        handed.add(slot);
        if(!operations) return;
        var item=operations.get(slot),r=item.record;
        if(r.pending===item) r.pending=null;
        note(r.id,'refresh-dispatched',{pct:item.pct,queueMs:sentAt-item.at,gapMs:item.gap,count:_refreshCounts[r.id]});
        // Do not start a new cycle before the next creative renders.
        if(records.get(r.id)===r){
          r.since=null;r.inView=false;r.awaitingRender=true;
          if(r.observer) r.observer.disconnect();
        }
      });
      return result;
    }
    var reason='layout';
    try{return send(handoff,service,eligible,operations?undefined:options);}
    catch(error){
      if(!operations) throw error;
      reason='gpt-error';
    } finally {
      if(options&&options.operation3411)_adOperations3411.finish(options.operation3411,'handoff-cancelled');
      if(operations) eligible.forEach(function(slot){
        if(handed.has(slot)) return;
        restore(slot);
        defer(operations.get(slot),reason);
      });
    }
  }
  // Read without sampling the timer or modifying demand, even while paused.
  function inspect(id) {
    var r=records.get(id);
    if(!r || !current(r))return null;
    var left=Math.max(0,r.remaining-(r.since===null?0:Math.max(0,now()-r.since)));
    return {visiblePct:Math.round(geometry(r)*100)/100,enterPct:r.rule.minViewPct,exitPct:r.rule.exitViewPct,
      accumulating:r.rule.accumulateViewTime,remainingMs:Math.round(left),elapsedMs:Math.round(r.rule.minSeconds*1000-left),
      count:_refreshCounts[id]||0,queueMs:r.pending?Math.round(now()-r.pending.at):null,
      status:r.awaitingRender?'awaiting-render':!active()?'background':r.pending?'queued':r.lastReason||(r.inView?'visible':'outside')};
  }
  return {cancel:function(slot,reason,operation){var r=records.get(_adPublisher.slotCode(slot));if(r&&r.slot===slot&&r.pending&&r.pending.operation3411===operation)defer(r.pending,reason==='native-error'?'gpt-error':reason);},check:function(slot){var r=records.get(_adPublisher.slotCode(slot));return r&&r.slot===slot&&r.pending?decision(r.pending):'stale';},inspect:inspect,dispatch:dispatch,start:start,rendered:rendered,retire:retire,close:closed,sticky:sticky,retry:emptyRetry};
})();
`;
}
