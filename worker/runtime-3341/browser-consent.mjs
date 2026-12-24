/** TCF authority for the managed runtime; timeout is never permission. */
export function createManagedConsentAuthority(win, options) {
  var consent={ready:false,phase:'cmp-missing',epoch:0},key=null,poll=null,waiters=[],deferred=new Set(),events=[];
  function note(phase){events.push({at:Date.now(),phase:phase});if(events.length>100)events.shift();}
  function whenConsent(fn){
    if(!consent.ready){waiters.push(fn);return;}
    var id=win.setTimeout(function(){deferred.delete(id);if(consent.ready)fn(consent);else waiters.push(fn);},0);deferred.add(id);
  }
  function accept(data,success){
    var ready=success===true&&data&&(data.gdprApplies===false||data.gdprApplies===true&&data.cmpStatus==='loaded'&&
      (data.eventStatus==='tcloaded'||data.eventStatus==='useractioncomplete')&&typeof data.tcString==='string'&&data.tcString.length>0);
    var phase=ready?'decision-ready':data&&data.eventStatus==='cmpuishown'?'user-decision':data&&typeof data.gdprApplies!=='boolean'?'scope-unknown':'cmp-loading';
    var next=ready?JSON.stringify([data.gdprApplies,data.tcString||'',data.addtlConsent||'']):null;
    var changed=next!==key||consent.ready!==!!ready;key=next;
    consent={ready:!!ready,phase:phase,epoch:consent.epoch+(changed?1:0)};
    if(changed&&options.discard)options.discard([]);
    note(phase);
    if(ready){var pending=waiters;waiters=[];pending.forEach(whenConsent);}
  }
  function discover(){
    poll=null;
    if(typeof win.__tcfapi!=='function'){consent.phase='cmp-missing';poll=win.setTimeout(discover,250);return;}
    consent.phase='cmp-loading';
    try{win.__tcfapi('addEventListener',2,accept);}
    catch(_){note('cmp-error');poll=win.setTimeout(discover,1000);}
  }
  discover();
  return {whenConsent:whenConsent,snapshot:function(){return {consent:Object.assign({},consent),events:events.map(function(event){return Object.assign({},event);}),
    resources:{activeTimers:(poll!==null?1:0)+deferred.size,pendingConsentCallbacks:waiters.length}};}};
}
