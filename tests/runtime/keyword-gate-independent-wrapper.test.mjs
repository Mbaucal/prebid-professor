import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {parse} from 'acorn';
import {previewInput} from '../../worker/runtime-333/snapshot.mjs';
import {compileRuntime333} from '../../worker/runtime-333/compiler.mjs';
import {descriptor} from '../../.generated/runtime-333-manifest.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

// Actual compiled reporting + gate functions; only GPT, metrics and document
// marker collaborators are synthetic. These are not native browser/wire tests.
const snapshot = bidCacheSite({cache: {enabled: true, maxBidAgeSeconds: 60}});
const config = JSON.parse(snapshot.config.config_json);
config.runtimeControls.keywordGate = {enabled: true, key: 'section', values: ['welcome'], pauseRefresh: true};
snapshot.config.config_json = JSON.stringify(config);
const source = compileRuntime333(previewInput(snapshot, descriptor, '20261210_090000')).adsJs;
const factories = Object.create(null);
(function walk(node) {
  if (!node || typeof node !== 'object') return;
  if (node.type === 'FunctionDeclaration' && ['createGamReporting', 'createKeywordPrebidGate'].includes(node.id?.name)) factories[node.id.name] = source.slice(node.start, node.end);
  for (const value of Object.values(node)) if (Array.isArray(value)) value.forEach(walk); else if (value && typeof value === 'object') walk(value);
})(parse(source, {ecmaVersion: 2015}));
assert.equal(Object.keys(factories).length, 2);

function target(initial = {}) {
  const values = new Map(Object.entries(initial).map(([key, items]) => [key, [].concat(items)]));
  return {
    setTargeting(key, items) {values.set(key, [].concat(items));},
    clearTargeting(key) {values.delete(key);},
    getTargeting(key) {return (values.get(key) || []).slice();},
    getTargetingKeys() {return [...values.keys()];},
  };
}
function scenario({automatic = false, mutate = true} = {}) {
  const win = {adsKeywords: {section: 'editorial'}}, service = target(),
    slot = target({hb_adid: ['fresh-before-state-change']}), automaticSlots = new Set(automatic ? [slot] : []),
    sent = [], metricsCalls = {before: 0, commit: 0, rollback: 0};
  slot.getSlotElementId = () => 'Billboard';
  let changed = false;
  slot.setConfig = ({targeting}) => {
    for (const [key, value] of Object.entries(targeting)) value === null ? slot.clearTargeting(key) : slot.setTargeting(key, value);
    if (mutate && !changed) {changed = true; win.adsKeywords.section = 'welcome';}
  };
  const context = vm.createContext({window: win,
    createAdRequestMetrics: () => ({
      before() {metricsCalls.before++;}, commit() {metricsCalls.commit++;}, rollback() {metricsCalls.rollback++;},
    }),
    createGamPageRequestMarker() {throw Error('Document marker omitted in this bounded independent probe');},
  });
  vm.runInContext(Object.values(factories).join('\n'), context);
  const gate = context.createKeywordPrebidGate(win, config.runtimeControls.keywordGate, {
    automatic: item => automaticSlots.has(item), cancelAutomatic: item => automaticSlots.delete(item),
  });
  const reporting = context.createGamReporting({keywordGate: gate, owns: item => item === slot, prebid: () => true});
  function native() {
    sent.push({current: win.adsKeywords.section, managed: slot.getTargeting('section'),
      bid: slot.getTargeting('hb_adid'), count: slot.getTargeting('refresh_count')});
    return 'native-return';
  }
  return {win, service, slot, automaticSlots, sent, metricsCalls, gate, reporting, native};
}

test('a signal changing during reporting writes cannot send stale commercial targeting at the native boundary', () => {
  const p = scenario();
  p.reporting.send(p.native, p.service, [p.slot]);
  assert(p.sent.length <= 1);
  for (const item of p.sent) {
    assert.equal(item.current, 'welcome');
    assert.deepEqual(item.managed, ['welcome']);
    assert.deepEqual(item.bid, []);
  }
});

test('a late promo signal blocks an automatic native call and neither consumes reporting count nor commits metrics', () => {
  const p = scenario({automatic: true});
  assert.equal(p.gate.filterAutomatic([p.slot]).length, 1);
  assert.equal(p.gate.prepare(p.service, [p.slot], false), true);
  const result = p.reporting.send(p.native, p.service, [p.slot]);
  assert.equal(result, p.gate.blocked);
  assert.deepEqual(p.sent, []);
  assert.equal(p.metricsCalls.commit, 0);
  p.automaticSlots.delete(p.slot);
  p.win.adsKeywords.section = 'editorial';
  p.reporting.send(p.native, p.service, [p.slot]);
  assert.equal(p.sent.length, 1);
  assert.deepEqual(p.sent[0].count, ['0']);
  assert.equal(p.metricsCalls.commit, 1);
});

test('an actual native exception stays the original exception and does not consume a successful-send count', () => {
  const p = scenario({mutate: false}), nativeError = new Error('Synthetic native GPT failure');
  assert.throws(() => p.reporting.send(() => {throw nativeError;}, p.service, [p.slot]), error => error === nativeError);
  assert.equal(p.metricsCalls.commit, 0);
  assert.equal(p.metricsCalls.rollback, 1);
  p.reporting.send(p.native, p.service, [p.slot]);
  assert.deepEqual(p.sent[0].count, ['0']);
});
