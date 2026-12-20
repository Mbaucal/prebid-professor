import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {bidViewabilityInspectCommand} from '../../src/debug/bid-viewability-inspect.mjs';
const secret = 'private-email-token-should-never-appear';
function execute(owner, extra = {}) {
  const copied = [], printed = [], effects = [];
  const reject = name => () => { effects.push(name); throw Error(name); };
  const context = {window: {}, console: {group() {}, groupEnd() {}, log: value => printed.push(value)},
    copy: value => copied.push(value), fetch: reject('fetch'), XMLHttpRequest: reject('xhr'),
    Image: reject('image'), document: new Proxy({}, {get: reject('document')}), ...extra};
  if (owner !== undefined) Object.defineProperty(context.window, '__AD_VIEWABILITY', owner);
  const report = runInNewContext(bidViewabilityInspectCommand, context);
  return {report: JSON.parse(JSON.stringify(report)), copied, printed, effects};
}
const owner = snapshot => ({value: Object.freeze({protocol: 'ad-viewability-runtime-1', runtimeVersion: '3.31.0', snapshot})});

test('only full managed diagnostics expose the new native retirement profile and bounded suspension state', () => {
  for (const runtimeVersion of ['3.31.0', '3.32.0', '3.33.0', '3.35.0', '3.35.1', '3.35.2', '3.35.3', '3.35.4', '3.38.1', '3.38.2']) {
    const output=execute({value:{protocol:'ad-viewability-runtime-1',runtimeVersion,snapshot:()=>({schemaVersion:1,native:{protocol:'ad-viewability-2',prebidVersion:'11.34.0',suspended:true,private:secret}})}});
    assert.equal(output.report.native?.protocol??null,['3.35.0','3.35.1','3.35.2','3.35.3','3.35.4','3.38.1'].includes(runtimeVersion)?'ad-viewability-2':null);
    if(['3.35.0','3.35.1','3.35.2','3.35.3','3.35.4','3.38.1'].includes(runtimeVersion))assert.equal(output.report.native.suspended,true);
    assert(!JSON.stringify(output).includes(secret));assert.deepEqual(output.effects,[]);
  }
});

test('the inherited protocol accepts exact static and managed feedback diagnostics without trusting GAM-only or future versions', () => {
  let calls = 0;
  const snapshot = () => { calls++; return {schemaVersion: 1, enabled: true, phase: 'observing'}; };
  for (const runtimeVersion of ['3.31.0', '3.32.0', '3.33.0', '3.34.0', '3.34.1', '3.35.0', '3.35.1', '3.35.2', '3.35.3', '3.35.4', '3.35.5', '3.33.1', '3.33.0-preview', '3.38.0', '3.38.1', '3.38.2', '3.38.3']) {
    const output = execute({value: {protocol: 'ad-viewability-runtime-1', runtimeVersion, snapshot}});
    const supported = ['3.31.0', '3.32.0', '3.33.0', '3.35.0', '3.35.1', '3.35.2', '3.35.3', '3.35.4', '3.38.1', '3.38.2'].includes(runtimeVersion);
    assert.equal(output.report.status, supported ? 'available' : 'unavailable');
    assert.equal(output.report.runtimeVersion, supported ? runtimeVersion : null);
    assert.deepEqual(output.effects, []);
  }
  assert.equal(calls, 10);
});

test('3.38.2 projects the inherited static native protocol without side effects or private values',()=>{
  const output=execute({value:{protocol:'ad-viewability-runtime-1',runtimeVersion:'3.38.2',snapshot:()=>({schemaVersion:1,enabled:true,native:{protocol:'ad-viewability-1',prebidVersion:'11.34.0',supported:true,private:secret}})}});
  assert.equal(output.report.status,'available');assert.equal(output.report.runtimeVersion,'3.38.2');assert.equal(output.report.native.protocol,'ad-viewability-1');assert.equal(output.report.native.supported,true);assert(!JSON.stringify(output).includes(secret));assert.deepEqual(output.effects,[]);
});

test('inspect requires the exact owned protocol and never invokes global/protocol/snapshot getters', () => {
  let calls = 0;
  const getter = () => { calls++; throw Error(secret); };
  for (const descriptor of [{get: getter}, {value: Object.create({protocol: 'ad-viewability-runtime-1', snapshot: getter})},
    {value: {protocol: 'foreign', snapshot: getter}}, {value: {protocol: 'ad-viewability-runtime-1', runtimeVersion: '3.30.0', snapshot: getter}},
    {value: {get protocol() { return getter(); }}},
    {value: {protocol: 'ad-viewability-runtime-1', runtimeVersion: '3.31.0', get snapshot() { return getter(); }}}]) {
    const output = execute(descriptor); assert.equal(output.report.status, 'unavailable');
    assert.deepEqual(output.effects, []);
  }
  assert.equal(calls, 0);
});

test('inspect copies a bounded safe projection without identifiers, URLs, getters or toJSON', () => {
  let getters = 0;
  const event = {reason: 'local-viewability-event', position: 'P1', generation: 2, localEventEmitted: true,
    adId: secret, auctionId: secret, bidder: secret, userId: secret, url: 'https://private.invalid/'+secret};
  const snapshot = {schemaVersion: 1, enabled: true, available: true, phase: 'observing', firePixels: false,
    events: [{reason: 'module-unavailable', code: 'P1', secret}],
    userIds: [secret], config: secret, consent: secret, toJSON() { throw Error(secret); },
    native: {protocol: 'ad-viewability-1', prebidVersion: '11.34.0', active: true, supported: true,
      retainedBids: 4, counts: {requests: 5, localEvents: 1, trackerDelegations: 0, userId: secret}, events: Array(80).fill(event)}};
  Object.defineProperty(snapshot.native.counts, 'notifyAttempts', {get() { getters++; throw Error(secret); }});
  Object.defineProperty(snapshot, 'ignored', {get() { getters++; throw Error(secret); }});
  Object.defineProperty(snapshot.native.events, '1', {get() { getters++; throw Error(secret); }});
  const output = execute(owner(() => snapshot));
  assert.equal(output.report.status, 'available'); assert.equal(output.report.phase, 'observing');
  assert.equal(output.report.native.counts.requests, 5); assert.equal(output.report.native.counts.notifyAttempts, null);
  assert.equal(output.report.native.events.length, 50); assert.equal(output.report.native.events[0].code, 'P1');
  assert.equal(output.report.native.events[0].localEventEmitted, true);
  assert.equal(output.copied.length, 1); assert.equal(output.printed.length, 1);
  assert.doesNotMatch(JSON.stringify(output), new RegExp(secret));
  assert.equal(getters, 0); assert.deepEqual(output.effects, []);
});

test('unknown strings, invalid counters and unsupported native protocol stay unknown', () => {
  const result = execute(owner(() => ({schemaVersion: 1, enabled: 'true', available: 1, firePixels: null,
    phase: secret, events: [{reason: secret, code: 'https://private.invalid/'+secret}],
    native: {protocol: 'foreign', prebidVersion: '11.34.0', counts: {requests: -1}, events: [{secret}]}}))).report;
  assert.equal(result.enabled, null); assert.equal(result.available, null); assert.equal(result.phase, null);
  assert.deepEqual(result.events, [{reason: null, code: null}]); assert.equal(result.native, null);
  assert.doesNotMatch(JSON.stringify(result), new RegExp(secret));
});

test('snapshot and clipboard failure preserve a useful safe local report without leaking errors', () => {
  let output = execute(owner(() => { throw Error(secret); }));
  assert.equal(output.report.status, 'snapshot-error'); assert.doesNotMatch(JSON.stringify(output), new RegExp(secret));
  output = execute(owner(() => ({schemaVersion: 99}))); assert.equal(output.report.status, 'unsupported-snapshot');
  output = execute(owner(() => ({schemaVersion: 1, enabled: false, phase: 'disabled'})), {copy() { throw Error(secret); }});
  assert.equal(output.report.status, 'available'); assert.equal(output.report.enabled, false);
  assert.equal(output.printed.length, 1); assert.deepEqual(output.effects, []);
  assert.doesNotMatch(bidViewabilityInspectCommand, /tessera/i);
});


test('snapshot function call-property accessors are not evaluated', () => {
  let getters=0,invoked=0;
  const snapshot=()=>{invoked++;return {schemaVersion:1,enabled:false,phase:'disabled'};};
  Object.defineProperty(snapshot,'call',{get(){getters++;throw Error(secret);}});
  const output=execute(owner(snapshot));assert.equal(output.report.status,'available');
  assert.equal(invoked,1);assert.equal(getters,0);assert.deepEqual(output.effects,[]);
});
