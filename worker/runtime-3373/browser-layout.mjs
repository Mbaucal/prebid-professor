/** Serialized browser policy. The validated snapshot alone enables this policy;
 * it never infers a publisher from the current hostname or a live GAM response.
 */
export function createNovostiReadiness(win,settings,hooks){
  var doc=win.document,enabled=settings.enabled===true,bindings=settings.bindings||[],timer=null,observer=null,resizeObserver=null,stopped=false;
  var signatures=Object.create(null),filled=null,alignment=null,observed=[],renders=[];
  // Browser ownership APIs use physical IDs. Logical codes are separate data:
  // a physical ID may legally equal another unit's logical GAM code.
  function codeOf(id){for(var i=0;i<bindings.length;i++)if(bindings[i].domId===id)return bindings[i].code;return null;}
  function domId(code){for(var i=0;i<bindings.length;i++)if(bindings[i].code===code)return bindings[i].domId;return code;}
  function owns(code){return enabled&&bindings.some(function(row){return row.code===code;});}
  function ordinary(id){var code=codeOf(id);return owns(code)&&(/^(Billboard(?:2_Homepage|_[3-7])?|P(?:[1-9]|1[0-2])|InText_[1-5])$/.test(code)||code==='Citulje_P1');}
  function number(value){var n=parseFloat(value);return isFinite(n)?n:0;}
  function style(node){try{return win.getComputedStyle(node);}catch(_){return null;}}
  function rect(node){try{return node.getBoundingClientRect();}catch(_){return null;}}
  function closest(node,selector){return node&&node.closest?node.closest(selector):null;}
  function budget(id){
    var code=codeOf(id);
    if(!ordinary(id))return null;
    var element=hooks.outer(id),r=rect(element);
    if(!element||!r||!element.isConnected)return 0;
    var width=win.innerWidth||doc.documentElement.clientWidth||0,left=0,right=width;
    var carrier=code==='Citulje_P1'?closest(element,'.obituary-item.banner .banner-wrapper'):null,carrierRect=rect(carrier),leftAnchored=!!carrierRect;
    // Owl's publisher-owned 300px carrier centers the initially 1px ad. The
    // creative's left edge is the carrier edge, not that empty placeholder.
    // Without that carrier, retain the ordinary centered-container budget.
    var anchor=leftAnchored?carrierRect.left:(r.left+r.right)/2;
    for(var parent=element.parentElement;parent;parent=parent.parentElement){
      var ps=style(parent),pr=rect(parent);
      if(!ps||!pr)continue;
      if(ps.display==='none'||ps.visibility==='hidden'||ps.visibility==='collapse'||number(ps.opacity)===0)return 0;
      if(/^(hidden|clip|auto|scroll)$/.test(ps.overflowX)){
        var clipLeft=pr.left+(parent.clientLeft||0),clipRight=clipLeft+parent.clientWidth;
        left=Math.max(left,clipLeft);right=Math.min(right,clipRight);
      }
    }
    var available=leftAnchored?Math.min(right-anchor,anchor>=left?Infinity:0):2*Math.min(anchor-left,right-anchor);
    if(carrierRect)available=Math.min(available,carrier.clientWidth);
    // On category templates this automatic flex item grows to its creative's
    // min-content width, expanding .row after fill. Its pre-fill .bnr content
    // width is the real constraint. Homepage overflow-visible centering is
    // intentionally retained and does not inherit this structural cap.
    var bnr=closest(element,'.category-section .bnr');
    if(bnr){var bs=style(bnr);available=Math.min(available,bnr.clientWidth-number(bs&&bs.paddingLeft)-number(bs&&bs.paddingRight));}
    return Math.max(0,Math.floor(available+0.01));
  }
  function filter(code,sizes){
    if(!ordinary(code))return sizes;
    var available=budget(code),list=sizes==='fluid'?['fluid']:Array.isArray(sizes)?sizes:[];
    return list.filter(function(size){
      if(size==='fluid'||Array.isArray(size)&&size.length===1&&String(size[0]).toLowerCase()==='fluid')return available>0;
      return Array.isArray(size)&&size.length>=2&&number(size[0])>0&&number(size[1])>0&&number(size[0])<=available;
    });
  }
  function currentSizes(id){var cfg=hooks.config(id);return cfg?(cfg.sizeMapName?hooks.currentSizes(cfg.sizeMapName):cfg.sizes||['fluid']):[];}
  function has(code){return !ordinary(code)||filter(code,currentSizes(code)).length>0;}
  function mapping(code,name,fallback){
    if(!ordinary(code))return fallback;
    var rows=hooks.rows(name);
    if(!rows)return fallback;
    var builder=win.googletag.sizeMapping();
    rows.slice().sort(function(a,b){return b.viewport[0]-a.viewport[0]||b.viewport[1]-a.viewport[1];}).forEach(function(row){
      builder=builder.addSize(row.viewport,filter(code,row.sizes));
    });
    return builder.build();
  }
  function requestable(slot){
    var id=hooks.code(slot);
    if(!hooks.publisherRequestable(slot)){defer(slot);return false;}
    if(!ordinary(id))return true;
    if(!hooks.current(slot)||!has(id)){defer(slot);return false;}
    var cfg=hooks.config(id);
    try{if(cfg&&cfg.sizeMapName)slot.defineSizeMapping(mapping(id,cfg.sizeMapName,null));}
    catch(_){defer(slot);return false;}
    return true;
  }
  function defer(slot){if(ordinary(hooks.code(slot))&&hooks.current(slot))hooks.defer(slot);}
  function releaseAlignment(){
    if(!alignment)return;
    var a=alignment;
    if(a.node.style.getPropertyValue('margin-left')===a.owned&&a.node.style.getPropertyPriority('margin-left')===a.ownedPriority){
      if(a.original)a.node.style.setProperty('margin-left',a.original,a.priority);
      else a.node.style.removeProperty('margin-left');
    }
    alignment=null;
  }
  function releaseCreative(record){
    var owned=record.hidden;
    if(!owned)return;
    if(owned.node.style.getPropertyValue('display')==='none'&&owned.node.style.getPropertyPriority('display')===owned.ownedPriority){
      if(owned.original)owned.node.style.setProperty('display',owned.original,owned.priority);
      else owned.node.style.removeProperty('display');
    }
    record.hidden=null;
  }
  function creativeRoot(host){
    if(!host)return null;
    var frame=host.querySelector('iframe[id^="google_ads_iframe_"]')||host.querySelector('[id^="google_ads_"] iframe'),root=frame;
    for(var node=frame&&frame.parentElement;node&&node!==host;node=node.parentElement)if(/^google_ads_/.test(node.id||''))root=node;
    return root;
  }
  function presentCreatives(){
    renders=renders.filter(function(record){
      var outer=hooks.outer(record.id);
      if(!hooks.current(record.slot)||!outer||!outer.isConnected){releaseCreative(record);return false;}
      var root=creativeRoot(hooks.element(record.id));
      if(record.hidden&&record.hidden.node!==root)releaseCreative(record);
      if(!root||record.width<=budget(record.id)){releaseCreative(record);return true;}
      if(record.hidden&&(root.style.getPropertyValue('display')!=='none'||root.style.getPropertyPriority('display')!==record.hidden.ownedPriority))record.hidden=null;
      if(!record.hidden)record.hidden={node:root,original:root.style.getPropertyValue('display'),priority:root.style.getPropertyPriority('display'),ownedPriority:root.style.getPropertyPriority('display')};
      if(root.style.getPropertyValue('display')!=='none'||root.style.getPropertyPriority('display')!==record.hidden.ownedPriority)root.style.setProperty('display','none',record.hidden.ownedPriority);
      return true;
    });
  }
  function align(){
    var outer=hooks.outer(domId('Branding_Left')),host=hooks.element(domId('Branding_Left'));
    var node=closest(outer,'.big-banner.banner-left');
    if(!enabled||!owns('Branding_Left')||(win.innerWidth||0)<1600||!filled||!hooks.current(filled)||!outer||!outer.isConnected||!host||!node||!creativeRoot(host)){releaseAlignment();return;}
    if(alignment&&alignment.node!==node)releaseAlignment();
    if(alignment&&(node.style.getPropertyValue('margin-left')!==alignment.owned||node.style.getPropertyPriority('margin-left')!==alignment.ownedPriority))alignment=null;
    if(!alignment){
      var original=node.style.getPropertyValue('margin-left'),priority=node.style.getPropertyPriority('margin-left');
      alignment={node:node,original:original,priority:priority,base:number(style(node).marginLeft),owned:null,ownedPriority:priority};
    }
    var measured=node.offsetWidth;
    if(measured<=6){releaseAlignment();return;}
    var delta=486-measured,value=(alignment.base+delta)+'px';
    if(node.style.getPropertyValue('margin-left')!==value||node.style.getPropertyPriority('margin-left')!==alignment.ownedPriority)node.style.setProperty('margin-left',value,alignment.ownedPriority);
    alignment.owned=node.style.getPropertyValue('margin-left');
  }
  function update(){
    if(!enabled||stopped)return;
    align();presentCreatives();
    var changed=[],nextObserved=[];
    function watch(node){if(node&&node.isConnected&&nextObserved.indexOf(node)===-1)nextObserved.push(node);}
    bindings.forEach(function(row){
      var code=row.domId;
      if(!ordinary(code))return;
      var node=hooks.outer(code);
      for(var parent=node;parent;parent=parent.parentElement)watch(parent);
      var signature=JSON.stringify(filter(code,currentSizes(code)));
      if(signatures[code]!==signature){signatures[code]=signature;changed.push(code);}
    });
    if(alignment)watch(alignment.node);
    renders.forEach(function(record){watch(creativeRoot(hooks.element(record.id)));});
    if(resizeObserver){
      observed.forEach(function(node){if(nextObserved.indexOf(node)===-1)resizeObserver.unobserve(node);});
      nextObserved.forEach(function(node){if(observed.indexOf(node)===-1)resizeObserver.observe(node);});
    }
    observed=nextObserved;
    if(changed.length)hooks.wake(changed);
  }
  function schedule(){
    if(!enabled||stopped||timer!==null)return;
    timer=win.setTimeout(function(){timer=null;update();},40);
  }
  function rendered(event){
    if(!enabled||!event||!hooks.current(event.slot))return;
    var id=hooks.code(event.slot);
    if(codeOf(id)==='Branding_Left'){
      filled=event.isEmpty?null:event.slot;
      if(!filled)releaseAlignment();
    }
    if(ordinary(id)){
      renders=renders.filter(function(record){if(record.slot===event.slot){releaseCreative(record);return false;}return true;});
      if(!event.isEmpty&&Array.isArray(event.size)&&number(event.size[0])>0)renders.push({slot:event.slot,id:id,width:number(event.size[0]),hidden:null});
    }
    schedule();
  }
  function pagehide(event){if(!event.persisted)stop();}
  function start(){
    if(!enabled||stopped)return;
    if(typeof win.ResizeObserver==='function')resizeObserver=new win.ResizeObserver(schedule);
    if(typeof win.MutationObserver==='function'&&doc.documentElement){
      observer=new win.MutationObserver(schedule);
      observer.observe(doc.documentElement,{subtree:true,childList:true,attributes:true,attributeFilter:['class','style','hidden']});
    }
    win.addEventListener('resize',schedule);win.addEventListener('orientationchange',schedule);doc.addEventListener('scroll',schedule,true);
    win.addEventListener('pagehide',pagehide);
    update();
  }
  function stop(){
    stopped=true;if(timer!==null)win.clearTimeout(timer);timer=null;
    if(observer)observer.disconnect();if(resizeObserver)resizeObserver.disconnect();
    win.removeEventListener('resize',schedule);win.removeEventListener('orientationchange',schedule);doc.removeEventListener('scroll',schedule,true);
    win.removeEventListener('pagehide',pagehide);
    observed=[];releaseAlignment();renders.forEach(releaseCreative);renders=[];
  }
  return {budget:budget,filter:filter,mapping:mapping,has:has,requestable:requestable,defer:defer,rendered:rendered,start:start,stop:stop,update:update,
    inspect:function(code){var id=domId(code),admitted=filter(id,currentSizes(id));return {enabled:enabled,code:codeOf(id)||code,budget:budget(id),admitted:JSON.parse(JSON.stringify(admitted)),reason:ordinary(id)&&!admitted.length?'no-size-fits':ordinary(id)?'eligible':'exempt'};}};
}
