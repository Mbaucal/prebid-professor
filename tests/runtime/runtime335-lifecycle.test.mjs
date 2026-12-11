import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {createAdLifecycle} from '../../worker/runtime-335/browser-lifecycle.mjs';

function harness({prebid=false,defer=false,foreign=false,lazy={enabled:false},refresh={},ready=true}={}){
  let now=100000,serial=0,owner,consent=ready;const timers=new Map(),elements=[],events=new Map(),requests=[],prefetches=[],destroyed=[],signals=[];
  const documentListeners=new Map(),windowListeners=new Map();
  const doc={visibilityState:'visible',hidden:false,documentElement:{clientWidth:1200,clientHeight:800,contains:element=>elements.includes(element)&&element.isConnected},
    getElementById:id=>elements.find(element=>element.id===id&&element.isConnected)||null,querySelectorAll:()=>elements.filter(element=>element.isConnected),
    addEventListener:(type,callback)=>documentListeners.set(type,callback)};
  const service={addEventListener:(type,callback)=>{if(!events.has(type))events.set(type,new Set());events.get(type).add(callback);}};
  let gptConfig={};const win={document:doc,innerWidth:1200,innerHeight:800,getComputedStyle:node=>node.style||{},
    setTimeout:(callback,delay=0)=>{const id=++serial;timers.set(id,{callback,at:now+delay});return id;},clearTimeout:id=>timers.delete(id),
    addEventListener:(type,callback)=>windowListeners.set(type,callback),
    googletag:{pubadsReady:foreign,pubads:()=>service,setConfig:value=>{gptConfig={...gptConfig,...value};},getConfig:key=>({[key]:gptConfig[key]}),destroySlots:slots=>{destroyed.push(...slots);hooks.destroy?.(slots);}}};
  const hooks={};function emit(type,slot,extra={}){for(const callback of events.get(type)||[])callback({slot,...extra});}
  const engine={hasPrebid:prebid,unit:id=>({id,type:'ATF'}),consent:()=>({ready:consent,phase:consent?'decision-ready':'cmp-missing'}),resources:()=>({cmpTimers:consent?0:1,activeTimers:consent?0:1}),sizes:()=>true,
    lazyRule:()=>lazy,refreshRule:()=>({enabled:true,minSeconds:30,minGapSeconds:0,minViewPct:50,exitViewPct:10,accumulateViewTime:true,maxRefreshes:20,...refresh}),pauseRefresh:()=>false,
    define:(nodes,done)=>{for(const node of nodes){const slot={id:node.id,getSlotElementId:()=>node.id};owner.defined(slot,node.id,node);}done();},defined:()=>{},signals:values=>signals.push(structuredClone(values)),invalidate:()=>{},
    retire:(id,slot)=>{hooks.retire?.(id,slot);},rendered:()=>{},viewable:()=>{},
    request:(slots,token,automatic,complete,preloaded)=>{const entry={slots,token,automatic,complete,preloaded};requests.push(entry);if(!defer)dispatch(entry);},
    prefetch:(slot,token,complete)=>{prefetches.push({slot,token,complete});},
  };
  function dispatch(entry){if(!owner.valid(entry.token)){entry.complete(false);return false;}entry.options=owner.nativeOptions(entry.token);for(const slot of entry.slots){emit('slotRequested',slot);emit('slotRenderEnded',slot,{isEmpty:false,size:[300,250]});}entry.complete(true);return true;}
  const Clock=class extends Date{static now(){return now;}};
  const create=vm.runInNewContext('('+createAdLifecycle.toString()+')',{Date:Clock,Map,Set,Object,Array,Infinity,TypeError,Error,Number,String,JSON});
  owner=create(win,{siteId:'synthetic',capabilities:['full-demand-engine']},engine);
  function element(id='P1',top=0){const node={id,nodeType:1,ownerDocument:doc,isConnected:true,style:{},top,getBoundingClientRect(){return {top:this.top,bottom:this.top+250,left:0,right:300,width:300,height:250};}};elements.push(node);return node;}
  function advance(duration=0){const until=now+duration;let count=0;while(true){const row=[...timers].filter(([,item])=>item.at<=until).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!row)break;assert(++count<10000,'Timer loop');now=row[1].at;timers.delete(row[0]);row[1].callback();}now=until;}
  function begin(key='A',keywords={},signalsReady=true){return owner.api.beginPage({key,keywords,signalsReady});}
  function register(page,id='P1',top=0){const node=element(id,top),handle=owner.api.registerSlot(page,{id,element:node});return {node,handle};}
  return {win,doc,api:owner.api,owner,engine,hooks,requests,prefetches,destroyed,signals,elements,timers,emit,advance,begin,register,dispatch,consent:value=>{consent=value;},visibility:hidden=>{doc.hidden=hidden;doc.visibilityState=hidden?'hidden':'visible';documentListeners.get('visibilitychange')?.();}};
}

test('signals and CMP are independent gates, with observable stalled status',()=>{
  const h=harness({ready:false}),page=h.begin('A',{},false);h.register(page);let latest;const stop=h.api.subscribeStatus(state=>{latest=state;});assert.equal(latest,undefined,'status delivery must not be reentrant');h.advance(11000);
  assert.equal(h.requests.length,0);assert.equal(latest.phase,'signals-pending');assert.equal(latest.stalled,true);assert.equal(latest.resources.cmpTimers,1);
  h.api.setSignals(page,{keywords:{mode:'normal'},signalsReady:true});h.advance(500);assert.equal(h.requests.length,0);h.consent(true);h.advance(500);assert.equal(h.requests.length,1);stop();
});
test('initial SRA batches are bounded to30 and retain one page correlator',()=>{
  const h=harness(),page=h.begin();for(let n=0;n<31;n++)h.register(page,'P'+n);h.advance();assert.deepEqual(h.requests.map(row=>row.slots.length),[30,1]);assert.deepEqual(h.requests.map(row=>row.options.changeCorrelator),[true,false]);
});
test('a new page starts a new correlator without reusing old slot instances',()=>{
  const h=harness(),a=h.begin(),first=h.register(a);h.advance();const old=h.requests[0].slots[0];first.node.isConnected=false;const b=h.begin('B');h.register(b);h.advance(500);assert.notEqual(h.requests[1].slots[0],old);assert.equal(h.requests[1].options.changeCorrelator,true);assert(h.destroyed.includes(old));
});
test('an old page auction cannot send on a replacement with the same ID',()=>{
  const h=harness({defer:true}),a=h.begin(),first=h.register(a);h.advance();first.node.isConnected=false;const b=h.begin('B');h.register(b);h.advance(500);assert.equal(h.requests.length,2);assert.equal(h.dispatch(h.requests[0]),false);assert.equal(h.dispatch(h.requests[1]),true);assert.equal(h.api.inspect().totals.requests,1);
});
test('an old slot cleanup never disposes a newer registration',()=>{
  const h=harness(),page=h.begin(),a=h.register(page);h.advance();h.api.disposeSlot(a.handle);a.node.isConnected=false;const b=h.register(page);h.advance();assert.equal(h.api.disposeSlot(a.handle),false);assert.equal(h.api.inspect().resources.activeSlots,1);assert.equal(h.api.disposeSlot(b.handle),true);
});
test('all old leases are revoked before external cleanup can remount',()=>{
  const h=harness(),a=h.begin(),first=h.register(a,'P1'),second=h.register(a,'P2');h.advance();let next;h.hooks.retire=()=>{if(next)return;assert.equal(h.api.inspect().resources.activeSlots,0);first.node.isConnected=false;second.node.isConnected=false;next=h.begin('C');h.register(next,'P1');h.register(next,'P2');};
  h.begin('B');h.advance();assert.equal(h.api.inspect().resources.activeSlots,2);assert.equal(h.api.setSignals(next,{keywords:{mode:'normal'},signalsReady:true}),true);
});
test('hidden wall time never satisfies visible dwell',()=>{
  const h=harness(),page=h.begin();h.register(page);h.advance(10000);h.visibility(true);h.advance(60000);assert.equal(h.requests.length,1);h.visibility(false);h.advance(19000);assert.equal(h.requests.length,1);h.advance(2000);assert.equal(h.requests.length,2);
});
test('GAM-only lazy fetch begins at fetch margin',()=>{
  const h=harness({lazy:{enabled:true,fetchMarginPx:600,renderMarginPx:0}}),page=h.begin();h.register(page,'P1',1300);h.advance();assert.equal(h.requests.length,1);
});
test('Prebid lazy prefetch waits for render while retaining inherited auction evidence',()=>{
  const h=harness({prebid:true,lazy:{enabled:true,fetchMarginPx:600,renderMarginPx:0}}),page=h.begin(),slot=h.register(page,'P1',1300);h.advance();assert.equal(h.prefetches.length,1);assert.equal(h.requests.length,0);h.prefetches[0].complete(true);h.advance();assert.equal(h.requests.length,0);slot.node.top=700;h.advance(250);assert.equal(h.requests.length,1);assert.equal(h.requests[0].preloaded,true);
});
test('pending prefetch after signals change cannot arm a new-mode dispatch',()=>{
  const h=harness({prebid:true,lazy:{enabled:true,fetchMarginPx:600,renderMarginPx:0}}),page=h.begin(),slot=h.register(page,'P1',1300);h.advance();h.api.setSignals(page,{keywords:{mode:'promo'},signalsReady:true});h.prefetches[0].complete(true);slot.node.top=700;h.advance(250);assert.equal(h.requests.length,1);assert.equal(h.requests[0].preloaded,false);
});
test('foreign preenabled GPT fails closed even with disableInitialLoad set',()=>{
  const h=harness({foreign:true}),page=h.begin();h.register(page);h.advance(1000);assert.equal(h.requests.length,0);assert.equal(h.api.inspect().phase,'failed');assert.equal(h.api.inspect().failure.code,'gpt-ownership-error');
});
test('inactive page registration returns null and duplicate IDs are rejected',()=>{
  const h=harness(),a=h.begin(),b=h.begin('B');assert.equal(h.api.registerSlot(a,{}),null);h.register(b);const node=h.elements[0];h.elements.push({...node});assert.throws(()=>h.api.registerSlot(b,{id:'P1',element:node}),/Duplicate/);
});
test('publisher inputs cannot replace reserved reporting or invoke array accessors',()=>{
  const h=harness();assert.throws(()=>h.begin('A',{aq_page_request:'first'}),/reserved/);let invoked=false;const list=[];Object.defineProperty(list,'0',{get(){invoked=true;return 'normal';},enumerable:true});assert.throws(()=>h.begin('A',{mode:list}),/accessors/);assert.equal(invoked,false);assert.throws(()=>h.begin('A',{mode:Infinity}),/finite/);
});
