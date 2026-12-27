import assert from 'node:assert/strict';
import test from 'node:test';
import {createDynamicControlsStore, fixtureRuntime} from '../support/dynamic399-controls-store.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';

const stores = [];
const store = options => { const f = createDynamicControlsStore(options); stores.push(f); return f; };
test.afterEach(() => { while(stores.length) stores.pop().close(); delete globalThis.__DYNAMIC_CONTROLS_TEST_PROOF; });
const payload = async f => { const r = await f.read(); assert.equal(r.status, 200); return r.json(); };
async function refused(f, body, expected) {
  const before = JSON.stringify(f.readConfig()), changes = f.sqlite.prepare('SELECT total_changes() n').get().n;
  const r = await f.save(body); assert.equal(r.status, 422, await r.clone().text());
  assert.match((await r.json()).error, expected);
  assert.equal(JSON.stringify(f.readConfig()), before); assert.equal(f.sqlite.prepare('SELECT total_changes() n').get().n, changes);
}

test('missing sibling is default OFF; readiness is read-only and never fetches a model', async () => {
  const f = store(), config = f.readConfig(); delete config.runtimeControls.dynamicFloors; f.writeConfig(config);
  const before = JSON.stringify(f.readConfig()), fetch = globalThis.fetch; let requests = 0;
  globalThis.fetch = async () => { requests++; throw Error('No outbound requests allowed'); };
  try {
    const value = await payload(f);
    assert.deepEqual(value.controls.dynamicFloors, {enabled: false, endpoint: ''});
    assert.deepEqual(value.dynamicFloorsAvailability, {eligible: true, reason: null});
    assert.equal(value.dynamicFloorsValidationIssue, null);
    assert.equal(requests, 0); assert(f.reads() >= 1, 'Readiness must inspect the saved build bytes'); assert.equal(f.hook.calls.length, 1);
    assert.equal(JSON.stringify(f.readConfig()), before); assert.equal(f.log.puts.length, 0);
  } finally { globalThis.fetch = fetch; }
});

test('each supported Prebid version can opt in without replacing manual or unrelated controls', async () => {
  for(const nativeVersion of ['11.11.0', '11.34.0']) {
    const f = store({nativeVersion}), before = f.readConfig(), body = (await payload(f)).controls;
    body.dynamicFloors = {enabled: true, endpoint: 'https://publisher.fixture.invalid/floors.json?model=desktop'};
    const r = await f.save(body); assert.equal(r.status, 200, await r.clone().text());
    const saved = f.readConfig(); assert.deepEqual(saved.runtimeControls.dynamicFloors, body.dynamicFloors);
    assert.deepEqual(saved.runtimeControls.floors, {...before.runtimeControls.floors, configured: true});
    assert.deepEqual(saved.runtimeControls.bidViewability, before.runtimeControls.bidViewability);
    assert.deepEqual(saved.builtinRuntimeSelection, before.builtinRuntimeSelection);
    assert.equal(f.sqlite.prepare('SELECT actor FROM audit_log ORDER BY rowid DESC LIMIT 1').get().actor, 'operator@fixture.invalid');
  }
});

test('strict incoming settings reject unknown fields, coercions and invalid endpoints without writes', async () => {
  for(const dynamic of [null, [], {enabled: 'true'}, {enabled: 1}, {endpoint: 1}, {enabled: true, unknown: true},
    ...['', 'http://example.invalid/floors', '/floors', 'https://user:secret@example.invalid/floors',
      'https://example.invalid/floors#', 'https://example.invalid/with space', 'https://example.invalid/' + 'x'.repeat(2048)].map(endpoint => ({enabled: true, endpoint}))]) {
    const f = store(), body = (await payload(f)).controls; body.dynamicFloors = dynamic;
    await refused(f, body, /Dynamic floor|dynamic floor/);
  }
});

test('new opt-in requires saved manual floor support, enabled Prebid and proven modules', async () => {
  for(const change of [body => {body.floors.enabled = false;}, body => {body.floors.currency = 'GBP';}]) {
    const f = store(), body = (await payload(f)).controls; body.dynamicFloors.enabled = true; change(body);
    await refused(f, body, /manual floors|EUR or USD/);
  }
  for(const change of [c => {c.enablePrebid = false;}, c => {c.builtinRuntimeSelection.prebid.version = '11.20.0';},
    c => {c.builtinRuntimeSelection.prebid.modules = ['priceFloors'];}, c => {c.builtinRuntimeSelection.prebid = null;}]) {
    const f = store(), config = f.readConfig(); change(config); f.writeConfig(config);
    const body = (await payload(f)).controls; body.dynamicFloors.enabled = true;
    await refused(f, body, /Prebid|build/);
  }
});

test('old, missing and forged runtime pins reject activation before build reads', async () => {
  for(const runtime of [null, {...pinRuntime(fixtureRuntime, {allowPreview: true}), runtimeVersion: '3.31.0'},
    {...pinRuntime(fixtureRuntime, {allowPreview: true}), runtimeSha256: 'c'.repeat(64)}]) {
    const f = store(), config = f.readConfig(); config.builtinRuntimeSelection.runtime = runtime; f.writeConfig(config);
    const body = (await payload(f)).controls; body.dynamicFloors.enabled = true;
    await refused(f, body, /script 3.32.0/); assert.equal(f.reads(), 0);
  }
});

test('legacy callers preserve omitted dynamic choices and viewability independently, including invalid raw values', async () => {
  for(const raw of [undefined, {enabled: true, endpoint: 'https://publisher.fixture.invalid/floors'},
    {enabled: true, endpoint: 'https://publisher.fixture.invalid/floors', unknown: 'keep'}, {enabled: 'invalid'}, 'malformed saved choice']) {
    for(const omitViewability of [true, false]) {
      const f = store(), config = f.readConfig();
      if(raw === undefined) delete config.runtimeControls.dynamicFloors; else config.runtimeControls.dynamicFloors = raw;
      config.runtimeControls.bidViewability = {enabled: true, firePixels: true}; f.writeConfig(config);
      const body = (await payload(f)).controls; delete body.dynamicFloors;
      if(omitViewability) delete body.bidViewability;
      body.floors.hardFloor = 0.16;
      const r = await f.save(body); assert.equal(r.status, 200, await r.clone().text());
      assert.deepEqual(f.readConfig().runtimeControls.dynamicFloors, raw);
      assert.deepEqual(f.readConfig().runtimeControls.bidViewability, {enabled: true, firePixels: true});
      const audit = JSON.parse(f.sqlite.prepare('SELECT details_json FROM audit_log ORDER BY rowid DESC LIMIT 1').get().details_json);
      assert.deepEqual(audit.previous.dynamicFloors, audit.next.dynamicFloors);
    }
  }
});

test('explicit dynamic save can omit viewability without deleting its saved raw value', async () => {
  const f = store(), config = f.readConfig(); config.runtimeControls.bidViewability = {enabled: true, unknown: 'keep'}; f.writeConfig(config);
  const body = (await payload(f)).controls; delete body.bidViewability; body.dynamicFloors.enabled = true;
  const r = await f.save(body); assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(f.readConfig().runtimeControls.bidViewability, config.runtimeControls.bidViewability);
});

test('unsupported saved ON remains visible; unrelated save and explicit OFF recovery retain manual settings', async () => {
  const f = store({enabled: true}), config = f.readConfig(); config.builtinRuntimeSelection.runtime.runtimeVersion = '3.30.0'; f.writeConfig(config);
  let value = await payload(f); assert.equal(value.controls.dynamicFloors.enabled, true); assert.equal(value.dynamicFloorsAvailability.eligible, false);
  value.controls.output.cleanComments = false;
  let r = await f.save(value.controls); assert.equal(r.status, 200, await r.clone().text());
  value = await payload(f); value.controls.dynamicFloors.enabled = false;
  r = await f.save(value.controls); assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(f.readConfig().runtimeControls.dynamicFloors, {enabled: false, endpoint: config.runtimeControls.dynamicFloors.endpoint});
  assert.deepEqual(f.readConfig().runtimeControls.floors.bidderFloors, config.runtimeControls.floors.bidderFloors);
  assert.deepEqual(f.readConfig().runtimeControls.floors.rules, config.runtimeControls.floors.rules);
});

test('malformed saved settings report review and allow explicit OFF reset', async () => {
  const f = store(), config = f.readConfig(); config.runtimeControls.dynamicFloors = {enabled: true, endpoint: 'http://bad.invalid', unknown: 'legacy'}; f.writeConfig(config);
  const value = await payload(f); assert.equal(value.controls.dynamicFloors.enabled, true); assert.equal(value.controls.dynamicFloors.endpoint, 'http://bad.invalid');
  assert.match(value.dynamicFloorsValidationIssue, /unsupported field/);
  value.controls.dynamicFloors = {enabled: false, endpoint: ''};
  const r = await f.save(value.controls); assert.equal(r.status, 200, await r.clone().text());
  assert.deepEqual(f.readConfig().runtimeControls.dynamicFloors, {enabled: false, endpoint: ''});
});

test('changing an already-ON endpoint rechecks native proof instead of bypassing activation checks', async () => {
  const f = store({enabled: true, supported: false}), body = (await payload(f)).controls;
  body.dynamicFloors.endpoint = 'https://publisher.fixture.invalid/new-model.json';
  await refused(f, body, /byte proof refused/);
});

test('hash, size, actual bytes, modules and file paths fail closed without writes', async () => {
  for(const change of [c => {c.builtinRuntimeSelection.prebid.byteSize++;}, c => {c.builtinRuntimeSelection.prebid.sha256 = 'b'.repeat(64);},
    c => {c.builtinRuntimeSelection.prebid.modules = ['currency', 'priceFloors'];},
    (_c,f) => {f.replaceBytes('unverified replacement');},
    (_c,f) => {f.sqlite.prepare("UPDATE prebid_builds SET file_key='publishers/other/prebid-builds/audit-prebid/prebid.js'").run();},
    (_c,f) => {f.sqlite.prepare("UPDATE prebid_builds SET file_key='publishers/audit-site/prebid-builds/audit-prebid/nested/prebid.js'").run();}]) {
    const f = store(), config = f.readConfig(); change(config,f); f.writeConfig(config);
    const body = (await payload(f)).controls; body.dynamicFloors.enabled = true;
    await refused(f, body, /build|file/);
  }
});

test('stale or ambiguous current builds cannot activate', async () => {
  for(const stale of [false, true]) {
    const f = store(); if(stale) f.sqlite.prepare("UPDATE prebid_builds SET status='archived'").run();
    f.sqlite.prepare("INSERT INTO prebid_builds(id,publisher_id,version,file_key,modules_json,status) SELECT 'replacement',publisher_id,version,file_key,modules_json,'current' FROM prebid_builds WHERE id='audit-prebid'").run();
    const body = (await payload(f)).controls; body.dynamicFloors.enabled = true;
    await refused(f, body, /current Prebid build/); assert.equal(f.reads(), 0);
  }
});

test('equal-length altered bytes with unchanged object metadata fail actual SHA verification before site proof', async () => {
  const f=store(), key='publishers/audit-site/prebid-builds/audit-prebid/prebid.js';
  const bytes=f.objects.get(key).slice(); bytes[bytes.length-1]^=1; f.replaceBytes(bytes);
  const body=(await payload(f)).controls; body.dynamicFloors.enabled=true;
  await refused(f,body,/file changed/); assert.equal(f.hook.calls.length,0);
});

test('complete site requirements and proof errors remain honest and recoverable', async () => {
  const f = store(); f.sqlite.prepare("INSERT INTO bidders(id,publisher_id,bidder,params_json,enabled) VALUES('custom','audit-site','fixturecustom','{}',1)").run();
  const body = (await payload(f)).controls; body.dynamicFloors.enabled = true;
  await refused(f, body, /requires fixturecustomBidAdapter/);
  const recovering = store(); recovering.hook.throw = true;
  let value = await payload(recovering); assert.match(value.dynamicFloorsAvailability.reason, /could not be verified/);
  recovering.hook.throw = false; value = await payload(recovering); assert.equal(value.dynamicFloorsAvailability.eligible, true);
  value.controls.dynamicFloors.enabled = true; assert.equal((await recovering.save(value.controls)).status, 200);
});

test('config/build changes during read and concurrent commit are rejected without audit', async () => {
  for(const change of [f => {const c=f.readConfig();c.concurrentOwner='other';f.writeConfig(c);},
    f => {f.sqlite.prepare("UPDATE prebid_builds SET file_key='changed.js'").run();}]) {
    const f = store(), body = (await payload(f)).controls; body.dynamicFloors.enabled = true;
    f.hook.calls.length = 0;
    const get = f.env.BUILDS.get.bind(f.env.BUILDS);
    f.env.BUILDS.get = async key => {const object=await get(key);change(f);return object;};
    const response = await f.save(body); assert.equal(response.status, 422, await response.clone().text());
    assert.match((await response.json()).error, /changed/); assert.equal(f.hook.calls.length, 0);
    assert.equal(f.readConfig().runtimeControls.dynamicFloors.enabled, false);
    assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM audit_log').get().n, 0);
  }
  const f=store(), body=(await payload(f)).controls; body.dynamicFloors.enabled=true;
  const batch=f.env.DB.batch.bind(f.env.DB); f.env.DB.batch=async items=>{if(items[0].sql.startsWith('UPDATE')){const c=f.readConfig();c.concurrentOwner='other';f.writeConfig(c);}return batch(items);};
  const r=await f.save(body);assert.equal(r.status,409);
  assert.equal(f.readConfig().runtimeControls.dynamicFloors.enabled,false);
  assert.equal(f.readConfig().concurrentOwner,'other');assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM audit_log').get().n,0);
});
