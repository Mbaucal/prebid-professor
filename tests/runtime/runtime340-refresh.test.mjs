import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {parse} from 'acorn';
import {descriptor} from '../../.generated/runtime-339-manifest.mjs';
import {previewInput} from '../../worker/runtime-339/snapshot.mjs';
import {compileRuntime339} from '../../worker/runtime-339/compiler.mjs';
import {patchRefresh340} from '../../worker/runtime-340/refresh.mjs';
import {refreshBrowser340} from '../../worker/runtime-340/refresh-browser.mjs';
import {publisherSnapshot, genericSnapshot, STAMP} from '../support/runtime339-fixtures.mjs';

const compiled = snapshot => compileRuntime339(previewInput(snapshot,descriptor,STAMP)).adsJs;
const parent = compiled(publisherSnapshot('biz'));
const source = patchRefresh340(parent,{});
const functions = parse(source,{ecmaVersion:2015}).body.find(n => n.expression?.callee?.body).expression.callee.body.body;
const native = ['createGamPageRequestMarker','createGamReporting','getAdUnitRefreshRule']
  .map(name => functions.find(n => n.type==='FunctionDeclaration' && n.id.name===name))
  .map(n => source.slice(n.start,n.end)).join('\n');

test('refresh patch preserves frozen sources and specializes disabled, Sticky and standard profiles', () => {
  for (const snapshot of [genericSnapshot(),publisherSnapshot('alo'),publisherSnapshot('biz')]) {
    const value=compiled(snapshot);
    const js=patchRefresh340(value,{revenueOptimization:{units:{'a</script>':{refreshBatchWindowMs:0}}}});
    assert.doesNotMatch(js,/__ADS_DWELL_VERIFIED|pa\.refresh\s*=|a<\/script>/);
    assert.match(js,/adRefresh340.dispatch/);
    assert.throws(()=>patchRefresh340(js,{}),/boundary/);
  }
  assert.throws(()=>patchRefresh340(parent.replace('function wrapGPT','function otherGate'),{}),/boundary/);
  assert.throws(()=>patchRefresh340(parent.replace('_adLayoutReadiness.rendered(ev)','void 0'),{}),/boundary/);
});

// Exercise the generated reporting, marker and schedule functions together.
// All time, DOM, CMP delivery and native GPT calls are local to this harness.
function fixture(units={}) {
  let time=0, seq=0;
  const jobs=new Map(), events={}, hosts={}, rules={}, calls=[], notes=[], late=[];
  const clock=ms=>{
    const end=time+ms;
    for(let loop=0; ; loop++){
      assert(loop<500,'runaway timer');
      const next=Array.from(jobs).sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next || next[1].at>end) break;
      time=next[1].at;
      jobs.delete(next[0]);
      next[1].cb();
    }
    time=end;
  };
  const win={document:{},adSlots:{},innerWidth:1000,innerHeight:1000,
    getComputedStyle:node=>({opacity:'1',visibility:'visible',display:'block',overflowX:'visible',overflowY:'visible',...node.css})};
  const service={
    addEventListener(name,fn){events[name]=fn;},
    refresh(list,opts){
      assert.equal(opts,undefined,'private token must not reach GPT');
      assert(list.length,'no implicit all-slot request');
      if(service.fail){service.fail=false;throw Error('synthetic');}
      calls.push({at:time,ids:Array.from(list,s=>s.id),counts:Array.from(list,s=>s.getTargeting('refresh_count')[0])});
    }
  };
  const ctx={
    now:()=>time, pageActive:()=>!win.hidden, window:win,document:win.document,
    setTimeout:(cb,delay)=>{jobs.set(++seq,{cb,at:time+delay});return seq;},clearTimeout:id=>jobs.delete(id),
    googletag:{cmd:{push:fn=>fn()},pubads:()=>service},
    getAdUnitRuntimeRule:id=>({refresh:rules[id]}),getAdUnitTimeoutMs:()=>1500,isMobile:()=>false,
    REFRESH_IN_VIEW_PCT:70,REFRESH_EXIT_PCT:69,MAX_REFRESHES_PER_SLOT:20,DWELL_MIN_VIEW_SEC:30,
    STICKY_TARGET_ID:'bottom',adContainerSticky:id=>id==='bottom',
    clearStickyEmptyRetryTimer(){},clearStickyTimer(){},_sticky:{closed:false},
    _slotState:{},_refreshCounts:{},_adLastRefreshSentAt:{},_lastRefreshAt:{},_adRefreshPending:{},
    slotHasCurrentViewportSizes:id=>!hosts[id].noSizes,
    _adLayoutReadiness:{requestable:s=>!hosts[s.id].blocked},
    _adPublisher:{element:id=>hosts[id],slotCode:s=>s.id,target(){},event:fn=>fn},
    _adReady:{refreshEpoch:()=>win.epoch,dispatch(service,list,ops){
      const run=()=>ctx._gamReporting.dispatch(service,list,ops);
      if(win.hold) late.push(run);else run();
    }},
    applyImmediateTargeting(){},AD_PUBLISHER_SETTINGS:{enabled:false},
    createAdRequestMetrics:()=>({before(){},commit(){},rollback(){}}),
    adRevenueEvent:(id,reason,data)=>notes.push({id,reason,data})
  };
  win.epoch=1;
  vm.runInNewContext(native+'\n'+refreshBrowser340(units,true)+
    '\nvar _gamReporting=createGamReporting({owns:function(s){return window.adSlots[s.id]===s;},pageRequestCountable:function(){return true;}});adRefresh340.start();',ctx);
  function setPct(id,pct,notify=true){
    hosts[id].top=pct-100;
    if(notify) events.slotVisibilityChanged({slot:win.adSlots[id],inViewPercentage:pct});
  }
  function render(id,metadata={}) {
    ctx.adRefresh340.rendered({slot:win.adSlots[id],isEmpty:false,advertiserId:9,lineItemId:8,size:[100,100],...metadata});
    if(id==='bottom' && !metadata.isEmpty) ctx.adRefresh340.sticky();
  }
  function add(id='box',rule={},meta={}) {
    const values=new Map();
    const slot=win.adSlots[id]={
      id,getTargeting:key=>values.get(key)||[],getResponseInformation(){return this.info;},
      setConfig({targeting}){
        for(const [k,v] of Object.entries(targeting)){
          if(v===null)values.delete(k);else values.set(k,[].concat(v));
        }
        if(targeting.refresh_count && this.onStamp) this.onStamp();
      }
    };
    hosts[id]={isConnected:true,firstElementChild:{},top:0,left:0,querySelector:()=>null,
      getBoundingClientRect(){return {width:100,height:100,left:this.left,right:this.left+100,top:this.top,bottom:this.top+100};}};
    rules[id]={minSeconds:30,minViewPct:70,exitViewPct:69,checkEveryMs:500,...rule};
    ctx._slotState[id]={};
    ctx._gamReporting.dispatch(service,[slot]);
    render(id,meta);
    if(id!=='bottom') setPct(id,100);
    return slot;
  }
  return {ctx,win,add,render,clock,setPct,calls,hosts,service,notes,late};
}

test('R01/R02 each batch window rechecks a queued slot at the final native call',()=>{
  for(const ms of [0,100,250,500,1000,2000]){
    const f=fixture({box:{refreshBatchWindowMs:ms}});
    f.add();
    f.win.hold=true;
    f.clock(30000+ms);
    assert.equal(f.late.length,1);
    f.setPct('box',0,false);
    f.late[0]();
    assert.equal(f.calls.length,1);
    assert.equal(f.ctx._refreshCounts.box,undefined);
    assert.equal(f.ctx._adLastRefreshSentAt.box,0);
    assert.equal(f.win.adSlots.box.getTargeting('refresh_count')[0],'0');
  }
});

test('R03 a late geometry or consent change inside a targeting setter cannot pass',()=>{
  for(const effect of ['side','clip','hidden','consent']){
    const f=fixture(),s=f.add();
    s.onStamp=()=>{
      if(effect==='side')f.hosts.box.left=-50;
      if(effect==='hidden')f.hosts.box.css={visibility:'hidden'};
      if(effect==='clip')f.hosts.box.parentElement={css:{overflowX:'hidden'},getBoundingClientRect:()=>({left:0,right:60})};
      if(effect==='consent')f.win.epoch++;
    };
    f.clock(32001);
    assert.equal(f.calls.length,1,effect);
    assert.equal(s.getTargeting('refresh_count')[0],'0');
    assert.equal(s.getTargeting('refresh_bucket')[0],'initial');
  }
});

test('R04 isolated deadlines, mixed eligibility and one deferred return',()=>{
  const f=fixture({fast:{refreshBatchWindowMs:250}});
  for(const id of ['one','two','three','fast'])f.add(id);
  f.clock(30600);f.setPct('one',0);f.clock(1400);
  assert.deepEqual(f.calls.slice(4),[
    {at:30250,ids:['fast'],counts:['1']},
    {at:32000,ids:['two','three'],counts:['1','1']}
  ]);
  f.setPct('one',100);f.setPct('one',100);f.clock(5000);
  assert.deepEqual(f.calls.slice(6),[{at:34000,ids:['one'],counts:['1']}]);
  f.clock(65000);
  assert.equal(f.calls.length,7,'no automatic request in the absence of a new render');
});

test('R05 leaving during dwell or after eligibility respects the selected time behavior',()=>{
  for(const accumulateViewTime of [true,false]) for(const exit of [20000,30600]){
    const f=fixture();
    f.add('box',{accumulateViewTime});
    f.clock(exit);f.setPct('box',0);f.clock(10000);f.setPct('box',100);
    const wait=(accumulateViewTime?Math.max(0,30000-exit):30000)+2000;
    f.clock(wait-1);assert.equal(f.calls.length,1);
    f.clock(1);assert.equal(f.calls.length,2);
  }
  const f=fixture();
  f.add();f.clock(15000);f.win.hidden=true;f.win.__ADS_PAUSE_DWELL();f.clock(60000);
  f.win.hidden=false;f.win.__ADS_RESUME_DWELL();f.clock(16999);assert.equal(f.calls.length,1);
  f.clock(1);assert.equal(f.calls.length,2);
});

test('R06 schedule advances only on successful handoff and the cap stops after three refreshes',()=>{
  const modes=[
    [{mode:'fixed',fixedSeconds:30},[30,30,30]],
    [{mode:'percentage',firstSeconds:30,growthPercent:50,maxSeconds:60},[30,45,60]],
    [{mode:'sequence',sequenceSeconds:[30,32,37]},[30,32,37]],
    [{mode:'firstThenFixed',firstSeconds:35,nextSeconds:45},[35,45,45]]
  ];
  for(const [schedule,steps] of modes){
    const f=fixture();
    f.add('box',{schedule,maxRefreshes:3,minGapSeconds:31});
    for(const [index,step] of steps.entries()){
      f.clock(Math.max(31,step)*1000+1999);assert.equal(f.calls.length,index+1);
      f.clock(1);assert.equal(f.calls.length,index+2);
      f.render('box');
    }
    f.clock(100000);
    assert.deepEqual(f.calls.map(row=>row.counts[0]),['0','1','2','3']);
  }
});

test('R07 native rollback and retirement do not steal the next attempt',()=>{
  const f=fixture();
  const s=f.add();f.service.fail=true;f.clock(32000);
  assert.equal(f.calls.length,1);assert.equal(f.ctx._adLastRefreshSentAt.box,0);
  assert.equal(s.getTargeting('refresh_bucket')[0],'initial');
  f.clock(2500);assert.equal(f.calls.length,2);assert.equal(f.calls[1].counts[0],'1');
  const g=fixture();
  g.add();g.win.hold=true;g.clock(32000);
  g.ctx.adRefresh340.retire('box');g.add();g.late[0]();
  assert.deepEqual(g.calls.map(x=>x.counts[0]),['0','0']);
});

test('R08 filled Sticky is gated, bounded empty retry remains separate, close wins during CMP wait',()=>{
  const f=fixture();
  f.add('bottom');f.win.hold=true;f.clock(30000);assert.equal(f.late.length,1);
  f.ctx._sticky.closed=true;f.ctx.adRefresh340.close();f.late[0]();f.clock(35000);
  assert.equal(f.calls.length,1);
  const g=fixture();
  const slot=g.add('bottom',{},{isEmpty:true});
  g.setPct('bottom',0);
  g.clock(30000);g.ctx.adRefresh340.retry(slot);g.clock(30000);
  assert.deepEqual(g.calls.map(x=>x.counts[0]),['0','1']);
});

test('R09 explicit advertiser, line-item, position and current creative exclusions preserve initial calls',()=>{
  const f=fixture({adv:{advertiserIds:[9]},line:{lineItemIds:[8]},late:{lineItemIds:[888]}});
  f.add('adv');f.add('line');f.add('off',{enabled:false});
  const late=f.add('late');f.clock(31500);late.info={lineItemId:888};f.clock(10000);
  assert.equal(f.calls.length,4);assert.equal(f.notes.filter(n=>n.reason==='refresh-blocked-campaign').length,3);
  f.render('adv',{advertiserId:10});f.setPct('adv',100);f.clock(32000);
  assert.deepEqual(f.calls.at(-1).ids,['adv']);
});

test('R03/R07 missing creative, wrong map, no prior view and a filtered empty group cannot advance',()=>{
  for(const reason of ['removed','layout','missing','not-viewable']){
    const f=fixture();
    const s=f.add('box',{requirePreviousViewable:reason==='not-viewable'});
    f.clock(30100);
    if(reason==='removed') f.hosts.box.firstElementChild=null;
    if(reason==='layout') f.hosts.box.blocked=true;
    if(reason==='missing') f.hosts.box.noSizes=true;
    f.clock(9900);
    assert.equal(f.calls.length,1,reason);
    assert.equal(f.ctx._adLastRefreshSentAt.box,0);
    assert.equal(s.getTargeting('refresh_bucket')[0],'initial');
  }
  const g=fixture();
  g.service.fail=true;
  assert.throws(()=>g.add(),/synthetic/);
  assert.equal(Object.hasOwn(g.ctx._adLastRefreshSentAt,'box'),false);
});

test('R04 a late filtered member rolls back its staged reporting independently of a successful peer',()=>{
  const f=fixture();
  const a=f.add('a'), b=f.add('b');
  a.onStamp=()=>{f.hosts.a.left=-100;};
  f.clock(32000);
  assert.deepEqual(f.calls.at(-1).ids,['b']);
  assert.equal(f.ctx._adLastRefreshSentAt.a,0);
  assert.equal(f.ctx._adLastRefreshSentAt.b,32000);
  assert.equal(a.getTargeting('refresh_bucket')[0],'initial');
  assert.equal(b.getTargeting('refresh_bucket')[0],'r1_3');
  assert(f.notes.some(n=>n.id==='a'&&n.reason==='refresh-deferred-visibility'&&n.data.queueMs===2000));
  assert(f.notes.some(n=>n.id==='b'&&n.reason==='refresh-dispatched'&&n.data.gapMs===32000));
});

test('R08 a stale empty-retry cannot refresh an already-filled Sticky outside the viewport',()=>{
  const f=fixture();
  const slot=f.add('bottom');
  f.setPct('bottom',0);f.clock(30000);f.ctx.adRefresh340.retry(slot);f.clock(4000);
  assert.equal(f.calls.length,1);
  const g=fixture();
  g.add('bottom',{},{isEmpty:true});
  g.ctx._sticky.closed=true;g.ctx.adRefresh340.close();
  g.clock(30000);g.ctx.adRefresh340.retry(g.win.adSlots.bottom);g.clock(4000);
  assert.equal(g.calls.length,1);
});

test('M02 the original publisher bucket and both default bucket boundaries survive a failed send',()=>{
  const publisher=functions.find(n=>n.id?.name==='createPublisherIntegration');
  const bucket=publisher.body.body.find(n=>n.id?.name==='bucket');
  const label=vm.runInNewContext('('+source.slice(bucket.start,bucket.end)+')');
  for(const legacy of [true,false]){
    const f=fixture({box:{refreshBatchWindowMs:0}});
    f.ctx.AD_PUBLISHER_SETTINGS={enabled:true,legacyRefreshBucket:legacy};
    f.ctx._adPublisher.bucket=label;
    const slot=f.add('box',{maxRefreshes:21});
    const expected=i=>legacy ? (i<=3?String(i):i<=5?'4_5':i<=10?'6_10':i<=20?'11_20':'21_plus')
                            : (i<=3?'r1_3':'r4_plus');
    for(let i=1;i<=21;i++){
      if(i===4) f.service.fail=true;
      f.clock(30000);
      if(i===4){
        assert.equal(slot.getTargeting('refresh_count')[0],'3');
        assert.equal(slot.getTargeting('refresh_bucket')[0],expected(3));
        f.clock(500);
      }
      assert.equal(slot.getTargeting('refresh_count')[0],String(i));
      assert.equal(slot.getTargeting('refresh_bucket')[0],expected(i));
      assert.equal(slot.getTargeting('refresh_interval')[0],'30');
      f.render('box');
    }
    f.clock(60000);
    assert.equal(f.calls.length,22);
  }
});

test('R09 campaign details distinguish advertiser and line item, unknown metadata is diagnosed once',()=>{
  const f=fixture({a:{advertiserIds:[9]},b:{lineItemIds:[8]},c:{lineItemIds:[8]}});
  f.add('a');f.add('b');f.add('c',{},{lineItemId:null});
  f.clock(40000);
  assert.deepEqual(f.calls.at(-1).ids,['c']);
  assert.equal(f.notes.filter(n=>n.id==='c'&&n.reason==='refresh-campaign-unknown').length,1);
  const blocked=f.notes.filter(n=>n.reason==='refresh-blocked-campaign');
  assert.equal(blocked.length,2);
  assert(f.notes.some(n=>n.id==='a'&&n.reason==='refresh-excluded-advertiser'));
  assert(f.notes.some(n=>n.id==='b'&&n.reason==='refresh-excluded-line-item'));
});
