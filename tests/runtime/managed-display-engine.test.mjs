import test from 'node:test';
import assert from 'node:assert/strict';
import {createManagedDisplayRuntime} from '../../worker/runtime-334/browser-runtime.mjs';
import {createTesseraReadiness} from '../../worker/runtime-3161/browser-readiness.mjs';
import {createTesseraRequestMetrics} from '../../worker/runtime-325/browser-request-metrics.mjs';
import {createGamPageRequestMarker} from '../../worker/runtime-327/browser-page-request.mjs';
import {validateManagedDisplayInput,validateManagedDisplayConfig,normalizeRefresh} from '../../worker/runtime-334/configuration.mjs';
import {previewInput} from '../../worker/runtime-334/snapshot.mjs';
import {compileRuntime334} from '../../worker/runtime-334/compiler.mjs';
import {prepareRuntime334} from '../../scripts/prepare-runtime334.mjs';
import {mkdtemp,mkdir,readFile,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join,dirname,resolve} from 'node:path';

const deps={createConsent:createTesseraReadiness,createMetrics:createTesseraRequestMetrics,createPageMarker:createGamPageRequestMarker};
function configuration({lazy=false,refresh=false,multi=false}={}){
  const unit={id:'P.1',type:'ATF',sizes:[[300,250],[728,90]],sizeMap:[{viewport:[0,0],sizes:[[300,250]]},{viewport:[1000,0],sizes:[[728,90]]}],
    refresh:normalizeRefresh({'P.1':{refresh:{enabled:refresh,minSeconds:2,minViewPct:50,exitViewPct:10,maxRefreshes:3,checkEveryMs:100}}},{id:'P.1',type:'ATF'}),
    lazy:{enabled:lazy,fetchMarginPx:500,renderMarginPx:0}};
  return {schemaVersion:1,protocol:'managed-display-v1',runtimeVersion:'3.34.0',siteId:'unit-site',gamPath:'/12345/managed/',cmpTimeoutMs:1000,units:multi?[unit,{...structuredClone(unit),id:'P.2'}]:[unit],keywordGate:{enabled:true,key:'control_mode',values:['promo'],pauseRefresh:true}};
}
function harness({cmp='ready',gpt=true,lazy=false,refresh=false,multi=false}={}){
  let now=0,next=0,cmpListener=null;const timers=new Map(),nodes=[],requests=[],destroyed=[],pageTargets=Object.create(null),slots=[];
  const hooks={},winListeners=new Map(),docListeners=new Map();
  function events(target){return {addEventListener(name,fn){if(!target.has(name))target.set(name,new Set());target.get(name).add(fn);},removeEventListener(name,fn){target.get(name)?.delete(fn);},emit(name,value){for(const fn of [...(target.get(name)??[])])fn(value);}};}
  const doc={...events(docListeners),visibilityState:'visible',getElementById:id=>nodes.find(node=>node.id===id)??null,querySelectorAll:()=>nodes.slice(),documentElement:{contains:node=>nodes.includes(node)}};
  const win={document:doc,...events(winListeners),innerWidth:1280,innerHeight:900,performance:{now:()=>now},setTimeout(fn,delay=0){const id=++next;timers.set(id,{fn,at:now+delay});return id;},clearTimeout(id){timers.delete(id);}};
  const observers=[];
  win.IntersectionObserver=class{constructor(fn){this.fn=fn;this.targets=new Set();observers.push(this);}observe(node){assert.ok(node);this.targets.add(node);}unobserve(node){this.targets.delete(node);}disconnect(){this.targets.clear();}};
  function decision(status='ready',scope=true){return {gdprApplies:scope,cmpStatus:'loaded',eventStatus:status==='ready'?'tcloaded':'cmpuishown',tcString:status==='ready'?'synthetic-granted':'',listenerId:1};}
  if(cmp!=='missing')win.__tcfapi=(command,version,fn)=>{if(command==='addEventListener'){cmpListener=fn;fn(decision(cmp),true);}};
  const serviceListeners=new Map();
  const service={...events(serviceListeners),getSlots:()=>slots.slice(),setTargeting(key,value){pageTargets[key]=Array.isArray(value)?value.slice():[String(value)];hooks.pageTarget?.(key,value);return service;},clearTargeting(key){delete pageTargets[key];hooks.pageTarget?.(key,null);return service;},getTargeting:key=>(pageTargets[key]??[]).slice(),getTargetingKeys:()=>Object.keys(pageTargets),
    refresh(list){hooks.beforeNative?.(list);requests.push({ids:list.map(slot=>slot.id),page:structuredClone(pageTargets),slots:list.map(slot=>structuredClone(slot.targeting))});for(const slot of list)service.emit('slotRenderEnded',{slot,isEmpty:false});}};
  const gt={cmd:[],config:{disableInitialLoad:false},enableCount:0,displayCount:0};
  function loadGpt(){Object.assign(gt,{getConfig:key=>({[key]:gt.config[key]}),setConfig(value){if(value.targeting)for(const [key,item]of Object.entries(value.targeting))item===null?service.clearTargeting(key):service.setTargeting(key,item);if('disableInitialLoad'in value)gt.config.disableInitialLoad=value.disableInitialLoad;},pubads:()=>service,enableServices(){gt.enableCount++;gt.pubadsReady=true;},display(){gt.displayCount++;},sizeMapping(){const rows=[];const builder={addSize(v,s){rows.push({viewport:v,sizes:s});return builder;},build:()=>rows};return builder;},
    defineSlot(path,sizes,id){const slot={path,id,targeting:Object.create(null),defineSizeMapping(){return slot;},addService(){return slot;},getSlotElementId:()=>id,getTargeting:key=>(slot.targeting[key]??[]).slice(),getTargetingKeys:()=>Object.keys(slot.targeting),setTargeting(key,value){slot.targeting[key]=Array.isArray(value)?value.slice():[String(value)];hooks.slotTarget?.(slot,key,value);return slot;},clearTargeting(key){delete slot.targeting[key];hooks.slotTarget?.(slot,key,null);return slot;},setConfig(value){for(const [key,item]of Object.entries(value.targeting))item===null?slot.clearTargeting(key):slot.setTargeting(key,item);}};slots.push(slot);return slot;},destroySlots(list){for(const slot of list){destroyed.push(slot);const index=slots.indexOf(slot);if(index>=0)slots.splice(index,1);}return true;}});
    const pending=gt.cmd;gt.cmd={push:fn=>fn()};for(const fn of pending)fn();}
  win.googletag=gt;if(gpt)loadGpt();
  const config=configuration({lazy,refresh,multi}),api=createManagedDisplayRuntime(win,config,deps);
  function element(id='P.1',top=0){const node={id,nodeType:1,ownerDocument:doc,getBoundingClientRect:()=>({left:0,top,right:300,bottom:top+250,width:300,height:250})};nodes.push(node);return node;}
  function remove(node){const i=nodes.indexOf(node);if(i>=0)nodes.splice(i,1);}
  function advance(ms=0){const limit=now+ms;let steps=0;for(;;){const due=[...timers].filter(([,v])=>v.at<=limit).sort((a,b)=>a[1].at-b[1].at||a[0]-b[0])[0];if(!due)break;if(++steps>10000)throw Error('Timer loop');now=due[1].at;timers.delete(due[0]);due[1].fn();}now=limit;}
  function emitCmp(status='ready',scope=true){assert.ok(cmpListener);cmpListener(decision(status,scope),true);}
  return {api,win,doc,config,gt,service,requests,destroyed,hooks,observers,timers,element,remove,advance,emitCmp,loadGpt,now:()=>now};
}
function start(h,keywords={category:'old',control_mode:'normal'},ready=true){const page=h.api.beginPage({key:'local-page',keywords,signalsReady:ready});const node=h.element();const slot=h.api.registerSlot(page,{id:'P.1',element:node});return {page,node,slot};}

test('explicit signal readiness and CMP are independent, and timeout never permits delivery',()=>{
  const h=harness({cmp:'pending'}),s=start(h,{},false);h.advance(12000);assert.equal(h.requests.length,0);assert.equal(h.api.inspect().resources.pendingConsentCallbacks,0);
  h.emitCmp();h.advance();assert.equal(h.requests.length,0);
  h.api.setSignals(s.page,{keywords:{control_mode:'promo'},signalsReady:true});h.advance();assert.equal(h.requests.length,1);assert.deepEqual(h.requests[0].page.control_mode,['promo']);assert.equal(h.requests[0].slots[0].aq_page_request[0],'first');
});
test('StrictMode-style mount/cleanup/remount cancels probe and stale cleanup cannot destroy replacement',()=>{
  const h=harness(),s=start(h);assert.equal(h.api.disposeSlot(s.slot),true);h.remove(s.node);const node=h.element();const replacement=h.api.registerSlot(s.page,{id:'P.1',element:node});
  h.advance();assert.equal(h.requests.length,1);assert.equal(h.api.disposeSlot(s.slot),false);assert.equal(h.service.getSlots().length,1);assert.equal(h.api.registerSlot(s.page,{id:'P.1',element:node}),replacement);
  assert.equal(h.api.disposeSlot(replacement),true);assert.equal(h.service.getSlots().length,0);
});
test('1000 canceled pages retain at most one shared pending CMP callback, not dead leases',()=>{
  const h=harness({cmp:'pending'});
  for(let i=0;i<1000;i++){const s=start(h);h.advance();h.api.disposePage(s.page);h.remove(s.node);}
  const resources=h.api.inspect().resources;assert.equal(resources.activePages,0);assert.equal(resources.activeSlots,0);assert.equal(resources.activeTimers,0);assert.equal(resources.observedElements,0);assert.equal(resources.pendingConsentCallbacks,1);assert.equal(h.requests.length,0);
  h.emitCmp();h.advance();assert.equal(h.api.inspect().resources.pendingConsentCallbacks,0);const latest=start(h);h.advance();assert.equal(h.requests.length,1);h.api.disposePage(latest.page);
});
test('1000 canceled pages while GPT is pending leave one shared GPT callback with no old records',()=>{
  const h=harness({gpt:false});
  for(let i=0;i<1000;i++){const s=start(h);h.advance();h.api.disposePage(s.page);h.remove(s.node);}
  assert.equal(h.gt.cmd.length,1);assert.equal(h.api.inspect().resources.activeSlots,0);h.loadGpt();h.advance();assert.equal(h.requests.length,0);
  const latest=start(h);h.advance();assert.equal(h.requests.length,1);h.api.disposePage(latest.page);
});
test('page context fully replaces managed keys, preserves foreign targeting and document assignment',()=>{
  const h=harness();h.service.setTargeting('foreign',['keep']);h.service.setTargeting('Variant',['B']);h.service.setTargeting('VersionId',['version_1']);
  const first=start(h,{category:'old',obsolete:'old'});h.advance();h.api.disposePage(first.page);h.remove(first.node);
  const second=start(h,{category:'new'});h.advance();assert.equal(h.requests.length,2);assert.deepEqual(h.requests[1].page.category,['new']);assert.equal(h.requests[1].page.obsolete,undefined);assert.deepEqual(h.requests[1].page.foreign,['keep']);assert.deepEqual(h.requests[1].page.Variant,['B']);assert.deepEqual(h.requests[1].page.VersionId,['version_1']);assert.equal(h.requests[1].slots[0].aq_page_request[0],'other');
  h.api.disposePage(second.page);
});
test('reentry from a page-targeting setter invalidates the old request before native dispatch',()=>{
  const h=harness(),s=start(h);let next;
  h.hooks.pageTarget=key=>{if(key==='category'){delete h.hooks.pageTarget;next=h.api.beginPage({key:'new',keywords:{category:'new'},signalsReady:true});}};
  h.advance();assert.equal(h.requests.length,0);assert.equal(h.api.inspect().resources.activeSlots,0);assert.equal(h.api.disposePage(s.page),false);h.remove(s.node);
  const node=h.element();h.api.registerSlot(next,{id:'P.1',element:node});h.advance();assert.equal(h.requests.length,1);assert.deepEqual(h.requests[0].page.category,['new']);
});
test('reentry from marker setter refuses final native dispatch and never rearms first for another route',()=>{
  const h=harness(),s=start(h);
  h.hooks.slotTarget=(slot,key,value)=>{if(key==='aq_page_request'&&value==='first'){delete h.hooks.slotTarget;h.api.setSignals(s.page,{keywords:{},signalsReady:false});}};
  h.advance();assert.equal(h.requests.length,0);assert.equal(h.api.inspect().marker.attempted,true);h.api.disposePage(s.page);h.remove(s.node);
  start(h);h.advance();assert.equal(h.requests.length,1);assert.equal(h.requests[0].slots[0].aq_page_request[0],'other');
});
test('a consent revocation inside targeting is caught at the final native boundary',()=>{
  const h=harness(),s=start(h);h.hooks.slotTarget=(slot,key)=>{if(key==='refresh_policy'){delete h.hooks.slotTarget;h.emitCmp('pending');}};
  h.advance();assert.equal(h.requests.length,0);h.advance(5000);assert.equal(h.requests.length,0);h.emitCmp();h.advance();assert.equal(h.requests.length,1);h.api.disposePage(s.page);
});
test('refresh count starts at zero, first refresh is one, promo pause does not consume its cap',()=>{
  const h=harness({refresh:true}),s=start(h);h.advance();assert.equal(h.requests.length,1);assert.equal(h.requests[0].slots[0].refresh_count[0],'0');
  h.advance(2200);assert.equal(h.requests.length,2);assert.equal(h.requests[1].slots[0].refresh_count[0],'1');
  h.api.setSignals(s.page,{keywords:{control_mode:'promo'},signalsReady:true});h.advance(8000);assert.equal(h.requests.length,2);
  h.api.setSignals(s.page,{keywords:{control_mode:'normal'},signalsReady:true});h.advance(2200);assert.equal(h.requests.length,3);assert.equal(h.requests[2].slots[0].refresh_count[0],'2');
});
test('ordinary lazy and responsive eligibility follow actual element geometry',()=>{
  const h=harness({lazy:true}),s=start(h);s.node.getBoundingClientRect=()=>({left:0,right:300,top:2000,bottom:2250,width:300,height:250});h.advance();assert.equal(h.requests.length,0);
  s.node.getBoundingClientRect=()=>({left:0,right:300,top:100,bottom:350,width:300,height:250});h.doc.emit('scroll',{});h.advance();assert.equal(h.requests.length,1);
});
test('disposing a page releases actual owned slots, observers, listeners and scheduler resources',()=>{
  const h=harness({refresh:true}),s=start(h);h.advance();assert.equal(h.api.disposePage(s.page),true);h.remove(s.node);h.advance(10000);
  assert.equal(h.service.getSlots().length,0);assert.equal(h.requests.length,1);assert.deepEqual(h.api.inspect().resources,{activePages:0,activeSlots:0,activeTimers:0,observedElements:0,pendingGptCallbacks:0,pendingConsentCallbacks:0});assert.ok(h.observers.every(observer=>observer.targets.size===0));
});
test('old page disposal cannot tear down a new page mounted reentrantly during native destruction',()=>{
  const h=harness(),a=start(h);h.advance();const native=h.gt.destroySlots;let b;
  h.gt.destroySlots=list=>{const result=native(list);if(!b){h.remove(a.node);b=start(h,{category:'new'});}return result;};
  assert.equal(h.api.disposePage(a.page),true);h.advance();assert.equal(h.requests.length,2);assert.deepEqual(h.requests[1].page.category,['new']);assert.equal(h.api.inspect().resources.activePages,1);assert.equal(h.api.inspect().resources.activeSlots,1);assert.equal(h.api.disposePage(a.page),false);assert.equal(h.api.disposePage(b.page),true);
});
test('all old observation targets are retired before reentrant native destruction remounts two reused elements',()=>{
  const h=harness({multi:true}),a=start(h),second=h.element('P.2');h.api.registerSlot(a.page,{id:'P.2',element:second});h.advance();
  const native=h.gt.destroySlots;let b;
  h.gt.destroySlots=list=>{const result=native(list);if(!b){b=h.api.beginPage({key:'page-b',keywords:{},signalsReady:true});h.api.registerSlot(b,{id:'P.1',element:a.node});h.api.registerSlot(b,{id:'P.2',element:second});}return result;};
  h.api.disposePage(a.page);h.advance();assert.equal(h.api.inspect().resources.observedElements,2);assert.deepEqual([...h.observers.at(-1).targets].map(node=>node.id).sort(),['P.1','P.2']);assert.equal(h.requests.length,4);
});
test('BFCache-style suspension parks timers without resetting the document marker or lease',()=>{
  const h=harness({refresh:true}),s=start(h);h.advance();h.advance(1000);h.win.emit('pagehide',{persisted:true});h.advance(10000);assert.equal(h.requests.length,1);assert.equal(h.api.inspect().resources.activeTimers,0);
  h.win.emit('pageshow',{persisted:true});h.advance(2200);assert.equal(h.requests.length,2);assert.equal(h.requests[1].slots[0].aq_page_request[0],'other');assert.equal(h.api.disposePage(s.page),true);
});
test('malformed signal accessors are rejected without invocation or changing the current page',()=>{
  const h=harness(),s=start(h);let reads=0;const bad={};Object.defineProperty(bad,'control_mode',{enumerable:true,get(){reads++;return 'promo';}});
  assert.throws(()=>h.api.setSignals(s.page,{keywords:bad,signalsReady:true}),/plain data/);assert.equal(reads,0);h.advance();assert.equal(h.requests.length,1);
});
test('compiler input rejects Prebid/special formats and preserves exact literal GAM IDs in the snapshot',()=>{
  const bad={managedDisplay:configuration(),options:{enablePrebid:true}};assert.throws(()=>validateManagedDisplayInput(bad),/GAM-only/);
  const snapshot={site:{id:'site',name:'Pilot',gam_path:'/12345/site/'},config:{config_json:JSON.stringify({enablePrebid:false,runtimeControls:{sticky:{bottomAdUnitId:''},integrationKitFormat:'react'}})},units:[{code:'5.banner<"',type:'ATF',enabled:1,size_map_key:'desktop',media_type:'banner'}],maps:[{name:'desktop',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}])}],rules:[],bidders:[],overrides:[]};
  const input=previewInput(snapshot,{id:'ad-runtime-3.34.0',version:'3.34.0'},'20261211_000000');assert.equal(input.managedDisplay.units[0].id,'5.banner<"');assert.equal(input.integrationKitFormat,'react');assert.equal(JSON.parse(snapshot.config.config_json).enablePrebid,false);
  snapshot.config.config_json=JSON.stringify({enablePrebid:true});assert.throws(()=>previewInput(snapshot,{id:'ad-runtime-3.34.0',version:'3.34.0'},'stamp'),/GAM\/AdX only/);
});
test('an active saved Outstream format is rejected before the basic mapper can discard it',()=>{
  const snapshot={site:{id:'site',name:'Pilot',gam_path:'/12345/site/'},config:{config_json:JSON.stringify({enablePrebid:false,runtimeControls:{outstream:{schemaVersion:1,units:{P1:{format:'outstream',playerSize:[300,250]}}}}})},units:[{code:'P1',type:'ATF',enabled:1,size_map_key:'map',media_type:'banner'}],maps:[{name:'map',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}])}],rules:[]};
  assert.throws(()=>previewInput(snapshot,{id:'ad-runtime-3.34.0',version:'3.34.0'},'stamp'),/Outstream or video/);
});
test('ATF fallback preserves a saved zero global refresh cap for BTF positions',()=>{
  const value=normalizeRefresh({__ATF__:{refresh:{enabled:true,minSeconds:45,maxRefreshes:0}}},{id:'P1',type:'BTF'});
  assert.equal(value.minSeconds,45);assert.equal(value.maxRefreshes,0);
});
test('foreign enabled GPT services with default initial load are rejected before mutation or display',()=>{
  const h=harness();h.gt.enableServices();start(h);h.advance();assert.equal(h.api.inspect().phase,'failed');assert.equal(h.gt.config.disableInitialLoad,false);assert.equal(h.gt.enableCount,1);assert.equal(h.gt.displayCount,0);assert.equal(h.requests.length,0);
});
test('unsupported active auction extras reject while dormant saved choices remain untouched',()=>{
  for(const config of [
    {enablePrebid:false,adaptiveAuctionTimeout:{enabled:true}},
    {enablePrebid:false,runtimeControls:{deals:{entries:[{enabled:true}]}}},
    {enablePrebid:false,runtimeControls:{placementSignals:{units:{P1:{pos:1,devices:{}}}}}},
  ])assert.throws(()=>validateManagedDisplayConfig(config),/does not support/);
  assert.equal(validateManagedDisplayConfig({enablePrebid:false,adaptiveAuctionTimeout:{enabled:false},runtimeControls:{deals:{entries:[{enabled:false}]},placementSignals:{units:{P1:{pos:0,devices:{}}}}}}),'both');
});
test('a nonrepeating sequence stops at its configured end without consuming extra requests or timers',()=>{
  const h=harness({refresh:true});h.config.units[0].refresh.schedule={mode:'sequence',sequenceSeconds:[1,1],repeatLast:false};h.config.units[0].refresh.maxRefreshes=5;
  start(h);h.advance(6000);assert.equal(h.requests.length,3);assert.deepEqual(h.requests.map(request=>request.slots[0].refresh_count[0]),['0','1','2']);assert.equal(h.api.inspect().resources.activeTimers,0);
});
test('equivalent inline React signal objects cannot keep restarting refresh dwell or its timer',()=>{
  const h=harness({refresh:true}),s=start(h);h.advance();
  for(let i=0;i<100;i++){assert.equal(h.api.setSignals(s.page,{keywords:{control_mode:'normal',category:'old'},signalsReady:true}),true);h.advance(50);}
  assert.equal(h.requests.length,3);assert.deepEqual(h.requests.map(request=>request.slots[0].refresh_count[0]),['0','1','2']);assert.equal(h.api.inspect().resources.activePages,1);
});
test('first-dispatch CMP reporting uses the requested position budget, not a larger unrelated lazy position',()=>{
  const h=harness({cmp:'pending',multi:true});h.config.cmpTimeoutMs=5000;h.config.units[0].cmpTimeoutMs=1000;h.config.units[1].cmpTimeoutMs=5000;h.config.units[1].lazy.enabled=true;
  const s=start(h),second=h.element('P.2',2000);h.api.registerSlot(s.page,{id:'P.2',element:second});h.advance(1200);assert.equal(h.requests.length,0);
  h.emitCmp();h.advance();assert.equal(h.requests.length,1);assert.deepEqual(h.requests[0].ids,['P.1']);assert.equal(h.requests[0].page.aq_consent_wait[0],'timeout');
});
test('business-signal waiting does not become CMP waiting when the CMP resolves before signals are ready',()=>{
  const h=harness({cmp:'pending'}),s=start(h,{},false);h.advance(1200);h.emitCmp();h.advance(3000);assert.equal(h.requests.length,0);
  h.api.setSignals(s.page,{keywords:{control_mode:'normal'},signalsReady:true});h.advance();assert.equal(h.requests.length,1);assert.equal(h.requests[0].page.aq_consent_wait[0],'lt_500');assert.equal(h.requests[0].page.aq_first_request[0],'3000_plus');
});
test('an offscreen-only lazy page enters the observable CMP gate only when owned demand becomes eligible',()=>{
  const h=harness({cmp:'pending',lazy:true}),s=start(h);s.node.getBoundingClientRect=()=>({left:0,right:300,top:2000,bottom:2250,width:300,height:250});h.advance(1200);h.emitCmp();h.advance(3000);assert.equal(h.requests.length,0);
  s.node.getBoundingClientRect=()=>({left:0,right:300,top:0,bottom:250,width:300,height:250});h.doc.emit('scroll',{});h.advance();assert.equal(h.requests.length,1);assert.equal(h.requests[0].page.aq_consent_wait[0],'lt_500');
});
test('publisher GAM path, site and legal position literals are preserved even when their data contains the former product name',()=>{
  const value=configuration();value.siteId='tessera-fixture';value.gamPath='/12345/Tessera-Publisher/';value.units[0].id='Tessera.banner';
  const output=compileRuntime334({managedDisplay:value,options:{enablePrebid:false}});
  assert.ok(output.adsJs.includes('"siteId":"tessera-fixture"'));assert.ok(output.adsJs.includes('"gamPath":"/12345/Tessera-Publisher/"'));assert.ok(output.adsJs.includes('"id":"Tessera.banner"'));
});
test('canonical preparation still rejects an owned public branding literal, without modifying repository sources',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'managed-branding-source-'));
  try{
    for(const path of ['worker/runtime-334/browser-runtime.mjs','worker/runtime-3161/browser-readiness.mjs','worker/runtime-325/browser-request-metrics.mjs','worker/runtime-327/browser-page-request.mjs']){
      const target=join(temp,path);await mkdir(dirname(target),{recursive:true});let source=await readFile(resolve(path),'utf8');
      if(path.endsWith('browser-runtime.mjs'))source=source.replace("'use strict';","'use strict';var ownedBrand='Tessera runtime';");
      await writeFile(target,source);
    }
    await assert.rejects(()=>prepareRuntime334(temp,{browserOnly:true}),/neutral names/);
  }finally{await rm(temp,{recursive:true,force:true});}
});
