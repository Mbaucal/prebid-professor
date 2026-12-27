import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {parse} from 'acorn';
import {createAutomaticLazy3412} from '../../worker/runtime-3412/browser-legacy-lazy.mjs';
import {createAutomaticLazy3412 as createE06Automatic} from '../support/runtime3412-e06-lazy.mjs';

function fixture({demand=true,observer=true,queuedGpt=false,consent=true}={}) {
  const observers=[],timers=new Map(),hosts=new Map(),slots=new Set(),handed=new Set();
  const requests=[],targeting=[],gam=[],fetches=[],commands=[],waiting=[];
  let sequence=0,timerId=0,allowed=true,readyConsent=consent;
  const win={adSlots:{},setTimeout(fn,ms){assert.equal(ms,200);timers.set(++timerId,fn);return timerId;},
    clearTimeout(id){timers.delete(id);}};
  if(observer)win.IntersectionObserver=function(callback,settings){
    const targets=new Set(),io={callback,settings,targets,disconnected:false,
      observe(node){targets.add(node);},unobserve(node){targets.delete(node);},disconnect(){targets.clear();io.disconnected=true;},
      fire(node,{intersecting=true,ratio=1}={}){callback([{target:node,isIntersecting:intersecting,intersectionRatio:ratio}],io);}};
    observers.push(io);return io;
  };
  function current(slot){return slots.has(slot)&&win.adSlots[slot.code]===slot;}
  function send(list) {
    for(const slot of list)if(current(slot)){
      if(!readyConsent){waiting.push(slot);continue;}
      assert(!handed.has(slot),'one initial handoff per physical slot');
      handed.add(slot);gam.push(slot);
    }
  }
  const hooks={current,element:id=>hosts.get(id),requestable:()=>allowed,rule:()=>null,
    config:()=>({type:'BTF'}),excluded:()=>false,handed:(_id,slot)=>handed.has(slot),locks:{},
    hasDemand:()=>demand,unit:id=>({code:win.adSlots[id].nativeId}),timeout:()=>800,
    request(units,timeout,done){requests.push({units,timeout,done});},
    applyTargeting:codes=>targeting.push(codes),fetch(list){fetches.push(...list);send(list);},
    enqueue(fn){if(queuedGpt)commands.push(fn);else fn();},dispatch:send};
  // Execute the exact self-contained function emitted into generated programs.
  parse('('+createAutomaticLazy3412.toString()+')',{ecmaVersion:2015});
  const create=vm.runInNewContext('('+createAutomaticLazy3412.toString()+')');
  const lazy=create(win,{margin:'350px',displayPct:.5,timeout:800},hooks);
  function add(code) {
    const host={id:'host-'+(++sequence),isConnected:true};
    const slot={code,nativeId:'native-'+sequence};hosts.set(code,host);win.adSlots[code]=slot;slots.add(slot);
    lazy.observe(code);return {code,host,slot};
  }
  function retire(row) {
    slots.delete(row.slot);row.host.isConnected=false;lazy.retire(row.code,row.host,row.slot);
    if(win.adSlots[row.code]===row.slot)delete win.adSlots[row.code];
  }
  return {win,hooks,lazy,add,retire,observers,timers,requests,targeting,gam,fetches,commands,handed,
    allowed(value){allowed=value;},grant(){readyConsent=true;send(waiting.splice(0));},
    flush(){const todo=[...timers.values()];timers.clear();todo.forEach(fn=>fn());},
    gpt(){commands.splice(0).forEach(fn=>fn());}};
}

test('Automatic preserves prefetch distance, batching and visible display threshold',()=>{
  const f=fixture(),row=f.add('Ordinary');
  assert.equal(f.observers[0].settings.rootMargin,'350px 0px 350px 0px');
  assert.deepEqual(Array.from(f.observers[1].settings.threshold),[.5]);
  f.observers[0].fire(row.host,{intersecting:false,ratio:0});
  assert.equal(f.timers.size,0);assert.equal(f.gam.length,0);
  f.observers[0].fire(row.host);assert.equal(f.timers.size,1);f.flush();
  assert.equal(f.requests.length,1);assert.equal(f.requests[0].timeout,800);assert.equal(f.gam.length,0);
  f.observers[1].fire(row.host,{ratio:.49});assert.equal(f.gam.length,0);
  f.observers[1].fire(row.host,{ratio:.5});assert.equal(f.gam.length,0,'visible waits for its prefetched auction');
  f.requests[0].done();assert.deepEqual(f.gam,[row.slot]);
  f.observers[0].fire(row.host);f.observers[1].fire(row.host);f.lazy.observeAll();f.flush();
  assert.equal(f.requests.length,1);assert.equal(f.gam.length,1);
});

test('display-before-prefetch and repeated same-host observation claim one initial flow',()=>{
  const f=fixture(),row=f.add('Ordinary');
  f.observers[1].fire(row.host);f.observers[0].fire(row.host);
  for(let i=0;i<3;i++){f.lazy.observeAll();f.observers[1].fire(row.host);f.observers[0].fire(row.host);}
  f.flush();assert.deepEqual(f.fetches,[row.slot]);assert.deepEqual(f.gam,[row.slot]);assert.equal(f.requests.length,0);
});

test('a new host/slot generation gets its own initial without replaying retired observer entries',()=>{
  for(const demand of [true,false]){
    const f=fixture({demand}),old=f.add('Ordinary');
    f.observers[1].fire(old.host);f.retire(old);
    const next=f.add('Ordinary');
    f.observers[0].fire(old.host);f.observers[1].fire(old.host);
    assert.equal(f.gam.length,1);
    f.observers[1].fire(next.host);f.lazy.observeAll();f.observers[1].fire(next.host);
    assert.deepEqual(f.gam,[old.slot,next.slot]);assert.equal(f.requests.length,0);
  }
});

test('retirement removes queued work but retains eligible peers in the same batch',()=>{
  const f=fixture(),old=f.add('Ordinary'),peer=f.add('Peer');
  f.observers[0].fire(old.host);f.observers[0].fire(peer.host);f.retire(old);
  const next=f.add('Ordinary');f.observers[0].fire(next.host);f.flush();
  assert.equal(f.requests.length,1);
  assert.deepEqual(Array.from(f.requests[0].units,u=>u.code),[peer.slot.nativeId,next.slot.nativeId]);
  f.observers[1].fire(old.host);f.observers[1].fire(peer.host);f.observers[1].fire(next.host);
  f.requests[0].done();assert.deepEqual(f.gam,[peer.slot,next.slot]);
});

test('old in-flight completion cannot clear the new lock, target the new host or consume its display',()=>{
  const f=fixture(),old=f.add('Ordinary'),peer=f.add('Peer');
  f.observers[0].fire(old.host);f.observers[0].fire(peer.host);f.flush();
  f.observers[1].fire(old.host);f.retire(old);
  const next=f.add('Ordinary');f.observers[0].fire(next.host);f.flush();
  assert.equal(f.requests.length,2);const currentLock=f.hooks.locks.Ordinary;assert.equal(currentLock.slot,next.slot);
  f.requests[0].done();
  assert.equal(f.hooks.locks.Ordinary,currentLock,'old completion cannot unlock a newer request');
  assert.deepEqual(f.targeting.map(x=>Array.from(x)),[['Peer']]);assert.equal(f.gam.length,0);
  f.observers[1].fire(next.host);f.observers[1].fire(peer.host);
  assert.deepEqual(f.gam,[peer.slot]);
  f.requests[1].done();assert.deepEqual(f.gam,[peer.slot,next.slot]);
  assert.equal(f.hooks.locks.Ordinary,undefined);assert(!f.handed.has(old.slot));
});

test('a retired queued GAM callback cannot hand off the replacement generation',()=>{
  const f=fixture({queuedGpt:true}),old=f.add('Ordinary');
  f.observers[0].fire(old.host);f.flush();f.requests[0].done();f.observers[1].fire(old.host);
  assert.equal(f.commands.length,1);f.retire(old);
  const next=f.add('Ordinary');f.gpt();assert.equal(f.gam.length,0);
  f.observers[1].fire(next.host);assert.deepEqual(f.gam,[next.slot]);
});

test('a refused queued display reobserves its current generation without duplicating an accepted initial',()=>{
  const f=fixture({queuedGpt:true}),row=f.add('Ordinary');
  f.observers[0].fire(row.host);f.flush();f.requests[0].done();f.observers[1].fire(row.host);
  f.allowed(false);f.gpt();assert.equal(f.gam.length,0);
  f.allowed(true);f.lazy.observeAll();f.observers[1].fire(row.host);f.gpt();
  assert.deepEqual(f.gam,[row.slot]);f.lazy.observeAll();f.observers[1].fire(row.host);f.gpt();
  assert.deepEqual(f.gam,[row.slot]);assert.equal(f.requests.length,1);
});

test('requestability refusal does not claim the current initial display',()=>{
  const f=fixture(),row=f.add('Ordinary');f.allowed(false);
  f.observers[0].fire(row.host);f.observers[1].fire(row.host);f.flush();
  assert.equal(f.requests.length,0);assert.equal(f.gam.length,0);
  f.allowed(true);f.lazy.observeAll();f.observers[1].fire(row.host);
  assert.deepEqual(f.gam,[row.slot]);
});

test('a queued prefetch refused before its batch recovers without a phantom in-flight auction',()=>{
  const f=fixture(),row=f.add('Ordinary');
  f.observers[0].fire(row.host);f.allowed(false);f.flush();
  assert.equal(f.requests.length,0);assert.equal(f.gam.length,0);
  f.allowed(true);f.lazy.observeAll();f.observers[1].fire(row.host);
  assert.deepEqual(f.gam,[row.slot]);assert.deepEqual(f.fetches,[row.slot]);
});

test('no-Observer fallback enters the existing consent-gated initial flow once',()=>{
  const f=fixture({observer:false,consent:false}),row=f.add('Ordinary');
  f.lazy.observeAll();f.lazy.observeAll();assert.deepEqual(f.fetches,[row.slot]);assert.equal(f.gam.length,0);
  f.grant();assert.deepEqual(f.gam,[row.slot]);assert.equal(f.requests.length,0);
});

test('explicit policies, ATF and Sticky remain outside the Automatic controller',()=>{
  const f=fixture();
  f.hooks.rule=id=>id==='Explicit'?{enabled:false}:null;
  f.hooks.config=id=>({type:id==='Above'?'ATF':'BTF'});
  f.hooks.excluded=id=>id==='Sticky';
  const rows=['Above','Explicit','Sticky','Ordinary'].map(f.add);
  assert.deepEqual([...f.observers[1].targets],[rows[3].host]);
  rows.forEach(row=>f.observers[1].fire(row.host));
  assert.deepEqual(f.gam,[rows[3].slot]);
});

test('foreign retire does not remove the current job and shutdown retains foreign locks',()=>{
  const f=fixture(),row=f.add('Ordinary');
  f.lazy.retire('Ordinary',row.host,{});
  f.observers[0].fire(row.host);f.flush();f.hooks.locks.Foreign=true;f.lazy.stop();
  assert.equal(f.hooks.locks.Ordinary,undefined);assert.equal(f.hooks.locks.Foreign,true);
  f.requests[0].done();f.observers[1].fire(row.host);f.lazy.observeAll();
  assert.equal(f.gam.length,0);assert(f.observers.every(io=>io.disconnected));
});

test('prefetch completion preserves a replacement lock value even for the same physical slot',()=>{
  const f=fixture(),row=f.add('Ordinary');f.observers[0].fire(row.host);f.flush();
  const foreign={slot:row.slot};f.hooks.locks.Ordinary=foreign;f.requests[0].done();
  assert.equal(f.hooks.locks.Ordinary,foreign);
});

test('settled refusal rearms only the exact current unsent initial generation',()=>{
  const f=fixture(),old=f.add('Ordinary');let attempts=0;f.hooks.fetch=()=>attempts++;
  f.observers[1].fire(old.host);f.retire(old);
  const next=f.add('Ordinary');f.observers[1].fire(next.host);
  assert.equal(attempts,2);f.lazy.settled([old.slot]);f.observers[1].fire(next.host);
  assert.equal(attempts,2,'retired completion cannot rearm the new pending attempt');
  f.lazy.settled([next.slot]);f.observers[1].fire(next.host);assert.equal(attempts,3);
  f.handed.add(next.slot);f.lazy.settled([next.slot]);f.observers[1].fire(next.host);
  assert.equal(attempts,3,'accepted current initial cannot be replayed');
});

// Faithful IO notification semantics, unlike manually firing a callback:
// observing an existing target is a no-op; zero-area intersection ratio is 1;
// 1 -> .75 stays in the same bucket for the Automatic display threshold [.5].
function thresholdFixture(factory,{demand=false}={}) {
  const observers=[],hosts=new Map(),requests=[],gam=[],handed=new Set(),timers=new Map();let seq=0,timer=0;
  const win={adSlots:{},setTimeout(fn){timers.set(++timer,fn);return timer;},clearTimeout:id=>timers.delete(id)};
  win.IntersectionObserver=function(callback,options){
    const observed=new Map(),prefetch=options.rootMargin!=='0px',thresholds=Array.isArray(options.threshold)?options.threshold:[options.threshold];
    const observer={observe(host){if(!observed.has(host))observed.set(host,null);},unobserve:host=>observed.delete(host),disconnect:()=>observed.clear(),
      notify(){
        const entries=[];
        for(const [host,previous]of observed){
          const intersecting=prefetch?host.prefetch:host.visible,ratio=intersecting?(host.width===0?1:prefetch?1:.75):0;
          const index=thresholds.filter(value=>value<=ratio).length,key=intersecting+':'+index;
          if(previous!==key){observed.set(host,key);entries.push({target:host,isIntersecting:intersecting,intersectionRatio:ratio});}
        }
        if(entries.length)callback(entries,observer);
      }};observers.push(observer);return observer;
  };
  function send(list){for(const slot of list)if(win.adSlots[slot.code]===slot){assert(!handed.has(slot),'no repeated initial');handed.add(slot);gam.push(slot);}}
  const hooks={current:slot=>win.adSlots[slot.code]===slot,element:code=>hosts.get(code),requestable:slot=>hosts.get(slot.code).width>0,
    rule:()=>null,excluded:()=>false,config:()=>({type:'BTF'}),handed:(_code,slot)=>handed.has(slot),locks:{},hasDemand:()=>demand,
    unit:code=>({code:win.adSlots[code].nativeId}),timeout:()=>800,request:(units,timeout,done)=>requests.push({units,done}),
    fetch:send,dispatch:send,enqueue:fn=>fn(),applyTargeting(){}};
  const create=vm.runInNewContext('('+factory+')'),lazy=create(win,{margin:'350px',displayPct:.5,timeout:800},hooks);
  function add(code,width,visible){const host={isConnected:true,width,visible,prefetch:true},slot={code,nativeId:'native-'+(++seq)};hosts.set(code,host);win.adSlots[code]=slot;lazy.observe(code);return {host,slot};}
  return {lazy,add,requests,gam,notify(){observers.forEach(io=>io.notify());},batch(){const jobs=[...timers.values()];timers.clear();jobs.forEach(fn=>fn());}};
}

function recoverThreshold(factory,{demand=false}={}) {
  const f=thresholdFixture(factory,{demand}),blocked=f.add('Blocked',0,!demand),healthy=f.add('Healthy',300,true);
  f.notify();f.batch();for(const request of f.requests)request.done();f.notify();
  const initialRequests=f.requests.length;
  blocked.host.width=300;f.lazy.observeAll();f.notify();f.batch();
  for(const request of f.requests.slice(initialRequests))request.done();
  if(demand){blocked.host.visible=true;f.notify();}
  f.lazy.observeAll();f.notify();f.batch();
  return {f,blocked,healthy,initialRequests};
}

test('e06 regression factory snapshot is byte-exact to its recorded unpublished source component',()=>{
  const body=readFileSync(new URL('../support/runtime3412-e06-lazy.mjs',import.meta.url));
  assert.equal(createHash('sha256').update(body).digest('hex'),'d8f26bbf530343713493bada2d2a97f17f15a59ac583e0752cf447c1f79d83f2');
});

for(const demand of [false,true])test('a refused native IO target gets one fresh notification on same-bucket recovery; demand='+demand,()=>{
  const before=recoverThreshold(createE06Automatic.toString(),{demand}),after=recoverThreshold(createAutomaticLazy3412.toString(),{demand});
  if(demand)assert.equal(before.f.requests.length,before.initialRequests,'e06 loses the recovered near-viewport prefetch until the later display path');
  else assert(!before.f.gam.includes(before.blocked.slot),'e06 leaves the recovered current host unsent');
  assert.deepEqual(after.f.gam,[after.healthy.slot,after.blocked.slot]);
  if(demand)assert.equal(after.f.requests.length,after.initialRequests+1,'recovered near-viewport host gets one prefetch batch');
});

function emittedFunction(source,name) {
  let value=null;
  function walk(node) {
    if(!node||typeof node!=='object')return;
    if(node.type==='FunctionDeclaration'&&node.id.name===name){assert.equal(value,null);value=source.slice(node.start,node.end);return;}
    for(const child of Object.values(node))if(Array.isArray(child))child.forEach(walk);else if(child&&typeof child==='object')walk(child);
  }
  walk(parse(source,{ecmaVersion:2015}));assert(value,name+' is emitted');return value;
}

function redrawProbe(source,{owned,locks=true}) {
  const callbacks=[],requests=[];
  let number=1,host={id:'physical-'+number,isConnected:true},slot={id:'slot-'+number};
  const win={adSlots:{P1:slot},setTimeout(){return 1;},clearTimeout(){}};
  const observer=function(fn){callbacks.push(fn);this.observe=()=>{};this.unobserve=()=>{};this.disconnect=()=>{};};
  win.IntersectionObserver=observer;
  const publisher={element:()=>host,current:value=>value===slot,requestable:value=>value===slot,
    codeForElement:el=>el===host?'P1':null};
  const context={window:win,Map,WeakMap,Object,Array,Number,normalizePx:()=> '350px',isMobile:()=>false,
    LAZY_PREFETCH_PIXELS_MOBILE:350,LAZY_PREFETCH_PIXELS_DESKTOP:350,LAZY_THRESHOLD:0,LAZY_DISPLAY_IN_VIEW_PCT:50,
    PREBID_TIMEOUT_BTF:800,HAS_PREBID:false,BIDDERS:[],STICKY_TARGET_ID:'',STICKY_TOP_TARGET_ID:'',
    adLazyRule:()=>null,getUnitConfigById:()=>({type:'BTF'}),_adPublisher:publisher,_adLayoutReadiness:{requestable:publisher.requestable},
    _adAutomaticLazy3412:null,_adLastRefreshSentAt:{},slotHasCurrentViewportSizes:()=>true,
    adUnitFromCode:()=>null,getAdUnitTimeoutMs:()=>800,applyPrebidTargetingToSlots(){},
    IntersectionObserver:observer,fetchBidsAndRefresh:list=>requests.push(...list),log(){},setTimeout(){},
    _adReady:{dispatch:(_service,list)=>requests.push(...list)},
    googletag:{cmd:{push:fn=>fn()},pubads:()=>({})},applyHbVerTargetingForSlots(){}};
  if(locks)context._auctionLock={};
  const helper=owned?emittedFunction(source,'createAutomaticLazy3412')+'\n':'';
  vm.runInNewContext(helper+emittedFunction(source,'wireLazyBtf')+'\nwireLazyBtf();',context);
  function fire(target){for(const fn of callbacks)fn([{target,isIntersecting:true,intersectionRatio:1}],{unobserve(){}});}
  const oldHost=host,oldSlot=slot;fire(oldHost);
  if(owned)context._adAutomaticLazy3412.retire('P1',oldHost,oldSlot);
  oldHost.isConnected=false;host={id:'physical-'+(++number),isConnected:true};slot={id:'slot-'+number};win.adSlots.P1=slot;
  context._adObserveLegacyLazy('P1');fire(oldHost);fire(host);fire(host);
  return {requests,oldSlot,newSlot:slot};
}

function emittedRetire(source) {
  let value=null;
  function walk(node) {
    if(!node||typeof node!=='object')return;
    if(node.type==='CallExpression'&&/^createPublisher341[12]$/.test(node.callee.name)){
      const property=node.arguments[4].properties.find(row=>row.key.name==='retire');
      assert(property);assert.equal(value,null);value=source.slice(property.value.start,property.value.end);return;
    }
    for(const child of Object.values(node))if(Array.isArray(child))child.forEach(walk);else if(child&&typeof child==='object')walk(child);
  }
  walk(parse(source,{ecmaVersion:2015}));assert(value);return value;
}

function fullFetchProbe(source,{queued=false}={}) {
  const requests=[],targeting=[],gam=[],commands=[],old={code:'P1',nativeId:'native-old',getSlotElementId(){return this.nativeId;}},
    peer={code:'Peer',nativeId:'native-peer',getSlotElementId(){return this.nativeId;}};
  const win={adSlots:{P1:old,Peer:peer}},publisher={current:slot=>win.adSlots[slot.code]===slot,slotCode:slot=>slot.code};
  const context={window:win,Object,Array,Number,Map,WeakMap,HAS_PREBID:true,BIDDERS:[{bidder:'test'}],_auctionLock:{},
    _adPublisher:publisher,_adAutomaticLazy3412:null,_adOperations3412:{retire(){}},_adOperations3411:{retire(){}},
    _adInitialStarted:new WeakSet(),_adRefreshPending:{},_adLastRefreshSentAt:{},_slotState:{},_slotMeta:{},_lastRefreshAt:{},_refreshCounts:{},
    slotHasCurrentViewportSizes:()=>true,adUnitFromCode:code=>({code:win.adSlots[code].nativeId}),getTimeoutForSlot:()=>800,
    adNativeLogical3412:code=>win.adSlots[code].nativeId,adNativeLogical3411:code=>win.adSlots[code].nativeId,
    pbjs:{removeAdUnit(){}},_adReady:{request:(_pb,input)=>requests.push(input),dispatch:(_service,list)=>gam.push(...list.filter(publisher.current))},
    applyPrebidTargetingToSlots:codes=>targeting.push(Array.from(codes,code=>win.adSlots[code])),applyHbVerTargetingForSlots(){},
    log(){},clearTimeout(){},adContainerSticky:()=>false,
    googletag:{destroySlots(){},cmd:{push:fn=>{if(queued)commands.push(fn);else fn();}},pubads:()=>({})}};
  vm.runInNewContext(emittedFunction(source,'fetchBidsAndRefresh')+'\nvar physicalRetire='+emittedRetire(source)+';',context);
  context.fetchBidsAndRefresh([old,peer]);assert.equal(requests.length,1);
  if(queued)requests[0].bidsBackHandler();
  context.physicalRetire('P1',{},old);
  const next={code:'P1',nativeId:'native-new',getSlotElementId(){return this.nativeId;}};win.adSlots.P1=next;
  context.fetchBidsAndRefresh([next]);
  const currentLock=context._auctionLock.P1;
  if(!queued)requests[0].bidsBackHandler();
  else commands.splice(0).forEach(fn=>fn());
  const afterRetired={lock:context._auctionLock.P1,targeting:targeting.slice(),gam:gam.slice()};
  if(requests[1])requests[1].bidsBackHandler();
  commands.splice(0).forEach(fn=>fn());
  return {requests,old,peer,next,currentLock,afterRetired,gam,targeting,counts:context._refreshCounts};
}

function settledReadinessProbe(source,{duringTargeting=false,waitingConsent=false}={}) {
  const f=fixture({demand:false}),microtasks=[];let allowed=true,decisionReady=!waitingConsent,lifecycleHooks,refuse=duringTargeting,notifications=0;
  const send=f.hooks.dispatch;
  const options={sdk:null,code:slot=>slot.nativeId,operations:{snapshot:()=>({})},
    lifecycleFactory(_win,hooks){lifecycleHooks=hooks;return {start(){if(decisionReady)hooks.accept({gdprApplies:false},true);},validate:()=>decisionReady,consume:()=>decisionReady,snapshot:()=>({ready:decisionReady})};},
    alive:slot=>f.hooks.current(slot)&&allowed,clear(){},
    apply(){if(refuse){refuse=false;allowed=false;}},rawDispatch(_service,list){send(list);},
    settled:list=>{notifications++;f.lazy.settled(list);}};
  const name=source.includes('function createReadiness3412(')?'createReadiness3412':'createReadiness3411';
  const create=vm.runInNewContext('('+emittedFunction(source,name)+')',{
    adRevenueEvent(){},_adPublisher:{slotCode:slot=>slot.code},
  });
  const readiness=create({setTimeout(fn){microtasks.push(fn);return microtasks.length;},clearTimeout(){}},options);
  f.hooks.dispatch=list=>readiness.dispatch({},list);f.hooks.fetch=f.hooks.dispatch;
  const row=f.add('Ordinary');f.observers[1].fire(row.host);
  if(!duringTargeting)allowed=false;
  microtasks.splice(0).forEach(fn=>fn());
  const whileWaiting=notifications;
  if(waitingConsent){decisionReady=true;lifecycleHooks.accept({gdprApplies:false},true);microtasks.splice(0).forEach(fn=>fn());}
  const before=f.gam.slice();allowed=true;f.lazy.observeAll();f.observers[1].fire(row.host);
  microtasks.splice(0).forEach(fn=>fn());
  f.lazy.observeAll();f.observers[1].fire(row.host);microtasks.splice(0).forEach(fn=>fn());
  return {before,gam:f.gam,row,notifications,whileWaiting};
}

for(const projection of ['native','extended-gam'])test('actual '+projection+' compilation fixes the 3.41.1 redraw regression without changing saved input',async()=>{
  const [{descriptor},{descriptor:previousDescriptor},currentInput,previousInput,currentCompiler,previousCompiler,
    bootstrap,previousBootstrap,{checkedPrebid341},{bidCacheSite},{prebidRequirements}]=await Promise.all([
    import('../../.generated/runtime-3412-manifest.mjs'),import('../../.generated/runtime-3411-manifest.mjs'),
    import('../../worker/runtime-3412/snapshot.mjs'),import('../../worker/runtime-3411/snapshot.mjs'),
    import('../../worker/runtime-3412/compiler.mjs'),import('../../worker/runtime-3411/compiler.mjs'),
    import('../../worker/runtime-3412/native-bootstrap.mjs'),import('../../worker/runtime-3411/native-bootstrap.mjs'),
    import('../support/runtime341-native-fixture.mjs'),import('./bid-cache323-site.mjs'),
    import('../../worker/runtime-3412/prebid-requirements.mjs'),
  ]);
  const snapshot=bidCacheSite({takeOver:projection==='extended-gam'}),config=JSON.parse(snapshot.config.config_json);
  config.enablePrebid=projection==='native';snapshot.config.config_json=JSON.stringify(config);
  snapshot.units.find(row=>row.code==='P1').type='BTF';
  snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:800,refresh:{enabled:false}})}];
  const original=structuredClone(snapshot),input=currentInput.previewInput(snapshot,descriptor,'20261223_120000'),
    previous=previousInput.previewInput(snapshot,previousDescriptor,'20261223_120000');
  assert.equal(currentInput.compilationInput3412(input).mode.projection,projection);assert.deepEqual(input.lazyRules,{});
  let token,previousToken;
  if(config.enablePrebid){
    const proof=await checkedPrebid341(snapshot),version=proof.prebid.report.build.version;
    currentInput.bindNativeVersion3412(input,version);previousInput.bindNativeVersion3411(previous,version);
    const requirements=prebidRequirements(input,undefined,version);
    token=await bootstrap.mintVerifiedBootstrap3412(input,proof.prebid,requirements);
    previousToken=await previousBootstrap.mintVerifiedBootstrap3411(previous,proof.prebid,requirements);
  }
  const current=currentCompiler.compileRuntime3412(input,token).adsJs,
    old=previousCompiler.compileRuntime3411(previous,previousToken).adsJs;
  const before=redrawProbe(old,{owned:false}),after=redrawProbe(current,{owned:true,locks:projection==='native'});
  assert.deepEqual(before.requests,[before.oldSlot],'3.41.1 loses the replacement BTF on the same Automatic path');
  assert.deepEqual(after.requests,[after.oldSlot,after.newSlot],'each current physical host gets one initial handoff');
  const thresholdBefore=recoverThreshold(createE06Automatic.toString(),{demand:false}),
    thresholdAfter=recoverThreshold(emittedFunction(current,'createAutomaticLazy3412'),{demand:false});
  assert.deepEqual(thresholdBefore.f.gam,[thresholdBefore.healthy.slot],'e06 native threshold state reproduces the actual browser failure');
  assert.deepEqual(thresholdAfter.f.gam,[thresholdAfter.healthy.slot,thresholdAfter.blocked.slot],'actual emitted controller recovers one current initial and preserves the healthy peer');
  for(const scenario of [{},{duringTargeting:true},{waitingConsent:true}]){
    const legacy=settledReadinessProbe(old,scenario),fresh=settledReadinessProbe(current,scenario);
    assert.deepEqual(legacy.gam,[],'the old readiness path permanently claims a refused current initial');
    assert.deepEqual(fresh.before,[]);assert.deepEqual(fresh.gam,[fresh.row.slot],'a settled refusal recovers the same physical generation once');
    if(scenario.waitingConsent)assert.equal(fresh.whileWaiting,0,'waiting consent does not rearm an unsettled attempt');
  }
  if(projection==='native'){
    const legacy=fullFetchProbe(old),fresh=fullFetchProbe(current);
    assert.equal(legacy.requests.length,1,'3.41.1 generic in-flight lock loses the replacement');
    assert.equal(fresh.requests.length,2,'replacement initial owns a new request while old completion is pending');
    assert.equal(fresh.afterRetired.lock,fresh.currentLock,'old completion cannot clear the new physical lock');
    assert.deepEqual(fresh.afterRetired.gam,[fresh.peer]);
    assert.deepEqual(fresh.afterRetired.targeting,[[fresh.peer]],'old completion cannot target the replacement');
    assert.deepEqual(fresh.gam,[fresh.peer,fresh.next]);assert.deepEqual(fresh.counts,{});
    const queued=fullFetchProbe(current,{queued:true});
    assert.deepEqual(queued.afterRetired.gam,[queued.peer],'queued native dispatch filters a newly retired generation');
    assert.deepEqual(queued.afterRetired.targeting,[[queued.peer]]);
    assert.deepEqual(queued.gam,[queued.peer,queued.next]);
  }
  assert.deepEqual(snapshot,original);
});

test('actual pure GAM-only compilation preserves the frozen 3.40.1 program apart from its selected version',async()=>{
  const [{descriptor},currentInput,{compileRuntime3412},{compileRuntime3401},{bidCacheSite}]=await Promise.all([
    import('../../.generated/runtime-3412-manifest.mjs'),import('../../worker/runtime-3412/snapshot.mjs'),
    import('../../worker/runtime-3412/compiler.mjs'),import('../../worker/runtime-3401/compiler.mjs'),import('./bid-cache323-site.mjs'),
  ]);
  const snapshot=bidCacheSite(),config=JSON.parse(snapshot.config.config_json);config.enablePrebid=false;snapshot.config.config_json=JSON.stringify(config);
  const input=currentInput.previewInput(snapshot,descriptor,'20261223_120000'),prepared=currentInput.compilationInput3412(input);
  assert.equal(prepared.mode.projection,'gam-only');
  const current=compileRuntime3412(input).adsJs,baseline=compileRuntime3401(prepared.input).adsJs;
  assert.equal(current.replace('"ad-runtime-3.41.2"','"ad-runtime-3.40.1"'),baseline);
  assert(!current.includes('createAutomaticLazy3412'));
});
