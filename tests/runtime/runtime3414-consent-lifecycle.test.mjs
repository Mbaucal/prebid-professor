import test from 'node:test';
import assert from 'node:assert/strict';
import {createConsentLifecycle3414} from '../../worker/runtime-3414/browser-consent-lifecycle.mjs';

const decision = (tcString='current-authoritative-TC') => ({gdprApplies:true,cmpStatus:'loaded',eventStatus:'tcloaded',tcString});
const loading = {gdprApplies:true,cmpStatus:'loading'};
function fixture(settings={}, initialApi, native=()=>true,extraHooks={}) {
  let time=0,sequence=0,invalidations=0,maxTimers=0;
  const timers=new Map(),forwarded=[];
  const win={__tcfapi:initialApi,
    setTimeout(fn,ms){timers.set(++sequence,{fn,at:time+ms});maxTimers=Math.max(maxTimers,timers.size);return sequence;},
    clearTimeout(id){timers.delete(id);},addEventListener(){},removeEventListener(){}};
  const gate=createConsentLifecycle3414(win,{nativeStarted:native,now:()=>time,
    accept:(data,success)=>forwarded.push({data,success}),invalidate:()=>invalidations++,...extraHooks},settings);
  function tick(ms=0){
    const end=time+ms;
    for(let count=0;count<10000;count++){
      const next=[...timers].filter(([,v])=>v.at<=end).sort((a,b)=>a[1].at-b[1].at)[0];
      if(!next){time=end;return;}
      time=next[1].at;timers.delete(next[0]);next[1].fn();
    }
    throw Error('Unbounded lifecycle timer activity');
  }
  gate.start();
  return {win,gate,tick,timers,forwarded,invalidations:()=>invalidations,maxTimers:()=>maxTimers};
}
function cmp(initial,{remove=true,onRemove}={}){
  const callbacks=[],removals=[];
  const fn=(command,version,callback,id)=>{
    assert.equal(version,2);
    if(command==='ping'){callback({cmpLoaded:true,cmpStatus:'loaded',apiVersion:'2.0'},true);return;}
    if(command==='addEventListener'){
      callbacks.push(callback);
      if(initial)callback({...initial,listenerId:callbacks.length},true);
      return;
    }
    if(command==='removeEventListener'){removals.push(id);if(onRemove)onRemove(fn);callback(remove);return;}
    throw Error('Unexpected CMP command');
  };
  fn.callbacks=callbacks;fn.removals=removals;
  fn.emit=(data,success=true,index=callbacks.length-1)=>callbacks[index](data,success);
  return fn;
}
function stub({apiVersion='2.0',delayPing=false}={}){
  const queue=[],pings=[];
  const result={delegate:null,queue,pings};
  const fn=(command,version,callback,id)=>{
    if(result.delegate)return result.delegate(command,version,callback,id);
    if(command==='ping'){
      const reply=()=>callback({cmpLoaded:false,cmpStatus:'stub',apiVersion},true);
      if(delayPing)pings.push(reply);else reply();
    }else queue.push([command,version,callback,id]);
  };
  return Object.assign(result,{fn,replay(api){queue.splice(0).forEach(args=>api(...args));}});
}
function stableProxy(mode='recover',failure='stub'){
  const queue=[],pendingPings=[],state=decision('stable-current-reject'),real=cmp(state);
  let active=false,phase=failure,pings=0;
  const loaded={cmpLoaded:true,cmpStatus:'loaded',apiVersion:'2.0'};
  const fn=(command,version,callback,id)=>{
    if(command!=='ping'){
      if(active)return real(command,version,callback,id);
      queue.push([command,version,callback,id]);return;
    }
    if(!active){callback({cmpLoaded:false,cmpStatus:'stub',apiVersion:'2.0'},true);return;}
    pings++;
    if(phase==='throw')throw Error('CMP ping not ready');
    if(phase==='silent'){pendingPings.push(callback);return;}
    if(phase==='loaded'){callback(loaded,true);return;}
    if(phase==='unsuccessful'){callback(loaded,false);return;}
    if(phase==='unknown'){callback({cmpStatus:'loaded'},true);return;}
    callback({cmpLoaded:false,cmpStatus:'stub',apiVersion:'2.0'},true);
  };
  const f=fixture({mode},fn);
  active=true;queue.splice(0).forEach(args=>real(...args));f.tick(0);
  return {f,real,pendingPings,loaded,pings:()=>pings,phase:value=>{phase=value;},emit(data=state){
    if(data!==state){for(const key of Object.keys(state))delete state[key];Object.assign(state,data);}
    real.emit({...state,listenerId:1},true,0);
  }};
}

for(const mode of ['recover','observe'])for(const kind of ['accept','reject','outside'])
test(`${mode}: first ${kind} API after native initialization is actual authority`,()=>{
  const f=fixture({mode});f.tick(35000);
  assert.equal(f.gate.snapshot().ownedConsentConsumed,false);
  assert.equal(f.gate.snapshot().stalled,true);
  assert.equal(f.forwarded.length,0);
  const data=kind==='outside'?{gdprApplies:false}:kind==='reject'?{...decision('real-reject'),purpose:{consents:{}},vendor:{consents:{}}}:decision();
  const current=cmp(data);f.win.__tcfapi=current;f.tick(250);
  assert.equal(f.gate.snapshot().lateFirstApi,true);
  assert.equal(f.gate.snapshot().reloadRequired,false);
  assert.equal(current.callbacks.length,1);
  assert.equal(f.gate.consume(),true);
  assert.equal(f.gate.snapshot().ownedConsentConsumed,true);
  assert.deepEqual(f.forwarded[0],{data:{...data,listenerId:1},success:true});
  f.gate.stop();assert.equal(f.timers.size,0);
});

for(const mode of ['recover','observe'])for(const order of ['swap-before-replay','replay-before-swap','replay-tick-before-swap'])
test(`${mode}: preloaded native library permits only verified ${order}`,()=>{
  const first=stub(),f=fixture({mode},first.fn),current=cmp(decision('fresh-reject'));
  assert.equal(f.gate.snapshot().initialStubWitness,true);
  assert.equal(f.gate.snapshot().ownedConsentConsumed,false);
  if(order==='swap-before-replay')f.win.__tcfapi=current;
  first.replay(current);
  assert.equal(f.forwarded.length,0,'Queued callback cannot authorize early requests');
  assert.equal(f.gate.snapshot().ownedConsentConsumed,false);
  if(order==='replay-tick-before-swap')f.tick(0);
  f.win.__tcfapi=current;f.tick(250);
  assert.equal(f.gate.snapshot().startupHandoff,'verified');
  assert.equal(f.gate.consume(),true);
  assert.equal(f.forwarded.length,1);
  assert.equal(f.forwarded[0].data.tcString,'fresh-reject');
  assert.equal(f.gate.snapshot().reloadRequired,false);
  assert.equal(current.callbacks.length,2);
  assert.equal(new Set(current.removals).size,1,'Retire the transferred listener');
  current.emit(decision('stale-original'),true,0);
  assert.equal(f.forwarded.length,1,'Retired original cannot restore old consent');
  current.emit(decision('updated-current'),true,1);
  assert.equal(f.forwarded.at(-1).data.tcString,'updated-current');
  f.gate.stop();assert.equal(f.timers.size,0);
});

test('a stable forwarding API needs a loaded ping and two matching current listeners',()=>{
  const first=stub(),f=fixture({},first.fn),current=cmp(decision('same-API-reject'));
  first.delegate=current;first.replay(current);
  assert.equal(f.forwarded.length,0);
  f.tick(0);
  assert.equal(f.gate.snapshot().startupHandoff,'verified');
  assert.equal(f.gate.consume(),true);
  assert.equal(f.forwarded.length,1);
  assert.equal(current.callbacks.length,2);
  assert.deepEqual(current.removals,[1]);
  f.gate.stop();assert.equal(f.timers.size,0);
});

test('delayed initial ping can still witness a stub before any owned decision',()=>{
  let native=false;
  const first=stub({delayPing:true}),f=fixture({},first.fn,()=>native);
  native=true;first.pings[0]();assert.equal(f.gate.snapshot().initialStubWitness,true);
  const current=cmp(decision());f.win.__tcfapi=current;first.replay(current);f.tick(250);
  assert.equal(f.gate.consume(),true);
  f.gate.stop();assert.equal(f.timers.size,0);
});

for(const kind of ['no-replay','mismatch','ambiguous-listener','unknown-scope','getter'])
test(`${kind} cannot authorize an initial stub transfer`,()=>{
  const first=stub(),f=fixture({},first.fn),current=cmp(kind==='unknown-scope'?{cmpStatus:'loaded'}:decision('fresh-reject'));
  f.win.__tcfapi=current;f.tick(250);
  if(kind!=='no-replay'){
    let data={...decision(kind==='mismatch'?'stale-accept':'fresh-reject'),listenerId:kind==='ambiguous-listener'?1:42};
    if(kind==='getter')Object.defineProperty(data,'purpose',{enumerable:true,get(){throw Error('Not JSON data');}});
    first.queue[0][2](data,true);
  }
  f.tick(35000);
  assert.equal(f.gate.consume(),false);
  assert.equal(f.forwarded.length,0);
  assert.equal(f.gate.snapshot().ownedConsentConsumed,false);
  assert(f.gate.snapshot().activeTimers<=2);
  f.gate.stop();assert.equal(f.timers.size,0);
});

for(const bad of [{cmpStatus:'loaded'}, {...decision(),tcString:''}, {...decision(),cmpStatus:'error'}])
test('missing scope, empty TC or CMP error stays blocked regardless of native timing',()=>{
  const f=fixture(),current=cmp(bad);f.win.__tcfapi=current;f.tick(250);
  assert.equal(f.gate.consume(),false);f.tick(120000);assert.equal(f.gate.consume(),false);
  assert.equal(f.gate.snapshot().ownedConsentConsumed,false);
  current.emit(decision('later-real-authority'));
  assert.equal(f.gate.consume(),true);
  f.gate.stop();assert.equal(f.timers.size,0);
});

test('an unsuccessful out-of-scope callback never grants permission',()=>{
  const f=fixture(),current=cmp();f.win.__tcfapi=current;f.tick(250);
  current.emit({gdprApplies:false},false);f.tick(35000);
  assert.equal(f.gate.consume(),false);
  assert.equal(f.gate.snapshot().ownedConsentConsumed,false);
  f.gate.stop();assert.equal(f.timers.size,0);
});

for(const consume of [false,true])test(`postdecision replacement remains terminal (consumed=${consume})`,()=>{
  const original=cmp(decision('authoritative-first')),f=fixture({},original);
  if(consume)assert.equal(f.gate.consume(),true);
  const next=cmp(decision('authoritative-first'));f.win.__tcfapi=next;
  assert.equal(f.gate.validate(),false);
  assert.equal(f.gate.snapshot().reloadRequired,true);
  assert.equal(f.gate.snapshot().reloadReason,'api-replaced-after-decision');
  assert.equal(next.callbacks.length,0);
  original.emit(decision('stale-accept'));assert.equal(f.gate.consume(),false);
  f.tick(35000);assert.equal(f.gate.snapshot().activeTimers,0);
  f.gate.stop();assert.equal(f.timers.size,0);
});

test('an unverified function replacement after native start does not get the first-API exception',()=>{
  const original=cmp(loading),f=fixture({},original),next=cmp(decision());
  assert.equal(f.gate.snapshot().initialStubWitness,false);
  f.win.__tcfapi=next;assert.equal(f.gate.consume(),false);
  assert.equal(f.gate.snapshot().reloadReason,'unverified-api-replacement-after-native-start');
  assert.equal(next.callbacks.length,0);f.gate.stop();assert.equal(f.timers.size,0);
});

test('a temporary missing API cannot reset an earlier subscription into a first appearance',()=>{
  let native=false;
  const original=cmp(loading),f=fixture({},original,()=>native),next=cmp(decision());
  f.win.__tcfapi=undefined;assert.equal(f.gate.validate(),false);
  native=true;f.win.__tcfapi=next;
  assert.equal(f.gate.consume(),false);
  assert.equal(f.gate.snapshot().reloadReason,'unverified-api-replacement-after-native-start');
  assert.equal(next.callbacks.length,0);f.gate.stop();assert.equal(f.timers.size,0);
});

test('a second startup replacement stays terminal and identifies the safety boundary',()=>{
  const first=stub(),f=fixture({},first.fn),second=cmp(decision());
  f.win.__tcfapi=second;f.tick(250);
  f.win.__tcfapi=cmp(decision('third'));f.tick(250);
  assert.equal(f.gate.consume(),false);
  assert.equal(f.gate.snapshot().reloadReason,'api-replaced-during-startup-verification');
  assert.equal(f.forwarded.length,0);f.gate.stop();assert.equal(f.timers.size,0);
});

test('an incomplete stub ping does not manufacture a verified startup witness',()=>{
  const first=stub({apiVersion:null}),f=fixture({},first.fn);
  assert.equal(f.gate.snapshot().initialStubWitness,false);
  f.win.__tcfapi=cmp(decision());first.replay(f.win.__tcfapi);f.tick(250);
  assert.equal(f.gate.consume(),false);
  assert.equal(f.gate.snapshot().reloadRequired,true);f.gate.stop();assert.equal(f.timers.size,0);
});

test('debug snapshots disclose startup reason without TC data or listener side effects',()=>{
  const first=stub(),f=fixture({},first.fn),current=cmp(decision('private-raw-TC'));
  f.win.__tcfapi=current;first.replay(current);f.tick(250);
  const count=current.callbacks.length;
  for(let n=0;n<10;n++)assert(!JSON.stringify(f.gate.snapshot()).includes('private-raw-TC'));
  assert.equal(current.callbacks.length,count);
  f.gate.stop();assert.equal(f.timers.size,0);
});

test('equal TC strings with different purpose permissions cannot verify an early replay',()=>{
  const first=stub(),f=fixture({},first.fn),current=cmp({...decision('same-TC'),purpose:{consents:{1:false}},vendor:{consents:{76:false}}});
  first.queue[0][2]({...decision('same-TC'),listenerId:42,purpose:{consents:{1:true}},vendor:{consents:{76:true}}},true);
  f.win.__tcfapi=current;f.tick(35000);
  assert.equal(f.gate.consume(),false);assert.equal(f.forwarded.length,0);
  f.gate.stop();assert.equal(f.timers.size,0);
});

test('a malformed newer early callback clears the held key before a function swap',()=>{
  const first=stub(),f=fixture({},first.fn),current=cmp(decision('same-TC'));
  const callback=first.queue[0][2];callback({...decision('same-TC'),listenerId:42},true);
  const malformed={...decision('same-TC'),listenerId:42};Object.defineProperty(malformed,'purpose',{enumerable:true,get(){throw Error('Malformed latest state');}});
  callback(malformed,true);f.win.__tcfapi=current;f.tick(35000);
  assert.equal(f.gate.consume(),false);assert.equal(f.forwarded.length,0);
  f.gate.stop();assert.equal(f.timers.size,0);
});

test('same current API revocation invalidates readiness and its later Reject remains actual authority',()=>{
  const current=cmp(decision('first-accept')),f=fixture({},current);
  assert.equal(f.gate.consume(),true);
  current.emit({...decision('current-reject'),eventStatus:'cmpuishown'});
  assert.equal(f.gate.consume(),false);
  current.emit({...decision('current-reject'),purpose:{consents:{}},vendor:{consents:{}}});
  assert.equal(f.gate.consume(),true);
  assert.equal(f.forwarded.at(-1).data.tcString,'current-reject');
  assert.equal(f.gate.snapshot().reloadRequired,false);
  f.gate.stop();assert.equal(f.timers.size,0);
});

for(const mode of ['recover','observe'])for(const failure of ['stub','throw','silent','unknown','unsuccessful'])
test(`${mode}: a ${failure} ping later becoming loaded recovers without a new TCF event`,()=>{
  const p=stableProxy(mode,failure),{f}=p;
  assert.equal(p.pings(),1);assert.equal(f.gate.consume(),false);assert.equal(f.forwarded.length,0);
  f.tick(3500);assert.equal(f.gate.consume(),false);assert.equal(f.forwarded.length,0);
  assert(p.pings()>=2&&p.pings()<=4);
  assert.equal(p.real.callbacks.length,1,'Failed pings cannot create additional listeners');
  p.phase('loaded');f.tick(10000);
  assert.equal(f.gate.snapshot().startupHandoff,'verified');
  assert.equal(f.gate.consume(),true);assert.equal(f.forwarded.length,1);
  assert.equal(p.real.callbacks.length,2,'Only the successful current proof adds its listener');
  assert(f.maxTimers()<=2);assert.equal(f.gate.snapshot().startupProbePending,false);
  f.gate.stop();assert.equal(f.timers.size,0);
});

for(const mode of ['recover','observe'])test(`${mode}: stale timed-out ping responses cannot alter the active probe or verified decision`,()=>{
  const p=stableProxy(mode,'silent'),{f}=p;
  f.tick(3500);assert.equal(p.pendingPings.length,3);
  const before=f.gate.snapshot();assert.equal(before.startupProbePending,true);
  p.pendingPings[0](p.loaded,true);p.pendingPings[1](p.loaded,true);
  assert.equal(f.gate.snapshot().startupProbeAttempts,before.startupProbeAttempts);
  assert.equal(f.gate.snapshot().startupProbePending,true);
  assert.equal(p.real.callbacks.length,1);assert.equal(f.forwarded.length,0);
  f.tick(1000);assert.equal(f.gate.snapshot().startupProbePending,false);
  p.pendingPings[2](p.loaded,true);assert.equal(p.real.callbacks.length,1);
  p.phase('loaded');f.tick(10000);assert.equal(f.gate.consume(),true);
  const after=f.gate.snapshot();assert.equal(f.forwarded.length,1);
  p.pendingPings.forEach(callback=>callback(p.loaded,true));
  assert.equal(f.forwarded.length,1);assert.equal(f.gate.snapshot().registrations,after.registrations);
  f.win.__tcfapi=cmp(decision('replacement-after-consumption'));assert.equal(f.gate.consume(),false);
  p.pendingPings.forEach(callback=>callback(p.loaded,true));
  assert.equal(f.gate.snapshot().reloadReason,'api-replaced-after-decision');
  assert.equal(f.forwarded.length,1);f.gate.stop();assert.equal(f.timers.size,0);
});

for(const mode of ['recover','observe'])test(`${mode}: a fresh current callback wakes a backed-off probe and retires older callbacks`,()=>{
  const p=stableProxy(mode,'silent'),{f}=p;
  f.tick(60000);const oldPings=p.pendingPings.slice(),attempts=p.pings();
  assert(f.gate.snapshot().startupProbeBackoffMs>250);
  p.phase('loaded');p.emit({...decision('fresh-reject'),purpose:{consents:{1:false}}});
  oldPings.forEach(callback=>callback(p.loaded,true));assert.equal(f.forwarded.length,0);
  f.tick(250);assert.equal(f.gate.consume(),true);
  assert.equal(p.pings(),attempts+1);assert.equal(f.forwarded.at(-1).data.tcString,'fresh-reject');
  oldPings.forEach(callback=>callback(p.loaded,true));assert.equal(f.forwarded.length,1);
  f.gate.stop();assert.equal(f.timers.size,0);
});

for(const failure of ['stub','throw','silent'])test(`long ${failure} startup waits stay bounded and never become permission`,()=>{
  const p=stableProxy('recover',failure),{f}=p;
  f.tick(300000);
  assert(p.pings()>=20&&p.pings()<=40,'Backoff must cap autonomous polling rate');
  assert.equal(f.gate.snapshot().startupProbeAttempts,p.pings());
  assert.equal(p.real.callbacks.length,1,'No repeated listener registration while pings fail');
  assert.equal(f.gate.consume(),false);assert.equal(f.forwarded.length,0);
  assert(f.gate.snapshot().startupProbeBackoffMs<=10000);assert(f.maxTimers()<=2);
  assert.equal(f.gate.snapshot().reloadRequired,false);
  f.gate.stop();p.pendingPings.forEach(callback=>callback(p.loaded,true));
  assert.equal(f.timers.size,0);assert.equal(f.forwarded.length,0);
});

test('a ping getter cannot validate a token superseded by a newer current decision',()=>{
  const p=stableProxy('recover','silent'),{f}=p,callback=p.pendingPings[0];
  const response={cmpStatus:'loaded'};
  Object.defineProperty(response,'cmpLoaded',{get(){p.emit(decision('newer-current-reject'));return true;}});
  callback(response,true);
  assert.equal(p.real.callbacks.length,1);assert.equal(f.forwarded.length,0);
  p.phase('loaded');f.tick(250);assert.equal(f.gate.consume(),true);
  assert.equal(f.forwarded.at(-1).data.tcString,'newer-current-reject');
  f.gate.stop();assert.equal(f.timers.size,0);
});

test('a reentrant stop while accepting the first API cannot schedule another poll',()=>{
  const f=fixture({},undefined,()=>true,{accept(){f.gate.stop();}});
  f.win.__tcfapi=cmp(decision());f.tick(250);
  assert.equal(f.gate.consume(),false);assert.equal(f.timers.size,0);
  assert.equal(f.gate.snapshot().phase,'stopped');
});
