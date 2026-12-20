import test from 'node:test';
import assert from 'node:assert/strict';
import {createConsentLifecycle} from '../../worker/runtime-338/browser-readiness.mjs';

const decision = (tcString = 'actual-decision') => ({gdprApplies: true, cmpStatus: 'loaded', eventStatus: 'tcloaded', tcString});
const loading = {gdprApplies: true, cmpStatus: 'loading'};
function fixture(settings = {}, initialApi, extraHooks = {}) {
  let time = 0, sequence = 0, invalidations = 0;
  const timers = new Map(), handlers = new Map(), forwarded = [];
  const win = {
    __tcfapi: initialApi,
    setTimeout(fn, ms) { timers.set(++sequence, {fn, at: time + ms}); return sequence; },
    clearTimeout(id) { timers.delete(id); },
    addEventListener(name, fn) { handlers.set(name, fn); },
    removeEventListener(name, fn) { if (handlers.get(name) === fn) handlers.delete(name); }
  };
  const gate = createConsentLifecycle(win, {now: () => time, accept: (data, success) => forwarded.push({data, success}), invalidate: () => invalidations++, ...extraHooks}, settings);
  function tick(ms) {
    const end = time + ms;
    for (let count = 0; count < 10000; count++) {
      const next = [...timers].filter(([, row]) => row.at <= end).sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) { time = end; return; }
      time = next[1].at;
      timers.delete(next[0]);
      next[1].fn();
    }
    throw Error('unbounded timer activity');
  }
  gate.start();
  return {win, gate, tick, timers, handlers, forwarded, invalidations: () => invalidations};
}
function cmp(initial, {remove = true, throwRegister = false, withId = true} = {}) {
  const callbacks = [], removals = [];
  const api = (command, version, cb, id) => {
    assert.equal(version, 2);
    if (command === 'addEventListener') {
      callbacks.push(cb);
      if (initial) cb({...initial, ...(withId ? {listenerId: callbacks.length} : {})}, true);
      if (throwRegister) throw Error('registration unavailable');
    } else if (command === 'removeEventListener') { removals.push(id); cb(remove); }
    else throw Error('unexpected CMP command');
  };
  api.emit = (data, success = true, index = callbacks.length - 1) => callbacks[index](data, success);
  api.callbacks = callbacks;
  api.removals = removals;
  return api;
}

test('missing CMP stalls diagnostically, then the first late authoritative API recovers', () => {
  const f = fixture(); f.tick(35000);
  assert.equal(f.gate.snapshot().phase, 'cmp-missing');
  assert.equal(f.gate.snapshot().stalled, true);
  assert.equal(f.gate.validate(), false);
  assert.equal(f.forwarded.length, 0);
  const api = cmp({gdprApplies: false}); f.win.__tcfapi = api; f.tick(250);
  assert.equal(f.gate.consume(), true);
  assert.equal(api.callbacks.length, 1);
  assert.deepEqual(f.forwarded[0].data, {gdprApplies: false, listenerId: 1});
});

test('repeated Loading cannot reset the diagnostic age or add listeners', () => {
  const api = cmp(loading), f = fixture({}, api);
  for (let i = 0; i < 40; i++) { f.tick(1000); api.emit(loading); }
  assert.equal(f.gate.snapshot().waitMs, 40000);
  assert.equal(f.gate.snapshot().stalled, true);
  assert.equal(api.callbacks.length, 1);
  assert.equal(f.gate.validate(), false);
});

test('one silent stub listener remains bounded and a late same-API decision recovers', () => {
  const api = cmp(), f = fixture({}, api); f.tick(600000);
  assert.equal(api.callbacks.length, 1);
  assert.equal(f.gate.snapshot().phase, 'cmp-no-response');
  assert.equal(f.gate.snapshot().responseReceived, false);
  assert.equal(f.gate.snapshot().stalled, true);
  api.emit(decision());
  assert.equal(f.gate.consume(), true);
  assert.equal(f.gate.snapshot().waitMs, 0);
  assert.equal(f.gate.snapshot().responseReceived, true);
});

for (const data of [decision('actual-accept'), {...decision('actual-reject'), purpose: {consents: {}}, vendor: {consents: {}}}, {gdprApplies: false}])
  test(`late real decision passes unchanged (${data.tcString || 'out-of-scope'})`, () => {
    const api = cmp(loading), f = fixture({}, api); f.tick(35000); api.emit(data);
    assert.equal(f.gate.consume(), true);
    assert.equal(f.forwarded.at(-1).data, data);
    assert.equal(f.forwarded.at(-1).success, true);
  });

test('an open consent UI stays a user decision after the diagnostic threshold', () => {
  const api = cmp({gdprApplies: true, cmpStatus: 'loaded', eventStatus: 'cmpuishown'}), f = fixture({}, api);
  f.tick(600000);
  assert.equal(f.gate.snapshot().phase, 'user-decision');
  assert.equal(f.gate.snapshot().stalled, false);
  assert.equal(f.gate.validate(), false);
});

test('unknown scope and unsuccessful/error callbacks cannot authorize false or a TC string', () => {
  for (const [data, success, phase] of [[{cmpStatus: 'loaded'}, true, 'scope-unknown'], [{gdprApplies: false}, false, 'cmp-error'], [{...decision(), cmpStatus: 'error'}, true, 'cmp-error']]) {
    const api = cmp(), f = fixture({}, api); api.emit(data, success);
    assert.equal(f.gate.snapshot().phase, phase);
    if (phase === 'cmp-error') assert.equal(f.forwarded.at(-1).success, false);
    f.tick(35000);
    assert.equal(f.gate.validate(), false);
  }
});

test('pre-native API replacement retires the stub and follows the actual replacement', () => {
  const old = cmp(loading), f = fixture({}, old), current = cmp(decision());
  f.win.__tcfapi = current;
  assert.equal(f.gate.validate(), true); // before the periodic poll
  assert.deepEqual(old.removals, [1]);
  assert.equal(current.callbacks.length, 1);
  const before = f.forwarded.length; old.emit(decision('old-accept'));
  assert.equal(f.forwarded.length, before);
  assert.equal(f.gate.snapshot().staleCallbacks, 1);
  assert.equal(f.gate.consume(), true);
});

test('a retired callback notices replacement immediately, even before any poll/boundary', () => {
  const old = cmp(loading), f = fixture({}, old), current = cmp(loading);
  f.win.__tcfapi = current; old.emit(decision('old-accept'));
  assert.equal(f.gate.validate(), false);
  assert.equal(current.callbacks.length, 1);
  assert(!f.forwarded.some(row => row.data.tcString === 'old-accept'));
});

test('replacement after a consumed Accept is terminal and never forwards a later Reject', () => {
  const old = cmp(decision()), f = fixture({}, old); assert.equal(f.gate.consume(), true);
  const current = cmp(decision('new-reject')); f.win.__tcfapi = current;
  assert.equal(f.gate.validate(), false);
  assert.equal(f.invalidations(), 1);
  assert.equal(f.gate.snapshot().phase, 'reload-required');
  assert.equal(f.gate.snapshot().reloadRequired, true);
  assert.equal(current.callbacks.length, 0);
  old.emit(decision('old-accept'));
  f.tick(1000);
  assert.equal(f.gate.consume(), false);
  assert.equal(f.gate.snapshot().ready, false);
  assert.equal(f.timers.size, 0);
});

test('removing a consumed API requires reload and restoring the same function does not unlock it', () => {
  const api = cmp(decision()), f = fixture({}, api); f.gate.consume();
  delete f.win.__tcfapi; assert.equal(f.gate.validate(), false);
  f.win.__tcfapi = api; assert.equal(f.gate.consume(), false);
  assert.equal(f.gate.snapshot().reloadRequired, true);
});

test('observe mode discovers a first late API but never follows its replacement', () => {
  const f = fixture({mode: 'observe'}), old = cmp(loading); f.win.__tcfapi = old; f.tick(250);
  assert.equal(old.callbacks.length, 1);
  const current = cmp(decision()); f.win.__tcfapi = current;
  assert.equal(f.gate.validate(), false);
  assert.equal(f.gate.snapshot().reloadRequired, true);
  assert.equal(current.callbacks.length, 0);
});

test('same-API revoke/loading and Reject remain authoritative after native consumption', () => {
  const api = cmp(decision()), f = fixture({}, api); f.gate.consume();
  api.emit(loading); assert.equal(f.gate.consume(), false);
  const rejected = {...decision('actual-reject'), purpose: {consents: {}}}; api.emit(rejected);
  assert.equal(f.gate.consume(), true);
  assert.equal(f.forwarded.at(-1).data, rejected);
  assert.equal(f.gate.snapshot().reloadRequired, false);
});

test('throwing registration retries are bounded and old retry closures stay inert', () => {
  const api = cmp(loading, {throwRegister: true}), f = fixture({}, api); f.tick(60000);
  assert.equal(api.callbacks.length, 3);
  assert.equal(f.gate.snapshot().phase, 'cmp-error');
  assert.equal(f.gate.validate(), false);
  const before = f.forwarded.length; api.emit(decision(), true, 0);
  assert.equal(f.forwarded.length, before);
});

test('an initial unsuccessful registration callback retries within a bounded budget', () => {
  const api = cmp(), f = fixture({}, api);
  for (let i = 0; i < 3; i++) { api.emit(null, false); f.tick(1000); }
  f.tick(60000);
  assert.equal(api.callbacks.length, 3);
  assert.equal(f.gate.validate(), false);
  api.emit(decision(), true, 0);
  assert.equal(f.gate.validate(), false);
});

test('failed cleanup of an unsuccessful registration prevents another registration', () => {
  const api = cmp(null, {remove: false}), f = fixture({}, api);
  api.emit({listenerId: 8}, false); f.tick(35000);
  assert.deepEqual(api.removals, [8]);
  assert.equal(api.callbacks.length, 1);
  assert.equal(f.gate.snapshot().cleanupFailed, 1);
});

test('a temporary error on a registered same-API listener can still recover', () => {
  const api = cmp(decision()), f = fixture({}, api); f.gate.consume();
  api.emit(null, false); f.tick(35000);
  assert.equal(api.callbacks.length, 1);
  assert.equal(f.gate.validate(), false);
  api.emit(decision('later-real-decision'));
  assert.equal(f.gate.consume(), true);
});

for (const library of ['GPT', 'Prebid']) test(`a preinitialized ${library} blocks a stub replacement before the first wrapper consume`, () => {
  const old = cmp(loading), f = fixture({}, old, {nativeStarted: () => true});
  assert.equal(f.gate.snapshot().nativeLocked, true);
  const current = cmp(decision()); f.win.__tcfapi = current;
  assert.equal(f.gate.validate(), false);
  assert.equal(f.gate.snapshot().reloadRequired, true);
  assert.equal(current.callbacks.length, 0);
});

test('native initialization immediately before replacement is noticed without a periodic poll', () => {
  let native = false;
  const old = cmp(loading), f = fixture({}, old, {nativeStarted: () => native});
  native = true;
  const current = cmp(decision()); f.win.__tcfapi = current;
  assert.equal(f.gate.consume(), false);
  assert.equal(f.gate.snapshot().reloadRequired, true);
});

test('a first API appearing after a native library initialized remains conservatively blocked', () => {
  const f = fixture({}, undefined, {nativeStarted: () => true});
  const current = cmp(decision()); f.win.__tcfapi = current;
  assert.equal(f.gate.validate(), false);
  assert.equal(f.gate.snapshot().reloadRequired, true);
});

test('an already-present authoritative CMP still works with preinitialized native libraries', () => {
  const f = fixture({}, cmp(decision()), {nativeStarted: () => true});
  assert.equal(f.gate.consume(), true);
  assert.equal(f.gate.snapshot().reloadRequired, false);
});

test('snapshot observes an API change without attaching, invalidating or reading native state', () => {
  let probes = 0;
  const f = fixture({}, cmp(decision()), {nativeStarted: () => { probes++; return false; }});
  const before = probes, current = cmp(decision()); f.win.__tcfapi = current;
  const snapshot = f.gate.snapshot();
  assert.equal(snapshot.apiChanged, true);
  assert.equal(snapshot.ready, false);
  assert.equal(current.callbacks.length, 0);
  assert.equal(f.invalidations(), 0);
  assert.equal(probes, before);
});

test('a reentrant boundary cannot consume the former API during synchronous registration', () => {
  let gate, consumed;
  const win = {__tcfapi: cmp(decision()), setTimeout() { return 1; }, clearTimeout() {}};
  const replacement = cmp(loading);
  gate = createConsentLifecycle(win, {accept() {
    win.__tcfapi = replacement;
    consumed = gate.consume();
  }});
  gate.start();
  assert.equal(consumed, false);
  assert.equal(gate.snapshot().apiChanged, true);
  assert.equal(gate.snapshot().ready, false);
  gate.stop();
});

test('repeated replacement has a bounded total listener budget', () => {
  const f = fixture({maxRegistrations: 3}, cmp(loading));
  for (let i = 0; i < 10; i++) { f.win.__tcfapi = cmp(loading); f.gate.validate(); }
  assert.equal(f.gate.snapshot().registrations, 3);
  assert.equal(f.gate.snapshot().reloadRequired, true);
});

test('unknown listener IDs and failed cleanup cannot reauthorize retired callbacks', () => {
  for (const options of [{withId: false}, {remove: false}]) {
    const old = cmp(loading, options), f = fixture({}, old); f.win.__tcfapi = cmp(loading); f.gate.validate();
    old.emit(decision());
    assert.equal(f.gate.validate(), false);
    assert.equal(options.withId === false ? f.gate.snapshot().cleanupUnavailable : f.gate.snapshot().cleanupFailed, 1);
  }
});

test('pagehide cleanup removes known listeners and stops all polling; bfcache retains them', () => {
  const api = cmp(decision()), f = fixture({}, api);
  assert.equal(f.gate.snapshot().activeTimers, 1);
  f.handlers.get('pagehide')({persisted: true}); assert.equal(f.gate.validate(), true);
  assert.equal(f.gate.snapshot().activeTimers, 1);
  f.handlers.get('pagehide')({persisted: false});
  assert.equal(f.gate.validate(), false);
  assert.equal(f.gate.snapshot().phase, 'stopped');
  assert.equal(f.gate.snapshot().activeTimers, 0);
  assert.deepEqual(api.removals, [1]);
  assert.equal(f.timers.size, 0);
  assert.equal(f.handlers.size, 0);
  const before = f.forwarded.length; api.emit(decision()); assert.equal(f.forwarded.length, before);
  f.gate.start(); assert.equal(f.timers.size, 0);
});

test('a throwing CMP property getter invalidates a previously consumed decision', () => {
  const f = fixture({}, cmp(decision())); f.gate.consume();
  Object.defineProperty(f.win, '__tcfapi', {get() { throw Error('unavailable'); }});
  assert.equal(f.gate.validate(), false);
  assert.equal(f.gate.snapshot().reloadRequired, true);
});

test('malformed callback getters fail closed without an uncaught callback error', () => {
  const api = cmp(decision()), f = fixture({}, api); f.gate.consume();
  assert.doesNotThrow(() => api.emit({get gdprApplies() { throw Error('malformed'); }}));
  assert.equal(f.gate.validate(), false);
  assert.equal(f.gate.snapshot().phase, 'cmp-error');
});

test('diagnostic snapshots never retain TC strings or the original payload', () => {
  const api = cmp(decision('private-raw-TC')), f = fixture({}, api);
  assert(!JSON.stringify(f.gate.snapshot()).includes('private-raw-TC'));
  assert(!JSON.stringify(f.gate.snapshot()).includes('tcString'));
});

function queuedStartupStub(options = {}) {
  const delayedPing=options.delayedPing===true,pingSuccess=Object.hasOwn(options,'pingSuccess')?options.pingSuccess:true;
  const queue = [], pings = [];
  const fn = (command, version, callback, id) => {
    if (command === 'ping') {
      const reply = () => {const data={cmpLoaded:false,cmpStatus:'stub',apiVersion:'2.0'};if(pingSuccess===undefined)callback(data);else callback(data,pingSuccess);};
      if (delayedPing) pings.push(reply); else reply();
    } else queue.push([command,version,callback,id]);
  };
  return {fn,queue,pings,replay(api){queue.splice(0).forEach(args=>api(...args));}};
}
for (const mode of ['recover','observe']) test(mode+': witnessed initial stub FIFO handoff survives later native initialization', () => {
  let native = false;
  const stub = queuedStartupStub(), f = fixture({mode},stub.fn,{nativeStarted:()=>native});
  assert.equal(f.gate.snapshot().initialStubWitness,true);
  native = true; f.tick(35000);
  const real = cmp(decision('real-reject'));
  f.win.__tcfapi = real; f.tick(250);
  assert.equal(f.gate.snapshot().phase,'startup-verifying');
  assert.equal(f.gate.validate(),false);
  assert.equal(f.forwarded.length,0);
  stub.replay(real);
  assert.equal(f.forwarded.length,0,'queued delivery is completed before releasing readiness');
  assert.equal(f.gate.snapshot().activeTimers,2,'poll and verification have separate bounded timers');
  f.tick(0);
  assert.equal(f.gate.snapshot().startupHandoff,'verified');
  assert.equal(f.gate.consume(),true);
  assert.equal(f.forwarded.length,1);
  assert.equal(f.forwarded[0].data.tcString,'real-reject');
  assert.equal(f.gate.snapshot().registrations,2);
  assert.deepEqual(real.removals,[2],'the transferred original listener is removed using the new API');
  real.emit(decision('stale-original'),true,1);
  assert.equal(f.forwarded.length,1);
  real.emit(decision('current-reject'),true,0);
  assert.equal(f.forwarded.length,2);
  f.gate.stop(); assert.equal(f.gate.snapshot().activeTimers,0); assert.equal(f.timers.size,0);
});

test('a replayed callback can start a witnessed handoff before the poll sees replacement', () => {
  let native=false;const stub=queuedStartupStub(),f=fixture({},stub.fn,{nativeStarted:()=>native});
  native=true;const real=cmp(decision());f.win.__tcfapi=real;stub.replay(real);
  assert.equal(f.gate.snapshot().startupHandoff,'verifying');assert.equal(f.forwarded.length,0);
  f.tick(0);assert.equal(f.gate.consume(),true);assert.equal(f.forwarded.length,1);
});

test('a preloaded native library prevents an initial-stub witness and its later handoff', () => {
  const stub=queuedStartupStub(),f=fixture({},stub.fn,{nativeStarted:()=>true});
  assert.equal(f.gate.snapshot().initialStubWitness,false);
  const real=cmp(decision('new-reject'));f.win.__tcfapi=real;stub.replay(real);f.tick(250);
  assert.equal(f.gate.consume(),false);assert.equal(f.gate.snapshot().reloadRequired,true);assert.equal(f.forwarded.length,0);
});

test('a ping delayed until native initialization cannot establish a startup witness', () => {
  let native=false;const stub=queuedStartupStub({delayedPing:true}),f=fixture({},stub.fn,{nativeStarted:()=>native});
  native=true;stub.pings[0]();assert.equal(f.gate.snapshot().initialStubWitness,false);
  const real=cmp(decision());f.win.__tcfapi=real;stub.replay(real);f.tick(250);
  assert.equal(f.gate.consume(),false);assert.equal(f.gate.snapshot().reloadRequired,true);
});

test('a witnessed stub without replay remains blocked despite a real new-API decision', () => {
  let native=false;const stub=queuedStartupStub(),f=fixture({},stub.fn,{nativeStarted:()=>native});
  native=true;f.win.__tcfapi=cmp(decision());f.tick(35000);
  assert.equal(f.gate.consume(),false);assert.equal(f.gate.snapshot().startupHandoff,'verifying');
  assert.equal(f.gate.snapshot().stalled,true);assert.equal(f.forwarded.length,0);
});

test('mismatched queued Accept and current Reject never authorize a handoff', () => {
  let native=false;const stub=queuedStartupStub(),f=fixture({},stub.fn,{nativeStarted:()=>native});
  native=true;const real=cmp(decision('current-reject'));f.win.__tcfapi=real;f.tick(250);
  stub.queue[0][2]({...decision('stale-accept'),listenerId:42},true);f.tick(35000);
  assert.equal(f.gate.consume(),false);assert.equal(f.forwarded.length,0);
  assert.equal(f.gate.snapshot().startupHandoff,'verifying');
});

test('a second replacement during startup verification retires both listeners and stays terminal', () => {
  let native=false;const stub=queuedStartupStub(),f=fixture({},stub.fn,{nativeStarted:()=>native});
  native=true;const real=cmp(decision());f.win.__tcfapi=real;f.tick(250);stub.replay(real);
  f.win.__tcfapi=cmp(decision('third'));f.tick(0);
  assert.equal(f.gate.consume(),false);assert.equal(f.gate.snapshot().reloadRequired,true);
  real.emit(decision());assert.equal(f.forwarded.length,0);f.gate.stop();assert.equal(f.timers.size,0);
});

test('an authoritative decision observed before native consumption makes replacement terminal', () => {
  const first=cmp(decision()),f=fixture({},first);assert.equal(f.forwarded.length,1);
  f.win.__tcfapi=cmp(decision('replacement-reject'));
  assert.equal(f.gate.validate(),false);assert.equal(f.gate.snapshot().reloadRequired,true);assert.equal(f.forwarded.length,1);
});

test('malformed current callbacks cancel a pending verification and do not reuse its old decision', () => {
  let native=false;const stub=queuedStartupStub(),f=fixture({},stub.fn,{nativeStarted:()=>native});
  native=true;const real=cmp(decision());f.win.__tcfapi=real;f.tick(250);stub.replay(real);
  const broken={};Object.defineProperty(broken,'cmpStatus',{get(){throw Error('invalid payload');}});
  real.callbacks[0](broken,true);f.tick(0);
  assert.equal(f.gate.consume(),false);assert.equal(f.forwarded.length,0);assert.equal(f.gate.snapshot().phase,'cmp-error');
});


for (const pingSuccess of [undefined,false]) test('initial diagnostic ping handles optional success: '+String(pingSuccess), () => {
  let native=false;const stub=queuedStartupStub({pingSuccess}),f=fixture({},stub.fn,{nativeStarted:()=>native});
  assert.equal(f.gate.snapshot().initialStubWitness,pingSuccess!==false);
  native=true;const real=cmp(decision());f.win.__tcfapi=real;stub.replay(real);f.tick(250);
  assert.equal(f.gate.consume(),pingSuccess!==false);
});


test('identical TC strings with conflicting native purpose/vendor permissions cannot verify startup', () => {
  let native=false;const stub=queuedStartupStub(),f=fixture({},stub.fn,{nativeStarted:()=>native});
  native=true;const reject={...decision('same-tc'),purpose:{consents:{1:false}},vendor:{consents:{76:false}}},real=cmp(reject);
  f.win.__tcfapi=real;f.tick(250);
  stub.queue[0][2]({...decision('same-tc'),listenerId:22,purpose:{consents:{1:true}},vendor:{consents:{76:true}}},true);
  f.tick(1000);assert.equal(f.gate.consume(),false);assert.equal(f.forwarded.length,0);
});

test('startup consent data is compared canonically across property order and listener event status', () => {
  let native=false;const stub=queuedStartupStub(),f=fixture({},stub.fn,{nativeStarted:()=>native});
  native=true;const data={...decision(),purpose:{consents:{1:false,2:true}},vendor:{consents:{76:false}}},real=cmp(data);
  f.win.__tcfapi=real;f.tick(250);
  stub.queue[0][2]({vendor:{consents:{76:false}},purpose:{consents:{2:true,1:false}},listenerId:22,tcString:data.tcString,eventStatus:'useractioncomplete',cmpStatus:'loaded',gdprApplies:true},true);
  f.tick(0);assert.equal(f.gate.consume(),true);assert.equal(f.forwarded.length,1);
});

test('ambiguous duplicate listener IDs cannot retire the active startup authority', () => {
  let native=false;const stub=queuedStartupStub(),f=fixture({},stub.fn,{nativeStarted:()=>native});
  native=true;const real=cmp(decision());f.win.__tcfapi=real;f.tick(250);
  stub.queue[0][2]({...decision(),listenerId:1},true);f.tick(0);
  assert.equal(f.gate.consume(),false);assert.equal(f.gate.snapshot().phase,'startup-listener-ambiguous');
  assert.deepEqual(real.removals,[]);assert.equal(f.forwarded.length,0);
});

for (const outcome of ['loading','reject','malformed']) test('a newer '+outcome+' during original-listener removal supersedes the handoff snapshot', () => {
  let native=false;const stub=queuedStartupStub(),f=fixture({},stub.fn,{nativeStarted:()=>native});
  const base=cmp(decision('initial-accept'));
  const real=(command,...args)=>{
    if(command==='removeEventListener'){
      let data=outcome==='loading'?loading:decision('new-reject');
      if(outcome==='malformed'){data={};Object.defineProperty(data,'listenerId',{get(){throw Error('malformed event');}});}
      base.callbacks[0](data,true);
    }
    return base(command,...args);
  };
  native=true;f.win.__tcfapi=real;f.tick(250);stub.replay(real);f.tick(0);
  assert(f.forwarded.every(event=>event.data?.tcString!=='initial-accept'),'saved Accept must never overwrite a newer event');
  if(outcome==='reject'){assert.equal(f.gate.consume(),true);assert.equal(f.forwarded.at(-1).data.tcString,'new-reject');}
  else {assert.equal(f.gate.consume(),false);assert.equal(f.gate.snapshot().phase,outcome==='loading'?'cmp-loading':'cmp-error');}
});

test('a private startup snapshot never invokes a consent payload toJSON method', () => {
  let native=false;const stub=queuedStartupStub(),f=fixture({},stub.fn,{nativeStarted:()=>native});
  native=true;const real=cmp(null);f.win.__tcfapi=real;f.tick(250);stub.replay(real);
  const reject={...decision('real-reject'),purpose:{consents:{1:false}},listenerId:1};let toJSONCalls=0;
  Object.defineProperty(reject,'toJSON',{value(){toJSONCalls++;return {...decision('fabricated-accept'),purpose:{consents:{1:true}}};}});
  real.callbacks[0](reject,true);
  real.callbacks[1]({...decision('real-reject'),purpose:{consents:{1:false}},listenerId:2},true);
  f.tick(0);assert.equal(f.gate.consume(),true);assert.equal(toJSONCalls,0);assert.equal(f.forwarded.length,1);
  assert.equal(f.forwarded[0].data.tcString,'real-reject');assert.equal(f.forwarded[0].data.purpose.consents[1],false);
});

test('real minimal out-of-scope TCData can complete a witnessed startup handoff', () => {
  let native=false;const stub=queuedStartupStub(),f=fixture({},stub.fn,{nativeStarted:()=>native});
  native=true;const real=cmp({gdprApplies:false,tcfPolicyVersion:4,cmpId:99,cmpVersion:2});
  f.win.__tcfapi=real;f.tick(250);stub.replay(real);f.tick(0);
  assert.equal(f.gate.consume(),true);assert.equal(f.forwarded.length,1);assert.equal(f.forwarded[0].data.gdprApplies,false);
  assert.equal(f.forwarded[0].data.cmpStatus,undefined);assert.equal(f.forwarded[0].data.tcString,undefined);
});

test('an initial handoff waiting on an open consent UI is not diagnosed as a stalled CMP', () => {
  let native=false;const stub=queuedStartupStub(),f=fixture({},stub.fn,{nativeStarted:()=>native});
  native=true;const real=cmp({...decision(),eventStatus:'cmpuishown'});f.win.__tcfapi=real;f.tick(250);stub.replay(real);f.tick(35000);
  assert.equal(f.gate.snapshot().phase,'user-decision');assert.equal(f.gate.snapshot().stalled,false);assert.equal(f.forwarded.length,0);
  real.emit(decision('actual-reject'),true,0);real.emit(decision('actual-reject'),true,1);f.tick(0);
  assert.equal(f.gate.consume(),true);assert.equal(f.forwarded.length,1);assert.equal(f.forwarded[0].data.tcString,'actual-reject');
});
