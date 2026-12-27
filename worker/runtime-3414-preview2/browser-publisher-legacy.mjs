/**
 * Explicit Preview.2 legacy GAM owner, preserving the compiled 3.41.4 ABI.
 * Parent Automatic-BTF factory SHA-256:
 * 8b3050c76755fd545595a53db484b1e2dccae54d42b274a4e2b2fd1c5d27c85c
 * Its optional Automatic owner is absent with explicit loading rules.
 */
export function createPublisherIntegration3414Preview2(win, settings, bindings, placeholderCss, hooks) {
  var doc=win.document, records=Object.create(null), nativeCodes=Object.create(null), closed=Object.create(null), sequence=0;
  var timer=null, observer=null, stopped=false, scanning=false, keywordTimer=null, pendingChanges=[];
  var inventory=null, slotCodes=new WeakMap();
  var counters={switches:0,duplicates:0,retired:0}, nativeGet=doc.getElementById.bind(doc);
  function owns(code){return Object.prototype.hasOwnProperty.call(bindings,code);}
  function keywords(){return readPublisherKeywords(win,settings);}
  function visible(node,code){return _adContainerRecovery.visible(node,code);}
  function candidates(code){
    if(inventory)return inventory[code]||[];
    var list=[];
    // Attribute matching avoids CSS escaping or altering publisher IDs/classes.
    var nodes=doc.querySelectorAll('[id]');
    for(var i=0;i<nodes.length;i++)if(nodes[i].id===code)list.push(nodes[i]);
    return list;
  }
  function choose(code){
    if(closed[code]||hooks.closed&&hooks.closed(code))return {node:null,duplicate:false};
    var list=candidates(code), visibleList=list.filter(function(node){return visible(node,code);});
visibleList=_adContainerRecovery.prefer(visibleList);

    if(list.length>1)counters.duplicates++;
    if(settings.duplicateDomIds==='visible-only')return {node:visibleList[0]||null,duplicate:list.length>1};
    return {node:visible(list[0],code)?list[0]:null,duplicate:list.length>1};
  }
  function innerHost(code,outer,duplicate){
    if(!duplicate)return outer;
    var child=doc.createElement('div');
    do{child.id='ad-publisher-slot-'+(++sequence);}while(nativeGet(child.id));
    child.className='wrapperAd';child.setAttribute('data-ad-publisher-code',code);
    child.style.width='100%';
    // Only compiler-owned placeholder CSS is copied, never publisher CSS.
    var style=doc.createElement('style'), escaped=escapePublisherDomId(code).slice(1).replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    style.textContent=placeholderCss.replace(new RegExp('#'+escaped+"(?=[\\[{: .#>+~\\s)]|$)",'g'),'#'+child.id);
    child.appendChild(style);outer.appendChild(child);nativeCodes[child.id]=code;
    return child;
  }
  function retire(code,record){
    if(!record)return;
    hooks.retire(code,record.host);counters.retired++;
    if(record.host!==record.outer)delete nativeCodes[record.host.id];
    if(record.host!==record.outer&&record.host.parentNode)record.host.parentNode.removeChild(record.host);
  }
  function scan(notify){
_adContainerRecovery.prepare();

    if(stopped||scanning)return [];
    scanning=true;var changed=[], result=[];
    try{
      inventory=Object.create(null);var nodes=doc.querySelectorAll('[id]');
      for(var i=0;i<nodes.length;i++)if(owns(nodes[i].id))(inventory[nodes[i].id]||(inventory[nodes[i].id]=[])).push(nodes[i]);
      Object.keys(bindings).forEach(function(code){
      var selection=choose(code), record=records[code];
if(record&&!selection.node&&_adContainerRecovery.hold(record.outer,code))selection={node:record.outer,duplicate:record.host!==record.outer};

      if(record&&(record.outer!==selection.node||selection.duplicate&&record.host===record.outer)){retire(code,record);delete records[code];record=null;changed.push(code);counters.switches++;}
      if(!record&&selection.node){record={outer:selection.node,host:innerHost(code,selection.node,selection.duplicate)};records[code]=record;changed.push(code);}
      _adContainerRecovery.select(code,record?record.outer:null);
if(record)result.push(record.host);
    });}finally{inventory=null;scanning=false;}
    changed.forEach(function(code){if(pendingChanges.indexOf(code)===-1)pendingChanges.push(code);});
    if(notify&&pendingChanges.length){var announced=pendingChanges;pendingChanges=[];hooks.changed(announced);}
    else if(changed.length)schedule();
    return result;
  }
  function schedule(){if(stopped||timer!==null)return;timer=win.setTimeout(function(){timer=null;scan(true);},40);}
  function start(){
    if(stopped)return;
    win.addEventListener('resize',schedule);win.addEventListener('orientationchange',schedule);
    if(typeof win.MutationObserver==='function'){
      observer=new win.MutationObserver(schedule);
      observer.observe(doc.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','hidden']});
    }
  }
  function element(code){var record=records[code];return owns(code)?record?record.host:choose(code).node||null:nativeGet(code);}
  function presentation(code){var record=records[code];return owns(code)?record?record.outer:choose(code).node||null:nativeGet(code);}
  function nativeId(code){var record=records[code],node=record?record.host:element(code);return node?node.id:code;}
  function slotCode(slot){if(slot&&slotCodes.has(slot))return slotCodes.get(slot);var id=slot&&slot.getSlotElementId&&slot.getSlotElementId();return nativeCodes[id]||id;}
  function bind(slot,code){slotCodes.set(slot,code);}
  function current(slot){var code=slotCode(slot);return !owns(code)||win.adSlots&&win.adSlots[code]===slot;}
  function event(handler){return function(value){if(value&&value.slot&&!current(value.slot))return;return handler.apply(this,arguments);};}
  function requestable(slot){
            if(stopped)return false;
            _adContainerRecovery.prepare();scan(false);
            var code=slotCode(slot),record=records[code];
            if(!current(slot)){_adContainerRecovery.wake();return false;}
            return !owns(code)||!!(record&&visible(record.outer,code)&&hooks.sizes(code));
          }
  function path(code,fallback){return owns(code)?bindings[code].gamPath:fallback;}
  function target(slot){var code=slotCode(slot),binding=bindings[code];if(binding&&binding.position!==null)slot.setTargeting('position',binding.position);}
  function bucket(count){return count===0?'initial':count<=3?String(count):count<=5?'4_5':count<=10?'6_10':count<=20?'11_20':'21_plus';}
  function close(code){if(!owns(code))return;closed[code]=true;retire(code,records[code]);delete records[code];
_adContainerRecovery.close(code);
}
  return {keywords:keywords,containers:function(){return scan(false);},element:element,presentation:presentation,nativeId:nativeId,slotCode:slotCode,
    current:current,event:event,requestable:requestable,path:path,target:target,bucket:bucket,start:start,close:close,bind:bind,
    inspect:function(){return {version:"3.41.4-preview.2",phase:stopped?'stopped':'observing',switches:counters.switches,
      retired:counters.retired,slots:Object.keys(records).map(function(code){return {code:bindings[code].code,domId:code,nativeId:records[code].host.id};})};},
    stop:function(){if(typeof _adGamAutomaticLazy3413!=='undefined'&&_adGamAutomaticLazy3413)_adGamAutomaticLazy3413.stop();
_adContainerRecovery.stop();_adLayoutReadiness.stop();window.removeEventListener("pagehide",adContainerPagehide);
stopped=true;if(timer!==null)win.clearTimeout(timer);if(keywordTimer!==null)win.clearTimeout(keywordTimer);if(observer)observer.disconnect();win.removeEventListener('resize',schedule);win.removeEventListener('orientationchange',schedule);}};
}
