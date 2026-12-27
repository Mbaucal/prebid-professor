/** CMP authority, verified SDK ownership and staged native handoff for HTML3412. */
export function createReadiness3412(win, options) {
  var consent={ready:false,phase:'cmp-missing',epoch:0},consentKey=null;
  var waiters=[],listeners=[],targets=Object.create(null),events=[],pendingSlots=new Set(),staged=new WeakMap();
  var sdk=options.sdk||null,registeredPb=null,requestListener=null,lifecycle;
  var targetingPb=null,targetingFilter=null,targetingScope=null;
  var nextAuction=options.auctionId;
  function note(phase,extra){events.push(Object.assign({at:Date.now(),phase:phase},extra||{}));if(events.length>100)events.shift();}
  function consume(){return lifecycle.consume()&&consent.ready;}
  function nativeCode(code){return options.nativeCode?options.nativeCode(code):code;}
  function slotCode(slot){return options.code(slot);}
  function ownsNative(pb){return !!(sdk&&sdk.owns(pb));}
  function bidMetadata(bid){return !!(bid&&bid.adId&&typeof bid.cpm==='number'&&Number.isFinite(bid.cpm)&&bid.cpm>=0&&
    (bid.cpm>0||typeof bid.dealId==='string'&&bid.dealId.trim()));}
  function discard(codes){if(options.discard)options.discard(codes);}
  function accept(data,success){
    var ready=success===true&&data&&(data.gdprApplies===false||data.gdprApplies===true&&data.cmpStatus==='loaded'&&
      (data.eventStatus==='tcloaded'||data.eventStatus==='useractioncomplete')&&typeof data.tcString==='string'&&data.tcString.length>0);
    var phase=ready?'decision-ready':data&&data.eventStatus==='cmpuishown'?'user-decision':data&&typeof data.gdprApplies!=='boolean'?'scope-unknown':'cmp-loading';
    var key=ready?JSON.stringify([data.gdprApplies,data.tcString||'',data.addtlConsent||'']):null;
    var changed=key!==consentKey||consent.ready!==!!ready;
    consentKey=key;consent={ready:!!ready,phase:phase,epoch:consent.epoch+(changed?1:0)};
    try{if(options.requestMetrics)options.requestMetrics.consent(consent.ready,consent.epoch);}catch(_){}
    if(changed){
      discard(Object.keys(targets));targets=Object.create(null);staged=new WeakMap();
      try{if(options.cacheConsent)options.cacheConsent(consent.ready,consent.epoch);}catch(_){}
      try{if(options.bidViewability)options.bidViewability.consentChanged();}catch(_){}
      try{if(options.dynamicFloors)options.dynamicFloors.consentChanged();}catch(_){}
      listeners.slice().forEach(function(fn){fn();});
    }
    note(phase);
    if(ready){var pending=waiters;waiters=[];pending.forEach(whenConsent);}
  }
  function whenConsent(fn){
    lifecycle.validate();
    try{if(options.requestMetrics)options.requestMetrics.enter(consent.ready,consent.epoch);}catch(_){}
    if(!consent.ready){waiters.push(fn);return;}
    win.setTimeout(function(){
      try{if(options.requestMetrics)options.requestMetrics.enter(consent.ready,consent.epoch);}catch(_){}
      if(consume())fn(consent);else waiters.push(fn);
    },0);
  }
  function keyword(){return !!(options.keywordGate&&options.keywordGate.matches());}
  function completedAuctionAllows(bid,captured){
    var scope=targetingScope;
    // Earlier auctions are still checked by the native cache filter and
    // cacheExtend. Only this completed auction has a fixed response snapshot.
    if(!scope||bid.adUnitCode!==scope.code||captured.auctionId!==scope.auctionId)return true;
    var expiry=scope.allowed[String(bid.adId)];
    return typeof expiry==='number'&&expiry>Date.now();
  }
  function nativeCandidate(pb,code,allowed,auctionId){
    var masked=[],previousScope=targetingScope;
    targetingScope={code:code,auctionId:auctionId,allowed:allowed};
    try{
      var rows=typeof pb.getBidResponsesForAdUnitCode==='function'?(pb.getBidResponsesForAdUnitCode(code)||{}).bids:null;
      if(options.bidCurrent&&Array.isArray(rows)&&consume()&&ownsNative(pb))rows.forEach(function(bid){
        try{
          if(!bid||bid.adUnitCode!==code||!bid.adId)return;
          var captured=options.operations.contextForBid(bid),ttl=Number(bid.ttl),received=Number(bid.responseTimestamp);
          if(!captured||captured.nativeId!==code)return;
          var eligible=bidMetadata(bid)&&captured.current&&captured.epoch===consent.epoch&&Number.isFinite(ttl)&&ttl>0&&
            Number.isFinite(received)&&received>0&&received+Math.max(0,ttl-1)*1000>Date.now()&&options.bidCurrent(bid,captured);
          if(eligible&&completedAuctionAllows(bid,captured))return;
          // Native targeting reduces each bidder's pool before its exclusion
          // callback. Temporarily mask owned invalid or unadmitted current-
          // auction responses so a late bid cannot hide an eligible alternative.
          if(typeof pb.getBidResponseByAdId!=='function'||pb.getBidResponseByAdId(bid.adId)!==bid)return;
          var field=Object.getOwnPropertyDescriptor(bid,'ttl');
          if(!field||!Object.prototype.hasOwnProperty.call(field,'value')||!field.writable||field.value===0)return;
          masked.push({bid:bid,ttl:field.value});bid.ttl=0;
          note(eligible?'native-unadmitted-bid-masked':'native-invalid-bid-masked',{code:code,adId:String(bid.adId),originalTtl:ttl});
        }catch(_){note('native-invalid-bid-mask-unavailable',{code:code});}
      });
      var candidate=pb.getAdserverTargetingForAdUnitCode(code)||{};
      return options.cacheExtend?options.cacheExtend(pb,code,candidate,allowed):candidate;
    }finally{
      // Preserve future eligibility after a temporary rule/viewport change.
      // No timer, promise, native price, usage status or handoff counter changes.
      for(var at=masked.length-1;at>=0;at--){var item=masked[at];
        try{var current=Object.getOwnPropertyDescriptor(item.bid,'ttl');if(current&&Object.prototype.hasOwnProperty.call(current,'value')&&current.writable&&current.value===0)item.bid.ttl=item.ttl;}
        catch(_){note('native-bid-ttl-restore-unavailable',{code:code});}
      }
      targetingScope=previousScope;
    }
  }
  function installTargetingFilter(pb){
    if(!options.bidCurrent)return;
    if(typeof pb.getConfig!=='function'||typeof pb.setConfig!=='function')throw Error('targeting-filter-unavailable');
    var previous=pb.getConfig('bidTargetingExclusion');
    if(targetingPb===pb&&previous===targetingFilter)return;
    var filter=function(bid,all){
      if(typeof previous==='function'&&!previous(bid,all))return false;
      if(!consume()||keyword()||!ownsNative(pb)||!bidMetadata(bid))return false;
      var captured=options.operations.contextForBid(bid),ttl=Number(bid.ttl),received=Number(bid.responseTimestamp);
      return !!(captured&&captured.current&&captured.epoch===consent.epoch&&
        Number.isFinite(ttl)&&ttl>0&&Number.isFinite(received)&&received>0&&received+Math.max(0,ttl-1)*1000>Date.now()&&
        options.bidCurrent(bid,captured)&&completedAuctionAllows(bid,captured));
    };
    pb.setConfig({bidTargetingExclusion:filter});
    if(pb.getConfig('bidTargetingExclusion')!==filter)throw Error('targeting-filter-unavailable');
    targetingPb=pb;targetingFilter=filter;
  }
  function prebid(fn,fallback){
    if(!consume()||keyword()||!sdk){if(keyword())options.keywordGate.bypass();fallback();return;}
    sdk.ensure().then(function(result){
      var pb=result.pb;
      if(!consume()||result.status!=='ready'||!ownsNative(pb)){note('prebid-unavailable',{reason:result.reason||'consent-changed'});fallback();return;}
      try{
        if(options.configure)options.configure(pb);
        installTargetingFilter(pb);
        if(!ownsNative(pb)||!consume())throw Error('ownership-changed');
        if(registeredPb!==pb){
          if(registeredPb&&requestListener&&registeredPb.offEvent)registeredPb.offEvent('bidRequested',requestListener);
          requestListener=function(value){options.operations.bidderRequest(value);};
          pb.onEvent('bidRequested',requestListener);registeredPb=pb;
        }
        fn(pb);
      }catch(_){note('prebid-config-error');fallback();}
    },function(){note('prebid-unavailable',{reason:'load-error'});fallback();});
  }
  function targetingNative(code){
    if(!lifecycle.validate()||keyword())return {};
    var record=targets[code],pb=win.pbjs;
    if(!record||!consent.ready||record.epoch!==consent.epoch||!record.hadBids||!ownsNative(pb))return {};
    try{
      // Let the actual SDK select the winner and generate its price buckets,
      // deal/custom keys and send-all-bids families from the eligible pool.
      // Removing one rejected bidder must not discard a healthy peer bid.
      installTargetingFilter(pb);
      var candidate=nativeCandidate(pb,code,record.allowed,record.auctionId);
      var ids=Object.keys(candidate).filter(function(key){return key==='hb_adid'||key.indexOf('hb_adid_')===0;});
      if(!ids.length||!ids.every(function(key){return (Array.isArray(candidate[key])?candidate[key]:[candidate[key]]).every(function(id){var detail=record.details&&record.details[String(id)],captured=detail&&options.operations.contextForBid(detail);return typeof record.allowed[String(id)]==='number'&&record.allowed[String(id)]>Date.now()&&(!detail||bidMetadata(detail)&&captured&&captured.current&&(!options.bidCurrent||options.bidCurrent(detail,captured)));});}))return {};
      return Object.assign({},candidate);
    }catch(_){return {};}
  }
  function targeting(code){return targetingNative(nativeCode(code));}
  function request(_pb,input,operation){
    var original=Object.assign({},input);
    if(Object.prototype.hasOwnProperty.call(input,'adUnits'))original.adUnits=options.nativeUnits(input.adUnits||[]);
    if(Object.prototype.hasOwnProperty.call(input,'adUnitCodes'))original.adUnitCodes=(input.adUnitCodes||[]).map(nativeCode).filter(Boolean);
    var initialCodes=(original.adUnits||[]).map(function(unit){return unit.code;});if(!initialCodes.length)initialCodes=(original.adUnitCodes||[]).slice();
    initialCodes.forEach(function(code){delete targets[code];});
    whenConsent(function(){
      if(operation&&!options.operations.eligible(operation,'before-library').length){if(original.bidsBackHandler)original.bidsBackHandler();return;}
      var prepared=Object.assign({},original);
      if(Object.prototype.hasOwnProperty.call(original,'adUnits'))prepared.adUnits=(original.adUnits||[]).slice();
      if(Object.prototype.hasOwnProperty.call(original,'adUnitCodes'))prepared.adUnitCodes=(original.adUnitCodes||[]).slice();
      if(operation)prepared=options.operations.filter(operation,prepared,'before-library');
      var codes=(prepared.adUnits||[]).map(function(unit){return unit.code;});if(!codes.length)codes=(prepared.adUnitCodes||[]).slice();
      var timeoutRecord=options.auctionTimeout.resolve(prepared),epoch=consent.epoch,settled=false,started=false,timer=null,pb=null;
      prepared=Object.assign({},prepared,{timeout:timeoutRecord.timeoutMs});
      var auctionId=typeof nextAuction==='function'?nextAuction():null,keywordRevision=options.keywordGate?options.keywordGate.revision():0;
      function cleanup(){win.clearTimeout(timer);var at=listeners.indexOf(changed);if(at>=0)listeners.splice(at,1);try{if(pb&&pb.offEvent)pb.offEvent('auctionInit',auctionStart);}catch(_){}}
      function finish(bids,timedOut,id,reason){
        if(settled)return;settled=true;cleanup();
        var bypass=keyword(),completed=!!(started&&!bypass&&ownsNative(pb)&&consume()&&consent.epoch===epoch&&id===auctionId&&bids&&typeof bids==='object'&&typeof timedOut==='boolean'&&(!options.keywordGate||options.keywordGate.revision()===keywordRevision));
        if(bypass&&options.keywordGate)options.keywordGate.discard();
        try{if(completed&&options.cacheAuction)options.cacheAuction(codes,bids,auctionId,epoch);}catch(_){}
        try{if(options.requestMetrics)options.requestMetrics.auction(codes,bids,auctionId,epoch,completed);}catch(_){}
        codes.forEach(function(code){
          var allowed=Object.create(null),details=Object.create(null);
          if(completed){
            var row=bids[code];
            (row&&Array.isArray(row.bids)?row.bids:[]).forEach(function(bid){
              var captured=options.operations.contextForBid(bid);
              if(!captured||!captured.current||captured.epoch!==epoch||captured.auctionId!==auctionId||captured.nativeId!==code||
                !bidMetadata(bid)||options.bidCurrent&&!options.bidCurrent(bid,captured))return;
              var ttl=Number(bid.ttl),received=Number(bid.responseTimestamp);
              if(Number.isFinite(ttl)&&ttl>0&&Number.isFinite(received)&&received>0){allowed[String(bid.adId)]=received+Math.max(0,ttl-1)*1000;details[String(bid.adId)]=bid;}
            });
            try{if(options.cacheExtend)nativeCandidate(pb,code,allowed,auctionId);}catch(_){}
          }
          targets[code]={epoch:epoch,auctionId:completed?auctionId:null,completed:completed,allowed:allowed,details:details,hadBids:Object.keys(allowed).length>0};
        });
        if(!completed)discard(codes);
        note(reason,{codes:codes.slice(),auctionId:auctionId,completed:completed});
        try{if(options.contextFinished)options.contextFinished(codes,auctionId);}catch(_){}
        if(original.bidsBackHandler)original.bidsBackHandler(completed?bids:undefined,completed?timedOut:undefined,completed?id:undefined);
      }
      function changed(){if(consent.epoch!==epoch)finish(null,null,null,'consent-changed');}
      function auctionStart(event){if(settled||!event||event.auctionId!==auctionId||started)return;started=true;win.clearTimeout(timer);note('auction-start',{codes:codes.slice(),auctionId:auctionId});timer=win.setTimeout(function(){finish(null,null,null,'auction-deadline');},options.auctionTimeout.started(timeoutRecord,event).failsafeMs);}
      if(!codes.length||!auctionId){finish(null,null,null,'auction-empty');return;}
      if(keyword()){options.keywordGate.bypass();finish(null,null,null,'key-value-bypass');return;}
      listeners.push(changed);
      prebid(function(readyPb){
        if(settled)return;pb=readyPb;
        try{
          if(options.refreshUnits&&prepared.adUnits)prepared.adUnits=options.refreshUnits(prepared.adUnits);
          if(operation)prepared=options.operations.filter(operation,prepared,'after-library');
          if(!(prepared.adUnits||[]).length&&!(prepared.adUnitCodes||[]).length){finish(null,null,null,'auction-ineligible');return;}
          pb.onEvent('auctionInit',auctionStart);
          timer=win.setTimeout(function(){finish(null,null,null,'pre-auction-deadline');},options.preAuctionWaitMs||10000);
          var guarded=Object.create(pb);
          guarded.requestBids=function(next){
            if(settled||!consume()||consent.epoch!==epoch||!ownsNative(pb)){finish(null,null,null,'consent-changed');return;}
            if(keyword()||options.keywordGate&&options.keywordGate.revision()!==keywordRevision){finish(null,null,null,'key-value-bypass');return;}
            next=Object.assign({},next);
            if(options.placementUnits)next.adUnits=options.placementUnits(next.adUnits,prepared.adUnits);
            if(options.dynamicFloors)next.adUnits=options.dynamicFloors.prepare(next.adUnits,next.auctionId);
            if(operation)next=options.operations.filter(operation,next,'before-native-auction');
            if(next.adUnits&&options.unitEligible)next.adUnits=next.adUnits.filter(options.unitEligible);
            codes=Object.prototype.hasOwnProperty.call(next,'adUnits')?(next.adUnits||[]).map(function(unit){return unit.code;}):(next.adUnitCodes||[]).slice();
            if(!codes.length){finish(null,null,null,'auction-ineligible');return;}
            if(!consume()||consent.epoch!==epoch||!ownsNative(pb)){finish(null,null,null,'consent-changed');return;}
            if(options.cacheRequest)options.cacheRequest(next.adUnits,auctionId);
            if(!consume()||consent.epoch!==epoch||!ownsNative(pb)){finish(null,null,null,'consent-changed');return;}
            if(operation){
              next.adUnits=options.operations.auction(operation,auctionId,next.adUnits||[]);
              codes=next.adUnits.map(function(unit){return unit.code;});
              if(Object.prototype.hasOwnProperty.call(next,'adUnitCodes'))next.adUnitCodes=(next.adUnitCodes||[]).filter(function(code){return codes.indexOf(code)>=0;});
              if(!codes.length){finish(null,null,null,'auction-ineligible');return;}
            }else options.operations.capture(auctionId,next.adUnits||[],epoch);
            if(settled||!consume()||consent.epoch!==epoch||!ownsNative(pb)){finish(null,null,null,'consent-changed');return;}
            var callback=next.bidsBackHandler;
            return pb.requestBids(Object.assign({},next,{bidsBackHandler:function(){if(!settled&&consume()&&consent.epoch===epoch&&ownsNative(pb))return callback.apply(this,arguments);}}));
          };
          options.rawRequest(guarded,Object.assign({},prepared,{auctionId:auctionId,bidsBackHandler:function(bids,timedOut,id){finish(bids,timedOut,id,'auction-complete');}}));
        }catch(_){finish(null,null,null,'prebid-error');}
      },function(){finish(null,null,null,'prebid-unavailable');});
    });
  }
  function clearNative(slots,keepStage){(slots||[]).forEach(function(slot){options.clear(slot);if(keepStage!==false)staged.set(slot,{code:slotCode(slot),targeting:{}});else staged.delete(slot);delete targets[slotCode(slot)];});}
  function commitCache(slots){(slots||[]).forEach(function(slot){var row=staged.get(slot);if(!row)return;staged.delete(slot);try{if(options.cacheApplied)options.cacheApplied(row.code,row.targeting);}catch(_){}});}
  function deliver(service,pending,settings,retried){
    whenConsent(function(){
      var operation=settings&&settings.operation3412,epoch=consent.epoch,held=false;
      function activeSlots(list,phase){
        var allowed=operation?new Set(options.operations.eligible(operation,phase).map(function(row){return row.slot;})):null;
        return list.filter(function(slot){return (!options.alive||options.alive(slot))&&(!allowed||allowed.has(slot));});
      }
      var active=activeSlots(pending,'after-auction');
      if(!active.length){pending.forEach(function(slot){pendingSlots.delete(slot);});if(operation)options.operations.finish(operation,'ineligible');if(options.settled)try{options.settled(pending);}catch(_){}return;}
      if(keyword()){active.forEach(function(slot){delete targets[slotCode(slot)];});discard(active.map(slotCode));try{if(options.cacheConsent)options.cacheConsent(consent.ready,consent.epoch);}catch(_){}}
      var expired=active.filter(function(slot){var row=targets[slotCode(slot)];return row&&row.epoch===consent.epoch&&row.hadBids&&!Object.keys(targetingNative(slotCode(slot))).length;});
      if(!keyword()&&!retried&&expired.length&&options.unit){
        var units=expired.map(function(slot){return options.unit(slotCode(slot));}).filter(Boolean);
        if(units.length){var timeout=Math.max.apply(null,units.map(function(unit){return options.timeout?options.timeout(unit.code):1000;}));request(win.pbjs,{adUnits:units,timeout:timeout,bidsBackHandler:function(){deliver(service,pending,settings,true);}},operation);return;}
      }
      var settled=false;
      try{
        active.forEach(function(slot){
          if(!activeSlots([slot],'before-targeting').length)return;
          var values=targetingNative(slotCode(slot));options.clear(slot);options.apply(slot,values);
          staged.set(slot,{code:slotCode(slot),targeting:Object.assign({},values)});
        });
        var finalSlots=activeSlots(active,'after-targeting');
        active.filter(function(slot){return finalSlots.indexOf(slot)===-1;}).forEach(function(slot){options.clear(slot);staged.delete(slot);});
        finalSlots.forEach(function(slot){var row=staged.get(slot);if(row&&JSON.stringify(row.targeting)!==JSON.stringify(targetingNative(slotCode(slot)))){options.clear(slot);staged.set(slot,{code:slotCode(slot),targeting:{}});}});
        if(!consume()||consent.epoch!==epoch){
          clearNative(finalSlots,false);
          if(operation){options.operations.finish(operation,'consent');return;}
          held=true;whenConsent(function(){deliver(service,pending,settings,retried);});return;
        }
        if(finalSlots.length)options.rawDispatch(service,finalSlots,settings);
        finalSlots.forEach(function(slot){delete targets[slotCode(slot)];});
        settled=true;
      }finally{if(!held){pending.forEach(function(slot){pendingSlots.delete(slot);staged.delete(slot);});if(operation)options.operations.finish(operation,'handoff-finished');if(settled&&options.settled)try{options.settled(pending);}catch(_){}}}
    });
  }
  function viewabilityConsent(nativeData){
    var result={ready:consume(),epoch:consent.epoch};if(!arguments.length||!result.ready)return result;
    try{
      var unsafe=false,own=function(key){var property=nativeData&&Object.getOwnPropertyDescriptor(nativeData,key);if(property&&!Object.prototype.hasOwnProperty.call(property,'value')){unsafe=true;return;}return property?property.value:undefined;};
      var scope=own('gdprApplies'),token=own('consentString'),additional=own('addtlConsent'),current=JSON.parse(consentKey);
      if(unsafe||typeof scope!=='boolean'||current[0]!==scope)result.ready=false;
      else if(scope){if(typeof token!=='string'||!token||token.length>65536||additional!=null&&typeof additional!=='string')result.ready=false;else result.ready=JSON.stringify([scope,token,additional||''])===consentKey;}
    }catch(_){result.ready=false;}return result;
  }
  lifecycle=options.lifecycleFactory(win,{accept:accept,invalidate:function(){accept(null,false);},nativeStarted:function(){try{var pb=win.pbjs;return !!(win.googletag&&win.googletag.apiReady)||!!(pb&&(pb.libLoaded===true||typeof pb.requestBids==='function'&&typeof pb.setConfig==='function'&&typeof pb.onEvent==='function'));}catch(_){return true;}}},options.lifecycleSettings);
  try{if(!Object.prototype.hasOwnProperty.call(win,'__AD_CMP'))Object.defineProperty(win,'__AD_CMP',{value:Object.freeze({snapshot:lifecycle.snapshot}),writable:false,configurable:false});}catch(_){}
  lifecycle.start();
  return {whenConsent:whenConsent,prebid:prebid,request:request,targeting:targeting,targetingNative:targetingNative,viewabilityConsent:viewabilityConsent,
    refreshEpoch:function(){return consume()?consent.epoch:null;},clearNative:clearNative,commitCache:commitCache,
    keywordDiscard:function(){discard(Object.keys(targets));targets=Object.create(null);staged=new WeakMap();try{if(options.cacheConsent)options.cacheConsent(consent.ready,consent.epoch);}catch(_){}},
    reporting:function(code){var row=targets[nativeCode(code)];return consume()&&row&&row.epoch===consent.epoch?row:null;},
    reportingNative:function(code){var row=targets[code];return consume()&&row&&row.epoch===consent.epoch?row:null;},
    snapshot:function(){var health=lifecycle.snapshot();return {consent:Object.assign({},consent,{ready:!!consent.ready&&health.ready,phase:health.ready?consent.phase:health.phase}),consentLifecycle:health,sdk:sdk?sdk.snapshot():null,events:events.map(function(row){return Object.assign({},row);}),operations:options.operations.snapshot()};},
    dispatch:function(service,slots,settings){var pending=(slots||[]).filter(function(slot){if(pendingSlots.has(slot))return false;pendingSlots.add(slot);return true;});if(pending.length)deliver(service,pending,settings,false);}
  };
}
