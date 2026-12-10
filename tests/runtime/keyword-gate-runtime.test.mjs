import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {descriptor as descriptor332} from '../../.generated/runtime-332-manifest.mjs';
import {descriptor} from '../../.generated/runtime-333-manifest.mjs';
import {previewInput} from '../../worker/runtime-333/snapshot.mjs';
import {previewInput as input332} from '../../worker/runtime-332/snapshot.mjs';
import {compileRuntime333} from '../../worker/runtime-333/compiler.mjs';
import {compileRuntime332} from '../../worker/runtime-332/compiler.mjs';

function fixture({enabled=true,cache=true,pauseRefresh=true,takeOver=true}={}){
  const snapshot=bidCacheSite({cache:{enabled:cache,maxBidAgeSeconds:60},takeOver});
  const config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.keywordGate={enabled,key:'Audience',values:['Intro','Trial'],pauseRefresh};
  snapshot.config.config_json=JSON.stringify(config);
  return {snapshot,input:previewInput(snapshot,descriptor,'20261210_120000')};
}
const fixture333=fixture(),source=compileRuntime333(fixture333.input).adsJs;
const tree=parse(source,{ecmaVersion:2015});
function helper(name){
  const found=[];
  (function walk(node){if(!node||typeof node!=='object')return;if(node.type==='FunctionDeclaration'&&node.id?.name===name)found.push(node);for(const child of Object.values(node))if(Array.isArray(child))child.forEach(walk);else if(child&&typeof child==='object')walk(child);})(tree);
  assert.equal(found.length,1,name);
  return source.slice(found[0].start,found[0].end);
}
function target(id='P1'){
  const data={};
  return {data,getSlotElementId:()=>id,getTargetingKeys:()=>Object.keys(data),getTargeting:key=>(data[key]||[]).slice(),
    clearTargeting:key=>{delete data[key];},setTargeting:(key,value)=>{data[key]=(Array.isArray(value)?value:[value]).map(String);},
    setConfig:({targeting})=>{for(const [key,value]of Object.entries(targeting||{}))if(value===null)delete data[key];else data[key]=(Array.isArray(value)?value:[value]).map(String);}};
}
function environment({keywords={Audience:'Intro'},pauseRefresh=true,consent=true,library=true}={}){
  let clock=1000000, timerId=0,cmp=null;
  const timers=new Map(),events=new Map(),calls={configure:0,native:[],cache:[],discard:[],gam:[],completed:[]};
  const win={adsKeywords:keywords,
    setTimeout:(fn,delay=0)=>{const id=++timerId;timers.set(id,{fn,at:clock+delay});return id;},clearTimeout:id=>timers.delete(id),
    __tcfapi:(command,version,callback)=>{cmp=callback;if(consent)callback({gdprApplies:false},true);}};
  const fakeDate=class extends Date{static now(){return clock;}};
  const context=vm.createContext({window:win,Date:fakeDate,console,
    createAdAuctionId:()=>()=>`owned-${calls.native.length+1}`,
    createAdRequestMetrics:()=>({before:()=>null,commit:()=>{},rollback:()=>{}})});
  const factory=vm.runInContext('('+helper('createKeywordPrebidGate')+')',context);
  const gate=factory(win,{enabled:true,key:'Audience',values:['Intro','Trial'],pauseRefresh},{automatic:slot=>slot.automatic===true,cancelAutomatic:slot=>{slot.automatic=false;}});
  const pb={
    version:'11.34.0',setConfig:()=>{},getConfig:()=>{},
    onEvent:(name,callback)=>{if(!events.has(name))events.set(name,new Set());events.get(name).add(callback);},
    offEvent:(name,callback)=>events.get(name)?.delete(callback),
    getAdserverTargetingForAdUnitCode:()=>({hb_adid:'bid1',hb_bidder:'openx',hb_pb:'1.00'}),
    requestBids:input=>{calls.native.push(input);for(const callback of events.get('auctionInit')||[])callback({auctionId:input.auctionId,timeout:input.timeout});},
  };
  if(library)win.pbjs=pb;
  const reportingFactory=vm.runInContext(helper('createGamPageRequestMarker')+'\n('+helper('createGamReporting')+')',context);
  const reporting=reportingFactory({keywordGate:gate,owns:slot=>slot.owned!==false,code:slot=>slot.getSlotElementId(),prebid:()=>true,pageRequestCountable:()=>true});
  const readinessFactory=vm.runInContext('('+helper('createAdReadiness')+')',context);
  const options={keywordGate:gate,
    auctionTimeout:{resolve:()=>({timeoutMs:50}),started:()=>({failsafeMs:550})},
    configure:()=>{calls.configure++;},
    rawRequest:(instance,input)=>instance.requestBids(input),
    rawDispatch:(service,slots)=>reporting.send(function(list){calls.gam.push(list.map(slot=>({id:slot.getSlotElementId(),targeting:structuredClone(slot.data)})));},service,slots),
    code:slot=>slot.getSlotElementId(),alive:()=>true,
    clear:slot=>{for(const key of slot.getTargetingKeys())if(key.startsWith('hb_'))slot.clearTargeting(key);},
    apply:(slot,values)=>{for(const [key,value]of Object.entries(values))slot.setTargeting(key,value);},
    discard:codes=>calls.discard.push([...codes]),cacheConsent:(ready,epoch)=>calls.cache.push({kind:'reset',ready,epoch}),
    cacheAuction:(...args)=>calls.cache.push({kind:'auction',args}),cacheExtend:(instance,code,values)=>values,
    unit:code=>({code,bids:[{bidder:'openx',params:{unit:'saved'}}]}),timeout:()=>50,
  };
  const ready=readinessFactory(win,options);
  function advance(amount=0){
    const until=clock+amount;let turns=0;
    while(true){const selected=[...timers].filter(([,row])=>row.at<=until).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!selected)break;assert(++turns<200,'timer loop');clock=selected[1].at;timers.delete(selected[0]);selected[1].fn();}
    clock=until;
  }
  function answer(index=0){const input=calls.native[index];assert(input,'native auction exists');const code=input.adUnits[0].code;input.bidsBackHandler({[code]:{bids:[{auctionId:input.auctionId,adUnitCode:code,cpm:1,adId:'bid1',bidderCode:'openx',ttl:60,responseTimestamp:clock}]}},false,input.auctionId);}
  function request(){ready.request(pb,{adUnits:[{code:'P1',bids:[{bidder:'openx',params:{unit:'saved'}}]}],timeout:50,bidsBackHandler:(...args)=>calls.completed.push(args)});advance();}
  return {win,gate,pb,ready,reporting,calls,advance,request,answer,options,context,consent:()=>cmp({gdprApplies:false},true)};
}

for(const cache of [false,true])test(`OFF has only owned version metadata changes, cache=${cache}`,()=>{
  const {snapshot,input}=fixture({enabled:false,cache});
  const oldSnapshot=structuredClone(snapshot),config=JSON.parse(oldSnapshot.config.config_json);delete config.runtimeControls.keywordGate;oldSnapshot.config.config_json=JSON.stringify(config);
  const old=compileRuntime332(input332(oldSnapshot,descriptor332,'20261210_120000')).adsJs;
  const next=compileRuntime333(input).adsJs;
  assert.equal(next.replaceAll('ad-runtime-3.33.0','ad-runtime-3.32.0').replace('"version":"3.33.0"','"version":"3.32.0"'),old);
  assert(!next.includes('createKeywordPrebidGate'));
});

test('matching initial request bypasses library wait/configuration and native demand once',()=>{
  const e=environment({library:false});let fallback=0;
  e.ready.prebid(()=>assert.fail('commercial initialization'),()=>fallback++);
  e.request();
  assert.equal(fallback,1);assert.equal(e.calls.configure,0);assert.equal(e.calls.native.length,0);assert.equal(e.calls.completed.length,1);
  assert.deepEqual(e.calls.completed[0],[]);assert(e.calls.cache.some(row=>row.kind==='reset'));
});

test('missing or nonmatching key keeps ordinary native bidding and exact account params',()=>{
  for(const keywords of [{category:'Home'},{Audience:'Established'},{Audience:'intro'}]){
    const e=environment({keywords});e.request();assert.equal(e.calls.native.length,1);assert.equal(e.calls.configure,1);
    assert.equal(JSON.stringify(e.calls.native[0].adUnits[0].bids),JSON.stringify([{bidder:'openx',params:{unit:'saved'}}]));
    e.answer();assert.equal(e.calls.completed.length,1);assert.equal(e.ready.reporting('P1').completed,true);
    assert.equal(e.ready.targeting('P1').hb_adid,'bid1');
  }
});

test('matching state never bypasses a pending CMP decision',()=>{
  const e=environment({consent:false});e.request();
  const slot=target();e.ready.dispatch(target('service'),[slot]);e.advance(100);
  assert.equal(e.calls.completed.length,0);assert.equal(e.calls.gam.length,0);assert.equal(e.calls.native.length,0);
  e.consent();e.advance();
  assert.equal(e.calls.completed.length,1);assert.equal(e.calls.gam.length,1);assert.equal(e.calls.native.length,0);
});

test('a held native response is discarded after a signal change and never fills cache',()=>{
  const e=environment({keywords:{Audience:'Established'}});e.request();
  e.win.adsKeywords.Audience='Intro';e.answer();
  assert.equal(e.calls.completed.length,1);assert(e.calls.completed[0].every(value=>value===undefined));
  assert.equal(e.ready.reporting('P1').completed,false);assert.equal(e.calls.cache.filter(row=>row.kind==='auction').length,0);
  assert.equal(Object.keys(e.ready.targeting('P1')).length,0);
});

test('pending delivery rechecks the key, drops cache/auction targeting and sends one clean GAM request',()=>{
  const e=environment({keywords:{Audience:'Established'}});e.request();e.answer();
  const service=target('service'),slot=target();service.setTargeting('hb_adid','page-stale');slot.setTargeting('hb_adid','slot-stale');
  e.ready.dispatch(service,[slot]);e.win.adsKeywords.Audience=['Intro','Trial'];e.advance();
  assert.equal(e.calls.native.length,1);assert.equal(e.calls.gam.length,1);
  assert.deepEqual(Array.from(service.getTargeting('Audience')),['Intro','Trial']);assert.deepEqual(Array.from(slot.getTargeting('Audience')),['Intro','Trial']);
  assert.equal(service.getTargetingKeys().filter(key=>key.startsWith('hb_')).length,0);
  assert.equal(slot.getTargetingKeys().filter(key=>key.startsWith('hb_')).length,0);
  assert.equal(slot.getTargeting('refresh_policy')[0],'initial');assert.equal(slot.getTargeting('aq_bid_count').length,0);
});

test('an observed promo interval invalidates a held auction after normal mode resumes',()=>{
  const e=environment({keywords:{Audience:'Established'}});e.request();
  e.win.adsKeywords.Audience='Intro';assert.equal(e.gate.matches(),true);
  e.win.adsKeywords.Audience='Established';e.answer();
  assert.equal(e.calls.completed.length,1);assert(e.calls.completed[0].every(value=>value===undefined));
  assert.equal(e.ready.reporting('P1').completed,false);assert.equal(e.calls.cache.filter(row=>row.kind==='auction').length,0);
});

test('current managed key replaces merged old values and clears an absent signal',()=>{
  const e=environment();const service=target('service'),slot=target();
  service.setTargeting('Audience',['Old','Intro']);slot.setTargeting('Audience','Old');
  assert.equal(e.gate.prepare(service,[slot],true),true);assert.deepEqual(Array.from(service.getTargeting('Audience')),['Intro']);assert.deepEqual(Array.from(slot.getTargeting('Audience')),['Intro']);
  delete e.win.adsKeywords.Audience;assert.equal(e.gate.prepare(service,[slot],true),true);
  assert.equal(service.getTargeting('Audience').length,0);assert.equal(slot.getTargeting('Audience').length,0);
});

test('invalid/accessor signal is not invoked and cannot accidentally monetize',()=>{
  const e=environment();let getter=0;Object.defineProperty(e.win.adsKeywords,'Audience',{get(){getter++;return 'Established';},configurable:true});
  e.request();assert.equal(getter,0);assert.equal(e.calls.native.length,0);
  assert.equal(e.gate.prepare(target('service'),[target()],true),false);assert.equal(e.gate.snapshot().valid,false);
});

test('automatic pause removes only automatic opportunities; initial/lazy can still request GAM',()=>{
  const e=environment(),automatic=target('Auto'),initial=target('Initial');automatic.automatic=true;
  assert.deepEqual([...e.gate.filterAutomatic([automatic,initial])],[initial]);assert.equal(automatic.automatic,false);
  e.ready.dispatch(target('service'),[initial]);e.advance();assert.equal(e.calls.gam.length,1);
  const noPause=environment({pauseRefresh:false}),slot=target();slot.automatic=true;
  assert.equal(noPause.gate.filterAutomatic([slot]).length,1);assert.equal(noPause.gate.prepare(target('service'),[slot],true),true);
});

test('automatic eligibility is retained until the final boundary and refuses a late matching change',()=>{
  const e=environment({keywords:{Audience:'Established'}}),service=target('service'),slot=target();slot.automatic=true;
  assert.equal(e.gate.filterAutomatic([slot]).length,1);assert.equal(e.gate.prepare(service,[slot],false),true);
  slot.automatic=false; // The inherited scheduler consumes its marker at counter commit.
  e.win.adsKeywords.Audience='Intro';
  const result=e.reporting.send(()=>assert.fail('paused automatic dispatch'),service,[slot]);
  assert.equal(result,e.gate.blocked);assert.equal(e.gate.snapshot().counters.pausedRefreshes,1);
});

test('GAM targeting failure or a reentrant signal change aborts before sending',()=>{
  const e=environment(),service=target('service'),slot=target();
  service.setTargeting=()=>{throw Error('native targeting failure');};
  assert.equal(e.reporting.send(()=>assert.fail('unsafe dispatch'),service,[slot]),e.gate.blocked);
  const e2=environment(),service2=target('service'),slot2=target(),original=service2.setTargeting;
  service2.setTargeting=(key,value)=>{original(key,value);e2.win.adsKeywords.Audience='Established';};
  assert.equal(e2.reporting.send(()=>assert.fail('mixed signal dispatch'),service2,[slot2]),e2.gate.blocked);
});

test('compiled tryRefresh returns before touching schedule state while paused',()=>{
  const state=new Proxy({},{get(){assert.fail('paused refresh touched schedule state');}});
  const code=helper('tryRefresh');
  const fn=vm.runInNewContext('('+code+')',{_adKeywordGate:{pauseRefresh:()=>true},_slotState:state});
  assert.equal(fn('P1',target(),30),undefined);
});
