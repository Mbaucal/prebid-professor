import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {parse} from 'acorn';
import {descriptor} from '../../.generated/runtime-333-manifest.mjs';
import {previewInput} from '../../worker/runtime-333/snapshot.mjs';
import {compileRuntime333} from '../../worker/runtime-333/compiler.mjs';
import {patchPublisher341,runtimeBody341} from '../../worker/runtime-341/publisher.mjs';
import {patchRefresh341} from '../../worker/runtime-341/refresh.mjs';
import {createReadiness341} from '../../worker/runtime-341/browser-readiness.mjs';
import {createAuctionOperations341} from '../../worker/runtime-341/browser-operations.mjs';
import {positionFixture} from '../support/position-runtime-fixture.mjs';

const refreshRule=enabled=>({enabled,minSeconds:30,minViewPct:70,exitViewPct:69,checkEveryMs:500,accumulateViewTime:true,minGapSeconds:30,maxRefreshes:20});
const programs=new Map();
function program(stickyOnly=false){
  if(programs.has(stickyOnly))return programs.get(stickyOnly);
  const snapshot=positionFixture(true),config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.sticky={bottomAdUnitId:'bottom',topAdUnitId:'',refreshSeconds:30};snapshot.config.config_json=JSON.stringify(config);
  snapshot.units.push({code:'bottom',type:'BTF',media_type:'banner',size_map_key:'display',enabled:1,sort_order:3});
  snapshot.rules.push({rule_key:'__DEFAULT__',rule_json:JSON.stringify({refresh:refreshRule(!stickyOnly)})});
  snapshot.rules.push({rule_key:'bottom',rule_json:JSON.stringify({refresh:refreshRule(true)})});
  const input=previewInput(snapshot,descriptor,'20261221_234000');
  Object.assign(input,{publisherBindings:Object.fromEntries(input.placementSignals.placements.map(row=>[row.code,{code:row.code,domId:'authored-'+row.code,gamPath:row.path}])),publisherCompatibility:{enabled:false},containerRecovery:{},layoutPolicies:{},conditionalCss:{},revenueOptimization:{units:{}}});
  const parent=patchPublisher341(compileRuntime333(input).adsJs,input),source=patchRefresh341(parent,input),body=runtimeBody341(source);
  const declaration=name=>{const rows=body.filter(node=>node.type==='FunctionDeclaration'&&node.id.name===name);assert.equal(rows.length,1,name);return source.slice(rows[0].start,rows[0].end);};
  const controller=body.find(node=>node.type==='VariableDeclaration'&&node.declarations.some(value=>value.id.name==='adRefresh340'));
  const helpers=['createGamPageRequestMarker','createGamReporting','getAdUnitRefreshRule'].map(declaration).join('\n');
  const result={source,parent,body,helpers,controller:source.slice(controller.start,controller.end)};programs.set(stickyOnly,result);return result;
}

// Real emitted reporting + real readiness/operations/refresh factories. CMP,
// clock, native requestBids and GPT effects are controlled local fixtures; they
// are not evidence that an arbitrary SDK or a live publisher is qualified.
function fixture({stickyOnly=false,start=true}={}){
  const compiled=program(stickyOnly);let time=0,sequence=0,lifecycleHooks;
  const jobs=new Map(),listeners=new Map(),hosts={},rules={},identities=new Map(),byNative=new Map(),bySlot=new Map(),targeting=new Map();
  const calls=[],requests=[],notes=[],cacheApplied=[],commits=[],cancelled=[],metrics={commits:0,rollbacks:0};
  const state={epoch:0,consent:false,sdkHold:false,sdkWait:[],fail:false,onNative:null};
  class Clock extends Date{static now(){return 1700000000000+time;}}
  const win={document:{},adSlots:{},innerWidth:1000,innerHeight:1000,getComputedStyle:node=>({opacity:'1',visibility:'visible',display:'block',overflowX:'visible',overflowY:'visible',...node.css})};
  const event=(name,value)=>{for(const fn of [...(listeners.get(name)||[])])fn(value);};
  const service={addEventListener(name,fn){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);},refresh(list,opts){
    assert.equal(opts,undefined,'private refresh token never reaches GPT');assert(list.length,'no implicit all-slot request');
    if(state.fail){state.fail=false;throw Error('synthetic-native-failure');}
    state.onNative?.(list);calls.push({at:time,ids:Array.from(list,slot=>slot.id),counts:Array.from(list,slot=>slot.getTargeting('refresh_count')[0])});
  }};
  const nativeEvents=new Map(),emitNative=(name,value)=>{for(const fn of [...(nativeEvents.get(name)||[])])fn(value);};
  const pb={onEvent(name,fn){if(!nativeEvents.has(name))nativeEvents.set(name,new Set());nativeEvents.get(name).add(fn);},offEvent:(name,fn)=>nativeEvents.get(name)?.delete(fn),getAdserverTargetingForAdUnitCode:code=>targeting.get(code)||{},requestBids(input){
    requests.push(input);emitNative('auctionInit',{auctionId:input.auctionId});emitNative('bidRequested',{auctionId:input.auctionId,bidderCode:'example',bids:(input.adUnits||[]).map(unit=>({adUnitCode:unit.code,bidId:input.auctionId+':'+unit.code}))});
  }};win.pbjs=pb;
  const identity={forSlot:slot=>bySlot.get(slot),forNative:code=>byNative.get(code),current:row=>!!(row&&!row.retired&&identities.get(row.logicalId)===row&&bySlot.get(row.slot)===row&&byNative.get(row.nativeId)===row&&row.host.isConnected)};
  const ctx={Object,Array,Number,JSON,Map,Set,WeakMap,WeakSet,Date:Clock,window:win,document:win.document,now:()=>time,pageActive:()=>!win.hidden,
    setTimeout:(cb,delay)=>{jobs.set(++sequence,{cb,at:time+Math.max(0,Number(delay)||0)});return sequence;},clearTimeout:id=>jobs.delete(id),
    googletag:{cmd:{push:fn=>fn()},pubads:()=>service},getAdUnitRuntimeRule:id=>({refresh:rules[id]}),getAdUnitTimeoutMs:()=>350,isMobile:()=>false,
    REFRESH_IN_VIEW_PCT:70,REFRESH_EXIT_PCT:69,MAX_REFRESHES_PER_SLOT:20,DWELL_MIN_VIEW_SEC:30,AD_OUTSTREAM:{disabledRefreshCodes:[]},
    STICKY_TARGET_ID:'bottom',adContainerSticky:id=>id==='bottom',clearStickyEmptyRetryTimer(){},clearStickyTimer(){},_sticky:{closed:false},
    _slotState:{},_refreshCounts:{},_adLastRefreshSentAt:{},_lastRefreshAt:{},_adRefreshPending:{},HAS_PREBID:true,BIDDERS:[{bidder:'example'}],
    slotHasCurrentViewportSizes:id=>!!hosts[id]&&!hosts[id].noSizes,
    _adLayoutReadiness:{requestable:slot=>!hosts[slot.id].blocked},
    _adPublisher:{element:id=>hosts[id],slotCode:slot=>slot.id,current:slot=>identity.current(bySlot.get(slot)),target(){},event:fn=>fn},
    applyImmediateTargeting(){},AD_PUBLISHER_SETTINGS:{enabled:false},
    createAdRequestMetrics:()=>({before(){return {};},commit(){metrics.commits++;},rollback(){metrics.rollbacks++;}}),
    adRevenueEvent:(id,reason,data)=>notes.push({id,reason,data}),
    adUnitFromCode:id=>{const row=identities.get(id);return row&&{code:row.nativeId,mediaTypes:{banner:{sizes:[[100,100]]}},bids:[{bidder:'example',params:{sspId:id+'-saved'}}]};},
  };
  win.setTimeout=ctx.setTimeout;win.clearTimeout=ctx.clearTimeout;
  vm.runInNewContext(compiled.helpers+'\n'+compiled.controller+'\n'+createReadiness341.toString()+'\n'+createAuctionOperations341.toString(),ctx);
  ctx._adOperations341=ctx.createAuctionOperations341(win,{identity,consent:()=>ctx._adReady?.snapshot().consent,
    eligible:slot=>!ctx.pageActive()?'inactive':!identity.current(bySlot.get(slot))?'retired':!ctx._adLayoutReadiness.requestable(slot)?'layout':ctx.adRefresh340.check(slot),
    context:(unit,row)=>({logicalId:row.logicalId,sizes:unit.mediaTypes,bids:unit.bids}),commit:slot=>commits.push(slot),
    cancel:(slot,reason,op)=>{cancelled.push({slot,reason});ctx.adRefresh340.cancel(slot,reason,op);},
  });
  ctx._adReady=ctx.createReadiness341(win,{operations:ctx._adOperations341,auctionId:()=> 'auction-'+(++sequence),
    sdk:{owns:value=>value===pb,ensure:()=>state.sdkHold?new Promise(resolve=>state.sdkWait.push(resolve)):Promise.resolve({status:'ready',pb}),snapshot:()=>({phase:'controlled-fixture'})},
    lifecycleFactory(_win,hooks){lifecycleHooks=hooks;return {start(){},validate:()=>state.consent,consume:()=>state.consent,snapshot:()=>({ready:state.consent,phase:state.consent?'decision-ready':'cmp-loading'})};},
    nativeCode:code=>identities.get(code)?.nativeId||code,code:slot=>slot.getSlotElementId(),nativeUnits:units=>units.filter(unit=>identity.current(byNative.get(unit.code))),
    auctionTimeout:{resolve:()=>({timeoutMs:350}),started:()=>({failsafeMs:800})},
    rawRequest:(value,input)=>ctx._gamReporting.request(value,input),rawDispatch:(value,list,settings)=>ctx._gamReporting.dispatch(value,list,settings),
    unit:code=>ctx.adUnitFromCode(byNative.get(code)?.logicalId),timeout:()=>350,alive:slot=>identity.current(bySlot.get(slot)),
    clear:slot=>{for(const key of [...slot.values.keys()])if(key.startsWith('hb_'))slot.values.delete(key);},apply:(slot,value)=>slot.setConfig({targeting:value}),
    cacheApplied:(code,values)=>cacheApplied.push({code,values}),
  });
  ctx._gamReporting=ctx.createGamReporting({owns:slot=>win.adSlots[slot.id]===slot,code:slot=>slot.getSlotElementId(),prebid:()=>true,pageRequestCountable:()=>true});
  if(start)ctx.adRefresh340.start();
  function decision(key='one'){state.consent=true;lifecycleHooks.accept({gdprApplies:true,cmpStatus:'loaded',eventStatus:'tcloaded',tcString:'synthetic-'+key},true);}
  decision();
  async function clock(ms=0){
    const end=time+ms;
    for(let turn=0;turn<1000;turn++){
      for(let micro=0;micro<5;micro++)await Promise.resolve();
      const next=[...jobs].sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next||next[1].at>end){time=end;return;}
      time=next[1].at;jobs.delete(next[0]);next[1].cb();
    }assert.fail('runaway clock');
  }
  function pct(id,value,notify=true){hosts[id].top=value-100;if(notify)event('slotVisibilityChanged',{slot:win.adSlots[id],inViewPercentage:value});}
  function render(id,metadata={}){ctx.adRefresh340.rendered({slot:win.adSlots[id],isEmpty:false,advertiserId:9,lineItemId:8,size:[100,100],...metadata});if(id==='bottom'&&!metadata.isEmpty)ctx.adRefresh340.sticky();}
  async function add(id='box',rule={},metadata={}){
    const values=new Map(),nativeId='native-'+id;
    const slot=win.adSlots[id]={id,values,getSlotElementId:()=>nativeId,getAdUnitPath:()=>'/123/saved/'+id,getTargeting:key=>values.get(key)||[],getResponseInformation(){return this.info;},setConfig({targeting}){
      for(const [key,value]of Object.entries(targeting)){if(value===null)values.delete(key);else values.set(key,[].concat(value));}
      if(targeting.refresh_count&&this.onStamp)this.onStamp();
    }};
    const host=hosts[id]={id:nativeId,isConnected:true,firstElementChild:{},top:0,left:0,querySelector:()=>null,getBoundingClientRect(){return {width:100,height:100,left:this.left,right:this.left+100,top:this.top,bottom:this.top+100};}};
    const row={logicalId:id,domId:'authored-'+id,nativeId,generation:1,slot,host,outer:{id:'authored-'+id}};identities.set(id,row);byNative.set(nativeId,row);bySlot.set(slot,row);
    rules[id]={...refreshRule(!stickyOnly||id==='bottom'),...rule};ctx._slotState[id]={};ctx._adReady.dispatch(service,[slot]);await clock();render(id,metadata);if(id!=='bottom')pct(id,100);return slot;
  }
  async function complete(index=requests.length-1){
    const input=requests[index],bids={};for(const unit of input.adUnits||[]){const bid={auctionId:input.auctionId,requestId:input.auctionId+':'+unit.code,adUnitCode:unit.code,bidderCode:'example',adId:input.auctionId+':ad:'+unit.code,cpm:1,ttl:120,responseTimestamp:Clock.now(),status:'targetingSet'};bids[unit.code]={bids:[bid]};targeting.set(unit.code,{hb_adid:[bid.adId],hb_bidder:['example']});}
    input.bidsBackHandler(bids,false,input.auctionId);await clock();return bids;
  }
  return {ctx,win,state,clock,pct,render,add,complete,calls,requests,notes,hosts,service,cacheApplied,commits,cancelled,metrics,jobs,decision,identity,identities,
    consent(key='next'){decision(key);},invalidate(){state.consent=false;lifecycleHooks.invalidate();}};
}

test('compiler binds early tab hooks for mixed and saved Sticky-only refresh profiles',()=>{
  for(const only of [false,true]){
    const compiled=program(only);parse(compiled.source,{ecmaVersion:2015});
    const enabled=runtimeBody341(compiled.parent).find(node=>node.type==='VariableDeclaration'&&node.declarations.some(value=>value.id.name==='REFRESH_ENABLED'));
    assert.equal(enabled.declarations[0].init.value,!only,'genuine333 emitted the saved display refresh switch');
    const f=fixture({stickyOnly:only,start:false});assert.equal(typeof f.win.__ADS_PAUSE_DWELL,'function');assert.equal(typeof f.win.__ADS_RESUME_DWELL,'function');
    assert(compiled.controller.includes('start();return {'));
  }
});

test('first actual visibility event reaches Sticky before inherited delayed startup while ordinary refresh stays off',async()=>{
  const f=fixture({stickyOnly:true,start:false});await f.add('peer');const slot=await f.add('bottom');
  // Reproduce a new render record after the legacy Sticky presentation hook
  // has already run. No explicit start() or second sticky() call repairs it.
  f.ctx.adRefresh340.rendered({slot,isEmpty:false,size:[100,100]});
  f.pct('bottom',100);await f.clock(32000);
  assert.equal(f.requests.length,1);assert.deepEqual(Array.from(f.requests[0].adUnits,unit=>unit.code),['native-bottom']);
  await f.complete();assert.equal(f.ctx._refreshCounts.bottom,1);assert.equal(f.ctx._refreshCounts.peer,undefined);
  assert.equal(f.calls.filter(call=>call.ids.includes('peer')).length,1);
});

test('refresh auctions native N before GAM, then commits only at actual handoff',async()=>{
  const f=fixture(),slot=await f.add();const before=f.cacheApplied.length;await f.clock(32000);
  assert.equal(f.requests.length,1);assert.equal(f.requests[0].adUnits[0].code,'native-box');assert.equal(f.calls.length,1);assert.equal(f.ctx._refreshCounts.box,undefined);assert.equal(f.ctx._adLastRefreshSentAt.box,0);assert.equal(f.cacheApplied.length,before);
  const bids=await f.complete();assert.equal(f.calls.length,2);assert.equal(f.ctx._refreshCounts.box,1);assert.equal(f.ctx._adLastRefreshSentAt.box,32000);assert.equal(slot.getTargeting('refresh_count')[0],'1');assert.equal(slot.getTargeting('refresh_policy')[0],'fresh_auction');assert.equal(f.cacheApplied.length,before+1);assert.equal(f.commits.length,1);assert.equal(bids['native-box'].bids[0].status,'targetingSet');
});

test('after-library ineligibility releases the operation and refresh item so visibility can retry',async()=>{
  const f=fixture();await f.add();const reserved=[],reserve=f.ctx._adOperations341.reserve;
  f.ctx._adOperations341.reserve=function(...args){const operation=reserve(...args);reserved.push(operation);return operation;};
  f.state.sdkHold=true;await f.clock(32000);assert.equal(f.requests.length,0);assert.equal(f.state.sdkWait.length,1);
  f.pct('box',0);f.state.sdkHold=false;f.state.sdkWait.shift()({status:'ready',pb:f.win.pbjs});await f.clock();assert.equal(f.requests.length,0);assert.equal(f.calls.length,1);assert.equal(f.ctx._adOperations341.snapshot().counters.handed,0);
  f.pct('box',100);await f.clock(2500);assert.equal(f.requests.length,1,'cancelled pre-native refresh must reacquire rather than remain queued');
  f.ctx.adRefresh340.cancel(f.win.adSlots.box,'consent',reserved[0]);assert.equal(f.ctx.adRefresh340.check(f.win.adSlots.box),'','an old operation cannot cancel a newer pending item');
  await f.complete();assert.equal(f.calls.length,2);
});

test('before-library peer eligibility prevents its native auction and preserves the healthy peer',async()=>{
  const f=fixture(),a=await f.add('a'),b=await f.add('b'),before=f.cacheApplied.length;
  const reserve=f.ctx._adOperations341.reserve;
  f.ctx._adOperations341.reserve=function(slots,kind,automatic){const operation=reserve(slots,kind,automatic);f.hosts.a.left=-100;return operation;};
  await f.clock(32000);assert.equal(f.requests.length,1);assert.deepEqual(Array.from(f.requests[0].adUnits,unit=>unit.code),['native-b']);await f.complete();
  assert.deepEqual(f.calls.at(-1).ids,['b']);assert.equal(f.ctx._refreshCounts.a,undefined);assert.equal(f.ctx._adLastRefreshSentAt.a,0);assert.equal(a.getTargeting('refresh_count')[0],'0');assert.equal(b.getTargeting('refresh_count')[0],'1');assert.equal(f.cacheApplied.length,before+1);
});

test('a post-target native-handoff refusal rolls back that peer without changing healthy reporting or cache counts',async()=>{
  const f=fixture(),a=await f.add('a'),b=await f.add('b');const baseline=f.cacheApplied.length;
  a.onStamp=()=>{f.hosts.a.left=-100;};await f.clock(32000);assert.equal(f.requests.length,1);assert.deepEqual(Array.from(f.requests[0].adUnits,unit=>unit.code),['native-a','native-b']);await f.complete();
  assert.deepEqual(f.calls.at(-1).ids,['b']);assert.equal(f.ctx._refreshCounts.a,undefined);assert.equal(f.ctx._adLastRefreshSentAt.a,0);assert.equal(f.ctx._lastRefreshAt.a,undefined);assert.equal(a.getTargeting('refresh_count')[0],'0');assert.equal(a.getTargeting('refresh_bucket')[0],'initial');
  assert.equal(f.ctx._refreshCounts.b,1);assert.equal(f.ctx._adLastRefreshSentAt.b,32000);assert.equal(b.getTargeting('refresh_count')[0],'1');assert.equal(b.getTargeting('refresh_bucket')[0],'r1_3');assert.equal(f.cacheApplied.length,baseline+1);assert.equal(f.cacheApplied.at(-1).code,'native-b');assert.deepEqual(f.commits,[b]);
});

test('all-ineligible post-auction refresh releases locks and recovers without consuming counts',async()=>{
  const f=fixture();await f.add();const baseline=f.cacheApplied.length;await f.clock(32000);f.pct('box',0);await f.complete();
  assert.equal(f.calls.length,1);assert.equal(f.ctx._refreshCounts.box,undefined);assert.equal(f.cacheApplied.length,baseline);assert.equal(f.ctx._adOperations341.snapshot().counters.cancelled,1);
  f.pct('box',100);await f.clock(2500);assert.equal(f.requests.length,2);await f.complete();assert.equal(f.calls.length,2);assert.equal(f.ctx._refreshCounts.box,1);
});

test('native GPT exception restores timestamps, count, reporting and cache accounting before a fresh retry',async()=>{
  const f=fixture(),slot=await f.add();const baseline=f.cacheApplied.length;await f.clock(32000);f.state.fail=true;await f.complete();
  assert.equal(f.calls.length,1);assert.equal(f.ctx._refreshCounts.box,undefined);assert.equal(f.ctx._adLastRefreshSentAt.box,0);assert.equal(f.ctx._lastRefreshAt.box,undefined);assert.equal(slot.getTargeting('refresh_count')[0],'0');assert.equal(slot.getTargeting('refresh_bucket')[0],'initial');assert.equal(f.cacheApplied.length,baseline);assert.equal(f.commits.length,0);assert(f.metrics.rollbacks>0);
  await f.clock(2500);assert.equal(f.requests.length,2);await f.complete();assert.equal(f.calls.length,2);assert.equal(slot.getTargeting('refresh_count')[0],'1');assert.equal(f.cacheApplied.length,baseline+1);
});

test('epoch change cancels old auction and a new CMP decision permits only a fresh refresh',async()=>{
  const f=fixture();await f.add();const baseline=f.cacheApplied.length;await f.clock(32000);f.invalidate();await f.clock();await f.complete();assert.equal(f.calls.length,1);assert.equal(f.cacheApplied.length,baseline);
  f.consent();await f.clock(2500);assert.equal(f.requests.length,2);await f.complete();assert.equal(f.calls.length,2);assert.equal(f.ctx._refreshCounts.box,1);
});

test('CMP reentry inside reporting targeting refuses native handoff and restores the previous labels',async()=>{
  const f=fixture(),slot=await f.add(),before=f.cacheApplied.length;let changed=false;
  slot.onStamp=()=>{if(!changed){changed=true;f.consent('reporting-reentry');}};
  await f.clock(32000);await f.complete();assert.equal(f.calls.length,1);assert.equal(f.ctx._refreshCounts.box,undefined);assert.equal(f.ctx._adLastRefreshSentAt.box,0);assert.equal(slot.getTargeting('refresh_count')[0],'0');assert.equal(slot.getTargeting('refresh_bucket')[0],'initial');assert.equal(f.cacheApplied.length,before);assert.equal(f.commits.length,0);
  slot.onStamp=null;await f.clock(2500);assert.equal(f.requests.length,2);await f.complete();assert.equal(f.calls.length,2);assert.equal(f.ctx._refreshCounts.box,1);
});

test('Sticky-only filled and empty retry paths retain their separate gates and close wins during an auction',async()=>{
  const f=fixture({stickyOnly:true,start:false}),bottom=await f.add('bottom'),display=await f.add('display');await f.clock(30000);assert.equal(f.requests.length,1);assert.deepEqual(Array.from(f.requests[0].adUnits,unit=>unit.code),['native-bottom']);
  f.ctx._sticky.closed=true;f.ctx.adRefresh340.close();await f.complete();await f.clock(35000);assert.equal(f.calls.length,2);assert.equal(f.ctx._refreshCounts.bottom,undefined);assert.equal(display.getTargeting('refresh_count')[0],'0');
  const g=fixture({stickyOnly:true,start:false}),empty=await g.add('bottom',{}, {isEmpty:true});g.pct('bottom',0);await g.clock(30000);g.ctx.adRefresh340.retry(empty);await g.clock();assert.equal(g.requests.length,1);await g.complete();assert.equal(g.calls.length,2);
  const closed=fixture({stickyOnly:true,start:false}),slot=await closed.add('bottom',{}, {isEmpty:true});closed.ctx._sticky.closed=true;closed.ctx.adRefresh340.close();await closed.clock(30000);closed.ctx.adRefresh340.retry(slot);await closed.clock();assert.equal(closed.requests.length,0);
});

test('a started Sticky-only profile keeps every disabled display position out of refresh auctions',async()=>{
  const f=fixture({stickyOnly:true});await f.add('bottom');await f.add('display');await f.clock(30000);assert.equal(f.requests.length,1);assert.deepEqual(Array.from(f.requests[0].adUnits,unit=>unit.code),['native-bottom']);await f.complete();await f.clock(65000);assert.equal(f.requests.length,1);assert.equal(f.ctx._refreshCounts.display,undefined);assert.equal(f.ctx._refreshCounts.bottom,1);
});

test('tab changed just after load pauses Sticky dwell until resume without a stale auction',async()=>{
  const f=fixture({stickyOnly:true,start:false});await f.add('bottom');await f.clock(1);f.win.hidden=true;f.win.__ADS_PAUSE_DWELL();await f.clock(60000);assert.equal(f.requests.length,0);
  f.win.hidden=false;f.win.__ADS_RESUME_DWELL();await f.clock(29998);assert.equal(f.requests.length,0);await f.clock(1);assert.equal(f.requests.length,1);await f.complete();assert.equal(f.calls.length,2);
});
