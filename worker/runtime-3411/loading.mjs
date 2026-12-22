import {runtimeBody3411} from './publisher.mjs';
const encode=value=>JSON.stringify(value).replace(/</g,'\\u003c').replace(/\u2028/g,'\\u2028').replace(/\u2029/g,'\\u2029');
function program(units){
  const settings=Object.entries(units).map(([id,p])=>[id,[p.desktop,p.mobile,p.sources]]);
  return 'var adDeviceRules=new Map('+encode(settings)+');\n'+String.raw`
var adRevenue=(function(){
  var records=[], slots=new WeakMap(),pending=new Map(), delays=[], generation=0, wired=false;
  var frame=0, lastY=0, lastT=0, speed=0, listening=false;
  function stamp(){return Math.round(performance.now());}
  var observed=new WeakMap(), viewport=null;
  function firstEntry(id,slot,state){
    if(typeof IntersectionObserver!=='function')return;
    var host=_adPublisher.element(id);
    if(!host)return;
    if(!viewport)viewport=new IntersectionObserver(function(entries){
      entries.forEach(function(x){
        if(!x.isIntersecting||!(x.intersectionRatio>0))return;
        var job=observed.get(x.target);
        if(!job||job.started>x.time)return;
        viewport.unobserve(x.target);observed.delete(x.target);
        if(window.adSlots[job.id]!==job.slot||_adPublisher.element(job.id)!==x.target)return;
        job.state.entry=Math.round(x.time);
        put(job.id,'first-visible',{valueMs:job.state.entry});
        if(job.state.render!=null)put(job.id,'first-display',{valueMs:job.state.render-job.state.entry});
      });
    },{threshold:[0,0.001]});
    observed.set(host,{id:id,slot:slot,state:state,started:performance.now()});
    viewport.observe(host);
  }
  function put(id, reason, detail){
    if(!adDeviceRules.has(id))return;
    var slot=window.adSlots&&window.adSlots[id], state=slot&&slots.get(slot);
    if(slot&&!state){state={instance:++generation,cycle:0};slots.set(slot,state);}
    var t=stamp();if(state&&reason==='slot-ready'){state.available=t;try{firstEntry(id,slot,state);}catch(ignore){}}
    var row={id:id,instance:state?state.instance:0,cycle:state?state.cycle:0,atMs:t,reason:reason};
    if(detail) ['pct','queueMs','distancePx','latencyMs','remainingMs','waitMs','gapMs','count','entryPct','width','height','valueMs'].forEach(function(k){
      if(typeof detail[k]==='number'&&isFinite(detail[k]))row[k]=Math.round(detail[k]);
    });
    if(state){
      if(state.wait===reason&&reason.indexOf('wait')>=0)return;
      state.wait=reason;
    }
    var last=records[records.length-1];
    if(last&&last.id===id&&last.instance===row.instance&&last.reason===reason&&last.cycle===row.cycle&&reason.indexOf('wait')>=0)return;
    records.push(row);
    if(records.length>300)records.shift();
  }
  function install(){
    if(wired)return;
    var pa=googletag.pubads();
    if(!pa.addEventListener)return;
    wired=true;
    ['slotRequested','slotResponseReceived','slotRenderEnded','slotOnload','impressionViewable'].forEach(function(name){
      pa.addEventListener(name,function(event){
        try{
          var id=_adPublisher.slotCode(event.slot);
          if(!window.adSlots||window.adSlots[id]!==event.slot)return;
          var t=stamp(),s=slots.get(event.slot);
          if(!s){s={instance:++generation,cycle:0};slots.set(event.slot,s);}
          if(name==='slotRequested'){
            if(!s.cycle&&s.available!=null)put(id,'first-request',{waitMs:t-s.available});
            if(s.at!=null)put(id,'request-gap',{gapMs:t-s.at});
            s.cycle++;s.at=t;
          }
          var data={};
          if(s.at!=null)data.latencyMs=t-s.at;
          if(name==='slotRenderEnded'){
            if(!event.isEmpty&&s.cycle===1){
              s.render=t;
              if(s.entry!=null)put(id,'first-display',{valueMs:t-s.entry});
            }
            if(Array.isArray(event.size)){data.width=event.size[0];data.height=event.size[1];}
            if(!event.isEmpty&&data.latencyMs>0&&data.latencyMs<=10000){
              delays.push(data.latencyMs);if(delays.length>15)delays.shift();
            }
          }
          put(id,name==='slotRenderEnded'&&event.isEmpty?'no-fill':name,data);
        }catch(ignore){}
      });
    });
  }
  function summary(){
    var status=[];
    var rows=_adContainerRecovery.inspect().candidates;
    adDeviceRules.forEach(function(dev,id){
      var domId=AD_PUBLISHER_BINDINGS[id]?AD_PUBLISHER_BINDINGS[id].domId:id;
      var current=rows.filter(function(row){return row.domId===domId;});
      var slot=window.adSlots&&window.adSlots[id],state=slot&&slots.get(slot);
      var layout=_adLayoutReadiness.inspect(id);
      var host=_adPublisher.element(id);
      var cfg=getUnitConfigById(id)||{};
      var mode=typeof adLazyRule==='function'?adLazyRule(id):null;
      var entry={id:id,position:cfg.type,instance:state?state.instance:null,cycles:state?state.cycle:0,
        map:cfg.sizeMapName||null,device:isMobile()?'mobile':'desktop',load:mode?mode.enabled?'lazy':'immediate':'inherited',
        distancePx:mode&&mode.enabled?mode.renderMarginPx:null,layout:layout.reason||null,
        containers:current.map(function(c){return {index:c.index,reason:c.reason,current:c.current,width:c.width};})};
      if(!current.length&&!host)entry.waiting='missing-container';
      else if(!host)entry.waiting='inactive-container';
      else if(!slot)entry.waiting='container-or-map';
      else if(pending.has(id))entry.waiting='lazy-distance';
      else if(!entry.cycles)entry.waiting='initial-request';
      entry.source=dev[2]||{};
      entry.refresh=adRefresh340.inspect(id);
      status.push(entry);
    });
    function summaryOf(reason,key){
      var values=records.filter(function(x){return x.reason===reason&&x[key]!=null;}).map(function(x){return x[key];}).sort(function(a,b){return a-b;});
      return {samples:values.length,p50:values.length?values[Math.ceil(values.length*.5)-1]:null,p95:values.length?values[Math.ceil(values.length*.95)-1]:null};
    }
    var seen=records.filter(function(x){return x.reason==='first-display';});
    var output={schemaVersion:1,scope:'local',positions:status,events:records.map(function(x){return Object.assign({},x);}),
      requestToRender:summaryOf('slotRenderEnded','latencyMs'),requestToResponse:summaryOf('slotResponseReceived','latencyMs'),
      firstRequest:summaryOf('first-request','atMs'),readyToRequest:summaryOf('first-request','waitMs'),
      refreshQueue:summaryOf('refresh-dispatched','queueMs'),lateFirstRender:{samples:seen.length,
      share:seen.length?seen.filter(function(x){return x.valueMs>0;}).length/seen.length:null}};
    return JSON.parse(JSON.stringify(output));
  }
  try{if(!('__AD_REVENUE' in window))window.__AD_REVENUE=Object.freeze({snapshot:summary});}catch(ignore){}
  function resolve(id,rule){
    var data=adDeviceRules.get(id);
    if(!data)return rule;
    var d=data[isMobile()?1:0];
    if(!Object.keys(d).length&&(rule||!Object.keys(data[0]).length&&!Object.keys(data[1]).length))return rule;
    var base=parseInt(isMobile()?LAZY_PREFETCH_PIXELS_MOBILE:LAZY_PREFETCH_PIXELS_DESKTOP,10);
    if(!isFinite(base))base=350;
    var r=Object.assign({enabled:(getUnitConfigById(id)||{}).type!=='ATF',renderMarginPx:base,fetchMarginPx:base},rule||{});
    if(d.mode)r.enabled=d.mode==='lazy';
    if(d.distancePx!=null)r.renderMarginPx=d.distancePx;
    r.adaptive=d.adaptive===true&&(getUnitConfigById(id)||{}).type==='BTF';
    r.maxPx=d.maxPx==null?1000:d.maxPx;
    r.estimateMs=d.estimateMs||0;
    return r;
  }
  function measure(){
    frame=0;
    var t=stamp(),y=window.pageYOffset||0,elapsed=t-lastT;
    speed=elapsed>0&&elapsed<500?(y-lastY)/elapsed:0;
    lastY=y;lastT=t;
    var limit=3,estimate=delays.length>=3?delays.slice().sort(function(a,b){return a-b;})[Math.floor(delays.length/2)]:0;
    Array.from(pending.keys()).forEach(function(id){
      var job=pending.get(id);if(!job)return;
      if(!job.live()){job.stop();return;}
      var rule=adLazyRule(id);
      if(!rule||!rule.enabled||rule.renderMarginPx!==job.base){
        job.stop();delete job.slot.__AD_LAZY_WIRED;
        if(!job.sent)adWireConfiguredLazy();
        return;
      }
      if(!rule.adaptive||!speed||!limit||document.hidden)return;
      var rect=job.el.getBoundingClientRect();
      var distance=speed>0?rect.top-window.innerHeight:-rect.bottom;
      var ms=estimate||rule.estimateMs;
      if(!ms||distance<0||rect.width<=0||rect.right<=0||rect.left>=window.innerWidth)return;
      var range=Math.min(rule.maxPx,rule.renderMarginPx+Math.abs(speed)*ms);
      if(distance>rule.renderMarginPx&&distance<=range){
        put(id,'adaptive-request',{distancePx:distance});limit--;job.run();
      }
    });
  }
  function schedule(){if(!frame)frame=window.requestAnimationFrame(measure);}
  function watch(id,slot,el,base,dispatch){
    var io=null,stopped=false;
    var job={slot:slot,el:el,sent:false,base:base,
      live:function(){return !stopped&&window.adSlots[id]===slot&&_adPublisher.element(id)===el;},
      stop:function(){
        stopped=true;if(io)io.disconnect();
        if(pending.get(id)===job)pending.delete(id);
        if(!pending.size&&listening){
          window.removeEventListener('scroll',schedule);window.removeEventListener('resize',schedule);
          listening=false;
        }
      },
      run:function(){
        if(!job.live()||job.sent)return;
        job.sent=true;job.stop();dispatch();
      }};
    if(pending.has(id))pending.get(id).stop();
    pending.set(id,job);
    slot.__AD_PUBLISHER_LAZY_STOP=job.stop;
    put(id,'waiting-lazy',{distancePx:base});
    if(!listening){
      lastY=window.pageYOffset||0;lastT=stamp();listening=true;
      window.addEventListener('scroll',schedule,{passive:true});window.addEventListener('resize',schedule);
    }
    if(typeof IntersectionObserver!=='function'){job.run();return;}
    io=new IntersectionObserver(function(entries){
      if(entries.some(function(x){return x.isIntersecting;}))job.run();
    },{rootMargin:base+'px',threshold:0});
    io.observe(el);
  }
  return {put:put,install:install,resolve:resolve,watch:watch};
})();
function adRevenueEvent(id,reason,detail){try{adRevenue.put(id,reason,detail);}catch(ignore){}}
`;
}
const wire=String.raw`{
  Object.keys(window.adSlots||{}).forEach(function(id){
    var slot=window.adSlots[id],cfg=getUnitConfigById(id)||{},rule=adLazyRule(id);
    if(!rule||slot.__AD_LAZY_WIRED||slot.__AD_INITIAL_ATF||_adLastRefreshSentAt[id]!=null)return;
    var el=_adPublisher.element(id);
    if(!el||!slotHasCurrentViewportSizes(id)){adRevenueEvent(id,el?'waiting-size':'waiting-container');return;}
    slot.__AD_LAZY_WIRED=true;
    function dispatch(){
      googletag.cmd.push(function(){
        if(window.adSlots[id]!==slot||_adPublisher.element(id)!==el)return;
        if(!slotHasCurrentViewportSizes(id)){_adLayoutReadiness.defer(slot);return;}
        if(_adLastRefreshSentAt[id]!=null)return;
        if(String(cfg.type).toUpperCase()==='ATF'){
          if(!slot.__AD_INITIAL_ATF){slot.__AD_INITIAL_ATF=true;startATF([slot]);}
        }else{
          var completed=false;
          function live(){return window.adSlots[id]===slot&&_adPublisher.current(slot)&&_adPublisher.element(id)===el;}
          function finish(){
            if(completed)return;completed=true;
            googletag.cmd.push(function(){
              if(!live()||_adLastRefreshSentAt[id]!=null)return;
              if(!slotHasCurrentViewportSizes(id)){_adLayoutReadiness.defer(slot);return;}
              _adReady.dispatch(googletag.pubads(),[slot]);
            });
          }
          function auction(){
            if(!live()||_adLastRefreshSentAt[id]!=null)return;
            if(!slotHasCurrentViewportSizes(id)){_adLayoutReadiness.defer(slot);return;}
            var unit=HAS_PREBID?adUnitFromCode(id):null;
            if(!unit||!unit.bids||!unit.bids.length){finish();return;}
            try{_adReady.request(pbjs,{adUnits:[unit],timeout:getAdUnitTimeoutMs(id),bidsBackHandler:finish});}
            catch(ignore){finish();}
          }
          _adReady.whenConsent(function(){
            if(!live()||_adLastRefreshSentAt[id]!=null)return;
            if(HAS_PREBID)_adReady.prebid(auction,finish);else finish();
          });
        }
      });
    }
    if(!rule.enabled){dispatch();return;}
    adRevenue.watch(id,slot,el,rule.renderMarginPx,dispatch);
  });
}`;
// Native and extended-GAM compilation only; ordinary OFF uses the unchanged
// 3.40.1 path selected by the composition owner.
export function patchLoading3411(source,input){
  if(input?.core?.generatorProfileId!=='ad-runtime-3.41.1'||!input.revenueOptimization?.units)throw Error('HTML3411 loading requires the explicit validated input.');
  const body=runtimeBody3411(source);
  if(body.some(n=>n.declarations?.some(d=>d.id?.name==='adRevenue')))throw Error('HTML3411 loading is already installed.');
  const fn=name=>body.find(n=>n.type==='FunctionDeclaration'&&n.id.name===name);
  const edits=[];
  function add(pos,value){edits.push({start:pos,end:pos,value});}
  function replace(n,value){edits.push({start:n.start,end:n.end,value});}
  add(fn('setKV').body.start+1,"if((k==='Variant'||k==='VersionId')&&window.__AD_AB_LOADER&&['1.6.0','1.6.1','1.6.2','1.6.3','1.7.0','1.7.1','1.7.2','1.7.3'].indexOf(window.__AD_AB_LOADER.version)>=0)return;");
  const units=input.revenueOptimization.units;
  add(fn('setKV').start,program(units));
  add(fn('installAdopsViewabilityTracking').body.start+1,'try{adRevenue.install();}catch(ignore){}');
  function walk(n){
    if(!n||typeof n!=='object')return;
    if(n.type==='ExpressionStatement'&&n.expression?.type==='AssignmentExpression'){
      const expr=n.expression;
      if(expr.left?.object?.object?.name==='window'&&expr.left.object.property?.name==='adSlots'&&expr.left.property?.name==='id'&&expr.right?.name==='slot')
        add(n.end,";adRevenueEvent(id,'slot-ready');");
    }
    if(n.type==='FunctionDeclaration'&&n.id?.name==='deliver'&&n.params[1]?.name==='pending')
      add(n.body.start+1,"if(!consent.ready)pending.forEach(function(slot){adRevenueEvent(_adPublisher.slotCode(slot),'waiting-consent');});");
    for(const child of Object.values(n))if(Array.isArray(child))child.forEach(walk);else if(child&&typeof child==='object')walk(child);
  }
  body.forEach(walk);
  if(fn('resolveConsent')){
    add(fn('resolveConsent').body.start+1,"var t340=performance.now();Object.keys(window.adSlots||{}).forEach(function(id){adRevenueEvent(id,'checking-consent');});");
    const cb=fn('resolveConsent').body.body.find(n=>n.expression?.callee?.property?.name==='whenConsent')?.expression?.arguments[0];
    if(cb?.body?.type==='BlockStatement')
      add(cb.body.start+1,"Object.keys(window.adSlots||{}).forEach(function(id){adRevenueEvent(id,'consent-ready',{waitMs:performance.now()-t340});});");
  }
  const custom=Object.values(units).some(v=>Object.keys(v.desktop).length||Object.keys(v.mobile).length);
  if(custom){
    const rule=fn('adLazyRule'),lazy=fn('adWireConfiguredLazy');
    if(!rule||!lazy)throw Error('Configure a loading rule before using device request distances.');
    const result=rule.body.body.find(n=>n.type==='ReturnStatement');
    replace(result.argument,'adRevenue.resolve(code,rule)');
    replace(lazy.body,wire);
  }
  let offset=0,out='';
  for(const e of edits.sort((a,b)=>a.start-b.start)){
    if(e.start<offset)throw Error('Overlapping HTML3411 loading edits.');
    out+=source.slice(offset,e.start)+e.value;
    offset=e.end;
  }
  return out+source.slice(offset);
}
