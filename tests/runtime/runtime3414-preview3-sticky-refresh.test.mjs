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

// The fixed Sticky host at the viewport bottom; an in-content Billboard inside
// and above the 1600x900 viewport.
const STICKY_BOX={left:436,top:810,right:1164,bottom:900,width:728,height:90};
const IN={left:0,top:100,right:970,bottom:350,width:970,height:250},OUT={left:0,top:-400,right:970,bottom:-150,width:970,height:250};
/** id/sticky: the position; shown: the host starts visible (no fade-in);
 * rule: saved refresh rule overrides. samples counts geometry measurements. */
function page(script,{id=SID,sticky=true,shown=false,box=STICKY_BOX,rule={}}={}) {
  let time=0,skew=0,seq=0,timersSet=0,samples=0,active=true,frameBox=box;
  const timers=new Map(),calls=[],events=[],gpt=new Map(),observers=[];
  const style=shown?{opacity:'1',visibility:'visible'}:{opacity:'0',visibility:'hidden'};
  const visible={display:'block',visibility:'visible',opacity:'1',overflowX:'visible',overflowY:'visible',contentVisibility:'visible'};
  const html={parentElement:null,getBoundingClientRect:()=>({left:0,top:0,right:1600,bottom:900,width:1600,height:900})};
  // The position host with its creative frame; geometry() measures the frame once per sample.
  const host={id,isConnected:true,hidden:false,textContent:'',firstElementChild:{},parentElement:html,
    getBoundingClientRect:()=>frameBox};
  const frame={parentElement:host,hidden:false,getBoundingClientRect:()=>{samples++;return frameBox;}};
  host.querySelector=()=>frame;
  const slot={id,getResponseInformation:()=>null,getTargeting:()=>[]};
  const stickyState={closed:false};
  const context={
    Array,Boolean,Map,Math,Number,Set,isFinite,JSON,Object,
    STICKY_TARGET_ID:SID,_sticky:stickyState,HAS_PREBID:false,BIDDERS:[],GAM_NOREFRESH_ADVERTISER_IDS:[],REFRESH_EXCLUDE_IDS:[],
    _adKeywordGate:{pauseRefresh:()=>false},_adLastRefreshSentAt:{[id]:0},_refreshCounts:{},_slotState:{},_lastRefreshAt:{},
    _adOperations3412:{reserve:()=>({}),finish(){},commit(){}},_gamReporting:{plan(){}},
    _adPublisher:{slotCode:value=>value.id,element:()=>host,event:fn=>fn},
    _adReady:{dispatch(){calls.push(time);},request(){},clearNative(){},refreshEpoch:()=>0,commitCache(){}},
    adContainerSticky:value=>sticky&&value===id,adUnitFromCode:()=>null,adRevenueEvent:(_id,reason)=>events.push(time+':'+reason),
    clearStickyTimer(){},clearStickyEmptyRetryTimer(){},
    getAdUnitRefreshRule:()=>({...RULE,...rule}),getAdUnitTimeoutMs:()=>800,slotHasCurrentViewportSizes:()=>true,
    // now() is the wall clock (Date.now); timers follow the monotonic timer clock.
    now:()=>time-skew,pageActive:()=>active,
    setTimeout(fn,ms){timersSet++;timers.set(++seq,{fn,at:time+Math.max(0,ms||0)});return seq;},
    clearTimeout(timer){timers.delete(timer);},
    document:{documentElement:html,hidden:false},
    googletag:{cmd:{push:fn=>fn()},pubads:()=>({addEventListener:(name,fn)=>gpt.set(name,fn)})},
    IntersectionObserver:class{constructor(callback){this.callback=callback;observers.push(this);}observe(target){this.target=target;}disconnect(){this.disconnected=true;}},
  };
  context.window={adSlots:{[id]:slot},innerWidth:1600,innerHeight:900,
    getComputedStyle:node=>node===host?{...visible,...style}:visible};
  script.runInNewContext(context);
  const refresh=context.adRefresh340;
  // A program without a mixed Sticky startup starts the listener from its timer setup.
  if(!gpt.has('slotVisibilityChanged'))refresh.start();
  const p={
    calls,events,get timersSet(){return timersSet;},get pending(){return timers.size;},get samples(){return samples;},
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
    render(){refresh.rendered({slot,isEmpty:false,size:sticky?[728,90]:[970,250]});if(sticky)refresh.sticky();return p;},
    gpt(pct){gpt.get('slotVisibilityChanged')({slot,inViewPercentage:pct});return p;},
    observer(){for(const observer of observers)if(!observer.disconnected)observer.callback([{target:observer.target}]);return p;},
    fadeIn(){style.opacity='1';style.visibility='visible';return p;},
    hide(){style.opacity='0';style.visibility='hidden';return p;},
    // Scrolling moves the frame; only observer() or gpt() report it.
    box(value){frameBox=value;return p;},
    // The wall clock is set back by ms (clock adjustment); timers keep their schedule.
    clock(ms){skew+=ms;return p;},
    tab(hidden){active=!hidden;(hidden?context.window.__ADS_PAUSE_DWELL:context.window.__ADS_RESUME_DWELL)();return p;},
    close(){stickyState.closed=true;refresh.close();return p;},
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
const run=(source,name,options)=>{const p=page(controller(source),options);scenarios[name](p);return p;};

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

/* The re-check is one extra geometry sample with its own timer, and it covers
 * every position, not only the Sticky. measure() itself never touches an
 * inherited pending retry (gap, visibility, startup) or refresh timer. Like an
 * observer callback, the sample it takes can start the dwell when it finds the
 * position back in view, which replaces a waiting retry; the minimum gap still
 * holds the request. Each check below names the reviewed call site or condition
 * it pins. */
const BILLBOARD={id:'Billboard',sticky:false,shown:true,box:IN};
const recheck={
  // minGapSeconds 60 > minSeconds 30: the dwell ends at 30 s and the inherited
  // gap retry waits until 60 s. The observer then reports a style-hidden
  // position; it is shown again without any observer or GPT event.
  stickyGapFlicker:[{rule:{minGapSeconds:60}},p=>p.render().at(16).fadeIn().gpt(100).at(30500).hide().observer().at(35000).fadeIn().at(200000)],
  billboardGapFlicker:[{...BILLBOARD,rule:{minGapSeconds:60}},p=>p.render().at(3000).at(33500).hide().observer().at(38000).fadeIn().at(200000)],
  // Shown again before the re-check: the re-check starts the dwell, the gap still holds the request.
  stickyGapShortFlicker:[{rule:{minGapSeconds:60}},p=>p.render().at(16).fadeIn().gpt(100).at(30500).hide().observer().at(30800).fadeIn().at(200000)],
  // resume(): the tab returns while the position is style-hidden; it is shown without an event.
  stickyResumeHidden:[{},p=>p.render().at(16).fadeIn().gpt(100).at(10000).tab(true).at(12000).hide().at(20000).tab(false).at(20500).fadeIn().at(120000)],
  billboardResumeHidden:[BILLBOARD,p=>p.render().at(3000).at(10000).tab(true).at(12000).hide().at(20000).tab(false).at(20500).fadeIn().at(120000)],
  // Timer expiry: the wall clock was set back 5 ms, so the dwell timer expires with
  // remaining time and measures again; the position is style-hidden at that moment.
  stickyExpiryHidden:[{},p=>p.render().at(16).fadeIn().gpt(100).at(1000).clock(5).at(29000).hide().at(30500).fadeIn().at(120000)],
  billboardExpiryHidden:[BILLBOARD,p=>p.render().at(3000).at(4000).clock(5).at(32000).hide().at(33500).fadeIn().at(120000)],
  // Never in view: observer callbacks and a tab resume measure a position that was already outside.
  billboardNeverInView:[{...BILLBOARD,box:OUT},p=>p.render().at(3000).at(5000).observer().at(6000).observer().at(8000).tab(true).at(9000).tab(false).at(10000).observer().at(60000)],
  // The race pause, then more samples while the Sticky stays hidden.
  stickyStaysHidden:[{},p=>p.render().at(16).gpt(100).observer().at(5000).observer().at(8000).tab(true).at(9000).tab(false).at(10000).observer().at(90000)],
  // Non-Sticky scrolling, reported by the observer or by GPT.
  billboardScrollOutIn:[BILLBOARD,p=>p.render().at(3000).at(10000).box(OUT).observer().at(20000).box(IN).observer().at(120000)],
  billboardOutAndBack:[BILLBOARD,p=>p.render().at(3000).at(10000).box(OUT).observer().at(10400).box(IN).observer().at(120000)],
  billboardFlap:[BILLBOARD,p=>{p.render().at(3000);for(let t=5000;t<15000;t+=100)p.at(t).box((t/100)%2?OUT:IN).observer();return p.box(IN).observer().at(120000);}],
  billboardGptScroll:[BILLBOARD,p=>p.render().at(3000).at(10000).box(OUT).gpt(0).at(20000).box(IN).gpt(100).at(120000)],
};
const compare=(source,name)=>{const [options,scenario]=recheck[name],p=page(controller(source),options);scenario(p);return p;};

for(const prebid of [true,false])test(`Preview3 ${prebid?'Prebid ON':'GAM / AdX only'}: the re-check keeps the minimum gap and a waiting gap retry`,async()=>{
  const previous=await build('preview2',prebid),next=await build('preview3',prebid);
  for(const variant of ['readable','minified']){
    for(const [name,deferred,expected] of [['stickyGapFlicker','30016:refresh-deferred-gap',[90000]],['billboardGapFlicker','33000:refresh-deferred-gap',[92000]]]){
      const before=compare(previous[variant],name),after=compare(next[variant],name);
      // Preview2: the gap retry at 60 s measures the shown position and starts the
      // 30 s dwell (plus the 2 s batch window off the Sticky).
      assert.deepEqual(before.calls,expected,variant+' '+name+': Preview2');
      assert(after.events.includes(deferred),variant+' '+name+': the dwell ended inside the 60 s gap');
      assert.deepEqual(after.calls,before.calls,variant+' '+name+': Preview3 keeps the gap retry and refreshes no later than Preview2');
    }
    // Shown before the re-check: the re-check starts the dwell at 31.5 s; the request still waits for the gap.
    const before=compare(previous[variant],'stickyGapShortFlicker'),after=compare(next[variant],'stickyGapShortFlicker');
    assert.deepEqual(before.calls,[90000]);assert.deepEqual(after.calls,[61500],variant+': one refresh, earlier than Preview2');
  }
});

for(const prebid of [true,false])test(`Preview3 ${prebid?'Prebid ON':'GAM / AdX only'}: tab resume and timer expiry measure through the re-check`,async()=>{
  const previous=await build('preview2',prebid),next=await build('preview3',prebid);
  for(const variant of ['readable','minified'])for(const [name,expected,paused] of [
    ['stickyResumeHidden',[51000],'20000:refresh-paused-visibility'],['billboardResumeHidden',[53000],'20000:refresh-paused-visibility'],
    ['stickyExpiryHidden',[61016],'30016:refresh-paused-visibility'],['billboardExpiryHidden',[66000],'33000:refresh-paused-visibility'],
  ]){
    const before=compare(previous[variant],name),after=compare(next[variant],name);
    assert.deepEqual(before.calls,[],variant+' '+name+': Preview2 stays paused without a further event');
    assert(after.events.includes(paused),variant+' '+name+': the resume or expiry sample paused the position');
    // Re-checked one check interval later, then one full 30 s dwell (plus the 2 s batch window off the Sticky).
    assert.deepEqual(after.calls,expected,variant+' '+name+': Preview3 re-checks and refreshes once');
  }
});

for(const prebid of [true,false])test(`Preview3 ${prebid?'Prebid ON':'GAM / AdX only'}: only an in-view to paused change schedules the re-check`,async()=>{
  const previous=await build('preview2',prebid),next=await build('preview3',prebid);
  for(const variant of ['readable','minified']){
    // A position that was already outside gets no extra sample or timer.
    let before=compare(previous[variant],'billboardNeverInView'),after=compare(next[variant],'billboardNeverInView');
    assert.deepEqual(after.calls,[]);assert.deepEqual(before.calls,[]);
    assert.equal(after.samples,before.samples,variant+': no extra geometry sample for a position that was outside');
    assert.equal(after.timersSet,before.timersSet,variant+': no extra timer for a position that was outside');
    // The race pause is the only in-view to paused change: exactly one re-check.
    before=compare(previous[variant],'stickyStaysHidden');after=compare(next[variant],'stickyStaysHidden');
    assert.deepEqual(after.calls,[]);assert.deepEqual(before.calls,[]);
    assert.equal(after.samples,before.samples+1,variant+': one re-check sample for the hidden Sticky');
    assert.equal(after.timersSet,before.timersSet+1,variant+': one re-check timer for the hidden Sticky');
    assert.equal(after.pending,0);
  }
});

for(const prebid of [true,false])test(`Preview3 ${prebid?'Prebid ON':'GAM / AdX only'}: non-Sticky positions refresh exactly as in Preview2`,async()=>{
  const previous=await build('preview2',prebid),next=await build('preview3',prebid);
  // [scenario, Preview2 refresh, in-view to paused observer samples, re-checks that sample]
  for(const variant of ['readable','minified'])for(const [name,expected,pauses,sampled] of [
    ['billboardScrollOutIn',[52000],1,1],['billboardOutAndBack',[42400],1,0],['billboardFlap',[46900],50,0],['billboardGptScroll',[52000],0,0],
  ]){
    const before=compare(previous[variant],name),after=compare(next[variant],name);
    assert.deepEqual(before.calls,expected,variant+' '+name+': Preview2');
    assert.deepEqual(after.calls,before.calls,variant+' '+name+': the same refresh time as Preview2, never a second request');
    assert.equal(after.timersSet,before.timersSet+pauses,variant+' '+name+': one re-check timer per in-view to paused change');
    assert.equal(after.samples,before.samples+sampled,variant+' '+name+': a re-check samples only a position still outside');
  }
});

for(const prebid of [true,false])test(`Preview3 ${prebid?'Prebid ON':'GAM / AdX only'}: a re-check left after retire or pause measures nothing`,async()=>{
  const previous=await build('preview2',prebid),next=await build('preview3',prebid);
  for(const variant of ['readable','minified']){
    // A new creative retires the paused record while its re-check waits (due at 11 s).
    const flow=p=>{
      p.render().at(3000).at(10000).box(OUT).observer().at(10500).render().at(10999);
      const samples=p.samples,timers=p.timersSet;
      p.at(11001);
      assert.equal(p.samples,samples,variant+': the retired record is not measured');
      assert.equal(p.timersSet,timers,variant+': the retired record schedules nothing');
      return p.at(20000).box(IN).observer().at(120000);
    };
    const before=flow(page(controller(previous[variant]),BILLBOARD)),after=flow(page(controller(next[variant]),BILLBOARD));
    assert.deepEqual(after.calls,before.calls,variant+': the new creative refreshes as in Preview2');assert.deepEqual(after.calls,[52000]);
    // A hidden tab pauses the race re-check (due at 1016 ms): no sample while hidden.
    const hidden=page(controller(next[variant]));race(hidden).at(500).tab(true);
    const samples=hidden.samples;hidden.at(19999);
    assert.equal(hidden.samples,samples,variant+': nothing is measured while the tab is hidden');
    hidden.at(20000).tab(false).at(90000);
    assert.deepEqual(hidden.calls,[50000],variant+': the resumed tab starts one full dwell');
  }
});

for(const prebid of [true,false])test(`Preview3 ${prebid?'Prebid ON':'GAM / AdX only'}: a later pause replaces the waiting re-check`,async()=>{
  const previous=await build('preview2',prebid),next=await build('preview3',prebid);
  for(const variant of ['readable','minified']){
    // Two in-view to paused changes inside one check interval (re-checks due at
    // 11 s and 11.4 s); the position is shown again at 11.2 s without any event.
    const flow=source=>{
      const p=page(controller(source),BILLBOARD);
      p.render().at(3000).at(10000).box(OUT).observer().at(10200).box(IN).observer().at(10400).box(OUT).observer();
      const samples=p.samples;p.at(11200).box(IN).at(12000);
      return {p,rechecks:p.samples-samples};
    };
    const before=flow(previous[variant]),after=flow(next[variant]);
    assert.equal(before.rechecks,0,variant+': Preview2 does not measure again');
    // Only the re-check of the second pause runs: it measures the shown position once.
    assert.equal(after.rechecks,1,variant+': exactly one re-check sample, at 11.4 s');
    before.p.at(120000);after.p.at(120000);
    assert.deepEqual(before.p.calls,[],variant+': Preview2 stays paused without a further event');
    // One 30 s dwell from 11.4 s plus the 2 s batch window off the Sticky.
    assert.deepEqual(after.p.calls,[43400],variant+': one refresh after the replacing re-check');
    assert.equal(after.p.pending,0);
  }
});
