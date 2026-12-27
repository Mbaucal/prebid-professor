import assert from 'node:assert/strict';
import test from 'node:test';
import {DEFAULT_KEYWORD_GATE, normalizeKeywordGate, readSavedKeywordGate} from '../../shared/keyword-gate/settings.mjs';

const rule = overrides => ({enabled: true, key: 'audience', values: ['first_day'], ...overrides});

test('omitted settings are OFF with refresh pause selected, and each read owns its values', () => {
  const first = normalizeKeywordGate();
  assert.deepEqual(first, {enabled: false, key: '', values: [], pauseRefresh: true});
  first.values.push('changed');
  assert.deepEqual(normalizeKeywordGate().values, []);
  assert(Object.isFrozen(DEFAULT_KEYWORD_GATE) && Object.isFrozen(DEFAULT_KEYWORD_GATE.values));
});

test('publisher key and exact values are manual, case-sensitive and bounded', () => {
  assert.deepEqual(normalizeKeywordGate(rule({key: ' audience ', values: [' first_day ', 'First_day', '日本語'], pauseRefresh: false})),
    {enabled: true, key: 'audience', values: ['first_day', 'First_day', '日本語'], pauseRefresh: false});
  assert.deepEqual(normalizeKeywordGate({key: 'segment', values: ['draft']}), {enabled: false, key: 'segment', values: ['draft'], pauseRefresh: true});
  assert.equal(normalizeKeywordGate(rule({key: 'x'.repeat(20), values: ['v'.repeat(40)]})).key.length, 20);
  assert.equal(normalizeKeywordGate(rule({values: Array.from({length: 32}, (_, n) => String(n))})).values.length, 32);
});

test('empty enabled rule, reserved keys and invalid GAM-safe names are rejected', () => {
  for (const key of ['', 'x'.repeat(21), 'has space', 'a.b', 'geo_country', 'hb_bidder', 'HB_pb', 'aq_page_request', 'Variant', 'VersionId',
    'refresh_count', 'refresh_bucket', 'refresh_interval', 'refresh_policy', 'REFRESH_COUNT', 'Refresh_Bucket', 'REFRESH_INTERVAL', 'Refresh_Policy',
    '__proto__', 'constructor', 'prototype']) {
    assert.throws(() => normalizeKeywordGate(rule({key})), /key|Key|publisher/);
  }
  assert.throws(() => normalizeKeywordGate(rule({values: []})), /at least one/);
});

test('invalid types, unsupported fields and duplicate values cannot be silently coerced', () => {
  for (const value of [null, [], 'rule', {enabled: 1}, {pauseRefresh: 'false'}, {unknown: true},
    rule({values: ['same', ' same ']}), rule({values: [1]}), rule({values: ['']}), rule({values: ['v'.repeat(41)]}),
    rule({values: ['new\nuser']}), rule({values: Array.from({length: 33}, (_, n) => String(n))})]) {
    assert.throws(() => normalizeKeywordGate(value));
  }
});

test('JSON contract rejects inherited, accessor, symbol and sparse data without invoking getters', () => {
  let reads = 0;
  const accessor = {get enabled() {reads++; return true;}};
  const accessorArray = ['value']; Object.defineProperty(accessorArray, '0', {get() {reads++; return 'value';}, enumerable: true});
  for (const value of [Object.create({enabled: true}), accessor, {...rule(), [Symbol('extra')]: 1},
    rule({values: new Array(1)}), rule({values: accessorArray})]) assert.throws(() => normalizeKeywordGate(value));
  assert.equal(reads, 0);
});

test('malformed saved fields stay visible for explicit recovery without changing raw input', () => {
  const raw = {enabled: true, key: 'audience', values: ['saved'], pauseRefresh: false, unknown: 'retain'};
  const before = JSON.stringify(raw), saved = readSavedKeywordGate(raw);
  assert.deepEqual(saved.settings, {enabled: true, key: 'audience', values: ['saved'], pauseRefresh: false});
  assert.match(saved.validationIssue, /unsupported field/);
  assert.equal(JSON.stringify(raw), before);
  assert.equal(readSavedKeywordGate(undefined).validationIssue, null);
});
