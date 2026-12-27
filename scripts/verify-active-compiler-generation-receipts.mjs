/** Actual compiled MAIN HTTP generation and private execution receipts.
 * Run after the locked build, with the existing TS loader and TESSERA_TEST_TOOLCHAIN=isolated.
 * Optional arguments: source checkout, output directory. Only temporary local D1/R2 is mutated.
 * No generated ad script is executed; every outbound request is refused.
 */
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {readFile, readdir, mkdir, writeFile, mkdtemp, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve, dirname, join} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';

assert(process.argv.length <= 4, 'Use only the source checkout and output directory arguments.');
process.env.TZ = 'UTC'; // Worker and canonical ZIP DOS timestamps use the same timezone.
const root = resolve(process.argv[2] ?? join(dirname(fileURLToPath(import.meta.url)), '..'));
const output = resolve(process.argv[3] ?? join(root, '.generated/active-compiler-http-receipts'));
const load = path => import(pathToFileURL(resolve(root, path)).href);
const [{Miniflare}, guard, {zipSync, unzipSync}, {applyBidderAccountD1Schema}, catalog,
  {readPreviewSnapshot}, {takeOverForBuild}, {describeCandidate}, builders, configurable, {composeAbBundle}, {verifyActiveCompilerBuild}] = await Promise.all([
  load('scripts/local-miniflare.mjs'), load('scripts/canonical-text-guard.mjs'), load('node_modules/fflate/esm/index.mjs'),
  load('tests/support/bidder-account-schema.mjs'), load('worker/test-workspace/runtime-catalog.mjs'),
  load('worker/runtime/builtin-preview-service.mjs'), load('worker/test-workspace/takeover-settings.mjs'),
  load('worker/runtime/draft-release-store.mjs'), load('scripts/saved-script-package.mjs'),
  load('scripts/configurable-ab-package.mjs'), load('worker/experiments/ab-bundle.mjs'), load('scripts/active-compiler-build.mjs'),
]);
const sha = value => createHash('sha256').update(value).digest('hex');
const decode = bytes => new TextDecoder().decode(bytes);
const vendor = JSON.parse(await readFile(resolve(root, 'vendor/terser-compatible-security/manifest.json')));
const moduleProof = await verifyActiveCompilerBuild(root);
assert.deepEqual(moduleProof.compiler.executor, vendor.executor);
const {minify: canonicalMinify} = await load('node_modules/terser/main.js');
assert.equal(canonicalMinify.__activeCompilerExecutor, undefined, 'Offline comparison must use the unchanged canonical compiler.');
const dist = resolve(root, 'dist/prebid_professor');
const script = await readFile(join(dist, 'index.js'), 'utf8');
const config = JSON.parse(await readFile(join(dist, 'wrangler.json')));
assert.equal(config.no_bundle, true); assert.equal(config.main, 'index.js');
const chunks = (await readdir(dist, {recursive: true})).filter(path => /\.m?js$/.test(path) && path !== 'index.js' && !path.startsWith('.vite')).sort();
const modules = await Promise.all(chunks.map(async path => ({type: 'ESModule', path, contents: await readFile(join(dist, path), 'utf8')})));
const directory = await mkdtemp(join(tmpdir(), 'active-compiler-http-'));
const origin = 'https://compiler-receipts.example.invalid', actor = 'compiler-qa@example.invalid', password = randomBytes(24).toString('hex');
let outbound = 0, cookie = '', db, bucket;
const checks = [], evidence = [];
const check = name => checks.push(name);
const mf = new Miniflare({modules: [...guard.guardedModules(script), ...modules], compatibilityDate: config.compatibility_date,
  compatibilityFlags: config.compatibility_flags, cf: false, host: '127.0.0.1', port: 0,
  resourcePersistencePath: directory, d1Databases: {DB: 'compiler-http-local'}, r2Buckets: {BUILDS: 'compiler-http-local'},
  bindings: {ADMIN_EMAIL: actor, ADMIN_PASSWORD: password, SESSION_SECRET: randomBytes(48).toString('hex')},
  serviceBindings: {ASSETS: () => new Response('Local fixture has no assets', {status: 404})},
  outboundService: () => {outbound++; return new Response('External requests disabled', {status: 503});}});
async function call(path, body, {method = body === undefined ? 'GET' : 'POST', authenticated = true} = {}) {
  return mf.dispatchFetch(origin + path, {method, redirect: 'manual', headers: {...(authenticated ? {cookie} : {}),
    ...(method !== 'GET' ? {origin} : {}), ...(body !== undefined ? {'content-type': 'application/json'} : {})},
    ...(body !== undefined ? {body: JSON.stringify(body)} : {})});
}
async function json(path, body, status = 200, options) {
  const response = await call(path, body, options), text = await response.text();
  assert.equal(response.status, status, `${path}: ${text.slice(0, 1000)}`);
  return JSON.parse(text);
}
async function bytes(path) {const response = await call(path); assert.equal(response.status, 200, path); return new Uint8Array(await response.arrayBuffer());}
async function receipts() {
  const rows = (await db.prepare("SELECT id,actor,publisher_id,entity_id,details_json FROM audit_log WHERE action='compiler.generation.receipt' ORDER BY id").all()).results;
  return rows.map(row => ({...row, receipt: JSON.parse(row.details_json)}));
}
async function expectReceipt(before, expected) {
  const oldIds = new Set(before.map(row => row.id)), added = (await receipts()).filter(row => !oldIds.has(row.id));
  assert.equal(added.length, 1, `One private receipt for ${expected.operation}`);
  const {receipt, ...row} = added[0];
  assert.equal(row.actor, actor); assert.equal(row.publisher_id, expected.site); assert.equal(row.entity_id, expected.artifactId);
  assert.equal(receipt.attemptId, row.id); assert.equal(receipt.producerClaim, 'current-attempt-only');
  assert.deepEqual(receipt.selectedExecutor, vendor.executor, 'Receipt must identify the actual compiler in the deployed module proof.');
  assert.deepEqual(receipt.actualExecutor, expected.preserve ? null : vendor.executor);
  for (const key of ['artifactId', 'contentSha256', 'hashKind', 'disposition', 'operation']) assert.equal(receipt[key], expected[key], key);
  assert(receipt.inputs.length && receipt.inputs.every(input => /^[a-f0-9]{64}$/.test(input.sha256)));
  evidence.push({id: row.id, site: row.publisher_id, ...receipt});
  return receipt;
}
async function objects() {
  const page = await bucket.list({limit: 1000}); assert.equal(page.truncated, false);
  return JSON.stringify(await Promise.all(page.objects.sort((a, b) => a.key.localeCompare(b.key)).map(async entry => {
    const object = await bucket.get(entry.key), data = new Uint8Array(await object.arrayBuffer());
    assert(!decode(data).includes('terser-compatible-security'), 'Private executor identity must never rewrite canonical artifact metadata.');
    return {key: entry.key, sha256: sha(data), customMetadata: object.customMetadata, httpMetadata: object.httpMetadata};
  })));
}
async function readonly(label, callback) {
  const before = await receipts(), stored = await objects(); await callback();
  assert.deepEqual(await receipts(), before, label + ': GET must not append receipts.');
  assert.equal(await objects(), stored, label + ': GET must not change stored bytes or metadata.'); check(label);
}
async function site(id, {domain = id + '.example.invalid', path = '/999/' + id + '/', prebid = false} = {}) {
  const value = {enablePrebid: prebid, currency: 'EUR', consent: {cmpApi: 'iab'}, prebidBidCache: {enabled: false, maxBidAgeSeconds: 60},
    runtimeControls: {sticky: {bottomAdUnitId: ''}, floors: {enabled: false}, currencyConversion: {enabled: false}, output: {cleanComments: true}}};
  await db.batch([
    db.prepare('INSERT INTO publishers(id,name,domain,gam_path) VALUES(?,?,?,?)').bind(id, 'Local QA ' + id, domain, path),
    db.prepare('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES(?,?,?)').bind(id + '-config', id, JSON.stringify(value)),
    db.prepare('INSERT INTO ad_units(id,publisher_id,code,type,size_map_key,sort_order) VALUES(?,?,?,?,?,?)').bind(id + '-unit', id, 'Billboard', 'ATF', 'display', 0),
    db.prepare('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)').bind(id + '-map', id, 'display', JSON.stringify([{viewport: [0, 0], sizes: [[300, 250]]}])),
    db.prepare('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)').bind(id + '-rule', id, '__DEFAULT__', JSON.stringify({timeout: 800, cmpTimeout: 10000, refresh: {enabled: false}})),
    db.prepare('INSERT INTO bidders(id,publisher_id,bidder,params_json,account_json) VALUES(?,?,?,?,?)').bind(id + '-bidder', id, 'pubmatic', '{"publisherId":"1","adSlot":"synthetic"}', '{}'),
  ]);
}
try {
  await mf.ready; db = await mf.getD1Database('DB'); bucket = await mf.getR2Bucket('BUILDS');
  for (const [file, stop] of [['0001_initial.sql', 'INSERT OR IGNORE INTO publishers'], ['0002_publisher_accounts.sql', '-- Politika.rs']]) {
    for (const statement of (await readFile(resolve(root, 'migrations', file), 'utf8')).split(stop)[0].split(';').map(s => s.trim()).filter(Boolean)) await db.prepare(statement).run();
  }
  await applyBidderAccountD1Schema(db);
  const login = await mf.dispatchFetch(origin + '/api/auth/login', {method: 'POST', redirect: 'manual', headers: {origin, 'content-type': 'application/x-www-form-urlencoded'}, body: new URLSearchParams({email: actor, password}).toString()});
  assert.equal(login.status, 303); cookie = login.headers.get('set-cookie').split(';')[0];
  await site('compiler-builtin');
  const settingsPath = '/api/publishers/compiler-builtin/builtin-site-settings';
  const initial = await json(settingsPath), version = initial.runtimes.find(row => row.version === '3.26.0'); assert(version);
  await json(settingsPath, {action: 'setup', revision: initial.revision, runtime: version.pin, allowPreview: true, enablePrebid: false});
  const releasesPath = '/api/publishers/compiler-builtin/builtin-releases', state = await json(releasesPath); assert.equal(state.ready, true, state.error);
  let before = await receipts();
  const generated = await json(releasesPath, {action: 'generate', revision: state.revision, notes: 'Private compiler receipt QA'}, 201);
  const release = generated.release.id, base = releasesPath + '/' + release;
  const index = await json(base + '/index'), files = {};
  for (const entry of index.descriptor.files) files[entry.name] = await bytes(base + '/files/' + entry.name);
  const manifest = JSON.parse(decode(files['manifest.json']));
  await expectReceipt(before, {site: 'compiler-builtin', artifactId: release, contentSha256: sha(files['manifest.json']), hashKind: 'manifest-sha256', disposition: 'created', operation: 'minify-builtin-release'});
  const snapshot = await readPreviewSnapshot(db, 'compiler-builtin', {includePrebid: true});
  const selected = await catalog.readPinnedSiteRuntime({siteId: 'compiler-builtin', snapshot, catalog: catalog.runtimeCatalog}, bucket);
  const canonical = await catalog.buildArtifactCandidate({snapshot: selected.snapshot, pin: selected.pin, prebid: selected.prebid,
    takeOver: takeOverForBuild(snapshot), buildTimestamp: manifest.buildTimestamp, countryTarget: 'main'});
  assert.equal(release, 'builtin-release-' + (await describeCandidate('compiler-builtin', canonical)).descriptor.packageSha256);
  for (const name of ['ads.js', 'ads.min.js']) assert.deepEqual(files[name], canonical.files[name], name);
  assert.deepEqual(manifest.minifier, {name: 'terser', version: '5.44.0', compress: false, mangle: false});
  check('Built-in HTTP save binds the active executor while canonical content identity and code bytes remain exact');
  await readonly('Built-in listing, index and downloads are read-only', async () => {await json(releasesPath); await json(base + '/index'); assert.deepEqual(await bytes(base + '/files/manifest.json'), files['manifest.json']);});

  before = await receipts();
  const settings = await json(settingsPath), candidateResponse = await call(settingsPath, {action: 'bundle', acknowledge: true, revision: settings.revision});
  assert.equal(candidateResponse.status, 200, await candidateResponse.clone().text());
  const candidateZip = new Uint8Array(await candidateResponse.arrayBuffer()), candidateFiles = unzipSync(candidateZip), candidateManifest = JSON.parse(decode(candidateFiles['manifest.json']));
  const canonicalCandidate = await catalog.buildArtifactCandidate({snapshot: selected.snapshot, pin: selected.pin, prebid: selected.prebid,
    takeOver: takeOverForBuild(snapshot), buildTimestamp: candidateManifest.buildTimestamp, countryTarget: 'main'});
  const canonicalZip = zipSync(Object.fromEntries(Object.entries(canonicalCandidate.files).map(([name, data]) => [name, [data, {level: 0, mtime: new Date('1980-01-01T00:00:00Z')}]])), {level: 0});
  assert.deepEqual(candidateZip, canonicalZip, 'Unsaved HTTP candidate ZIP must remain completely canonical.');
  await expectReceipt(before, {site: 'compiler-builtin', artifactId: 'candidate-' + sha(candidateZip), contentSha256: sha(candidateZip), hashKind: 'zip-sha256', disposition: 'generated', operation: 'minify-builtin-candidate-download'});
  check('Unsaved HTTP candidate records its actual compiler and retains the exact canonical ZIP');

  await site('tanjug', {domain: 'tanjug.rs', path: '/22852026051/Tanjug.rs-Display/', prebid: true});
  const inputs = {base: await readFile(resolve(root, '.generated/tanjug-pilot/ads.js')), previousArchive: await readFile(resolve(root, '.generated/tanjug-cmp/tanjug-aa-1.0.2.zip'))};
  const library = '/api/publishers/tanjug/script-library', libraryState = await json(library);
  const scriptBody = {revision: libraryState.revision, name: 'Actual HTTP named script', refreshSeconds: 10};
  const expectedScript = await builders.buildSavedScript({...inputs, ...scriptBody, settings: {mode: 'fresh-only', refreshSeconds: 10}});
  before = await receipts(); const named = await json(library + '/scripts', scriptBody, 201); assert.equal(named.item.id, expectedScript.id);
  await expectReceipt(before, {site: 'tanjug', artifactId: named.item.id, contentSha256: expectedScript.archiveSha256, hashKind: 'zip-sha256', disposition: 'created', operation: 'minify-script-and-loader'});
  assert.deepEqual(await bytes(library + '/scripts/' + named.item.id + '.zip'), expectedScript.archive);
  const namedStored = await objects(); before = await receipts();
  const namedAgain = await json(library + '/scripts', scriptBody); assert.equal(namedAgain.alreadySaved, true); assert.equal(namedAgain.item.id, named.item.id);
  await expectReceipt(before, {site: 'tanjug', artifactId: named.item.id, contentSha256: expectedScript.archiveSha256, hashKind: 'zip-sha256', disposition: 'reused', operation: 'minify-script-and-loader'});
  assert.equal(await objects(), namedStored); check('Real named-script create/retry retains canonical ZIP, ID and all existing R2 bytes/metadata');
  const testBody = {revision: libraryState.revision, name: 'Actual HTTP named A/A', scriptA: named.item.id, scriptB: named.item.id, trafficBPercent: 50};
  const expectedNamedTest = await builders.buildSavedTest({...inputs, ...testBody, scripts: {A: expectedScript, B: expectedScript}});
  before = await receipts(); const namedTest = await json(library + '/tests', testBody, 201); assert.equal(namedTest.item.id, expectedNamedTest.id);
  await expectReceipt(before, {site: 'tanjug', artifactId: namedTest.item.id, contentSha256: expectedNamedTest.archiveSha256, hashKind: 'zip-sha256', disposition: 'created', operation: 'minify-loader-preserve-saved-arms'});
  assert.deepEqual(await bytes(library + '/tests/' + namedTest.item.id + '.zip'), expectedNamedTest.archive);
  const namedTestStored = await objects(); before = await receipts(); await json(library + '/tests', testBody);
  await expectReceipt(before, {site: 'tanjug', artifactId: namedTest.item.id, contentSha256: expectedNamedTest.archiveSha256, hashKind: 'zip-sha256', disposition: 'reused', operation: 'minify-loader-preserve-saved-arms'});
  assert.equal(await objects(), namedTestStored); check('Real named A/B composition reports loader minification and preserves exact saved arms and ZIP');
  await readonly('Named version/test listings and ZIP GETs append no receipt', async () => {await json(library); await bytes(library + '/scripts/' + named.item.id + '.zip'); await bytes(library + '/tests/' + namedTest.item.id + '.zip');});

  const editor = '/api/publishers/tanjug/ab-experiments', editorState = await json(editor);
  const pairSettings = JSON.parse(await readFile(resolve(root, 'tests/runtime/configurable-ab-settings.json')));
  const editorBody = {revision: editorState.revision, settings: pairSettings, notes: 'Private receipt fixture'};
  const expectedConfigurable = await configurable.buildConfigurableABPackage({...inputs, settings: pairSettings});
  before = await receipts(); const pair = await json(editor, editorBody, 201); assert.equal(pair.package.release, expectedConfigurable.release);
  await expectReceipt(before, {site: 'tanjug', artifactId: pair.package.release, contentSha256: expectedConfigurable.archiveSha256, hashKind: 'zip-sha256', disposition: 'created', operation: 'minify-configurable-arms-and-loader'});
  assert.deepEqual(await bytes(editor + '/' + pair.package.release + '.zip'), expectedConfigurable.archive);
  const pairStored = await objects(); before = await receipts(); const pairAgain = await json(editor, {...editorBody, notes: 'Retry must preserve first record'});
  assert.equal(pairAgain.alreadySaved, true); assert.equal(pairAgain.package.notes, editorBody.notes);
  await expectReceipt(before, {site: 'tanjug', artifactId: pair.package.release, contentSha256: expectedConfigurable.archiveSha256, hashKind: 'zip-sha256', disposition: 'reused', operation: 'minify-configurable-arms-and-loader'});
  assert.equal(await objects(), pairStored); check('Real configurable A/B create/retry uses active compiler while preserving canonical ZIP, identity and first record');
  await readonly('Configurable history and ZIP GETs append no receipt', async () => {await json(editor); await bytes(editor + '/' + pair.package.release + '.zip');});

  const ab = '/api/publishers/compiler-builtin/ab-tests', packageInput = {files, manifest, release: await db.prepare('SELECT * FROM releases WHERE id=?').bind(release).first()};
  const abBody = {name: 'Actual HTTP preserved A/A', testId: 'compiler_receipts_1', a: release, b: release, trafficBPercent: 50, reportingKey: 'VersionId'};
  const expectedAB = await composeAbBundle({site: 'compiler-builtin', a: packageInput, b: packageInput, name: abBody.name, testId: abBody.testId, trafficBPercent: 50, loaderVersion: '1.2.0'});
  before = await receipts(); const composed = await json(ab, abBody, 201); assert.equal(composed.record.id, expectedAB.id);
  await expectReceipt(before, {site: 'compiler-builtin', artifactId: expectedAB.id, contentSha256: expectedAB.zipSha256, hashKind: 'zip-sha256', disposition: 'created', operation: 'compose-loader-preserve-saved-arms', preserve: true});
  const composedZip = await bytes(ab + '/' + expectedAB.id + '/download'); assert.deepEqual(composedZip, expectedAB.zip);
  const composedFiles = unzipSync(composedZip); for (const side of ['A', 'B']) assert.deepEqual(composedFiles[composed.record.arms[side].path], files['ads.min.js']);
  const composedStored = await objects(); before = await receipts(); const composedAgain = await json(ab, abBody); assert.equal(composedAgain.created, false);
  await expectReceipt(before, {site: 'compiler-builtin', artifactId: expectedAB.id, contentSha256: expectedAB.zipSha256, hashKind: 'zip-sha256', disposition: 'reused', operation: 'compose-loader-preserve-saved-arms', preserve: true});
  assert.equal(await objects(), composedStored); check('Actual saved-release A/B HTTP composition/retry reports no minifier call and preserves complete ZIP and arms');
  await readonly('Saved A/B listing, record and download GETs append no receipt', async () => {await json(ab); await json(ab + '/' + expectedAB.id); await bytes(ab + '/' + expectedAB.id + '/record'); await bytes(ab + '/' + expectedAB.id + '/download');});

  const previous = await receipts();
  assert.equal((await call(library + '/scripts', scriptBody, {authenticated: false})).status, 401);
  assert.equal((await call(library + '/scripts', {...scriptBody, source: 'not accepted'})).status, 422);
  assert.deepEqual(await receipts(), previous); check('Unauthenticated/refused generation cannot forge successful private receipts');
  assert.equal(new Set(evidence.map(row => row.attemptId)).size, evidence.length, 'Retries must create distinct immutable execution attempts.');
  assert.deepEqual(guard.describeCalls(await guard.guardCalls(mf, origin)), []);
  assert.equal(outbound, 0); check('Actual compiled routes use canonical source text and make no external requests');
  await mkdir(output, {recursive: true});
  const report = {passed: true, scope: 'Actual compiled production Worker HTTP routes; ephemeral local D1/R2; generated scripts never executed; no deployment.',
    workerSha256: sha(script), executor: vendor.executor, compilerBundleSha256: vendor.bundleSha256, checks, receipts: evidence,
    externalRequests: outbound, limitations: ['Legacy safe-whitespace and TEST-only HTTP routes are covered by separate checks, not this bounded MAIN verifier.']};
  await writeFile(join(output, 'http-receipts.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({passed: true, checks: checks.length, receiptAttempts: evidence.length, workerSha256: report.workerSha256, output: join(output, 'http-receipts.json')}));
} finally {await mf.dispose(); await rm(directory, {recursive: true, force: true});}
