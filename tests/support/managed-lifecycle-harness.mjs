import vm from 'node:vm';
import assert from 'node:assert/strict';
import {parse} from 'acorn';

export function functionSource(program,name){const matches=[];(function walk(node){if(!node||typeof node!=='object')return;if(node.type==='FunctionDeclaration'&&node.id?.name===name)matches.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);})(parse(program,{ecmaVersion:2015}));assert.equal(matches.length,1);return program.slice(matches[0].start,matches[0].end);}
export function managedHarness(source, baselineSource = source) {
const kernelSource=functionSource(source,'createAdLifecycle'),baselineKernelSource=functionSource(baselineSource,'createAdLifecycle'),metricsSource=functionSource(source,'createAdRequestMetrics');
return function harness({prebid=false,defer=false,foreign=false,lazy={enabled:false},refresh={},ready=true,nativeDelay=0,baseline=false,deadline=1500,type='ATF',sticky=false}={}){
  let now=100000,serial=0,owner,consent=ready,consentEpoch=0;const timers=new Map(),elements=[],events=new Map(),requests=[],prefetches=[],destroyed=[],signals=[],observers=[],metricsCalls=[],wireLabels=[];let metrics;
  const documentListeners=new Map(),windowListeners=new Map();
  const doc={visibilityState:'visible',hidden:false,documentElement:{clientWidth:1200,clientHeight:800,contains:element=>elements.includes(element)&&element.isConnected},
    getElementById:id=>elements.find(element=>element.id===id&&element.isConnected)||null,querySelectorAll:()=>elements.filter(element=>element.isConnected),
    addEventListener:(type,callback)=>documentListeners.set(type,callback)};
  const service={addEventListener:(type,callback)=>{if(!events.has(type))events.set(type,new Set());events.get(type).add(callback);}};
  let gptConfig={};const win={document:doc,innerWidth:1200,innerHeight:800,getComputedStyle:node=>node.computedStyle||node.style||{},performance:{now:()=>now-100000},MutationObserver:class{constructor(callback){this.callback=callback;this.active=false;observers.push(this);}observe(){this.active=true;}disconnect(){this.active=false;}},
    setTimeout:(callback,delay=0)=>{const id=++serial;timers.set(id,{callback,at:now+delay});return id;},clearTimeout:id=>timers.delete(id),
    addEventListener:(type,callback)=>windowListeners.set(type,callback),
    googletag:{pubadsReady:foreign,pubads:()=>service,setConfig:value=>{gptConfig={...gptConfig,...value};},getConfig:key=>({[key]:gptConfig[key]}),destroySlots:slots=>{destroyed.push(...slots);hooks.destroy?.(slots);}}};
  const hooks={},restored=[];function emit(type,slot,extra={}){for(const callback of events.get(type)||[])callback({slot,...extra});}
  const engine={hasPrebid:prebid,unit:id=>({id,type}),services:()=>{win.__ADS_GPT_SERVICES_ENABLED=true;},consentWait:flag=>{metricsCalls.push({at:now-100000,ready:flag});metrics.enter(flag);},documentDemand:()=>false,special:()=>({sticky,closed:false}),consent:()=>({ready:consent,phase:consent?'decision-ready':'cmp-missing'}),resources:()=>({cmpTimers:consent?0:1,activeTimers:consent?0:1}),sizes:()=>true,
    lazyRule:()=>lazy,refreshRule:()=>({enabled:true,minSeconds:30,minGapSeconds:0,minViewPct:50,exitViewPct:10,accumulateViewTime:true,maxRefreshes:20,...refresh}),pauseRefresh:()=>false,
    define:(nodes,done)=>{for(const node of nodes){const slot={id:node.id,getSlotElementId:()=>node.id};owner.defined(slot,node.id,node);}done();},defined:()=>{},signals:values=>signals.push(structuredClone(values)),invalidate:()=>{},
    retire:(id,slot)=>{hooks.retire?.(id,slot);},captureState:id=>({id}),restoreInstance:(previous,slot,id,count,lastSent,saved)=>restored.push({previous,slot,id,count,lastSent,saved}),rendered:()=>{},viewable:()=>{},
    request:(slots,token,automatic,complete,preloaded)=>{const entry={slots,token,automatic,complete,preloaded};requests.push(entry);if(!defer)dispatch(entry);},
    prefetch:(slot,token,complete)=>{prefetches.push({slot,token,complete});},
  };
  function dispatch(entry){metrics.enter(consent);if(!owner.valid(entry.token)){entry.complete(false);return false;}entry.options=owner.nativeOptions(entry.token);if(hooks.failNative){hooks.failNative=false;owner.submissionFailed(entry.token);entry.complete(false);return false;}const marker=metrics.before(service,entry.slots);metrics.commit(marker);wireLabels.push({...gptConfig.targeting});var acknowledge=function(){for(const slot of entry.slots){if(destroyed.includes(slot))continue;emit('slotRequested',slot);emit('slotRenderEnded',slot,{isEmpty:false,size:[300,250]});}};if(nativeDelay)win.setTimeout(acknowledge,nativeDelay);else acknowledge();entry.complete(true);return true;}

  const Clock=class extends Date{static now(){return now;}};
  metrics=vm.runInNewContext('('+metricsSource+')',{Date:Clock,Map,Set,Object,Array,Number,String,JSON,WeakMap,WeakRef})(win,{prebid:()=>false,code:slot=>slot.id,consentDeadline:()=>deadline});metrics.consent(consent,0);
  const create=vm.runInNewContext('('+(baseline?baselineKernelSource:kernelSource)+')',{Date:Clock,Map,Set,Object,Array,Infinity,TypeError,Error,Number,String,JSON});
  owner=create(win,{siteId:'synthetic',capabilities:['full-demand-engine']},engine);
  function element(id='P1',top=0){const node={id,nodeType:1,ownerDocument:doc,isConnected:true,style:{},top,width:300,height:250,parentElement:null,getClientRects(){return this.layout===false?[]:[this.getBoundingClientRect()];},getBoundingClientRect(){return {top:this.top,bottom:this.top+this.height,left:0,right:this.width,width:this.width,height:this.height};}};elements.push(node);return node;}
  function advance(duration=0){const until=now+duration;let count=0;while(true){const row=[...timers].filter(([,item])=>item.at<=until).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!row)break;assert(++count<10000,'Timer loop');now=row[1].at;timers.delete(row[0]);row[1].callback();}now=until;}
  function begin(key='A',keywords={},signalsReady=true){return owner.api.beginPage({key,keywords,signalsReady});}
  function register(page,id='P1',top=0){const node=element(id,top),handle=owner.api.registerSlot(page,{id,element:node});return {node,handle};}
  return {windowEvent:(type,event)=>windowListeners.get(type)?.(event),observers,metricsCalls,wireLabels,observerChange:()=>observers.filter(o=>o.active).forEach(o=>o.callback([])),clock:()=>now-100000,restored,setDelay:value=>{nativeDelay=value;},win,doc,api:owner.api,owner,engine,hooks,requests,prefetches,destroyed,signals,elements,timers,emit,advance,begin,register,dispatch,consent:value=>{consent=value;metrics.consent(value,++consentEpoch);},visibility:hidden=>{doc.hidden=hidden;doc.visibilityState=hidden?'hidden':'visible';documentListeners.get('visibilitychange')?.();}};
};
}
