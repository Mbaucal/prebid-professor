import test from 'node:test';
import assert from 'node:assert/strict';
import {createArtifactBuilder3414} from '../../worker/runtime-3414/artifact-candidate.mjs';
import {createArtifactBuilder3414Preview2} from '../../worker/runtime-3414-preview2/artifact-candidate.mjs';
import {descriptor as parent} from '../../.generated/runtime-3414-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {stagedParsePage,returningVisitor} from '../support/staged-parse-page.mjs';

/* V-ALO-1. ads.js runs synchronously in <head>, GPT loads asynchronously and a
 * synchronous head or body script delays parsing, so GPT is ready before
 * DOMContentLoaded. The initial ATF scan then completes at DOMContentLoaded
 * while the CMP decision is still pending. Any container-recovery wake in that
 * window used to resume the viewport listener, which starts each ATF slot on
 * its own, so the first GAM request was split into one refresh per slot. */
const selected={...parent,id:'ad-runtime-3.41.4-preview.2',version:'3.41.4-preview.2'};
const ATF=['Adhesion','Billboard','Branding_Left','Branding_Right','P1'];

/** Synthetic AdX-only site shaped like the affected layout: a saved __BTF__ lazy rule, publisher IDs and duplicate-visible hosts. */
function stagedSite() {
  const config={enablePrebid:false,runtimeControls:{
    sticky:{bottomAdUnitId:'Sticky',topAdUnitId:'',refreshSeconds:30},currencyConversion:{enabled:false,url:''},output:{cleanComments:true},
    consentLifecycle:{mode:'recover',stallAfterMs:30000},containerRecovery:{enabled:true},
    publisherCompatibility:{schemaVersion:1,enabled:true,keywordSource:'global-binding',duplicateDomIds:'visible-only',sendPosition:true,
      legacyRefreshBucket:true,units:{Sticky:{domId:'Adhesion',gamCode:'Sticky',position:'Adhesion'}}}}};
  const unit=(code,type,map,order)=>({code,type,media_type:'banner',size_map_key:map,enabled:1,sort_order:order});
  const map=rows=>JSON.stringify(rows);
  return {site:{id:'staged-site',name:'Synthetic staged-parse site',domain:'staged.example.invalid',gam_path:'/999/staged/'},
    config:{config_json:JSON.stringify(config)},
    units:[unit('Sticky','ATF','sticky',0),unit('Billboard','ATF','billboard',1),unit('Branding_Left','ATF','branding',2),
      unit('Branding_Right','ATF','branding',3),unit('P1','ATF','box',4),unit('P2','BTF','box',5)],
    bidders:[],overrides:[],prebidBuilds:[],
    maps:[{name:'sticky',map_json:map([{viewport:[0,0],sizes:[[320,50]]},{viewport:[1024,0],sizes:[[728,90]]}])},
      {name:'billboard',map_json:map([{viewport:[0,0],sizes:[[300,250]]},{viewport:[1024,0],sizes:[[970,250],[728,90]]}])},
      {name:'branding',map_json:map([{viewport:[0,0],sizes:[]},{viewport:[1201,0],sizes:[[160,600]]}])},
      {name:'box',map_json:map([{viewport:[0,0],sizes:[[300,250]]}])}],
    rules:[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:800,refresh:{enabled:false}})},
      {rule_key:'__BTF__',rule_json:JSON.stringify({lazy:{enabled:true,fetchMarginPx:500,renderMarginPx:500}})}]};
}
const packages=new Map();
function build(kind) {
  if(!packages.has(kind))packages.set(kind,(async()=>{
    const snapshot=stagedSite(),saved=structuredClone(snapshot);
    const [builder,descriptor]=kind==='preview2'?[createArtifactBuilder3414Preview2(selected),selected]:[createArtifactBuilder3414(parent),parent];
    const candidate=await builder({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),prebid:null,buildTimestamp:'20261226_120000'});
    assert.deepEqual(snapshot,saved);assert.equal(candidate.manifest.mode.projection,'gam-only');
    const source=name=>new TextDecoder().decode(candidate.files[name]);
    // The saved __BTF__ rule keeps the optional Automatic BTF owner out of this package.
    assert(!source('ads.js').includes('createGamAutomaticLazy'));
    return source;
  })());
  return packages.get(kind);
}

/** Head script delay, then the body in three chunks separated by synchronous body scripts. */
async function stagedLoad(source,{headDelay,bodyGap,gptAt,decisionAfter}) {
  const page=stagedParsePage(source,{consentData:returningVisitor()}).run();
  let now=0;
  const at=async ms=>{assert(ms>=now);await page.tick(ms-now);now=ms;};
  const steps=[[gptAt,()=>page.gpt()],[headDelay,()=>page.openBody().parse([{id:'Branding_Left',className:'wrapperAd',width:160},
      {id:'Branding_Right',className:'wrapperAd',width:160},{id:'Billboard',className:'wrapperAd',width:970,after:50}])],
    [headDelay+bodyGap,()=>page.parse([{id:'P1',className:'wrapperAd',width:300,after:1600}])],
    [headDelay+2*bodyGap,()=>page.parse([{id:'P2',className:'wrapperAd',width:300,after:400},{id:'Adhesion',className:'wrapperAd',width:1280}])],
    [headDelay+2*bodyGap+10,()=>page.contentLoaded()],[headDelay+2*bodyGap+10+decisionAfter,()=>page.decide()]].sort((a,b)=>a[0]-b[0]);
  for(const [time,step] of steps){await at(time);step();}
  await at(now+3000);
  return page;
}
const timings=[{headDelay:80,bodyGap:20,gptAt:40,decisionAfter:300},{headDelay:200,bodyGap:60,gptAt:100,decisionAfter:300},
  {headDelay:380,bodyGap:80,gptAt:150,decisionAfter:120},{headDelay:250,bodyGap:150,gptAt:60,decisionAfter:600}];

for(const kind of ['preview2','3.41.4'])for(const file of ['ads.js','ads.min.js'])for(const timing of timings)
test(`${kind} ${file}: the first ATF slots go out in one refresh when parsing is delayed (${JSON.stringify(timing)})`,async()=>{
  const page=await stagedLoad((await build(kind))(file),timing);
  assert.deepEqual(page.errors,[]);
  const refreshes=page.refreshes();
  assert(refreshes.length>0,'the consent decision releases the initial request');
  assert.deepEqual([...refreshes[0].ids].sort(),[...ATF].sort(),`one batched initial GAM request, got ${JSON.stringify(refreshes.map(call=>call.ids))}`);
  assert.equal(refreshes.length,1,'no per-slot follow-up requests before the page scrolls');
  assert(!refreshes.some(call=>call.ids.includes('P2')),'the lazy BTF position waits for the viewport');
  // display() only registers slots here: the runtime disables the initial load and requests through refresh().
  assert(page.gamCalls.filter(call=>call.kind==='display').every(call=>call.at<refreshes[0].at));
});

test('GPT ready only after DOMContentLoaded also keeps one initial request',async()=>{
  const page=await stagedLoad((await build('preview2'))('ads.js'),{headDelay:20,bodyGap:10,gptAt:200,decisionAfter:300});
  assert.deepEqual(page.refreshes().map(call=>[...call.ids].sort()),[[...ATF].sort()]);
});
