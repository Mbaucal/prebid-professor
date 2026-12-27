import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {parse} from 'acorn';
import {createArtifactBuilder3414Preview2} from '../../worker/runtime-3414-preview2/artifact-candidate.mjs';
import {createArtifactBuilder3414Preview3} from '../../worker/runtime-3414-preview3/artifact-candidate.mjs';
import {descriptor as preview2} from '../../.generated/runtime-3414-preview2-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {checkedPrebid341} from '../support/runtime341-native-fixture.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

/* Sticky refresh after the Sticky fade-in (3.41.4 Preview3).
 *
 * The Sticky host starts at opacity 0 / visibility hidden and fades in after
 * render. GPT reports the rendered Sticky as 100% visible and starts the
 * refresh timer; in the same frame the controller's own IntersectionObserver
 * callback measures opacity 0 and pauses it. The fade then ends without any
 * further observer or GPT event. These checks run the actual generated
 * refresh controller of each package (readable and minified) with fake timers,
 * a manual IntersectionObserver, a GPT listener stub and computed styles that
 * change only through the fade. */
const selected={...preview2,id:'ad-runtime-3.41.4-preview.3',version:'3.41.4-preview.3'};
const STAMP='20261227_120000',SID='Sticky';
const RULE={enabled:true,minViewPct:60,exitViewPct:59,accumulateViewTime:false,minSeconds:30,maxRefreshes:20,minGapSeconds:30,checkEveryMs:1000,requirePreviousViewable:false};
const decode=bytes=>new TextDecoder().decode(bytes);

function stickySite(prebid) {
  const snapshot=bidCacheSite(),config=JSON.parse(snapshot.config.config_json);
  config.enablePrebid=prebid;config.runtimeControls.sticky={bottomAdUnitId:SID};
  snapshot.config.config_json=JSON.stringify(config);
  snapshot.units.push({code:SID,type:'ATF',media_type:'banner',size_map_key:'sticky',enabled:1,sort_order:9});
  snapshot.maps.push({name:'sticky',map_json:JSON.stringify([{viewport:[0,0],sizes:[[320,50]]},{viewport:[1024,0],sizes:[[728,90]]}])});
  snapshot.rules.push({rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:800,refresh:{enabled:true,minSeconds:30,checkEveryMs:1000}})});
  return snapshot;
}
const packages=new Map();
async function build(kind,prebid) {
  const key=kind+'/'+prebid;
  if(!packages.has(key))packages.set(key,(async()=>{
    const snapshot=stickySite(prebid),proof=prebid?await checkedPrebid341(snapshot):null;
    const [builder,descriptor]=kind==='preview3'?[createArtifactBuilder3414Preview3(selected),selected]:[createArtifactBuilder3414Preview2(preview2),preview2];
    const candidate=await builder({snapshot,prebid:proof?.prebid??null,buildTimestamp:STAMP,pin:pinRuntime(descriptor,{allowPreview:true})});
    assert.equal(candidate.manifest.mode.projection,prebid?'native':'gam-only');
    return {readable:decode(candidate.files['ads.js']),minified:decode(candidate.files['ads.min.js'])};
  })());
  return packages.get(key);
}
/** The exact refresh controller declaration emitted in the package. */
function controller(source) {
  const found=[];
  (function walk(node){
    if(!node||typeof node!=='object')return;
    if(node.type==='VariableDeclaration'&&node.declarations.length===1&&node.declarations[0].id.name==='adRefresh340'){found.push(node);return;}
    for(const value of Object.values(node))if(Array.isArray(value))value.forEach(walk);else if(value&&typeof value==='object')walk(value);
  })(parse(source,{ecmaVersion:2015}));
  assert.equal(found.length,1,'one refresh controller');
  return new vm.Script(source.slice(found[0].start,found[0].end));
}

function page(script) {
  let time=0,seq=0,timersSet=0,active=true;
  const timers=new Map(),calls=[],events=[],gpt=new Map(),observers=[];
  const style={opacity:'0',visibility:'hidden'};
  const visible={display:'block',visibility:'visible',opacity:'1',overflowX:'visible',overflowY:'visible',contentVisibility:'visible'};
  const html={parentElement:null,getBoundingClientRect:()=>({left:0,top:0,right:1600,bottom:900,width:1600,height:900})};
  // The fixed Sticky host at the viewport bottom with its creative frame.
  const host={id:SID,isConnected:true,hidden:false,textContent:'',firstElementChild:{},parentElement:html,
    getBoundingClientRect:()=>({left:436,top:810,right:1164,bottom:900,width:728,height:90})};
  const frame={parentElement:host,hidden:false,getBoundingClientRect:()=>({left:436,top:810,right:1164,bottom:900,width:728,height:90})};
  host.querySelector=()=>frame;
  const slot={id:SID,getResponseInformation:()=>null,getTargeting:()=>[]};
  const sticky={closed:false};
  const context={
    Array,Boolean,Map,Math,Number,Set,isFinite,JSON,Object,
    STICKY_TARGET_ID:SID,_sticky:sticky,HAS_PREBID:false,BIDDERS:[],GAM_NOREFRESH_ADVERTISER_IDS:[],REFRESH_EXCLUDE_IDS:[],
    _adKeywordGate:{pauseRefresh:()=>false},_adLastRefreshSentAt:{[SID]:0},_refreshCounts:{},_slotState:{},_lastRefreshAt:{},
    _adOperations3412:{reserve:()=>({}),finish(){},commit(){}},_gamReporting:{plan(){}},
    _adPublisher:{slotCode:value=>value.id,element:()=>host,event:fn=>fn},
    _adReady:{dispatch(){calls.push(time);},request(){},clearNative(){},refreshEpoch:()=>0,commitCache(){}},
    adContainerSticky:id=>id===SID,adUnitFromCode:()=>null,adRevenueEvent:(id,reason)=>events.push(time+':'+reason),
    clearStickyTimer(){},clearStickyEmptyRetryTimer(){},
    getAdUnitRefreshRule:()=>({...RULE}),getAdUnitTimeoutMs:()=>800,slotHasCurrentViewportSizes:()=>true,
    now:()=>time,pageActive:()=>active,
    setTimeout(fn,ms){timersSet++;timers.set(++seq,{fn,at:time+Math.max(0,ms||0)});return seq;},
    clearTimeout(id){timers.delete(id);},
    document:{documentElement:html,hidden:false},
    googletag:{cmd:{push:fn=>fn()},pubads:()=>({addEventListener:(name,fn)=>gpt.set(name,fn)})},
    IntersectionObserver:class{constructor(callback){this.callback=callback;observers.push(this);}observe(target){this.target=target;}disconnect(){this.disconnected=true;}},
  };
  context.window={adSlots:{[SID]:slot},innerWidth:1600,innerHeight:900,
    getComputedStyle:node=>node===host?{...visible,...style}:visible};
  script.runInNewContext(context);
  const refresh=context.adRefresh340;
  // A program without a mixed Sticky startup starts the listener from its timer setup.
  if(!gpt.has('slotVisibilityChanged'))refresh.start();
  const p={
    calls,events,get timersSet(){return timersSet;},get pending(){return timers.size;},
    at(end){
      for(let count=0;;count++){
        assert(count<1000,'Unexpected timer loop');
        const next=[...timers].sort((a,b)=>a[1].at-b[1].at)[0];
        if(!next||next[1].at>end)break;
        time=next[1].at;timers.delete(next[0]);next[1].fn();
      }
      time=end;return p;
    },
    // GPT slotRenderEnded: rendered(), then the Sticky handler starts its timer setup.
    render(){refresh.rendered({slot,isEmpty:false,size:[728,90]});refresh.sticky();return p;},
    gpt(pct){gpt.get('slotVisibilityChanged')({slot,inViewPercentage:pct});return p;},
    observer(){for(const observer of observers)if(!observer.disconnected)observer.callback([{target:observer.target}]);return p;},
    fadeIn(){style.opacity='1';style.visibility='visible';return p;},
    hide(){style.opacity='0';style.visibility='hidden';return p;},
    tab(hidden){active=!hidden;(hidden?context.window.__ADS_PAUSE_DWELL:context.window.__ADS_RESUME_DWELL)();return p;},
    close(){sticky.closed=true;refresh.close();return p;},
  };
  return p;
}
/** GPT 100% and the first observer callback in the same frame, before the 0.35 s fade-in. */
const race=p=>p.render().at(16).gpt(100).observer().at(366).fadeIn();
const scenarios={
  race:p=>race(p).at(90000),
  // The steady state: the observer callback follows the finished fade-in.
  steady:p=>p.render().at(16).gpt(100).at(366).fadeIn().observer().at(90000),
  // A second GPT event (AdX-like slide-in) already restarted the timer before.
  secondEvent:p=>race(p).at(400).gpt(96).gpt(100).at(90000),
  hiddenForever:p=>p.render().at(16).gpt(100).observer().at(90000),
  tabHidden:p=>race(p).at(500).tab(true).at(20000).tab(false).at(90000),
};
const run=(source,name)=>{const p=page(controller(source));scenarios[name](p);return p;};

for(const prebid of [true,false])test(`Preview3 ${prebid?'Prebid ON':'GAM / AdX only'} Sticky refreshes after its fade-in; Preview2 stalls`,async()=>{
  const previous=await build('preview2',prebid),next=await build('preview3',prebid);
  for(const variant of ['readable','minified']){
    const stalled=run(previous[variant],'race');
    assert.deepEqual(stalled.calls,[],'Preview2 documents the defect: the paused Sticky timer never restarts');
    assert(stalled.events.includes('16:refresh-paused-visibility'));
    const fixed=run(next[variant],'race');
    // Paused at 16 ms, measured again at 1016 ms (check interval), refreshed 30 s later.
    assert.deepEqual(fixed.calls,[31016],variant+': exactly one Sticky refresh after the full dwell');
    assert.deepEqual(fixed.events.filter(event=>event.endsWith('refresh-timer')),['16:refresh-timer','1016:refresh-timer']);
  }
});

for(const prebid of [true,false])test(`Preview3 ${prebid?'Prebid ON':'GAM / AdX only'} keeps steady-state and GPT-driven refresh timing unchanged`,async()=>{
  const previous=await build('preview2',prebid),next=await build('preview3',prebid);
  for(const variant of ['readable','minified'])for(const name of ['steady','secondEvent','tabHidden']){
    const before=run(previous[variant],name),after=run(next[variant],name);
    if(name==='tabHidden'){
      // The race pause is followed by a hidden tab before the re-check: no request
      // while hidden; the resumed tab samples the Sticky and starts a full dwell.
      assert.deepEqual(before.calls,[50000]);assert.deepEqual(after.calls,[50000]);
      continue;
    }
    assert.deepEqual(after.calls,before.calls,variant+' '+name);
    assert.equal(after.calls.length,1,variant+' '+name+': one refresh, never a double request');
    // After the race pause the single re-check is scheduled; the next GPT event
    // restarts the timer and cancels it. The steady state schedules nothing new.
    assert.equal(after.timersSet,before.timersSet+(name==='secondEvent'?1:0),variant+' '+name+': no additional polling');
    assert.equal(after.pending,before.pending,variant+' '+name);
  }
});

for(const prebid of [true,false])test(`Preview3 ${prebid?'Prebid ON':'GAM / AdX only'} never refreshes a hidden or closed Sticky and does not poll it`,async()=>{
  const previous=await build('preview2',prebid),next=await build('preview3',prebid);
  for(const variant of ['readable','minified']){
    const before=run(previous[variant],'hiddenForever'),after=run(next[variant],'hiddenForever');
    assert.deepEqual(before.calls,[]);assert.deepEqual(after.calls,[]);
    assert.equal(after.timersSet,before.timersSet+1,'a hidden Sticky is measured exactly once more');
    assert.equal(after.pending,0,'nothing remains scheduled for a hidden Sticky');
    // Closed while the single re-check is waiting.
    const closed=page(controller(next[variant]));race(closed).at(500).close();
    const scheduled=closed.timersSet;closed.at(90000);
    assert.deepEqual(closed.calls,[],'a closed Sticky is never refreshed');
    assert.equal(closed.timersSet,scheduled,'a closed Sticky schedules no further check');
    assert.equal(closed.pending,0);
    assert(closed.events.includes('500:refresh-closed'));
  }
});
