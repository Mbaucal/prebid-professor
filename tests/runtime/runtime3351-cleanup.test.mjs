import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {descriptor as parent} from '../../.generated/runtime-335-manifest.mjs';
import {previewInput} from '../../worker/runtime-3351/snapshot.mjs';
import {compileRuntime3351} from '../../worker/runtime-3351/compiler.mjs';
import {compileRuntime335} from '../../worker/runtime-335/compiler.mjs';
import {previewInput as parentInput} from '../../worker/runtime-335/snapshot.mjs';
import {runtime335Source,sourceFiles as parentFiles} from '../../scripts/prepare-runtime335.mjs';
import {runtime3351Source,sourceFiles} from '../../scripts/prepare-runtime3351.mjs';

const descriptor={...parent,id:'ad-runtime-3.35.1',version:'3.35.1'};
function fixture(cache=true){const saved=bidCacheSite({cache:{enabled:cache,maxBidAgeSeconds:60}}),config=JSON.parse(saved.config.config_json);config.runtimeControls.keywordGate={enabled:true,key:'Mode',values:['promo'],pauseRefresh:false};saved.config.config_json=JSON.stringify(config);return saved;}
function helper(source,name){const found=[];(function walk(node){if(!node||typeof node!=='object')return;if(node.type==='FunctionDeclaration'&&node.id?.name===name)found.push(node);for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);})(parse(source,{ecmaVersion:2015}));assert.equal(found.length,1,name);return source.slice(found[0].start,found[0].end);}
function harness(source){let visible=true,serial=0,completed=0,canceled=0;const timers=new Map();
  const win={setTimeout(fn){const id=++serial;timers.set(id,fn);return id;},clearTimeout:id=>timers.delete(id),__tcfapi:(_command,_version,callback)=>callback({gdprApplies:false},true)};
  const context=vm.createContext({Object,Map,Set,Date,Array,Number,String,JSON,Error,window:win,
    _adLifecycle:{capture:codes=>({codes}),valid:()=>visible,alive:()=>visible},createAdAuctionId:()=>()=> 'synthetic-id',
    createAdRequestMetrics:()=>({before(){},commit(){},rollback(){}})});
  const create=vm.runInContext('('+helper(source,'createAdReadiness')+')',context),ready=create(win,{keywordGate:{matches:()=>true,bypass(){},discard(){},revision:()=>0},discard(){},cacheConsent(){},auctionTimeout:{resolve:()=>({timeoutMs:1000}),started:()=>({failsafeMs:1500})}});
  function request(){ready.request({}, {adUnits:[{code:'P1'}],bidsBackHandler(){completed++;},onManagedCancel(){canceled++;}});}
  function drain(){let turns=0;while(timers.size){assert(++turns<10000);const[id,fn]=timers.entries().next().value;timers.delete(id);fn();}}
  return {ready,request,drain,visible:value=>{visible=value;},counts:()=>({completed,canceled}),timers};
}
for(const cache of [false,true])test(`completed promo bypass releases operations after100 opportunities, cache=${cache}`,()=>{
  const saved=fixture(cache),source=compileRuntime3351(previewInput(saved,descriptor,'20261211_120000')).adsJs,h=harness(source);
  for(let n=0;n<100;n++){h.request();h.drain();assert.equal(h.ready.snapshot().resources.pendingOperations,0);assert.equal(h.ready.snapshot().resources.activeTimers,0);}
  assert.deepEqual(h.counts(),{completed:100,canceled:0});assert.equal(h.timers.size,0);
});
test('a hidden deferred request cancels its caller lock and the next visible opportunity recovers',()=>{
  const saved=fixture(),source=compileRuntime3351(previewInput(saved,descriptor,'20261211_120000')).adsJs,h=harness(source);
  h.request();h.visible(false);h.drain();assert.deepEqual(h.counts(),{completed:0,canceled:1});assert.equal(h.ready.snapshot().resources.pendingOperations,0);
  h.visible(true);h.request();h.drain();assert.deepEqual(h.counts(),{completed:1,canceled:1});assert.equal(h.ready.snapshot().resources.pendingOperations,0);
});
test('frozen3350 negative control reproduces only the exact bypass/deferred-cancel cleanup defects',()=>{
  const saved=fixture(),source=compileRuntime335(parentInput(saved,parent,'20261211_120000')).adsJs,promo=harness(source);
  for(let n=0;n<100;n++){promo.request();promo.drain();}
  assert.deepEqual(promo.counts(),{completed:100,canceled:0});assert.equal(promo.ready.snapshot().resources.activeTimers,100);
  const hidden=harness(source);hidden.request();hidden.visible(false);hidden.drain();assert.deepEqual(hidden.counts(),{completed:0,canceled:0});assert.equal(hidden.ready.snapshot().resources.activeTimers,1);
  console.log('FROZEN3350_CLEANUP_CONTROL '+JSON.stringify({sourceSha256:parent.codeSha256,promo:{opportunities:100,...promo.counts(),retainedOperationsViaTimerCounter:promo.ready.snapshot().resources.activeTimers},hidden:{...hidden.counts(),retainedOperationsViaTimerCounter:hidden.ready.snapshot().resources.activeTimers},scope:'Exact extracted compiled3350 readiness controller; no native transport or publisher traffic.'}));
});
test('patch retains the full native engine and immutable3350 source authority',async()=>{
  const saved=fixture(),next=compileRuntime3351(previewInput(saved,descriptor,'20261211_120000')).adsJs,old=compileRuntime335(parentInput(saved,parent,'20261211_120000')).adsJs;
  for(const name of ['adUnitFromCode','configurePrebidReady','createAdBidCache','createAdViewabilityController'])if(old.includes('function '+name+'('))assert.equal(helper(next,name),helper(old,name),name);
  assert(next.includes('"ad-runtime-3.35.1"'));assert(next.includes("runtimeVersion:'3.35.1'")||next.includes('runtimeVersion:"3.35.1"'));
  const oldSource=await runtime335Source(new URL('../..',import.meta.url).pathname);assert.equal(oldSource.codeSha256,'c7497e130ef9a1b527df608b40e27ad1e5b3676e5108544d021d4c28b1421d6c');
  assert.equal(sourceFiles.length,310);assert.equal(new Set(sourceFiles).size,sourceFiles.length);for(const path of parentFiles)assert(sourceFiles.includes(path));
  assert.equal((await runtime3351Source(new URL('../..',import.meta.url).pathname)).components.length,311);
});
