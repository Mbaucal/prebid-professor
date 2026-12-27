import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {parse} from 'acorn';

// The isolated adapter tree intentionally does not own publisher.mjs. This
// substitutes only its agreed metadata-IIFE selector; integration imports the
// production runtimeBody3411 from the publisher owner.
function runtimeBody3411(source) {
  const roots=[];
  function walk(node){if(!node||typeof node!=='object')return;if(node.type==='FunctionExpression'&&node.body.body.some(n=>n.test?.argument?.callee?.name==='initializeAdRuntimeMetadata'))roots.push(node.body.body);for(const child of Object.values(node))if(Array.isArray(child))child.forEach(walk);else if(child&&typeof child==='object')walk(child);}
  walk(parse(source,{ecmaVersion:2015}));assert.equal(roots.length,1,'one owned runtime metadata IIFE');return roots[0];
}
function moduleFixture(path,exportName){
  const source=readFileSync(new URL(path,import.meta.url),'utf8').replace(/^import .*;\n/,'').replace('export function '+exportName,'function '+exportName);
  return new Function('parse','runtimeBody3411',source+'\nreturn {patch:'+exportName+',program:program,wire:wire};')(parse,runtimeBody3411);
}
const loading=moduleFixture('../../worker/runtime-3411/loading.mjs','patchLoading3411');
const historical=moduleFixture('../../worker/runtime-340/loading.mjs','installRevenue');
const device=(value={})=>({desktop:value,mobile:{},sources:{}});
const input=units=>({core:{generatorProfileId:'ad-runtime-3.41.1'},revenueOptimization:{units}});
const fixtureSource=String.raw`
(function countryLookup(){window.countryRan=true;})();
(function runtime(){
  if(!initializeAdRuntimeMetadata(window,['site','date','hash','ad-runtime-3.41.1']))return;
  function setKV(k,v){window.values[k]=v;}
  function installAdopsViewabilityTracking(){}
  function adLazyRule(code){var rule=rules[code];return rule;}
  function adWireConfiguredLazy(){}
  function resolveConsent(){_adReady.whenConsent(function(){window.resolved=true;});}
  var consent={ready:false};function deliver(service,pending){return pending;}
  window.fixture={wire:adWireConfiguredLazy,rule:adLazyRule,kv:setKV,install:installAdopsViewabilityTracking};
})();`;
function harness({prebid=true,type='BTF',bids=true,custom={mode:'immediate'}}={}){
  const queuedConsent=[],queuedSdk=[],requests=[],dispatches=[],codes=[],atf=[],deferred=[],watches=[],active=[];
  const host={id:'native-1',isConnected:true,getBoundingClientRect:()=>({top:100,bottom:350,width:300,right:300,left:0})};
  const slot={getSlotElementId:()=>host.id};active.push(slot);
  let size=true,now=0;
  const window={values:{},adSlots:{LA:slot},innerWidth:1200,innerHeight:800,pageYOffset:0,
    addEventListener(){},removeEventListener(){},requestAnimationFrame(fn){fn();return 1;}};
  const context={window,Map,WeakMap,Object,Array,Number,JSON,performance:{now:()=>now},document:{hidden:false},
    initializeAdRuntimeMetadata:()=>true,AD_PUBLISHER_BINDINGS:{LA:{domId:'authored-D',gamPath:'/123/saved/path'}},
    _adPublisher:{element:id=>id==='LA'&&window.adSlots.LA===slot?host:null,current:value=>window.adSlots.LA===value,slotCode:()=> 'LA'},
    _adContainerRecovery:{inspect:()=>({candidates:[{domId:'authored-D',index:4,reason:'ready',current:true,width:300},{domId:'LA',index:8,reason:'foreign',current:false,width:0}]})},
    _adLayoutReadiness:{inspect:()=>({reason:'ready'}),defer:value=>deferred.push(value)},adRefresh340:{inspect:()=>({enabled:false})},
    getUnitConfigById:()=>({type,sizeMapName:'saved-map'}),rules:{LA:{enabled:true,fetchMarginPx:500,renderMarginPx:350}},
    isMobile:()=>false,LAZY_PREFETCH_PIXELS_MOBILE:350,LAZY_PREFETCH_PIXELS_DESKTOP:350,
    _adLastRefreshSentAt:Object.create(null),slotHasCurrentViewportSizes:()=>size,
    HAS_PREBID:prebid,pbjs:{version:'fixture-no-sdk-proof'},
    adUnitFromCode:code=>{codes.push(code);return {code:'native-1',mediaTypes:{banner:{sizes:[[300,250]]}},bids:bids?[{bidder:'openx',params:{unit:'saved-ssp-id'}}]:[]};},
    getAdUnitTimeoutMs:code=>{assert.equal(code,'LA');return 1234;},startATF:list=>atf.push(list),
    _adReady:{whenConsent:fn=>queuedConsent.push(fn),prebid:(yes,no)=>queuedSdk.push({yes,no}),request:(pb,value)=>requests.push({pb,value}),dispatch:(service,list)=>dispatches.push({service,list})},
    googletag:{cmd:{push:fn=>fn()},pubads:()=>service},
  };
  const service={getSlots:()=>active,addEventListener(){}};
  const patched=loading.patch(fixtureSource,input({LA:device(custom)}));
  vm.runInNewContext(patched,context);
  return {window,context,patched,slot,host,codes,atf,requests,dispatches,queuedConsent,queuedSdk,deferred,watches,
    size(value){size=value;},time(value){now=value;},grant(){for(const fn of queuedConsent.splice(0))fn();}};
}

test('3411 revenue program preserves 340 adaptive and measurement behavior except authored D diagnostics',()=>{
  const units={LA:device({mode:'lazy',distancePx:400,adaptive:true,maxPx:1200,estimateMs:500})};
  const before=historical.program(units),after=loading.program(units);
  assert.equal(after,before.replace('var current=rows.filter(function(row){return row.domId===id;});',
    'var domId=AD_PUBLISHER_BINDINGS[id]?AD_PUBLISHER_BINDINGS[id].domId:id;\n      var current=rows.filter(function(row){return row.domId===domId;});'));
  parse(after,{ecmaVersion:2015});
});

test('extra country IIFE and owned metadata remain unchanged; native/extended loading is explicit and single-install',()=>{
  const h=harness();assert.equal(h.window.countryRan,true);assert(h.patched.includes("'ad-runtime-3.41.1'"));
  assert(!h.patched.includes('ad-runtime-3.40.0'));assert(!h.patched.includes('ad-runtime-3.39.0'));
  assert.throws(()=>loading.patch(h.patched,input({LA:device()})),/already installed/);
  assert.throws(()=>loading.patch(fixtureSource,{core:{generatorProfileId:'ad-runtime-3.40.1'},revenueOptimization:{units:{}}}),/explicit validated input/);
  const inherited=loading.patch(fixtureSource,input({LA:device()}));
  assert(inherited.includes('function adWireConfiguredLazy(){}'),'no custom choice preserves original lazy scheduler');
});

test('3.41.1 preserves the A/B identity of new 1.7.2 and 1.7.3 loaders alongside supported predecessors',()=>{
  const h=harness();
  for(const version of ['1.6.0','1.6.1','1.6.2','1.6.3','1.7.0','1.7.1','1.7.2','1.7.3']){
    h.window.__AD_AB_LOADER={version};h.window.values={};
    h.window.fixture.kv('Variant','publisher');h.window.fixture.kv('VersionId','publisher');h.window.fixture.kv('section','news');
    assert.deepEqual(h.window.values,{section:'news'},version);
  }
  h.window.__AD_AB_LOADER={version:'unknown'};h.window.fixture.kv('Variant','publisher');assert.equal(h.window.values.Variant,'publisher');
});

test('custom BTF waits for CMP and owned SDK, builds actual N once, auctions then dispatches once',()=>{
  const h=harness();h.window.fixture.wire();assert.equal(h.queuedConsent.length,1);assert.equal(h.requests.length,0);assert.deepEqual(h.codes,[]);assert.equal(h.dispatches.length,0);
  h.grant();assert.equal(h.queuedSdk.length,1);assert.equal(h.requests.length,0);assert.deepEqual(h.codes,[]);
  h.queuedSdk[0].yes();assert.deepEqual(h.codes,['LA']);assert.equal(h.requests.length,1);
  const request=h.requests[0].value;assert.equal(request.adUnits[0].code,'native-1');assert.equal(request.adUnits[0].bids[0].params.unit,'saved-ssp-id');assert.equal(request.timeout,1234);assert.equal(h.dispatches.length,0);
  request.bidsBackHandler();request.bidsBackHandler();assert.equal(h.dispatches.length,1);assert.equal(h.dispatches[0].list[0],h.slot);
  h.window.fixture.wire();assert.equal(h.requests.length,1,'same slot is wired once');
});

test('custom BTF filters retirement before auction and before GAM without affecting its native code',()=>{
  for(const phase of ['consent','sdk','auction']){
    const h=harness();h.window.fixture.wire();
    if(phase!=='consent'){h.grant();if(phase==='auction')h.queuedSdk[0].yes();}
    h.window.adSlots.LA={getSlotElementId:()=> 'native-2'};
    if(phase==='consent')h.grant();else if(phase==='sdk')h.queuedSdk[0].yes();else h.requests[0].value.bidsBackHandler();
    assert.equal(h.dispatches.length,0,phase);assert.equal(h.requests.length,phase==='auction'?1:0,phase);
  }
});

test('custom BTF defers a size-less completion and supports consent-owned GAM fallback',()=>{
  const changed=harness();changed.window.fixture.wire();changed.grant();changed.queuedSdk[0].yes();changed.size(false);changed.requests[0].value.bidsBackHandler();
  assert.equal(changed.dispatches.length,0);assert.equal(changed.deferred[0],changed.slot);
  for(const mode of ['no-bids','sdk-refused','prebid-off']){
    const h=harness({bids:mode!=='no-bids',prebid:mode!=='prebid-off'});h.window.fixture.wire();assert.equal(h.dispatches.length,0);h.grant();
    if(mode==='sdk-refused')h.queuedSdk[0].no();else if(mode!=='prebid-off')h.queuedSdk[0].yes();
    assert.equal(h.requests.length,0);assert.equal(h.dispatches.length,1,mode);
    if(mode==='prebid-off'){assert.equal(h.queuedSdk.length,0);assert.deepEqual(h.codes,[]);}
  }
});

test('ATF keeps startATF ownership and D diagnostics describe the authored container',()=>{
  const h=harness({type:'ATF'});h.window.fixture.wire();assert.equal(h.atf.length,1);assert.equal(h.atf[0][0],h.slot);assert.equal(h.requests.length,0);assert.equal(h.queuedConsent.length,0);
  const position=h.window.__AD_REVENUE.snapshot().positions[0];assert.equal(position.id,'LA');assert.equal(position.containers.length,1);assert.equal(position.containers[0].index,4);assert.equal(position.containers[0].reason,'ready');
});

test('actual 333 output accepts loading at its owned metadata IIFE without rewriting country or metadata',async()=>{
  const [{positionFixture},{previewInput},{compileRuntime333},{descriptor}]=await Promise.all([
    import('../support/position-runtime-fixture.mjs'),import('../../worker/runtime-333/snapshot.mjs'),
    import('../../worker/runtime-333/compiler.mjs'),import('../../.generated/runtime-333-manifest.mjs'),
  ]);
  const parent=previewInput(positionFixture(true),descriptor,'20261221_220000'),source=compileRuntime333(parent).adsJs;
  const metadata=runtimeBody3411(source).find(n=>n.test?.argument?.callee?.name==='initializeAdRuntimeMetadata');
  const result=loading.patch(source,{...parent,...input({Billboard:device({mode:'immediate'}),P1:device({mode:'lazy',distancePx:450,adaptive:true,maxPx:1000,estimateMs:600})})});
  parse(result,{ecmaVersion:2015});assert(result.includes(source.slice(metadata.start,metadata.end)),'profile ownership stays with the compiler');
  assert(result.includes('var unit=HAS_PREBID?adUnitFromCode(id):null;'));
  assert(result.includes('_adReady.request(pbjs,{adUnits:[unit],timeout:getAdUnitTimeoutMs(id),bidsBackHandler:finish})'));
  assert(result.includes('startATF([slot])'));
  assert.equal((result.match(/var adRevenue=/g)||[]).length,1);
  assert.equal((result.match(/function initializeAdRuntimeMetadata/g)||[]).length,(source.match(/function initializeAdRuntimeMetadata/g)||[]).length);
});
