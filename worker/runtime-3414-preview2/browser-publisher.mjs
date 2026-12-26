/** Additive publisher owner: admission cannot consume deferred selection changes. */
export function createPublisher3414Preview2(win,settings,bindings,placeholderCss,hooks,identity){
  var doc=win.document,records=new Map(),closed=new Set(),timer=null,observer=null,stopped=false,scanning=false;
  var pendingChanges=[];
  var counters={switches:0,retired:0,duplicates:0};
  function owns(code){return Object.prototype.hasOwnProperty.call(bindings,code);}
  function visible(node,code){
    if(hooks.visible)return hooks.visible(node,code);
    if(!node||node.isConnected===false)return false;
    for(var p=node;p&&p.nodeType===1;p=p.parentElement){
      var s=win.getComputedStyle?win.getComputedStyle(p):null,sticky=p===node&&hooks.sticky&&hooks.sticky(code);
      if(p.hidden||s&&(s.display==='none'||s.contentVisibility==='hidden'||!sticky&&Number(s.opacity)===0))return false;
      if(s&&(s.visibility==='hidden'||s.visibility==='collapse')&&(!sticky||node.style&&(node.style.visibility==='hidden'||node.style.visibility==='collapse')))return false;
    }
    var r=node.getBoundingClientRect();return r.width>0&&r.height>=0;
  }
  function choose(code){
    if(closed.has(code)||hooks.closed&&hooks.closed(code))return null;
    var nodes=doc.querySelectorAll('[id]'),list=[];
    for(var i=0;i<nodes.length;i++)if(nodes[i].id===bindings[code].domId)list.push(nodes[i]);
    if(list.length>1)counters.duplicates++;
    var candidates=list.filter(function(node){return visible(node,code);});
    if(hooks.prefer)candidates=hooks.prefer(candidates);
    return settings.duplicateDomIds==='visible-only'?candidates[0]||null:list[0]&&visible(list[0],code)?list[0]:null;
  }
  function retire(code,row){
    identity.retire(row);records.delete(code);counters.retired++;
    hooks.retire(code,row.host,row.slot,row);
    if(row.host.parentNode===row.outer)row.outer.removeChild(row.host);
  }
  function scan(notify){
    if(stopped||scanning)return [];
    scanning=true;var changed=[],result=[];
    try{
      if(hooks.prepare)hooks.prepare();
      Object.keys(bindings).forEach(function(code){
        if(hooks.special&&hooks.special(code))return;
        var selected=choose(code),row=records.get(code);
        if(row&&!selected&&hooks.hold&&hooks.hold(row.outer,code))selected=row.outer;
        if(row&&(row.outer!==selected||!identity.current(row))){retire(code,row);row=null;changed.push(code);counters.switches++;}
        if(!row&&selected){row=identity.create(code,selected);records.set(code,row);changed.push(code);}
        if(hooks.select)hooks.select(code,row?row.outer:null);
        if(row)result.push(row.host);
      });
    }finally{scanning=false;}
    changed.forEach(function(code){if(pendingChanges.indexOf(code)===-1)pendingChanges.push(code);});
    if(notify&&pendingChanges.length){var announced=pendingChanges;pendingChanges=[];hooks.changed(announced);}
    else if(changed.length)schedule();
    return result;
  }
  function schedule(){if(stopped||timer!==null)return;timer=win.setTimeout(function(){timer=null;scan(true);},40);}
  function start(){
    win.addEventListener('resize',schedule);win.addEventListener('orientationchange',schedule);
    if(typeof win.MutationObserver==='function'){
      observer=new win.MutationObserver(schedule);observer.observe(doc.documentElement,{childList:true,subtree:true,attributes:true,attributeFilter:['class','style','hidden']});
    }
  }
  function rowForSlot(slot){return identity.forSlot(slot);}
  function slotCode(slot){var row=rowForSlot(slot);return row?row.logicalId:hooks.logicalForSlot&&hooks.logicalForSlot(slot)||slot&&slot.getSlotElementId&&slot.getSlotElementId();}
  function current(slot){var row=rowForSlot(slot);return row?identity.current(row)&&(!win.adSlots||win.adSlots[row.logicalId]===slot):hooks.specialCurrent&&hooks.specialCurrent(slot)||!owns(slotCode(slot));}
  function element(code){var row=records.get(code);return row?row.host:owns(code)?null:doc.getElementById(code);}
  function presentation(code){var row=records.get(code);return row?row.outer:owns(code)?choose(code):doc.getElementById(code);}
  function requestable(slot){
    if(hooks.specialCurrent&&hooks.specialCurrent(slot))return true;
    scan(false);var code=slotCode(slot),row=rowForSlot(slot);
    if(!current(slot)){if(hooks.wake)hooks.wake();return false;}
    return !owns(code)||!!(row&&visible(row.outer,code)&&hooks.sizes(code));
  }
  return {identity:identity,containers:function(){return scan(false);},codeForElement:identity.codeForElement,element:element,presentation:presentation,
    nativeId:function(code){var row=records.get(code);return row?row.nativeId:hooks.nativeForLogical&&hooks.nativeForLogical(code)||code;},slotCode:slotCode,current:current,requestable:requestable,
    bind:function(slot,code){var row=records.get(code);return identity.bind(slot,row);},
    path:function(code,fallback){return owns(code)?bindings[code].gamPath:fallback;},
    keywords:function(){return hooks.keywords();},
    target:function(slot){var b=bindings[slotCode(slot)];if(b&&b.position!==null)slot.setTargeting('position',b.position);},
    bucket:function(count){return count===0?'initial':count<=3?String(count):count<=5?'4_5':count<=10?'6_10':count<=20?'11_20':'21_plus';},
    event:function(handler){return function(value){if(value&&value.slot&&!current(value.slot))return;return handler.apply(this,arguments);};},
    start:start,close:function(code){closed.add(code);var row=records.get(code);if(row)retire(code,row);if(hooks.close)hooks.close(code);},
    inspect:function(){return {version:'3.41.4-preview.2',phase:stopped?'stopped':'observing',switches:counters.switches,retired:counters.retired,slots:identity.snapshot()};},
    stop:function(){stopped=true;if(timer!==null)win.clearTimeout(timer);if(observer)observer.disconnect();win.removeEventListener('resize',schedule);win.removeEventListener('orientationchange',schedule);if(hooks.stop)hooks.stop();}};
}
