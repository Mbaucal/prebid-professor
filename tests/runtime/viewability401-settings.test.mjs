import assert from 'node:assert/strict';
import test from 'node:test';
import {DEFAULT_BID_VIEWABILITY, normalizeBidViewability, readSavedBidViewability} from '../../shared/bid-viewability/settings.mjs';

test('feedback and viewability trackers default OFF without sharing mutable defaults', () => {
  assert.deepEqual(normalizeBidViewability(), {enabled: false, firePixels: false});
  const first = normalizeBidViewability(); first.enabled = true;
  assert.equal(normalizeBidViewability().enabled, false);
  assert(Object.isFrozen(DEFAULT_BID_VIEWABILITY));
});

test('only the three explicit supported choices normalize successfully', () => {
  for (const value of [{enabled: false, firePixels: false}, {enabled: true, firePixels: false}, {enabled: true, firePixels: true}]) {
    assert.deepEqual(normalizeBidViewability(value), value);
  }
  assert.deepEqual(normalizeBidViewability({enabled: true}), {enabled: true, firePixels: false});
});

test('pixels cannot be enabled while feedback is OFF', () => {
  assert.throws(() => normalizeBidViewability({firePixels: true}), /Enable bid viewability/);
  assert.throws(() => normalizeBidViewability({enabled: false, firePixels: true}), /Enable bid viewability/);
});

test('object and literal boolean requirements reject coerced or missing explicit values', () => {
  for (const value of [null, [], false, 'true', 1]) assert.throws(() => normalizeBidViewability(value), /object/);
  for (const key of ['enabled', 'firePixels']) {
    for (const value of ['true', 'false', 0, 1, null, undefined, {}, []]) {
      assert.throws(() => normalizeBidViewability({[key]: value}), /true or false/);
    }
  }
});

test('unknown, symbol, inherited, hidden and accessor configuration is refused without invoking getters', () => {
  for (const value of [{enabled: true, trackerUrl: 'https://untrusted.invalid'}, JSON.parse('{"__proto__":true}'), {[Symbol('private')]: true}]) {
    assert.throws(() => normalizeBidViewability(value), /unsupported field/);
  }
  assert.throws(() => normalizeBidViewability(Object.create({enabled: true})), /plain JSON/);
  assert.throws(() => normalizeBidViewability(Object.defineProperty({}, 'enabled', {value: true})), /plain JSON/);
  let calls = 0;
  const value = {get enabled() { calls++; return true; }};
  assert.throws(() => normalizeBidViewability(value), /plain JSON/);
  assert(readSavedBidViewability(value).validationIssue);
  assert.equal(calls, 0);
});

test('saved invalid ON values stay visible for explicit recovery without mutating the record', () => {
  const value = {enabled: true, firePixels: true, unsupported: 'kept in stored data'};
  const before = JSON.stringify(value), result = readSavedBidViewability(value);
  assert.deepEqual(result.settings, {enabled: true, firePixels: true});
  assert.match(result.validationIssue, /unsupported field/);
  assert.equal(JSON.stringify(value), before);
});

test('saved missing and valid settings have no false validation warning', () => {
  assert.deepEqual(readSavedBidViewability(), {settings: {enabled: false, firePixels: false}, validationIssue: null});
  assert.deepEqual(readSavedBidViewability({enabled: true}), {settings: {enabled: true, firePixels: false}, validationIssue: null});
});
