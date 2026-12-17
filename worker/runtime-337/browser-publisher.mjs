/** Serialized inside the wrapper. No publisher source or arbitrary expression is evaluated. */
export function createPublisherIntegration(win, settings, bindings, placeholderCss, hooks) {
  var doc=win.document, records=Object.create(null), nativeCodes=Object.create(null), closed=Object.create(null), sequence=0;
  var timer=null, observer=null, stopped=false, scanning=false, keywordTimer=null;
  var inventory=null, slotCodes=new WeakMap();
  var counters={switches:0,duplicates:0,retired:0}, nativeGet=doc.getElementById.bind(doc);
  function owns(code){return Object.prototype.hasOwnProperty.call(bindings,code);}
  function keywords(){
    var source=null, result=Object.create(null);
    if(settings.enabled&&settings.keywordSource==='global-binding')try{
      // A global lexical `let` is visible here without becoming a window property.
      if(typeof adsKeywords!=='undefined')source=adsKeywords;
    }catch(ignored){}
    if(!source)try{source=win.adsKeywords;}catch(ignored){}
    if(!source||typeof source!=='object'||Array.isArray(source))return result;
    Object.keys(source).forEach(function(key){
      if(key==='__proto__'||key==='constructor'||key==='prototype')return;
      var value;try{value=source[key];}catch(ignored){return;}
      var values=(Array.isArray(value)?value:[value]).filter(function(item){return typeof item==='string'||typeof item==='number'||typeof item==='boolean';});
      if(!values.length)return;
      result[key]=settings.enabled&&(key==='articleId'||key==='articleTags')?values.join(','):Array.isArray(value)?values.slice():values[0];
    });
    return result;
  }
  function visible(node,code){
    if(!node||node.isConnected===false)return false;
    for(var parent=node;parent&&parent.nodeType===1;parent=parent.parentElement){
      var style=win.getComputedStyle?win.getComputedStyle(parent):null;
      var stickySelf=parent===node&&hooks.sticky(code);
      if(parent.hidden||style&&(style.contentVisibility==='hidden'||!stickySelf&&(style.display==='none'||Number(style.opacity)===0)))return false;
      if(style&&(style.visibility==='hidden'||style.visibility==='collapse')){
        // The wrapper deliberately hides the unfilled bottom Sticky presentation.
        if(parent!==node||!hooks.sticky(code)||node.style&&(node.style.visibility==='hidden'||node.style.visibility==='collapse'))return false;
      }
    }
    if(node.getClientRects&&!node.getClientRects().length&&!hooks.sticky(code))return false;
    var rect=node.getBoundingClientRect();return (rect.width>0||hooks.sticky(code))&&rect.height>=0;
  }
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
    if(list.length>1)counters.duplicates++;
    if(settings.duplicateDomIds==='visible-only')return {node:visibleList[0]||null,duplicate:list.length>1};
    return {node:list[0]||null,duplicate:list.length>1};
  }
  function innerHost(code,outer,duplicate){
    if(!duplicate)return outer;
    var child=doc.createElement('div');
    do{child.id='ad-publisher-slot-'+(++sequence);}while(nativeGet(child.id));
    child.className='wrapperAd';child.setAttribute('data-ad-publisher-code',code);
    child.style.width='100%';
    // Only compiler-owned placeholder CSS is copied, never publisher CSS.
    var style=doc.createElement('style'), escaped=code.replace(/[.*+?^${}()|[\]\\]/g,'\\$&');
    style.textContent=placeholderCss.replace(new RegExp('#'+escaped+'(?=[\\[{: .#>+~\\s]|$)','g'),'#'+child.id);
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
    if(stopped||scanning)return [];
    scanning=true;var changed=[], result=[];
    try{
      inventory=Object.create(null);var nodes=doc.querySelectorAll('[id]');
      for(var i=0;i<nodes.length;i++)if(owns(nodes[i].id))(inventory[nodes[i].id]||(inventory[nodes[i].id]=[])).push(nodes[i]);
      Object.keys(bindings).forEach(function(code){
      var selection=choose(code), record=records[code];
      if(record&&(record.outer!==selection.node||selection.duplicate&&record.host===record.outer)){retire(code,record);delete records[code];record=null;changed.push(code);counters.switches++;}
      if(!record&&selection.node){record={outer:selection.node,host:innerHost(code,selection.node,selection.duplicate)};records[code]=record;changed.push(code);}
      if(record)result.push(record.host);
    });}finally{inventory=null;scanning=false;}
    if(notify&&changed.length)hooks.changed(changed);
    return result;
  }
  function schedule(){if(stopped||timer!==null)return;timer=win.setTimeout(function(){timer=null;scan(true);},40);}
  function start(){
    if(!settings.enabled)return;
    win.addEventListener('resize',schedule);win.addEventListener('orientationchange',schedule);
    if(typeof win.MutationObserver==='function'){
      observer=new win.MutationObserver(schedule);
      observer.observe(doc.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','hidden']});
    }
  }
  function element(code){var record=records[code];return settings.enabled&&owns(code)?record?record.host:choose(code).node||null:nativeGet(code);}
  function presentation(code){var record=records[code];return settings.enabled&&owns(code)?record?record.outer:choose(code).node||null:nativeGet(code);}
  function nativeId(code){var record=records[code],node=record?record.host:element(code);return node?node.id:code;}
  function slotCode(slot){if(slot&&slotCodes.has(slot))return slotCodes.get(slot);var id=slot&&slot.getSlotElementId&&slot.getSlotElementId();return nativeCodes[id]||id;}
  function bind(slot,code){slotCodes.set(slot,code);}
  function current(slot){var code=slotCode(slot);return !owns(code)||win.adSlots&&win.adSlots[code]===slot;}
  function event(handler){return function(value){if(value&&value.slot&&!current(value.slot))return;return handler.apply(this,arguments);};}
  function requestable(slot){var code=slotCode(slot),record=records[code];return current(slot)&&(!settings.enabled||!owns(code)||record&&visible(record.outer,code)&&hooks.sizes(code));}
  function path(code,fallback){return owns(code)?bindings[code].gamPath:fallback;}
  function target(slot){var code=slotCode(slot),binding=bindings[code];if(binding&&binding.position!==null)slot.setTargeting('position',binding.position);}
  function bucket(count){return count===0?'initial':count<=3?String(count):count<=5?'4_5':count<=10?'6_10':count<=20?'11_20':'21_plus';}
  function close(code){if(!owns(code))return;closed[code]=true;retire(code,records[code]);delete records[code];}
  return {keywords:keywords,containers:function(){return scan(false);},element:element,presentation:presentation,nativeId:nativeId,slotCode:slotCode,
    current:current,event:event,requestable:requestable,path:path,target:target,bucket:bucket,start:start,close:close,bind:bind,
    inspect:function(){return {version:'3.37.0',phase:stopped?'stopped':'observing',switches:counters.switches,
      retired:counters.retired,slots:Object.keys(records).map(function(code){return {code:bindings[code].code,domId:code,nativeId:records[code].host.id};})};},
    stop:function(){stopped=true;if(timer!==null)win.clearTimeout(timer);if(keywordTimer!==null)win.clearTimeout(keywordTimer);if(observer)observer.disconnect();win.removeEventListener('resize',schedule);win.removeEventListener('orientationchange',schedule);}};
}
