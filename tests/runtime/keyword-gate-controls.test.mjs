import assert from 'node:assert/strict';
import test from 'node:test';
import {createKeywordControlsStore, fixtureOldRuntime} from '../support/keyword-gate-controls-store.mjs';
import {keywordGateAvailability} from '../../shared/keyword-gate/availability.mjs';
import {runtimeCatalog} from '../../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';

const stores = [], store = options => {const f = createKeywordControlsStore(options); stores.push(f); return f;};
test.afterEach(() => {while (stores.length) stores.pop().close();});
const payload = async f => {const r = await f.read(); assert.equal(r.status, 200); return r.json();};
const rule = overrides => ({enabled: true, key: 'audience', values: ['first_day'], pauseRefresh: true, ...overrides});
test('exact CMP static and managed keyword availability retains demand and pin checks',async()=>{
  for(const version of ['3.38.0','3.38.1','3.38.2']){
    const runtime=runtimeCatalog.find(value=>value.id==='ad-runtime-'+version&&value.version===version);assert(runtime);
    for(const enablePrebid of [false,true]){
      const config={enablePrebid,builtinRuntimeSelection:{runtime:pinRuntime(runtime,{allowPreview:true})},runtimeControls:{keywordGate:rule()}};
      const before=structuredClone(config),value=await keywordGateAvailability({},'site',config);
      assert.equal(value.eligible,version==='3.38.1'||version==='3.38.2'&&enablePrebid,version+':'+enablePrebid);
      assert.deepEqual(config,before);
      config.builtinRuntimeSelection.runtime={...config.builtinRuntimeSelection.runtime,runtimeSha256:'e'.repeat(64)};
      assert.equal((await keywordGateAvailability({},'site',config)).eligible,false);
    }
  }
});
async function refused(f, body, match) {
  const before = JSON.stringify(f.readConfig()), changes = f.sqlite.prepare('SELECT total_changes() n').get().n;
  const r = await f.save(body); assert.equal(r.status, 422, await r.clone().text()); assert.match((await r.json()).error, match);
  assert.equal(JSON.stringify(f.readConfig()), before); assert.equal(f.sqlite.prepare('SELECT total_changes() n').get().n, changes);
}

test('missing rule is OFF and read-only; eligibility does not fetch or write a publisher artifact', async () => {
  const f = store(), before = JSON.stringify(f.readConfig()), originalFetch = globalThis.fetch;
  globalThis.fetch = () => {throw Error('No outbound requests');};
  try {
    const value = await payload(f);
    assert.deepEqual(value.controls.keywordGate, {enabled: false, key: '', values: [], pauseRefresh: true});
    assert.deepEqual(value.keywordGateAvailability, {eligible: true, reason: null});
    assert.equal(value.keywordGateValidationIssue, null);
    assert.equal(JSON.stringify(f.readConfig()), before); assert.equal(f.log.puts.length, 0);
  } finally {globalThis.fetch = originalFetch;}
});

test('manual opt-in preserves unrelated controls and records the authenticated operator', async () => {
  const f = store(), before = f.readConfig(), body = (await payload(f)).controls;
  body.keywordGate = rule({key: 'segment', values: ['trial', 'welcome'], pauseRefresh: false});
  const r = await f.save(body); assert.equal(r.status, 200, await r.clone().text());
  const saved = f.readConfig(); assert.deepEqual(saved.runtimeControls.keywordGate, body.keywordGate);
  assert.deepEqual(saved.builtinRuntimeSelection, before.builtinRuntimeSelection);
  assert.equal(saved.enablePrebid, before.enablePrebid);
  assert.equal(f.sqlite.prepare('SELECT actor FROM audit_log ORDER BY rowid DESC LIMIT 1').get().actor, 'operator@fixture.invalid');
});

test('old, absent and changed runtime pins refuse new activation, with explicit OFF recovery', async () => {
  for (const runtime of [fixtureOldRuntime, null]) {
    const f = store({runtime}), body = (await payload(f)).controls; body.keywordGate = rule();
    await refused(f, body, /^Choose and save a supported script with key-value controls before enabling this rule\.$/);
  }
  const f = store(), config = f.readConfig(); config.builtinRuntimeSelection.runtime.runtimeSha256 = 'e'.repeat(64); f.writeConfig(config);
  const body = (await payload(f)).controls; body.keywordGate = rule(); await refused(f, body, /^Choose and save a supported script with key-value controls before enabling this rule\.$/);
});

test('GAM-only config and malformed incoming rule refuse activation without writes', async () => {
  const f = store({enablePrebid: false}), body = (await payload(f)).controls; body.keywordGate = rule(); await refused(f, body, /Enable Prebid/);
  for (const keywordGate of [null, {enabled: 'true'}, rule({key: 'hb_bidder'}), rule({values: ['x', 'x']}), rule({pauseRefresh: 'false'})]) {
    const next = store(), input = (await payload(next)).controls; input.keywordGate = keywordGate;
    await refused(next, input, /Key-value|key-value|publisher|Matching/);
  }
});

test('wrapper-owned refresh reporting keys refuse activation without configuration or audit writes', async () => {
  for (const key of ['refresh_count', 'refresh_bucket', 'refresh_interval', 'refresh_policy']) {
    for (const savedKey of [key, key.toUpperCase()]) {
      const f = store(), body = (await payload(f)).controls;
      body.keywordGate = rule({key: savedKey});
      await refused(f, body, /Wrapper-owned keys cannot be used/);
    }
  }
});

test('legacy callers preserve absent or malformed raw rule independently of unrelated saves', async () => {
  for (const raw of [undefined, rule(), {...rule(), unknown: 'keep'}, 'malformed']) {
    const f = store({keywordGate: raw}), body = (await payload(f)).controls; delete body.keywordGate;
    body.output.cleanComments = false;
    const r = await f.save(body); assert.equal(r.status, 200, await r.clone().text());
    assert.deepEqual(f.readConfig().runtimeControls.keywordGate, raw);
  }
});

test('saved incompatible ON can be viewed, retained on unrelated save, and disabled explicitly', async () => {
  const f = store({keywordGate: rule({pauseRefresh: false}), runtime: fixtureOldRuntime});
  let value = await payload(f); assert.equal(value.controls.keywordGate.enabled, true); assert.equal(value.keywordGateAvailability.eligible, false);
  let r = await f.save(value.controls); assert.equal(r.status, 200, await r.clone().text());
  value = await payload(f); value.controls.keywordGate.enabled = false;
  r = await f.save(value.controls); assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(f.readConfig().runtimeControls.keywordGate, rule({enabled: false, pauseRefresh: false}));
});

test('an edited matching value or refresh policy rechecks compatibility even while already enabled', async () => {
  for (const change of [body => {body.keywordGate.values = ['changed'];}, body => {body.keywordGate.pauseRefresh = false;}]) {
    const f = store({keywordGate: rule(), runtime: fixtureOldRuntime}), body = (await payload(f)).controls;
    change(body); await refused(f, body, /^Choose and save a supported script with key-value controls before enabling this rule\.$/);
  }
});

test('malformed saved rule is reported, retained on omission, then reset without losing sibling settings', async () => {
  const f = store({keywordGate: {...rule(), unknown: 'retained'}}), value = await payload(f);
  assert.match(value.keywordGateValidationIssue, /unsupported field/);
  value.controls.keywordGate = {enabled: false, key: '', values: [], pauseRefresh: true};
  const r = await f.save(value.controls); assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(f.readConfig().runtimeControls.keywordGate, value.controls.keywordGate);
});
