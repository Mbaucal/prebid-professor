import assert from 'node:assert/strict';
import test from 'node:test';
import {createViewabilityControlsStore, fixtureRuntime} from '../support/viewability401-controls-store.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';

const stores = [];
const store = options => { const f = createViewabilityControlsStore(options); stores.push(f); return f; };
test.afterEach(() => { while (stores.length) stores.pop().close(); delete globalThis.__VIEWABILITY_CONTROLS_TEST_PROOF; });
const payload = async f => {
  const response = await f.read(); assert.equal(response.status, 200); return response.json();
};
async function refused(f, body, message) {
  const before = JSON.stringify(f.readConfig()), changes = f.sqlite.prepare('SELECT total_changes() n').get().n;
  const response = await f.save(body); assert.equal(response.status, 422, await response.clone().text());
  assert.match((await response.json()).error, message);
  assert.equal(JSON.stringify(f.readConfig()), before); assert.equal(f.sqlite.prepare('SELECT total_changes() n').get().n, changes);
}

test('GET is read-only and returns separate default-OFF choices and verified availability', async () => {
  const f = store(), before = JSON.stringify(f.readConfig()), value = await payload(f);
  assert.deepEqual(value.controls.bidViewability, {enabled: false, firePixels: false});
  assert.deepEqual(value.bidViewabilityAvailability, {eligible: true, reason: null});
  assert.equal(f.hook.calls.length, 1); assert.equal(f.reads(), 1);
  assert.equal(JSON.stringify(f.readConfig()), before); assert.equal(f.log.puts.length, 0);
});

test('feedback then tracker opt-in persists independently with exact unrelated settings and actor', async () => {
  const f = store(), body = (await payload(f)).controls;
  body.bidViewability.enabled = true;
  let response = await f.save(body); assert.equal(response.status, 200);
  assert.deepEqual((await payload(f)).controls.bidViewability, {enabled: true, firePixels: false});
  body.bidViewability.firePixels = true;
  response = await f.save(body); assert.equal(response.status, 200);
  const reloaded = await payload(f);
  assert.deepEqual(reloaded.controls.bidViewability, {enabled: true, firePixels: true});
  assert.equal(reloaded.controls.floors.hardFloor, 0.04);
  assert.equal(reloaded.controls.output.cleanComments, true);
  assert.equal(f.sqlite.prepare('SELECT actor FROM audit_log ORDER BY rowid DESC LIMIT 1').get().actor, 'operator@fixture.invalid');
});

test('server refuses coerced values, unknown fields and tracker-only activation without writes', async () => {
  for (const flags of [null, [], {enabled: 'true'}, {enabled: 1}, {firePixels: true}, {enabled: true, endpoint: 'https://untrusted.invalid'}]) {
    const f = store(), body = (await payload(f)).controls; body.bidViewability = flags;
    await refused(f, body, /Bid viewability|bid viewability/);
  }
});

test('old, missing, forged and wrong-hash runtime selections cannot newly enable feedback', async () => {
  for (const runtime of [null, {...pinRuntime(fixtureRuntime, {allowPreview: true}), runtimeVersion: '3.30.0'},
    {...pinRuntime(fixtureRuntime, {allowPreview: true}), runtimeSha256: 'b'.repeat(64)}]) {
    const f = store(); const config = f.readConfig(); config.builtinRuntimeSelection.runtime = runtime; f.writeConfig(config);
    const body = (await payload(f)).controls; body.bidViewability.enabled = true;
    await refused(f, body, /script 3.31.0/); assert.equal(f.reads(), 0);
  }
});

test('Prebid disabled, missing selection and missing build file reject new activation', async () => {
  for (const change of [c => { c.enablePrebid = false; }, c => { c.builtinRuntimeSelection.prebid = null; },
    (_c, f) => { f.objects.delete('publishers/audit-site/prebid-builds/audit-prebid/prebid.js'); }]) {
    const f = store(), config = f.readConfig(); change(config, f); f.writeConfig(config);
    const value = await payload(f); assert.equal(value.bidViewabilityAvailability.eligible, false);
    value.controls.bidViewability.enabled = true;
    await refused(f, value.controls, /Prebid|build/);
  }
});

test('module-name metadata alone cannot enable feedback from an unverified byte payload', async () => {
  const f = store({supported: false}), body = (await payload(f)).controls;
  body.bidViewability.enabled = true;
  await refused(f, body, /byte proof refused/);
  assert(f.hook.calls.length >= 2); assert(f.hook.calls.every(call => call.modules.includes('adViewability')));
});

test('an unsupported saved ON cannot be used to newly opt tracking pixels in', async () => {
  const f = store({enabled: true, builtinRuntimeSelection: {runtime: {runtimeId: 'old', runtimeVersion: '3.30.0'}}});
  const body = (await payload(f)).controls; body.bidViewability.firePixels = true;
  await refused(f, body, /script 3.31.0/);
});

test('pin/body size, hash, module and current-build changes reject before any save', async () => {
  for (const change of [c => { c.builtinRuntimeSelection.prebid.byteSize += 1; },
    c => { c.builtinRuntimeSelection.prebid.sha256 = 'c'.repeat(64); },
    c => { c.builtinRuntimeSelection.prebid.modules = ['adViewability']; },
    (_c, f) => { f.sqlite.prepare("UPDATE prebid_builds SET status='archived'").run(); },
    (_c, f) => { f.replaceBytes('/* altered */'); }]) {
    const f = store(), config = f.readConfig(); change(config, f); f.writeConfig(config);
    const body = (await payload(f)).controls; body.bidViewability.enabled = true;
    await refused(f, body, /build|file/);
  }
});

test('legacy callers omit the new field without dropping a saved ON or adding a new choice', async () => {
  for (const raw of [undefined, {enabled: true, firePixels: true}, {enabled: true, unsupported: 'preserved legacy data'},
    {enabled: false, firePixels: true}, 'invalid saved legacy data']) {
    const f = store(), config = f.readConfig();
    if (raw === undefined) delete config.runtimeControls.bidViewability;
    else config.runtimeControls.bidViewability = raw;
    f.writeConfig(config);
    const body = (await payload(f)).controls; delete body.bidViewability; body.floors.hardFloor = 0.12;
    const response = await f.save(body); assert.equal(response.status, 200, await response.clone().text());
    assert.deepEqual(f.readConfig().runtimeControls.bidViewability, raw);
    assert.equal(f.readConfig().runtimeControls.floors.hardFloor, 0.12);
    const audit = JSON.parse(f.sqlite.prepare('SELECT details_json FROM audit_log ORDER BY rowid DESC LIMIT 1').get().details_json);
    assert.deepEqual(audit.previous.bidViewability, audit.next.bidViewability, 'An omitted control must not be reported as changed.');
  }
});

test('saved unsupported ON remains visible, allows unrelated edits, and can be explicitly disabled', async () => {
  const f = store({enabled: true, firePixels: true, builtinRuntimeSelection: {runtime: {runtimeId: 'old', runtimeVersion: '3.30.0'}}});
  let value = await payload(f); assert.deepEqual(value.controls.bidViewability, {enabled: true, firePixels: true});
  assert.equal(value.bidViewabilityAvailability.eligible, false);
  value.controls.floors.hardFloor = 0.14;
  let response = await f.save(value.controls); assert.equal(response.status, 200);
  value = await payload(f); value.controls.bidViewability = {enabled: false, firePixels: false};
  response = await f.save(value.controls); assert.equal(response.status, 200);
  assert.deepEqual((await payload(f)).controls.bidViewability, {enabled: false, firePixels: false});
});

test('storage/proof failure is unavailable and a later successful read recovers', async () => {
  const f = store(); f.hook.throw = true;
  let value = await payload(f); assert.equal(value.bidViewabilityAvailability.eligible, false);
  value.controls.bidViewability.enabled = true;
  await refused(f, value.controls, /could not be verified/);
  f.hook.throw = false; value = await payload(f); assert.equal(value.bidViewabilityAvailability.eligible, true);
  value.controls.bidViewability.enabled = true; assert.equal((await f.save(value.controls)).status, 200);
});

test('a concurrent config change after byte proof returns409 and records no audit/write', async () => {
  const f = store(), body = (await payload(f)).controls; body.bidViewability.enabled = true;
  const batch = f.env.DB.batch.bind(f.env.DB);
  f.env.DB.batch = async items => { if(items[0].sql.startsWith('UPDATE')) { const config = f.readConfig(); config.concurrentOwner = 'another-tab'; f.writeConfig(config); } return batch(items); };
  const response = await f.save(body); assert.equal(response.status, 409);
  assert.deepEqual(f.readConfig().runtimeControls.bidViewability, {enabled: false, firePixels: false});
  assert.equal(f.readConfig().concurrentOwner, 'another-tab');
  assert.equal(f.sqlite.prepare('SELECT COUNT(*) n FROM audit_log').get().n, 0);
});


test('a valid approved artifact cannot bypass missing full site requirements', async () => {
  const f=store();
  f.sqlite.prepare("INSERT INTO bidders(id,publisher_id,bidder,params_json,enabled) VALUES('custom','audit-site','fixturecustom','{}',1)").run();
  const body=(await payload(f)).controls; body.bidViewability.enabled=true;
  await refused(f,body,/requires fixturecustomBidAdapter/);
});

test('stale selected current build and ambiguous current rows cannot enable feedback', async () => {
  for (const stale of [false,true]) {
    const f=store();
    if(stale)f.sqlite.prepare("UPDATE prebid_builds SET status='archived' WHERE id='audit-prebid'").run();
    f.sqlite.prepare("INSERT INTO prebid_builds(id,publisher_id,version,file_key,modules_json,status) SELECT 'replacement',publisher_id,version,file_key,modules_json,'current' FROM prebid_builds WHERE id='audit-prebid'").run();
    const body=(await payload(f)).controls;body.bidViewability.enabled=true;
    await refused(f,body,/current build/);assert.equal(f.reads(),0);
  }
});

test('config and current build changes between pin read and snapshot fail closed', async () => {
  for(const change of [f=>{const c=f.readConfig();c.changedDuringProof=true;f.writeConfig(c);},
    f=>{f.sqlite.prepare("UPDATE prebid_builds SET file_key='changed.js'").run();}]) {
    const f=store(),get=f.env.BUILDS.get.bind(f.env.BUILDS);
    f.env.BUILDS.get=async key=>{const object=await get(key);change(f);return object;};
    const value=await payload(f);assert.equal(value.bidViewabilityAvailability.eligible,false);
    assert.match(value.bidViewabilityAvailability.reason,/changed/);
    assert.equal(f.hook.calls.length,0);
  }
});


test('unrelated R2 file paths are rejected before any build read', async () => {
  for(const key of ['audit/prebid.js','publishers/other/prebid-builds/audit-prebid/prebid.js',
    'publishers/audit-site/prebid-builds/audit-prebid/nested/prebid.js']) {
    const f=store(); f.sqlite.prepare('UPDATE prebid_builds SET file_key=?').run(key);
    const body=(await payload(f)).controls;body.bidViewability.enabled=true;
    await refused(f,body,/file path needs verification/);assert.equal(f.reads(),0);
  }
});
