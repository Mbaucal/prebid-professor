import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {descriptor as parent} from '../../.generated/runtime-3351-manifest.mjs';
import {previewInput} from '../../worker/runtime-3352/snapshot.mjs';
import {compileRuntime3352} from '../../worker/runtime-3352/compiler.mjs';
import {runtime3351Source} from '../../scripts/prepare-runtime3351.mjs';
import {runtime3352Source,sourceFiles} from '../../scripts/prepare-runtime3352.mjs';
const descriptor={...parent,id:'ad-runtime-3.35.2',version:'3.35.2'};
const source=compileRuntime3352(previewInput(bidCacheSite({cache:{enabled:false,maxBidAgeSeconds:60}}),descriptor,'20261211_120000')).adsJs;
const matches=[];(function walk(node){if(!node||typeof node!=='object')return;if(node.type==='FunctionDeclaration'&&node.id?.name==='createAdLifecycle')matches.push(node);for(const item of Object.values(node))if(Array.isArray(item))item.forEach(walk);else if(item&&typeof item==='object')walk(item);})(parse(source,{ecmaVersion:2015}));assert.equal(matches.length,1);const kernelSource=source.slice(matches[0].start,matches[0].end);
function harness({prebid=false,defer=false,foreign=false,lazy={enabled:false},refresh={},ready=true,nativeDelay=0}={}){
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
  const hooks={},restored=[];function emit(type,slot,extra={}){for(const callback of events.get(type)||[])callback({slot,...extra});}
  const engine={hasPrebid:prebid,unit:id=>({id,type:'ATF'}),consent:()=>({ready:consent,phase:consent?'decision-ready':'cmp-missing'}),resources:()=>({cmpTimers:consent?0:1,activeTimers:consent?0:1}),sizes:()=>true,
    lazyRule:()=>lazy,refreshRule:()=>({enabled:true,minSeconds:30,minGapSeconds:0,minViewPct:50,exitViewPct:10,accumulateViewTime:true,maxRefreshes:20,...refresh}),pauseRefresh:()=>false,
    define:(nodes,done)=>{for(const node of nodes){const slot={id:node.id,getSlotElementId:()=>node.id};owner.defined(slot,node.id,node);}done();},defined:()=>{},signals:values=>signals.push(structuredClone(values)),invalidate:()=>{},
    retire:(id,slot)=>{hooks.retire?.(id,slot);},captureState:id=>({id}),restoreInstance:(previous,slot,id,count,lastSent,saved)=>restored.push({previous,slot,id,count,lastSent,saved}),rendered:()=>{},viewable:()=>{},
    request:(slots,token,automatic,complete,preloaded)=>{const entry={slots,token,automatic,complete,preloaded};requests.push(entry);if(!defer)dispatch(entry);},
    prefetch:(slot,token,complete)=>{prefetches.push({slot,token,complete});},
  };
  function dispatch(entry){if(!owner.valid(entry.token)){entry.complete(false);return false;}entry.options=owner.nativeOptions(entry.token);if(hooks.failNative){hooks.failNative=false;owner.submissionFailed(entry.token);entry.complete(false);return false;}var acknowledge=function(){for(const slot of entry.slots){if(destroyed.includes(slot))continue;emit('slotRequested',slot);emit('slotRenderEnded',slot,{isEmpty:false,size:[300,250]});}};if(nativeDelay)win.setTimeout(acknowledge,nativeDelay);else acknowledge();entry.complete(true);return true;}

  const Clock=class extends Date{static now(){return now;}};
  const create=vm.runInNewContext('('+kernelSource+')',{Date:Clock,Map,Set,Object,Array,Infinity,TypeError,Error,Number,String,JSON});
  owner=create(win,{siteId:'synthetic',capabilities:['full-demand-engine']},engine);
  function element(id='P1',top=0){const node={id,nodeType:1,ownerDocument:doc,isConnected:true,style:{},top,getBoundingClientRect(){return {top:this.top,bottom:this.top+250,left:0,right:300,width:300,height:250};}};elements.push(node);return node;}
  function advance(duration=0){const until=now+duration;let count=0;while(true){const row=[...timers].filter(([,item])=>item.at<=until).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!row)break;assert(++count<10000,'Timer loop');now=row[1].at;timers.delete(row[0]);row[1].callback();}now=until;}
  function begin(key='A',keywords={},signalsReady=true){return owner.api.beginPage({key,keywords,signalsReady});}
  function register(page,id='P1',top=0){const node=element(id,top),handle=owner.api.registerSlot(page,{id,element:node});return {node,handle};}
  return {restored,setDelay:value=>{nativeDelay=value;},win,doc,api:owner.api,owner,engine,hooks,requests,prefetches,destroyed,signals,elements,timers,emit,advance,begin,register,dispatch,consent:value=>{consent=value;},visibility:hidden=>{doc.hidden=hidden;doc.visibilityState=hidden?'hidden':'visible';documentListeners.get('visibilitychange')?.();}};
}

test('delayed native acknowledgement owns one initial submission',()=>{
  const h=harness({nativeDelay:2000}),page=h.begin();h.register(page);h.advance(1900);assert.equal(h.requests.length,1);assert.equal(h.api.inspect().totals.requests,0);assert.equal(h.api.inspect().resources.pendingNativeRequests,1);
  h.advance(1000);assert.equal(h.requests.length,1);assert.equal(h.api.inspect().totals.requests,1);assert.equal(h.api.inspect().resources.pendingNativeRequests,0);
});
test('synchronous native acknowledgement cannot be overwritten by completion',()=>{
  const h=harness(),page=h.begin();h.register(page);h.advance();assert.equal(h.api.inspect().totals.requests,1);assert.equal(h.api.inspect().resources.pendingNativeRequests,0);h.advance(31000);assert.equal(h.requests.length,2);
});
test('delayed automatic refresh is submitted only once before acknowledgement',()=>{
  const h=harness(),page=h.begin();h.register(page);h.advance();h.setDelay(2000);h.advance(31500);assert.equal(h.requests.length,2);assert.equal(h.api.inspect().totals.requests,1);h.advance(2000);assert.equal(h.requests.length,2);assert.equal(h.api.inspect().totals.requests,2);
});
test('an absent native acknowledgement never becomes a polling retry',()=>{
  const h=harness({nativeDelay:300000}),page=h.begin();h.register(page);h.advance(90000);assert.equal(h.requests.length,1);assert.equal(h.api.inspect().totals.requests,0);
});
test('explicit native failure releases its own attempt and can recover',()=>{
  const h=harness(),page=h.begin();h.hooks.failNative=true;h.register(page);h.advance();assert.equal(h.requests.length,1);assert.equal(h.api.inspect().totals.requests,0);h.advance(1500);assert.equal(h.requests.length,2);assert.equal(h.api.inspect().totals.requests,1);
});
test('new signals retire an unacknowledged slot until the current decision is ready',()=>{
  const h=harness({nativeDelay:2000}),page=h.begin();h.register(page);h.advance(100);const old=h.requests[0].slots[0];h.api.setSignals(page,{keywords:{mode:'promo'},signalsReady:false});h.advance(3000);assert(h.destroyed.includes(old));assert.equal(h.api.inspect().totals.requests,0);assert.equal(h.requests.length,1);
  h.api.setSignals(page,{keywords:{mode:'promo'},signalsReady:true});h.advance(2500);assert.equal(h.requests.length,2);assert.notEqual(h.requests[1].slots[0],old);assert.equal(h.api.inspect().totals.requests,1);
});
test('signal rotation preserves existing logical refresh counts and caps',()=>{
  const h=harness({refresh:{maxRefreshes:1}}),page=h.begin();h.register(page);h.advance();h.setDelay(2000);h.advance(31000);assert.equal(h.requests.length,2);const old=h.requests[1].slots[0];h.api.setSignals(page,{keywords:{mode:'changed'},signalsReady:true});h.advance(3500);assert(h.destroyed.includes(old));assert.equal(h.api.inspect().totals.requests,2);assert.equal(h.restored[0].count,1);h.advance(60000);assert.equal(h.requests.length,3);
});
test('route replacement and same-ID remount cannot acknowledge an old slot',()=>{
  const h=harness({nativeDelay:2000}),page=h.begin(),a=h.register(page);h.advance(100);a.node.isConnected=false;const next=h.begin('B');h.register(next);h.advance(3000);assert.equal(h.requests.length,2);assert.equal(h.api.inspect().totals.requests,1);
});
test('new source closes over immutable3351 with a separate literal source list',async()=>{
  const root=new URL('../..',import.meta.url).pathname;assert.equal((await runtime3351Source(root)).codeSha256,'efb2efc39a1c573c3e9b58e0026d827d758b2a1a441ca88b601689926109aa2c');assert.equal(sourceFiles.length,318);assert.equal(new Set(sourceFiles).size,318);assert.equal((await runtime3352Source(root)).components.length,319);assert(source.includes('runtimeVersion:"3.35.2"'));
});
