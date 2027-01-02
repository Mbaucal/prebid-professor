import test from 'node:test';
import assert from 'node:assert/strict';
import {normalizeOutstream, outstreamContext} from '../../shared/outstream/selected-settings.mjs';
import {refreshSummary} from '../../worker/site-runtime/refresh-summary.mjs';
import {groupRuleFormatText} from '../../src/site-workspace/group-rule-scripts.ts';

const pin = version => ({runtimeId: `ad-runtime-${version}`, runtimeVersion: version, capabilities: ['refresh-wall-clock-gap']});
const video = {format: 'banner-outstream', playerSizing: 'size-map', playerSizes: {}, minDuration: 1, maxDuration: 30,
  playbackMethod: 2, placement: 3, plcmt: 4,
  partner: {bidder: 'pubmatic', adapter: 'pubmatic', outstreamAU: 'fixture', activationConfirmed: true},
  cacheUrl: 'https://prebid.adnxs.com/pbc/v1/cache'};
function snapshot(version, code) {
  return {units: [{code, media_type: 'banner', type: 'BTF', enabled: 1, size_map_key: 'display'}],
    maps: [{name: 'display', map_json: JSON.stringify([{viewport: [0, 0], sizes: [[300, 250]]}])}],
    bidders: [{bidder: 'pubmatic', enabled: 1}], prebidBuilds: [{version: '11.34.0', modules_json: '["pubmaticBidAdapter"]'}],
    config: {config_json: JSON.stringify({enablePrebid: true, runtimeControls: {sticky: {bottomAdUnitId: ''}},
      builtinRuntimeSelection: {runtime: pin(version)}})}};
}

test('explicit 3.31 retains 3.30 responsive Outstream and exact GAM codes without changing saved inputs', () => {
  for (const code of ['Billboard', 'm.box_3', '123_banner', '__proto__']) {
    const saved = snapshot('3.31.0', code), before = structuredClone(saved), context = outstreamContext(saved);
    const settings = {schemaVersion: 1, units: Object.fromEntries([[code, structuredClone(video)]])};
    assert.equal(context.positionScoped, true);
    assert.equal(context.responsiveSizing, true);
    assert.equal(context.gamCodeCompatibility, true);
    assert.deepEqual(normalizeOutstream(settings, context), normalizeOutstream(settings, outstreamContext(snapshot('3.30.0', code))));
    assert.deepEqual(saved, before);
  }
});

test('an inconsistent 3.31 pair cannot select the current Outstream validator', () => {
  for (const runtime of [{runtimeId: 'ad-runtime-3.31.0', runtimeVersion: '3.30.0'},
    {runtimeId: 'ad-runtime-3.30.0', runtimeVersion: '3.31.0'}]) {
    const saved = snapshot('3.31.0', 'Billboard'), config = JSON.parse(saved.config.config_json);
    config.builtinRuntimeSelection.runtime = runtime;
    saved.config.config_json = JSON.stringify(config);
    const context = outstreamContext(saved);
    assert.equal(context.gamCodeCompatibility, undefined);
    assert.equal(context.responsiveSizing, undefined);
    assert.throws(() => normalizeOutstream({schemaVersion: 1, units: {Billboard: video}}, context), /Responsive video sizes require/);
  }
});

test('3.31 refresh descriptions retain inherited visibility and Sticky thresholds from 3.30', () => {
  const input = {core: {adUnitRules: {}, atfTimeout: 2500, btfTimeout: 2500,
    globalRefresh: {enabled: true, minSeconds: 30, minViewPct: 70}}, options: {sticky: {bottomAdUnitId: 'Sticky'}}};
  const before = structuredClone(input), units = [{code: 'm.box_3', type: 'BTF', enabled: 1}, {code: 'Sticky', type: 'BTF', enabled: 1}];
  const result = refreshSummary(input, units, pin('3.31.0'));
  assert.deepEqual(result, refreshSummary(input, units, pin('3.30.0')));
  assert.equal(result.units[0].label, '30s · 70%');
  assert.equal(result.units[1].label, 'Sticky timer · 70%');
  assert.match(result.units[1].detail, /at least 70%/);
  assert.deepEqual(input, before);
});

test('group-rule help explicitly names supported 3.41.0, 3.41.1, 3.41.2, 3.41.3 and 3.41.4 alongside earlier versions without implying unreviewed later releases', () => {
  const text = groupRuleFormatText();
  assert.match(text, /3\.30\.0, 3\.30\.1, 3\.30\.2, 3\.30\.3, 3\.31\.0, 3\.32\.0, 3\.33\.0, 3\.35\.0, 3\.35\.1, 3\.35\.2, 3\.35\.3, 3\.35\.4, 3\.38\.1, 3\.38\.2, 3\.41\.0, 3\.41\.1, 3\.41\.2, 3\.41\.3, 3\.41\.4, 3\.41\.4-preview\.2, 3\.41\.4-preview\.3 and 3\.41\.4-preview\.4, Default/);
  assert.doesNotMatch(text, /3\.38\.0|3\.38\.3/);
  assert.doesNotMatch(text, /and later|or later/);
  assert.doesNotMatch(text, /3\.34\.0|3\.34\.1|3\.33\.1|3\.35\.5/);
  assert.doesNotMatch(text, /3\.41\.5|3\.42\.0/);
});
