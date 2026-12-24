/** Every registered generator is exercised inside the actual compiled TEST
 * Worker. Local Miniflare storage only; all outbound traffic is refused.
 */
import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { mkdtemp, readdir, readFile, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Miniflare } from './local-miniflare.mjs';
import { assertGeneratedBundleStandalone } from '../worker/test-workspace/bundle-syntax-guard.mjs';

const origin = 'https://prebid-professor-test.mbaucal.workers.dev';
const compiled = '.generated/test-workspace-active-dry-run';
const names = (await readdir(compiled)).filter(name => /\.m?js$/.test(name));
assert.equal(names.length, 1);
const script = await readFile(join(compiled, names[0]), 'utf8');
const config = JSON.parse(await readFile('ops/runtime-test/wrangler.jsonc', 'utf8'));
assert.equal(config.keep_names, false);
assert.equal(config.vars.TEST_WORKSPACE_ENABLED, 'false');
const directory = await mkdtemp(join(tmpdir(), 'tessera-standalone-workerd-'));
const password = randomBytes(24).toString('hex');
const bindings = { ...config.vars, TEST_WORKSPACE_ENABLED: 'true', TEST_PUBLIC_ORIGIN: origin,
  TEST_ADMIN_EMAIL: 'tester@example.invalid', TEST_ADMIN_PASSWORD: password, TEST_SESSION_SECRET: randomBytes(48).toString('hex') };
let mf, cookie = '', externalAttempts = 0;
const checks = [];
// Keep each isolated resource fixture below the unchanged 20-package quota.
const fixtureBatchSize = 12;
let fixtureBatches = 0, retainedZipChecks = 0;
let retainedPackages = [];
async function json(path, body, status = 200) {
  const response = await mf.dispatchFetch(origin + path, { method: body === undefined ? 'GET' : 'POST', redirect: 'manual',
    headers: { cookie, ...(body === undefined ? {} : { origin, 'content-type': 'application/json' }) },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const value = await response.json();
  assert.equal(response.status, status, `${path}: ${value.error || response.status}`);
  return value;
}
async function startFixture() {
  fixtureBatches++;
  mf = new Miniflare({ name: 'local-standalone-test', modules: true, script, compatibilityDate: config.compatibility_date,
    compatibilityFlags: config.compatibility_flags ?? [],
    host: '127.0.0.1', port: 0, cf: false, bindings, resourcePersistencePath: join(directory, 'batch-' + fixtureBatches),
    d1Databases: { DB: 'local-standalone-d1' }, r2Buckets: { BUILDS: 'local-standalone-r2' },
    outboundService: () => { externalAttempts++; return new Response('External requests disabled', { status: 503 }); } });
  await mf.ready;
  const login = await mf.dispatchFetch(origin + '/api/auth/login', { method: 'POST', redirect: 'manual',
    headers: { origin, 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ email: bindings.TEST_ADMIN_EMAIL, password }).toString() });
  assert.equal(login.status, 303);
  cookie = login.headers.get('set-cookie').split(';')[0];
  await json('/test-api/setup', { confirm: 'prepare-empty-test-database' });
  const db = await mf.getD1Database('DB');
  for (const [id, code, type, order] of [['standalone-btf', 'P1', 'BTF', 2], ['standalone-overlay', 'Overlay', 'ATF', 3]]) {
    await db.prepare('INSERT INTO ad_units(id,publisher_id,code,type,size_map_key,sort_order) VALUES (?,?,?,?,?,?)')
      .bind(id, 'test-site', code, type, 'display', order).run();
  }
  return db;
}
async function download(id) {
  const response = await mf.dispatchFetch(origin + '/test-api/releases/' + id + '/download', { headers: { cookie } });
  assert.equal(response.status, 200);
  return new Uint8Array(await response.arrayBuffer());
}
async function verifyRetainedPackages() {
  // Later selections and saves must not rewrite any earlier ZIP in this fixture.
  for (const stored of retainedPackages) {
    assert.deepEqual(await download(stored.id), stored.bytes, 'Historical ZIP changed for ' + stored.version);
    retainedZipChecks++;
  }
  retainedPackages = [];
}
try {
  let db = await startFixture();
  const initial = await json('/test-api/runtime-selection');
  for (const [index, runtime] of initial.runtimes.entries()) {
    if (index > 0 && index % fixtureBatchSize === 0) {
      await verifyRetainedPackages();
      await mf.dispose();
      mf = null;
      db = await startFixture();
      assert.deepEqual((await json('/test-api/runtime-selection')).runtimes, initial.runtimes, 'A fresh resource fixture must expose the same exact catalog');
    }
    const saved = await db.prepare("SELECT config_json FROM publisher_configs WHERE publisher_id='test-site'").first();
    const next = JSON.parse(saved.config_json);
    delete next.builtinRuntimeSelection;
    next.enablePrebid = false;
    const supportsPositions = runtime.pin.capabilities.includes('per-unit-lazy');
    next.runtimeControls = { ...next.runtimeControls, adPositions: supportsPositions ? { Overlay: {
      demand: 'gam', desktopMinWidth: 1024, desktopSeconds: 10, mobileSeconds: 5, countdown: true, frequencyMinutes: 0,
    } } : {} };
    next.advancedUnitRules = supportsPositions ? { __BTF__: { lazy: { enabled: true, fetchMarginPx: 500, renderMarginPx: 0 } } } : {};
    await db.prepare("UPDATE publisher_configs SET config_json=? WHERE publisher_id='test-site'").bind(JSON.stringify(next)).run();
    let state = await json('/test-api/runtime-selection');
    const gamOnly = ['3.39.0', '3.40.0', '3.40.1'].includes(runtime.version) && runtime.pin.runtimeId === 'ad-runtime-' + runtime.version;
    if (gamOnly) {
      const rejected = await json('/test-api/runtime-selection', { expectedRevision: state.revision, selection: {
        runtime: runtime.pin, allowPreview: true, enablePrebid: false, prebidBuildId: null,
      } }, 422);
      assert.equal(rejected.error, 'Container recovery 3.37.4 supports Banner, Branding and Sticky. Disable TakeOver and Outstream for this profile.');
      assert.deepEqual(await db.prepare("SELECT config_json FROM publisher_configs WHERE publisher_id='test-site'").first(), {config_json: JSON.stringify(next)}, 'Rejected TakeOver selection must not write config');
      next.runtimeControls.adPositions = {};
      await db.prepare("UPDATE publisher_configs SET config_json=? WHERE publisher_id='test-site'").bind(JSON.stringify(next)).run();
      state = await json('/test-api/runtime-selection');
    }
    await json('/test-api/runtime-selection', { expectedRevision: state.revision, selection: {
      runtime: runtime.pin, allowPreview: true, enablePrebid: false, prebidBuildId: null,
    } });
    const generated = await json('/test-api/generate', { acknowledge: true });
    assert.equal(generated.descriptor.runtime.runtimeSha256, runtime.pin.runtimeSha256);
    // Save then download both real outputs; do not trust only the response preview.
    const stored = await json('/test-api/save', { receipt: generated.receipt, acknowledge: true, note: 'Local standalone output verification' });
    const bytes = await download(stored.draft.id);
    retainedPackages.push({ id: stored.draft.id, version: runtime.version, bytes });
    const { unzipSync } = await import('fflate');
    const files = unzipSync(bytes);
    assertGeneratedBundleStandalone({ files });
    assert.equal(new TextDecoder().decode(files['ads.js']), generated.adsJs);
    if (gamOnly) {
      const config = JSON.parse(new TextDecoder().decode(files['config.json']));
      assert.equal(config.adPosition, undefined);assert.equal(config.options.enablePrebid, false);assert(!files['prebid.js']);
      assert.deepEqual(config.lazyRules.__BTF__, next.advancedUnitRules.__BTF__.lazy, 'Ordinary GAM output retains its lazy group rule');
    }
    checks.push({ version: runtime.version, exactHash: runtime.pin.runtimeSha256, lazyAndOverlay: supportsPositions && !gamOnly, takeOverRefused: gamOnly, fixtureBatch: fixtureBatches, passed: true });
    if (runtime.version.startsWith('3.10.')) {
      await mkdir('.generated/test-workspace-evidence', { recursive: true });
      await writeFile('.generated/test-workspace-evidence/runtime-310-lazy-overlay.js', generated.adsJs);
    }
  }
  await verifyRetainedPackages();
  assert.equal(checks.length, initial.runtimes.length);
  assert.equal(retainedZipChecks, initial.runtimes.length);
  assert.equal(externalAttempts, 0);
  const report = { scope: 'LOCAL compiled workerd, local D1/R2; not hosted or paid ad traffic',
    compiledSha256: createHash('sha256').update(script).digest('hex'), checks, fixtureBatches, fixtureBatchSize, retainedZipChecks, externalAttempts, passed: true };
  await mkdir('.generated/test-workspace-evidence', { recursive: true });
  await writeFile('.generated/test-workspace-evidence/standalone-workerd.json', JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
} finally {
  if (mf) await mf.dispose();
  await rm(directory, { recursive: true, force: true });
}
