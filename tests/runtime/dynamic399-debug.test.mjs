import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {dynamicFloorsInspectCommand} from '../../src/debug/dynamic-floors-inspect.mjs';

function execute(owner) {
  const printed = [], effects = [];
  const reject = name => () => {effects.push(name); throw Error(name);};
  const window = {};
  if (owner !== undefined) Object.defineProperty(window, '__AD_FLOORS', owner);
  const report = runInNewContext(dynamicFloorsInspectCommand, {window,
    console: {info: () => {}, log: value => printed.push(value)},
    fetch: reject('fetch'), XMLHttpRequest: reject('xhr'), Image: reject('image'),
    document: new Proxy({}, {get: reject('document')})});
  return {report: report === undefined ? undefined : JSON.parse(JSON.stringify(report)), printed, effects};
}

test('dynamic floor diagnostics accept exact 3.32, 3.33 and full 3.35 but reject GAM-only and unsupported versions before snapshot reads', () => {
  let calls = 0;
  const snapshot = () => {calls++; return {enabled: true, configured: true, phase: 'ready', source: 'dynamic', modelVersion: 'model-1', events: []};};
  for (const runtimeVersion of ['3.32.0', '3.33.0', '3.34.0', '3.34.1', '3.35.0', '3.35.1', '3.35.2', '3.35.3', '3.35.4', '3.35.5', '3.33.1', '3.33.0-preview', '3.31.0', '3.38.0', '3.38.1', '3.38.2', '3.38.3']) {
    const output = execute({value: {protocol: 'ad-dynamic-floors-1', runtimeVersion, snapshot}});
    const supported = ['3.32.0', '3.33.0', '3.35.0', '3.35.1', '3.35.2', '3.35.3', '3.35.4', '3.38.1', '3.38.2'].includes(runtimeVersion);
    assert.equal(output.report?.enabled, supported ? true : undefined);
    assert.equal(output.printed.length, supported ? 1 : 0);
    if (supported) assert.equal(output.report.modelVersion, 'model-1');
    assert.deepEqual(output.effects, []);
  }
  assert.equal(calls, 9);
});

test('new supported runtime still requires the exact owned protocol and refuses property accessors', () => {
  let reads = 0;
  const getter = () => {reads++; throw Error('must not execute');};
  for (const descriptor of [{get: getter}, {value: {protocol: 'foreign', runtimeVersion: '3.33.0', snapshot: getter}},
    {value: {protocol: 'ad-dynamic-floors-1', runtimeVersion: '3.33.0', get snapshot() {return getter();}}},
    {value: {get protocol() {return getter();}, runtimeVersion: '3.33.0', snapshot: getter}},
    {value: {protocol: 'ad-dynamic-floors-1', get runtimeVersion() {return getter();}, snapshot: getter}}]) {
    const output = execute(descriptor);
    assert.equal(output.report, undefined); assert.equal(output.printed.length, 0); assert.deepEqual(output.effects, []);
  }
  assert.equal(reads, 0);
});

test('3.33 returns the same bounded read-only projection without endpoint or model rule payloads', () => {
  const output = execute({value: {protocol: 'ad-dynamic-floors-1', runtimeVersion: '3.33.0', snapshot: () => ({
    enabled: true, configured: true, pending: false, source: 'dynamic', endpoint: 'https://private.invalid/token',
    rules: {'private-rule': 1}, events: Array.from({length: 60}, (_, index) => ({reason: 'selected', floor: index, endpoint: 'private'})),
  })}});
  assert.equal(output.report.enabled, true); assert.equal(output.report.events.length, 50);
  assert.equal(output.report.events[0].floor, 10); assert.equal(output.report.events.at(-1).floor, 59);
  assert.doesNotMatch(JSON.stringify(output.report), /private|endpoint|token/);
  assert.deepEqual(output.effects, []);
});
