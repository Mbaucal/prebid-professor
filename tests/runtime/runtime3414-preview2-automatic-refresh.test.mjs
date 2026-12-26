import test from 'node:test';
import assert from 'node:assert/strict';
import {createArtifactBuilder3414} from '../../worker/runtime-3414/artifact-candidate.mjs';
import {createArtifactBuilder3414Preview2} from '../../worker/runtime-3414-preview2/artifact-candidate.mjs';
import {descriptor as parent} from '../../.generated/runtime-3414-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {stagedParsePage,returningVisitor} from '../support/staged-parse-page.mjs';
import {createGamAutomaticLazy3413} from '../../worker/runtime-3413/browser-gam-lazy.mjs';
import {createGamAutomaticLazy3414Preview2} from '../../worker/runtime-3414-preview2/browser-gam-lazy.mjs';

/* MBA-521. Without a saved lazy rule the Automatic BTF owner loads ordinary GAM
 * BTF positions. Its readiness gate used to refuse a position it had already
 * handed to GAM whenever the tab was hidden or the position was collapsed, so
 * a 30-second refresh that was waiting in its 2-second batch window at that
 * moment was dropped without being deferred: the position never refreshed
 * again, even after the tab or the position came back. The refresh owner,
 * not the Automatic BTF owner, decides about a position GAM already has. */
const selected={...parent,id:'ad-runtime-3.41.4-preview.2',version:'3.41.4-preview.2'};
const REFRESH_SECONDS=30,BATCH_MS=2000;

function automaticSite() {
  const unit=(code,type,order)=>({code,type,media_type:'banner',size_map_key:'box',enabled:1,sort_order:order});
  return {site:{id:'automatic-site',name:'Synthetic Automatic BTF site',domain:'automatic.example.invalid',gam_path:'/999/automatic/'},
    config:{config_json:JSON.stringify({enablePrebid:false,runtimeControls:{sticky:{bottomAdUnitId:''},currencyConversion:{enabled:false,url:''},containerRecovery:{enabled:true}}})},
    units:[unit('Billboard','ATF',0),unit('P2','BTF',1)],bidders:[],overrides:[],prebidBuilds:[],
    maps:[{name:'box',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}])}],
    // No saved lazy rule: the optional Automatic BTF owner loads P2.
    rules:[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:800,refresh:{enabled:true,minSeconds:REFRESH_SECONDS,minViewPct:0,requirePreviousViewable:false,checkEveryMs:1000}})}]};
}
const packages=new Map();
function build(kind) {
  if(!packages.has(kind))packages.set(kind,(async()=>{
    const snapshot=automaticSite(),saved=structuredClone(snapshot);
    const [builder,descriptor]=kind==='preview2'?[createArtifactBuilder3414Preview2(selected),selected]:[createArtifactBuilder3414(parent),parent];
    const candidate=await builder({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),prebid:null,buildTimestamp:'20261226_120000'});
    assert.deepEqual(snapshot,saved);assert.equal(candidate.manifest.mode.projection,'gam-only');
    const source=name=>new TextDecoder().decode(candidate.files[name]);
    assert(source('ads.js').includes('function createGamAutomaticLazy3413('),'the Automatic BTF owner is in this package');
    return source;
  })());
  return packages.get(kind);
}

/** Loads the page, lets P2 load through the Automatic BTF owner and waits until its first refresh is queued in the batch window. */
async function loaded(source) {
  const page=stagedParsePage(source,{consentData:returningVisitor(),creatives:true,liveIntersections:true}).run();
  page.gpt().openBody().parse([{id:'Billboard',width:970,height:250},{id:'P2',width:300,height:250}]).contentLoaded();
  page.decide();await page.tick(3000);
  const initial=page.refreshes().flatMap(call=>call.ids);
  assert.deepEqual(initial.filter(id=>id==='P2'),['P2'],'P2 loads once through the Automatic BTF owner');
  assert.deepEqual(initial.filter(id=>id==='Billboard'),['Billboard']);
  const requested=page.refreshes().find(call=>call.ids.includes('P2')).at;
  // The refresh timer starts at the first in-view sample after render (3 s) and the queued refresh waits BATCH_MS.
  let waited=0;
  while(!queued(page)&&waited<60000){await page.tick(100);waited+=100;}
  assert(queued(page),'the P2 refresh reaches its batch window');
  assert(page.clock.now()-requested>=REFRESH_SECONDS*1000,'not before the refresh interval');
  return page;
}
/** The runtime's own diagnostics: P2's refresh is reserved and waiting in a batch. */
function queued(page) {
  const position=page.context.__AD_REVENUE.snapshot().positions.find(row=>row.id==='P2');
  return position?.refresh?.status==='queued';
}
const count=(page,id)=>page.refreshes().filter(call=>call.ids.includes(id)).length;

const disturbances={
  'the tab is hidden':{away:page=>page.hide(),back:page=>page.show()},
  'the position collapses':{away:page=>page.document.getElementById('P2').style.setProperty('display','none'),
    back:page=>page.document.getElementById('P2').style.removeProperty('display')},
};

for(const [name,disturbance]of Object.entries(disturbances))for(const file of ['ads.js','ads.min.js'])
  test('Preview2 '+file+': a refresh waiting in its batch window resumes after '+name+' and comes back',async()=>{
    const page=await loaded((await build('preview2'))(file));
    const before=count(page,'P2');assert.equal(before,1);
    disturbance.away(page);await page.tick(BATCH_MS+1000);
    assert.equal(count(page,'P2'),before,'nothing is requested while the position is away');
    disturbance.back(page);await page.tick((REFRESH_SECONDS+10)*1000);
    assert.deepEqual(page.errors,[]);
    assert(count(page,'P2')>before,'the P2 refresh resumes after '+name);
    assert(count(page,'Billboard')>1,'the ATF control position keeps refreshing');
  });

for(const kind of ['preview2','parent'])test((kind==='preview2'?'Preview2':'3.41.4')+' control: an undisturbed queued P2 refresh is sent when its batch window ends',async()=>{
  const page=await loaded((await build(kind))('ads.js'));
  await page.tick(BATCH_MS+1000);
  assert.deepEqual(page.errors,[]);assert.equal(count(page,'P2'),2);
});

test('the frozen 3.41.4 release still loses the P2 refresh in the same case (documented in its notice)',async()=>{
  const page=await loaded((await build('parent'))('ads.js'));
  page.hide();await page.tick(BATCH_MS+1000);page.show();await page.tick((REFRESH_SECONDS+10)*2000);
  assert.deepEqual(page.errors,[]);
  assert.equal(count(page,'P2'),1,'3.41.4 never refreshes P2 again');
  assert(count(page,'Billboard')>2,'while its ATF control keeps refreshing');
});

test('the Preview2 owner differs from the frozen 3.41.3 owner only in its name and the handed-job gate',()=>{
  const inherited=createGamAutomaticLazy3413.toString(),fork=createGamAutomaticLazy3414Preview2.toString();
  const gate='return !job || ready(job);',fixed='return !job || handed(job) || ready(job);';
  assert.equal(inherited.split(gate).length,2);assert.equal(fork.split(fixed).length,2);
  assert.equal(fork.replace('createGamAutomaticLazy3414Preview2','createGamAutomaticLazy3413').replace(fixed,gate),inherited);
});

test('a handed position stays requestable for refresh while hidden or collapsed; an unsent one still waits',()=>{
  let allowed=true;const handed=new Set(),hosts={P2:{id:'P2',isConnected:true},P3:{id:'P3',isConnected:true}};
  const win={adSlots:{P2:{code:'P2'},P3:{code:'P3'}},IntersectionObserver:function(callback){return {observe(){},unobserve(){},disconnect(){}};}};
  const owner=createGamAutomaticLazy3414Preview2(win,{displayPct:.5},{current:slot=>win.adSlots[slot.code]===slot,element:code=>hosts[code],
    requestable:()=>allowed,rule:()=>null,excluded:()=>false,config:()=>({type:'BTF'}),handed:code=>handed.has(code),enqueue:fn=>fn(),dispatch(){}});
  owner.observeAll();handed.add('P2');allowed=false;
  assert.equal(owner.requestable(win.adSlots.P2),true,'refresh owns a handed position');
  assert.equal(owner.requestable(win.adSlots.P3),false,'the Automatic owner still gates its own first request');
  allowed=true;assert.equal(owner.requestable(win.adSlots.P3),true);
  assert.equal(owner.requestable({code:'unknown'}),true,'slots it never owned are not gated');
});
