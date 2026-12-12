import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { parse } from 'acorn';
import { managedMonetizationSite } from './managed-monetization-site.mjs';
import { descriptor } from '../../.generated/runtime-3354-manifest.mjs';
import { previewInput } from '../../worker/runtime-3354/snapshot.mjs';
import { compileRuntime3354 } from '../../worker/runtime-3354/compiler.mjs';
import { applyContainerWidth } from '../../worker/runtime-336/container-width.mjs';

// Execute the emitted GPT, cache and Prebid helpers with synthetic layout and
// demand only. In particular, the GAM-only artifact omits the outstream engine.
function compiled(enablePrebid) {
  const site = managedMonetizationSite({enablePrebid,cache:enablePrebid,ids:['P1','P2']});
  const previous = compileRuntime3354(previewInput(site, descriptor, '20261211_120000')).adsJs;
  const source = applyContainerWidth(previous);
  const functions = new Set([
    'adContainerWidth','adFittingSizes','adContainerFit','adContainerSignature','adContainerBlocked',
    'adApplyContainerMapping','adContainerEligible','adBannerSizes','slotHasCurrentViewportSizes',
    'defineAllSlots','adUnitFromCode','adViewportSizes','dedupeSizes','sizesFromSizeMapName',
    'buildPrebidSizeConfigFromName','sizesFromPrebidConfigName','sizeAllowed',
  ]);
  const code = [];
  (function walk(node) {
    if (!node || typeof node !== 'object') return;
    if (node.type === 'FunctionDeclaration' && functions.has(node.id.name)) {
      code.push(source.slice(node.start,node.end));
    }
    if (node.type === 'CallExpression' && node.callee.name === 'createAdBidCache') {
      const hook = node.arguments[2].properties.find(property => property.key.name === 'sizes').value;
      code.push('var options = {sizes:' + source.slice(hook.start,hook.end) + '};');
    }
    for (const value of Object.values(node)) {
      if (Array.isArray(value)) value.forEach(walk);
      else if (typeof value === 'object') walk(value);
    }
  })(parse(source, {ecmaVersion:2015}));
  return {previous,source,helpers:code.join('\n')};
}
const withBids = compiled(true);
const gamOnly = compiled(false);
const desktop = [[728,90],[300,250]];
const narrow = [[300,250]];
function harness(prebid=true) {
  const displays = [], destroyed = [];
  const hosts = {P1:{id:'P1',width:450},P2:{id:'P2',width:800}};
  for (const host of Object.values(hosts)) host.getBoundingClientRect = () => ({width:host.width});
  const cfg = {formats:['banner'],sizeMapName:'display',prebidSizeConfigName:'display',sizes:desktop};
  const maps = {display:[
    {viewport:[1000,600],sizes:desktop},
    {viewport:[800,0],sizes:[]},
    {viewport:[0,0],sizes:[[320,100]]},
  ]};
  const googletag = {
    cmd:{push:fn=>fn()},
    sizeMapping() {
      const rows=[];
      return {
        addSize(viewport,sizes) { rows.push([viewport,sizes]);return this; },
        build() { return rows; }
      };
    },
    defineSlot(path,sizes,id) {
      return {path,sizes,id,mappings:[],getSlotElementId:()=>id,
        defineSizeMapping(mapping) { this.mappings.push(mapping);return this; },
        addService(){}, setConfig(){}};
    },
    destroySlots(slots){destroyed.push(...slots);},
    pubads:()=>({collapseEmptyDivs(){},setCentering(){}}),
    display:id=>displays.push(id),
  };
  const win = {innerWidth:1300,innerHeight:850,adSlots:{},getComputedStyle:el=>el.style||{}};
  const c=vm.createContext({
    window:win,document:{getElementById:id=>hosts[id]},googletag,adUnitPath:'/test/',
    _adManagedRegistrationUnits:hosts,adContainerMappings:new WeakMap(),adContainerRetry:new WeakMap(),_adDiscovery:{failed:{}},
    _adLifecycle:{capture:()=>({}),valid:()=>true,defined:()=>true},
    applyImmediateTargeting(){}, takeOverEnsureCodelessGuard(){},COLLAPSE_EMPTY_SLOTS:false,
    STICKY_TARGET_ID:'',STICKY_TOP_TARGET_ID:'',DEBUG_MODE:false,
    getUnitConfigById:()=>cfg, SIZE_MAPS_RAW:maps, PREBID_SIZE_CONFIGS_RAW:{},
    HAS_PREBID:prebid,BIDDERS:[],VIDEO_BIDDERS:[],
    ...(prebid ? {AD_OUTSTREAM:{units:{}},AD_DEALS:{},applyDealParams:x=>x,applyOutstreamUnit:x=>x} : {}),
  });
  vm.runInContext((prebid?withBids:gamOnly).helpers,c);
  return {c,hosts,cfg,win,maps,displays,destroyed};
}

test('initial base sizes and GPT mappings are isolated per host sharing a desktop map',()=>{
  for (const prebid of [false,true]) {
    const {c,hosts,win,maps,displays}=harness(prebid);
    c.defineAllSlots([hosts.P1,hosts.P2]);
    assert.deepEqual(displays,['P1','P2']);
    const {P1,P2}=win.adSlots;
    assert.deepEqual(structuredClone(P1.sizes),narrow);
    assert.deepEqual(structuredClone(P1.mappings),[[[[0,0],narrow]]]);
    assert.deepEqual(structuredClone(P2.sizes),desktop);
    assert.equal(c.adContainerEligible('P1'),true);
    assert.equal(P1.mappings.length,1);
    hosts.P1.width=730;
    assert.equal(c.adContainerEligible('P1'),true);
    assert.deepEqual(structuredClone(P1.mappings[1]),[[[0,0],desktop]]);
    hosts.P1.width=700;
    assert.equal(c.adContainerEligible('P1'),true);
    assert.deepEqual(structuredClone(P1.mappings[2]),[[[0,0],narrow]]);
    assert.equal(P2.mappings.length,1);
    assert.deepEqual(maps.display[0].sizes,desktop);
    assert.deepEqual(displays,['P1','P2']);
  }
});

test('no fitting width waits and resumes, disabled viewport cannot fall back to a smaller row',()=>{
  const {c,hosts,win,displays}=harness();
  hosts.P1.width=250;
  assert.equal(c.adContainerBlocked('P1'),true);
  assert.equal(c.adContainerEligible('P1'),false);
  assert.equal(c.adUnitFromCode('P1'),null);
  c.defineAllSlots([hosts.P1]);
  assert.deepEqual(displays,[]);
  hosts.P1.width=800;
  win.innerHeight=500;
  assert.equal(c.adContainerBlocked('P1'),false);
  assert.equal(c.adContainerEligible('P1'),false);
  assert.equal(c.adUnitFromCode('P1'),null);
  win.innerWidth=760;
  assert.equal(c.adContainerEligible('P1'),true);
  c.defineAllSlots([hosts.P1]);
  assert.deepEqual(displays,['P1']);
  assert.deepEqual(structuredClone(win.adSlots.P1.sizes),[[320,100]]);
});

test('content width includes fractional edges, padding, borders and scrollbar limits',()=>{
  const {c,hosts}=harness();
  const el=hosts.P1;
  el.style={paddingLeft:'10px',paddingRight:'10px',borderLeftWidth:'1px',borderRightWidth:'1px'};
  el.width=321.9;
  el.clientWidth=320;
  assert.equal(c.adContainerWidth('P1'),299);
  assert.equal(c.adContainerBlocked('P1'),true);
  el.width=322;
  assert.equal(c.adContainerEligible('P1'),true);
  el.clientWidth=305;
  assert.equal(c.adContainerWidth('P1'),285);
  assert.equal(c.adContainerBlocked('P1'),true);
});

test('Prebid sizeConfig, auction sizes and cached bids observe the current fit after narrowing',()=>{
  const {c,hosts}=harness();
  const el=hosts.P2;
  const wide=c.adContainerSignature('P2');
  assert.equal(c.sizeAllowed('P2',728,90),true);
  el.width=720;
  const limited=c.adContainerSignature('P2');
  assert.notEqual(wide,limited);
  assert.equal(c.sizeAllowed('P2',728,90),false);
  assert.equal(c.sizeAllowed('P2',300,250),true);
  const unit=c.adUnitFromCode('P2');
  assert.deepEqual(structuredClone(unit.mediaTypes.banner.sizes),narrow);
  assert.deepEqual(structuredClone(unit.mediaTypes.banner.sizeConfig[0].sizes),narrow);
  assert.deepEqual(structuredClone(unit.sizeConfig[0].sizes),narrow);
  el.width=450;
  assert.equal(c.adContainerSignature('P2'),limited);
  el.width=200;
  assert.equal(c.sizeAllowed('P2',300,250),false);
});

test('distinct Prebid and conditional GAM rows retain their own constraints',()=>{
  const {c,cfg,maps,hosts}=harness();
  cfg.sizeMapName='article';
  maps.article=[{viewport:[0,0],sizes:[[300,600]]}];
  c.PREBID_SIZE_CONFIGS_RAW.display=[{minViewPort:[0,0],sizes:[[600,400]]}];
  assert.equal(c.adContainerEligible('P1'),true);
  assert.equal(c.adUnitFromCode('P1'),null);
  const before=c.adContainerSignature('P1');
  hosts.P1.width=600;
  assert.notEqual(c.adContainerSignature('P1'),before);
  assert.deepEqual(structuredClone(c.adUnitFromCode('P1').mediaTypes.banner.sizes),[[600,400]]);
  assert.deepEqual(structuredClone(c.adContainerFit('P1',cfg).gam),[[300,600]]);
});

test('unmapped banners still respect width, fluid and special formats retain their paths',()=>{
  const {c,cfg}=harness();
  cfg.sizeMapName=cfg.prebidSizeConfigName=null;
  cfg.sizes=[[900,250],'fluid'];
  assert.deepEqual(structuredClone(c.adContainerFit('P1',cfg).gam),['fluid']);
  assert.equal(c.adUnitFromCode('P1'),null);
  cfg.sizes=[728,90];
  assert.equal(c.adContainerBlocked('P1'),true);
  c.STICKY_TARGET_ID='P1';
  assert.equal(c.adContainerSignature('P1'),'');
  assert.equal(c.adContainerEligible('P1'),true);
  c.STICKY_TARGET_ID='';
  c.AD_OUTSTREAM.units.P1={};
  assert.equal(c.adContainerFit('P1',cfg),null);
  assert.equal(c.adContainerFit('document-overlay',cfg),null);
});

test('a missing GPT map cannot silently send a larger default',()=>{
  const {c,hosts,win,displays,destroyed}=harness();
  let now=10000;
  c.Date={now:()=>now};
  const builder=c.googletag.sizeMapping;
  c.googletag.sizeMapping=()=>({addSize(){return this;},build:()=>null});
  c.defineAllSlots([hosts.P1]);
  assert.deepEqual(displays,[]);
  assert.equal(destroyed.length,1);
  c.googletag.sizeMapping=builder;
  assert.equal(c.adContainerEligible('P1'),false);
  now+=1000;
  assert.equal(c.adContainerEligible('P1'),true);
  c.defineAllSlots([hosts.P1]);
  assert.deepEqual(displays,['P1']);
  win.adSlots.P1.defineSizeMapping=()=>{throw Error('mapping failure');};
  hosts.P1.width=800;
  assert.equal(c.adContainerEligible('P1'),false);
});

test('the transformation rejects drift or reapplication and leaves historical artifacts intact',()=>{
  for (const {source,previous} of [gamOnly,withBids]) {
    assert.doesNotMatch(previous,/adContainerSignature/);
    assert.match(source,/containerBlocked:adContainerBlocked,sizes:adContainerEligible/);
    assert.throws(()=>applyContainerWidth(source),/boundary/);
    assert.throws(()=>applyContainerWidth(previous.replace('function adUnitFromCode(code){','')), /boundary/);
  }
});
