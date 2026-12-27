import assert from 'node:assert/strict';
import test from 'node:test';
import {DEFAULT_DYNAMIC_FLOORS, normalizeDynamicFloors, readSavedDynamicFloors} from '../../shared/dynamic-floors/settings.mjs';

test('new sites are OFF and saved settings are independent plain JSON values', () => {
  const first = normalizeDynamicFloors(); first.enabled = true;
  assert.deepEqual(normalizeDynamicFloors(), {enabled: false, endpoint: ''});
  assert.equal(DEFAULT_DYNAMIC_FLOORS.enabled, false);
  assert.deepEqual(normalizeDynamicFloors(Object.assign(Object.create(null), {enabled: true, endpoint: ' https://publisher.invalid/model.json?public=one '})),
    {enabled: true, endpoint: 'https://publisher.invalid/model.json?public=one'});
});

test('enabled endpoints are public absolute HTTPS URLs without credentials or fragments', () => {
  for (const endpoint of ['', '/floors.json', 'http://publisher.invalid/model.json', 'https:publisher.invalid/model.json',
    'https://user:password@publisher.invalid/model.json', 'https://%61@publisher.invalid/model.json',
    'https://publisher.invalid/model.json#', 'https://publisher.invalid/model.json#private',
    'https://publisher.invalid/mo\tdel.json', 'https://publisher.invalid\\other/model.json', 'https://publisher.invalid/' + 'a'.repeat(2049)]) {
    assert.throws(() => normalizeDynamicFloors({enabled: true, endpoint}), /endpoint/i, endpoint);
  }
  assert.equal(normalizeDynamicFloors({enabled: true, endpoint: 'https://publisher.invalid/model.json?version=2&segment=desktop'}).enabled, true);
});

test('strict schema rejects coercions, accessors and unsupported fields without invoking code', () => {
  let invoked = false;
  const getter = Object.defineProperty({}, 'endpoint', {enumerable: true, get() { invoked = true; return 'https://publisher.invalid'; }});
  for (const value of [null, [], false, 'off', {enabled: 'true'}, {enabled: 1}, {endpoint: 1},
    {enabled: false, endpoint: '', provider: 'custom'}, new Date(), getter, Object.defineProperty({}, 'enabled', {value: true})]) {
    assert.throws(() => normalizeDynamicFloors(value), /Dynamic floor/i);
  }
  assert.equal(invoked, false);
});

test('OFF preserves bounded endpoint for recovery; invalid saved choices remain visible without mutation', () => {
  assert.deepEqual(normalizeDynamicFloors({enabled: false, endpoint: 'http://retained.invalid/model.json'}),
    {enabled: false, endpoint: 'http://retained.invalid/model.json'});
  const raw = {enabled: true, endpoint: 'http://retained.invalid/model.json', extra: 'keep until explicit edit'};
  const before = JSON.stringify(raw), saved = readSavedDynamicFloors(raw);
  assert.equal(saved.settings.enabled, true); assert.equal(saved.settings.endpoint, raw.endpoint);
  assert.match(saved.validationIssue, /unsupported field/);
  assert.equal(JSON.stringify(raw), before);
  assert.deepEqual(normalizeDynamicFloors({...saved.settings, enabled: false}), {enabled: false, endpoint: raw.endpoint});
  assert.deepEqual(readSavedDynamicFloors('malformed').settings, {enabled: false, endpoint: ''});
  assert(readSavedDynamicFloors('malformed').validationIssue);
});
