import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {descriptor as parent} from '../../.generated/runtime-3353-manifest.mjs';
import {previewInput} from '../../worker/runtime-3354/snapshot.mjs';
import {compileRuntime3354} from '../../worker/runtime-3354/compiler.mjs';
import {previewInput as baselineInput} from '../../worker/runtime-3353/snapshot.mjs';
import {compileRuntime3353} from '../../worker/runtime-3353/compiler.mjs';
import {runtime3353Source} from '../../scripts/prepare-runtime3353.mjs';
import {runtime3354Source,sourceFiles} from '../../scripts/prepare-runtime3354.mjs';
const descriptor={...parent,id:'ad-runtime-3.35.4',version:'3.35.4'},site=bidCacheSite({cache:{enabled:false,maxBidAgeSeconds:60}});
const source=compileRuntime3354(previewInput(site,descriptor,'20261211_120000')).adsJs,baselineSource=compileRuntime3353(baselineInput(site,parent,'20261211_120000')).adsJs;
function functionSource(program,name){const matches=[];(function walk(node){if(!node||typeof node!=='object')return;if(node.type==='FunctionDeclaration'&&node.id?.name===name)matches.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);})(parse(program,{ecmaVersion:2015}));assert.equal(matches.length,1);return program.slice(matches[0].start,matches[0].end);}
const kernelSource=functionSource(source,'createAdLifecycle'),baselineKernelSource=functionSource(baselineSource,'createAdLifecycle'),metricsSource=functionSource(source,'createAdRequestMetrics');
function harness({prebid=false,defer=false,foreign=false,lazy={enabled:false},refresh={},ready=true,nativeDelay=0,baseline=false,deadline=1500,type='ATF',sticky=false}={}){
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
  return {observers,metricsCalls,wireLabels,observerChange:()=>observers.filter(o=>o.active).forEach(o=>o.callback([])),clock:()=>now-100000,restored,setDelay:value=>{nativeDelay=value;},win,doc,api:owner.api,owner,engine,hooks,requests,prefetches,destroyed,signals,elements,timers,emit,advance,begin,register,dispatch,consent:value=>{consent=value;metrics.consent(value,++consentEpoch);},visibility:hidden=>{doc.hidden=hidden;doc.visibilityState=hidden?'hidden':'visible';documentListeners.get('visibilitychange')?.();}};
}

for(const [name,options]of[['ATF',{type:'ATF'}],['BTF',{type:'BTF'}],['lazy',{type:'BTF',lazy:{enabled:true,fetchMarginPx:500,renderMarginPx:200}}]])test(name+' hidden ancestor defers demand and reveal resumes once',()=>{
 const h=harness(options),page=h.begin(),row=h.register(page);row.node.parentElement={nodeType:1,style:{display:'none'}};h.advance(10000);assert.equal(h.requests.length,0);row.node.parentElement.style.display='block';h.observerChange();h.advance(1000);assert.equal(h.requests.length,1);
});
test('frozen3353 before-control still reproduces hidden ATF demand',()=>{const h=harness({baseline:true}),page=h.begin(),row=h.register(page);row.node.parentElement={nodeType:1,style:{display:'none'}};h.advance(1000);assert.equal(h.requests.length,1);});
test('no client rect or zero width blocks, genuine positive-width zero height stays eligible',()=>{
 for(const variant of['no-box','zero-width','zero-height']){const h=harness(),page=h.begin(),row=h.register(page);if(variant==='no-box')row.node.layout=false;if(variant==='zero-width')row.node.width=0;if(variant==='zero-height')row.node.height=0;h.advance(1000);assert.equal(h.requests.length,variant==='zero-height'?1:0,variant);}
});
test('sticky owns its pre-fill hidden presentation but not a hidden publisher parent',()=>{
 const h=harness({sticky:true,type:'BTF'}),page=h.begin(),row=h.register(page);row.node.style.visibility='hidden';h.advance(1000);assert.equal(h.requests.length,0,'explicit inline hiding wins');delete row.node.style.visibility;const parent={nodeType:1,style:{visibility:'hidden'}};row.node.parentElement=parent;h.observerChange();h.advance(1000);assert.equal(h.requests.length,0);parent.style.visibility='visible';h.observerChange();h.advance(1000);assert.equal(h.requests.length,1);
});
test('wrapper-owned hidden empty Sticky remains eligible for its existing empty retry',()=>{
 const h=harness({sticky:true,type:'BTF'}),page=h.begin(),row=h.register(page);row.node.computedStyle={visibility:'hidden'};h.advance(0);assert.equal(h.requests.length,1);h.emit('slotRenderEnded',h.requests[0].slots[0],{isEmpty:true,size:null});h.advance(31000);assert.equal(h.requests.length,1);assert.equal(h.owner.refreshCode('P1'),true);assert.equal(h.requests.length,2);
});
test('a visibly reserved empty Sticky retains normal visibility refresh',()=>{const h=harness({sticky:true,type:'BTF'}),page=h.begin();h.register(page);h.advance(0);h.emit('slotRenderEnded',h.requests[0].slots[0],{isEmpty:true,size:null});h.advance(31000);assert.equal(h.requests.length,2);});
test('hidden in-flight auction loses its lease and cannot dispatch after reveal',()=>{
 const h=harness({defer:true}),page=h.begin(),row=h.register(page);h.advance(0);assert.equal(h.requests.length,1);const old=h.requests[0];row.node.parentElement={nodeType:1,style:{display:'none'}};h.observerChange();assert(h.destroyed.includes(old.slots[0]));assert.equal(h.dispatch(old),false);row.node.parentElement.style.display='block';h.observerChange();h.advance(500);assert.equal(h.requests.length,2);assert.notEqual(h.requests[1].slots[0],old.slots[0]);
});
test('hidden native queued slot is destroyed before delayed acknowledgement',()=>{
 const h=harness({nativeDelay:2000}),page=h.begin(),row=h.register(page);h.advance(100);const old=h.requests[0].slots[0];row.node.parentElement={nodeType:1,style:{display:'none'}};h.observerChange();h.advance(2500);assert(h.destroyed.includes(old));assert.equal(h.api.inspect().totals.requests,0);row.node.parentElement.style.display='block';h.observerChange();h.advance(2500);assert.equal(h.api.inspect().totals.requests,1);assert.equal(h.requests.length,2);
});
for(const [delay,label]of[[800,'500_999'],[1499,'1000_1499'],[1500,'timeout'],[62000,'timeout']])test('CMP actual waiting '+delay+'ms yields '+label+' without early services/demand',()=>{
 const h=harness({ready:false,deadline:1500}),page=h.begin();h.register(page);h.advance(0);assert.equal(h.win.__ADS_GPT_SERVICES_ENABLED,undefined);h.advance(delay);assert.equal(h.requests.length,0);h.consent(true);h.advance(500);assert.equal(h.wireLabels[0].aq_consent_wait,label);assert.equal(h.requests.length,1);
});
test('frozen3353 before-control misses the lifecycle CMP episode',()=>{const h=harness({ready:false,baseline:true}),page=h.begin();h.register(page);h.advance(10000);h.consent(true);h.advance(500);assert.equal(h.wireLabels[0].aq_consent_wait,'lt_500');});
test('business and hidden-only waiting do not turn a ready CMP into delay',()=>{
 for(const hidden of[false,true]){const h=harness({ready:false}),page=h.begin('A',{},hidden),row=h.register(page);if(hidden)row.node.parentElement={nodeType:1,style:{display:'none'}};h.advance(4000);h.consent(true);h.advance(5000);if(hidden){row.node.parentElement.style.display='block';h.observerChange();}else h.api.setSignals(page,{keywords:{},signalsReady:true});h.advance(1000);assert.equal(h.wireLabels[0].aq_consent_wait,'lt_500');}
});
test('ready decision is fixed before later library work and ready-to-ready identity updates',()=>{const h=harness({defer:true}),page=h.begin();h.register(page);h.advance(0);h.advance(10000);h.consent(true);h.advance(500);h.dispatch(h.requests[0]);assert.equal(h.wireLabels[0].aq_consent_wait,'lt_500');});
test('idle status is deduplicated; new subscriber, stall and resource transitions still publish',()=>{
 const h=harness(),rows=[],other=[],page=h.begin(),row=h.register(page),stop=h.api.subscribeStatus(state=>rows.push(state));h.advance(1000);assert(rows.length>0);rows.length=0;h.advance(10000);assert.equal(rows.length,0);const stopOther=h.api.subscribeStatus(state=>other.push(state));h.advance(0);assert.equal(other.length,1);assert.equal(rows.length,0);h.api.disposeSlot(row.handle);h.advance(500);assert.equal(other.at(-1).resources.activeSlots,0);assert.equal(other.at(-1).resources.observedElements,0);stop();stopOther();const count=other.length;h.advance(1000);assert.equal(other.length,count);
 const pending=harness(),pendingRows=[],p=pending.begin('A',{},false);pending.api.subscribeStatus(state=>pendingRows.push(state));pending.advance(5000);assert.equal(pendingRows.length,1);pending.advance(6000);assert.equal(pendingRows.length,2);assert.equal(pendingRows.at(-1).stalled,true);pending.api.setSignals(p,{keywords:{},signalsReady:true});pending.advance(1000);assert.equal(pendingRows.at(-1).phase,'ready');
});
test('one hundred mount/dispose cycles leave no geometry observer or status callback retention',()=>{
 const h=harness(),rows=[];for(let i=0;i<100;i++){const page=h.begin(String(i)),row=h.register(page),stop=h.api.subscribeStatus(state=>rows.push(state));h.advance(0);h.api.disposeSlot(row.handle);row.node.isConnected=false;h.api.disposePage(page);stop();h.advance(0);}assert.equal(h.api.inspect().resources.activeSlots,0);assert.equal(h.api.inspect().resources.observedElements,0);assert.equal(h.observers.filter(o=>o.active).length,0);const count=rows.length;h.advance(20000);assert.equal(rows.length,count);
});
test('keyword error spelling and immutable3353 source closure are preserved in their correct versions',async()=>{
 const h=harness();assert.throws(()=>h.begin('A',{bad:[]}),/Keyword values need 1–32 entries\./);assert(baselineSource.includes('Keyword values need1–32 entries.'));const root=new URL('../..',import.meta.url).pathname;assert.equal((await runtime3353Source(root)).codeSha256,'90c0dc17699210254fa3b779b6191263ab9361615ab5e543c6417c7d8e6754e9');assert.equal(sourceFiles.length,334);assert.equal((await runtime3354Source(root)).components.length,335);
});
