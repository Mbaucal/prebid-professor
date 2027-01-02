import {applyBidderAccountD1Schema} from '../tests/support/bidder-account-schema.mjs';
/** Generated scripts from the compiled production Worker must equal a direct compile.
 *
 * Runs dist/prebid_professor/index.js (the module `npm run deploy` uploads with
 * no_bundle, built by scripts/isolated-toolchain.mjs build) in LOCAL Miniflare
 * with dist/client assets, local D1/R2 and all outbound requests refused. For
 * every runtime the site can select, GAM-only and Prebid, without TakeOver and
 * with an ad-position TakeOver at intervals 0 and 5, it saves a package with
 * Generate (builtin-releases), compiles the same saved snapshot with the
 * unbundled modules in Node at the same build timestamp, and requires ads.js,
 * ads.min.js and every other compiler file to be byte-identical (README.txt,
 * config.json, implementation.html and manifest.json are rewritten for saved
 * packages). A Generate error is a failure. Also checked the same way: the 3.9.1
 * default candidate (builtin-runtime-bundle, no saved selection; with and without
 * the legacy TakeOver), a 3.9.1 package with the saved legacy TakeOver, and one
 * review candidate (builtin-site-settings bundle) per configuration. The country
 * script the Worker builds from functions (/geo/v1/client.js) must equal the
 * unbundled route's response byte for byte.
 *
 * The active Novosti publisher-integration case additionally saves its explicit
 * 3.37 selection and profile, then compares all 28 bindings, eight source maps
 * and the immutable mapping CSV through Generate and saved-file downloads.
 *
 * The Worker runs behind scripts/canonical-text-guard.mjs, with every module Vite
 * emitted for it: any Function.prototype.toString call on a non-native function
 * (a function serialized without installed canonical text, in any form) fails
 * the check even when the output happens to match.
 *
 * Site inventory (units, size map, rules, bidder, Prebid file) is seeded into
 * local D1/R2 as the other compiled-Worker checks do; selection, TakeOver,
 * Generate and downloads go through the Worker routes.
 *
 * Writes the generated programs for scripts/verify-generation-parity-browser.py.
 * Run after scripts/isolated-toolchain.mjs build: TESSERA_TEST_TOOLCHAIN=isolated node
 *   --experimental-strip-types --experimental-loader ./tests/support/ts-extension-loader.mjs scripts/verify-dist-generation-parity.mjs
 */
import assert from 'node:assert/strict';
import {createHash, randomBytes} from 'node:crypto';
import {mkdtemp, readFile, readdir, mkdir, writeFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join, resolve, dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {execFileSync} from 'node:child_process';
import {unzipSync} from 'fflate';
import {Miniflare} from './local-miniflare.mjs';
import {guardedModules, guardCalls, describeCalls} from './canonical-text-guard.mjs';
import {countryResponse} from '../worker/geo-country.mjs';
import {readPreviewSnapshot, runtimeDescriptor} from '../worker/runtime/builtin-preview-service.mjs';
import {previewInput, digest} from '../worker/runtime/preview-snapshot.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {prebidRequirements, inspectPrebidArtifact} from '../worker/runtime/prebid-artifact-check-v2.mjs';
import {buildArtifactCandidate as buildDefaultCandidate} from '../worker/runtime/artifact-candidate.mjs';
import {runtimeCatalog, readPinnedSiteRuntime, buildArtifactCandidate} from '../worker/test-workspace/runtime-catalog.mjs';
import {publicMainRuntimeCatalog} from '../worker/site-runtime/public-runtime-policy.mjs';
import {takeOverForBuild, defaultTakeOver} from '../worker/test-workspace/takeover-settings.mjs';
import {expectedIntegrationKitFiles} from '../shared/integration-kit/build.mjs';
import {novostiFixture, NOVOSTI_UNITS, NOVOSTI_MAPS} from '../tests/support/novosti-compatibility-fixture.mjs';
import {novostiReferenceLayoutSnapshot} from '../tests/support/novosti-layout3374.mjs';
import {publisherParityExpectations} from '../tests/support/publisher-parity-expectations.mjs';
import {html341PackageInventory} from '../shared/runtime-html/artifact-profile.mjs';
import {assertHtml3413ProgramContract} from './html3413-parity-contract.mjs';
import {assertHtml3414ProgramContract} from './html3414-parity-contract.mjs';
import {assertHtml3414Preview2ProgramContract} from './html3414-preview2-parity-contract.mjs';
import {assertHtml3414Preview3ProgramContract} from './html3414-preview3-parity-contract.mjs';
import {assertHtml3414Preview4ProgramContract} from './html3414-preview4-parity-contract.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const output = resolve(root, process.argv[2] ?? '.generated/generation-parity');
const extra = process.argv.slice(3);
assert(extra.length === 0 || extra.length === 2 && extra[0] === '--versions', 'Optional focused check: OUTPUT --versions VERSION,VERSION');
// MAIN Generate covers offered versions; direct saved-pin/archive resolution below
// deliberately retains the complete internal catalog. Its dependency profiles
// have separate archive/native qualification and cannot create new MAIN packages.
const publicCatalog = publicMainRuntimeCatalog(runtimeCatalog);
const selectedVersions = extra.length ? new Set(extra[1].split(',')) : null;
if (selectedVersions) for (const version of selectedVersions) assert(publicCatalog.some(runtime => runtime.version === version), 'Unknown or unavailable MAIN parity version: ' + version);
const includesVersion = version => publicCatalog.some(runtime => runtime.version === version) && (!selectedVersions || selectedVersions.has(version));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const dist = resolve(root, 'dist/prebid_professor');
const script = await readFile(join(dist, 'index.js'), 'utf8');
const config = JSON.parse(await readFile(join(dist, 'wrangler.json'), 'utf8'));
assert.equal(config.no_bundle, true, 'Run scripts/isolated-toolchain.mjs build first: dist is not the deployed no_bundle Worker.');
assert.equal(config.main, 'index.js');
// Any other module Vite emitted (a chunk) is uploaded beside index.js at its own path.
const chunks = (await readdir(dist, {recursive: true})).filter(path => /\.m?js$/.test(path) && path !== 'index.js' && !path.startsWith('.vite')).sort();
const chunkModules = await Promise.all(chunks.map(async path => ({type: 'ESModule', path, contents: await readFile(join(dist, path), 'utf8')})));
const origin = 'https://generation-parity.example.invalid', email = 'parity@example.invalid', password = randomBytes(24).toString('hex');
// Synthetic Prebid file: the generated scripts only reference it; the browser check uses the repository mock.
const MODULES = ['adpod', 'adfBidAdapter', 'appnexusBidAdapter', 'consentManagementGpp', 'consentManagementTcf', 'consentManagementUsp', 'currency', 'dfpAdServerVideo',
  'gppControl_usnat', 'gppControl_usstates', 'gptPreAuction', 'id5IdSystem', 'criteoIdSystem', 'pubProvidedIdSystem', 'priceFloors', 'pubmaticBidAdapter',
  'rtdModule', 'schain', 'sharedIdSystem', 'tcfControl', 'userId', 'videoModule'].sort();
const PREBID_FILE = new TextEncoder().encode(`/* prebid.js v11.34.0\nModules: ${MODULES.join(', ')} */\nwindow.fixtureOnly=true;`);
const DYNAMIC_MODEL_ENDPOINT = 'https://floor-model.example.invalid/prices.json';
const TAKEOVERS = {none: null, 'interval-0': 0, 'interval-5': 5};
const REACT_DIV_VERSION = '3.30.4';
const PUBLISHER_COMPAT_VERSIONS = ['3.37.0','3.37.1','3.37.2','3.37.3','3.37.4','3.38.0'];
const GENERIC_CONTAINER_VERSIONS = ['3.37.4', '3.38.0'];
// 3.39 keeps the ordinary GAM startup contract; it rejects Prebid/TakeOver.
const GAM_AUTOSTART_VERSIONS = [...PUBLISHER_COMPAT_VERSIONS, '3.39.0', '3.40.0', '3.40.1'];
// Dual-mode HTML has an explicit matrix with real approved SDK bytes below;
// it must not inherit GAM-only exclusions or the legacy mock's ownership.
const DUAL_HTML_VERSIONS = ['3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4'];
const DUAL_HTML_FAMILIES = {'3.41.0':'341','3.41.1':'3411','3.41.2':'3412','3.41.3':'3413','3.41.4':'3414','3.41.4-preview.2':'3414-preview2','3.41.4-preview.3':'3414-preview3','3.41.4-preview.4':'3414-preview4'};
const GAM_MANAGED_VERSIONS = ['3.34.0', '3.34.1'];
const MANAGED_VERSIONS = [...GAM_MANAGED_VERSIONS, '3.35.0', '3.35.1', '3.35.2', '3.35.3', '3.35.4', '3.38.1'];
const UNITS = [['Billboard', 'ATF', 'display'], ['P1', 'BTF', 'display'], ['P2', 'BTF', 'display'], ['Overlay', 'ATF', 'modal']];
// A TakeOver unit's map has one size per width.
const MAPS = {display: [{viewport: [0, 0], sizes: [[300, 250]]}, {viewport: [768, 0], sizes: [[728, 90], [300, 250]]}],
  modal: [{viewport: [0, 0], sizes: [[300, 250]]}, {viewport: [768, 0], sizes: [[640, 480]]}, {viewport: [1200, 0], sizes: [[800, 600]]}]};
// Only the reference runtime predates ad-position TakeOver and refuses it.
const reference = runtimeCatalog[1].version;
assert.match(reference, /^3\.9\.1/);
assert.equal(runtimeDescriptor.version, reference);
// Saved packages rewrite these for staging; the compiler's files are kept as generated.
const REWRITTEN = new Set(['README.txt', 'config.json', 'implementation.html', 'manifest.json']);

let outbound = 0;
const entries = [], failures = [], served = [], guard = {}, refusals = [];
const dualHtmlSnapshots = new Map(), dualHtmlFixtures = [];
await rm(output, {recursive: true, force: true});
await mkdir(output, {recursive: true});
const directory = await mkdtemp(join(tmpdir(), 'tessera-dist-generation-parity-'));
const mf = new Miniflare({modules: [...guardedModules(script), ...chunkModules], compatibilityDate: config.compatibility_date, compatibilityFlags: config.compatibility_flags, cf: false,
  host: '127.0.0.1', port: 0, resourcePersistencePath: directory, d1Databases: {DB: 'generation-parity-d1'}, r2Buckets: {BUILDS: 'generation-parity-r2'},
  bindings: {ADMIN_EMAIL: email, ADMIN_PASSWORD: password, SESSION_SECRET: randomBytes(48).toString('hex')},
  assets: {directory: resolve(root, 'dist/client'), binding: 'ASSETS', routerConfig: {has_user_worker: true, invoke_user_worker_ahead_of_assets: true},
    assetConfig: {not_found_handling: 'single-page-application'}},
  outboundService: () => { outbound++; return new Response('External requests disabled', {status: 503}); }});

const zipFiles = async response => unzipSync(new Uint8Array(await response.arrayBuffer()));
const manifestOf = files => JSON.parse(new TextDecoder().decode(files['manifest.json']));

async function record(entry, bundled, direct, skip = new Set()) {
  const names = [...new Set([...Object.keys(bundled), ...Object.keys(direct)])].filter(name => !skip.has(name)).sort();
  const differing = names.filter(name => !bundled[name] || !direct[name] || !Buffer.from(bundled[name]).equals(Buffer.from(direct[name])));
  for (const name of ['ads.js', 'ads.min.js']) if (!names.includes(name)) differing.push(`${name} (missing)`);
  const manifest = manifestOf(bundled);
  if (GAM_AUTOSTART_VERSIONS.includes(entry.version)) {
    entry.publisherBrowser = publisherParityExpectations(JSON.parse(new TextDecoder().decode(direct['config.json'])),{runtimeVersion:entry.version});
  }
  if (MANAGED_VERSIONS.includes(entry.version)) {
    const config = JSON.parse(new TextDecoder().decode(bundled['config.json'] ?? direct['config.json']));
    assert.equal(config.managedDisplay?.protocol, 'managed-display-v1', 'Managed parity must execute the package lifecycle contract');
    entry.managedExecution = {
      profile: GAM_MANAGED_VERSIONS.includes(entry.version) ? 'gam-only' : 'full',
      runtimeSha256: manifest.runtime.runtimeSha256,
      positions: config.managedDisplay.units.map(unit => unit.id),
      documentUnits: config.managedDisplay.documentUnits ?? [],
      keywords: {ad_mode: 'promo', category: 'Parity'},
      keywordGate: config.keywordGate,
    };
  }
  if (manifest.runtime.runtimeVersion !== entry.version) differing.push(`manifest.json (runtime ${manifest.runtime.runtimeVersion}, expected ${entry.version})`);
  entry.dir = `${entry.config}/${entry.path}/${entry.version}`;
  entry.files = {};
  await mkdir(join(output, entry.dir), {recursive: true});
  if (entry.dualHtmlCase) {
    assert.equal(differing.length, 0, '341 native qualification requires compiled/direct program equality first.');
    const config = JSON.parse(new TextDecoder().decode(bundled['config.json']));
    const directManifest = manifestOf(direct), prebidEnabled = entry.demand === 'prebid';
    const inventory = html341PackageInventory(manifest.runtime, {prebidEnabled});
    assert.deepEqual(Object.keys(bundled).sort(), inventory, '341 parity must retain the complete exact artifact inventory.');
    assert.deepEqual(Object.keys(direct).sort(), inventory, '341 direct compilation must produce the same complete inventory.');
    assert.equal(config.options.enablePrebid, prebidEnabled);
    assert.deepEqual(manifest.mode, directManifest.mode);
    assert.equal(manifest.mode.requestedPrebid, prebidEnabled);
    assert.equal(manifest.mode.effectivePrebid, prebidEnabled);
    assert.equal(manifest.mode.projection, prebidEnabled ? 'native' : entry.takeover === 'none' ? 'gam-only' : 'extended-gam');
    assert.deepEqual(manifest.nativeBootstrap, config.nativeBootstrap);
    assert.deepEqual(manifest.nativeBootstrap, directManifest.nativeBootstrap);
    if (prebidEnabled) {
      const bootstrap = manifest.nativeBootstrap;
      assert.deepEqual(Object.keys(bootstrap).sort(), ['schemaVersion','protocol','namespace','asset','version','sha256','byteSize','integrity','requiredModules'].sort());
      assert.equal(bootstrap.sha256, sha(bundled['prebid.js']));
      assert.equal(bootstrap.byteSize, bundled['prebid.js'].byteLength);
      assert.equal(bootstrap.integrity, 'sha384-' + createHash('sha384').update(bundled['prebid.js']).digest('base64'));
      assert.deepEqual(bootstrap, JSON.parse(new TextDecoder().decode(direct['config.json'])).nativeBootstrap);
    } else assert.equal(manifest.nativeBootstrap, null);
    for (const [name, bytes] of Object.entries(bundled)) if (name !== 'manifest.json') {
      assert.equal(manifest.files[name].sha256, sha(bytes), '341 original file checksum: ' + name);
      assert.equal(manifest.files[name].byteSize, bytes.byteLength, '341 original file length: ' + name);
    }
    const snapshot = dualHtmlSnapshots.get(`${entry.site}:${manifest.buildTimestamp}:${entry.path}`);
    assert(snapshot, '341 native qualification needs the exact snapshot actually passed to the direct builder.');
    const snapshotHash = await digest(snapshot);
    assert.equal(directManifest.configHash, snapshotHash);
    if (entry.path === 'saved-package') {
      assert.equal(manifest.kind, 'builtin-runtime-release');
      assert.equal(manifest.completeRelease, true);
      assert.equal(manifest.snapshotHash, snapshotHash);
      assert.equal(manifest.configHash, sha(bundled['config.json']));
    } else {
      assert.equal(manifest.kind, 'builtin-runtime-candidate');
      assert.equal(manifest.completeRelease, false);
      assert.equal(manifest.configHash, snapshotHash);
    }
    const inputDirectory = join(output, 'runtime341-inputs', entry.dir);
    await mkdir(inputDirectory, {recursive:true});
    const snapshotPath = join(inputDirectory, 'original-snapshot.json');
    const digestInputPath = join(inputDirectory, 'digest-input.txt');
    const snapshotBytes = JSON.stringify(snapshot, null, 2) + '\n';
    const digestInput = JSON.stringify(snapshot, (_key,item) => !item || typeof item !== 'object' || Array.isArray(item)
      ? item : Object.fromEntries(Object.keys(item).sort().map(key => [key,item[key]])));
    assert.equal(sha(digestInput), snapshotHash);
    await writeFile(snapshotPath, snapshotBytes);
    await writeFile(digestInputPath, digestInput);
    const fixture = {key:entry.dir, filesDir:join(output,entry.dir),
      sourceKind:manifest.kind, acquisition:{kind:'local-parity',route:entry.path,compiledWorkerSha256:sha(script)},
      originalSnapshot:{path:snapshotPath,sha256:sha(snapshotBytes),digestInputPath,digestInputSha256:sha(digestInput),expectedConfigHash:snapshotHash},
      sdkReference:prebidEnabled ? {profile:'feature1134',sha256:sha(bundled['prebid.js']),
        modules:JSON.parse(await readFile(resolve(root,'vendor/prebid/ad-viewability-11.34.0-1/prebid-config.json'),'utf8')).modules} : null,
      roles:{primaryLogicalId:'Billboard',peerLogicalId:'P1',...(entry.takeover === 'none' ? {} : {takeoverLogicalId:'Overlay'})},
      requiredCases:['initial-filled','initial-no-fill','pending-cmp']};
    entry.dualHtmlExecution = {runtimeSha256:manifest.runtime.runtimeSha256,mode:manifest.mode,sourceKind:manifest.kind,
      originalSnapshotSha256:snapshotHash,effectiveConfigSha256:sha(bundled['config.json']),nativeBootstrap:manifest.nativeBootstrap};
    if(['3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4'].includes(entry.version)){
      const inspect=entry.version==='3.41.4-preview.4'?assertHtml3414Preview4ProgramContract:entry.version==='3.41.4-preview.3'?assertHtml3414Preview3ProgramContract:entry.version==='3.41.4-preview.2'?assertHtml3414Preview2ProgramContract:entry.version==='3.41.4'?assertHtml3414ProgramContract:assertHtml3413ProgramContract;
      const programs=Object.fromEntries(['ads.js','ads.min.js'].map(name=>[name,inspect(new TextDecoder().decode(bundled[name]),{mode:manifest.mode,config})]));
      entry.dualHtmlExecution.programContract=programs;
    }
    dualHtmlFixtures.push(fixture);
  }
  const exported = entry.dualHtmlCase ? Object.keys(bundled).sort()
    : ['ads.js', 'ads.min.js', 'implementation.html', ...(MANAGED_VERSIONS.includes(entry.version) ? ['min-height.css'] : [])];
  for (const name of exported) {
    assert(bundled[name], `${entry.dir}: ${name} missing from the package`);
    await writeFile(join(output, entry.dir, name), bundled[name]);
    entry.files[name] = sha(bundled[name]);
  }
  entry.compared = names;
  entry.identical = differing.length === 0;
  if (!entry.identical) {
    entry.differing = differing;
    failures.push(`${entry.dir}: bundled Worker output differs from the direct compile in ${differing.join(', ')}`);
  }
  entries.push(entry);
  console.log(`${entry.identical ? 'identical' : 'DIFFERS  '} ${entry.dir}${entry.identical ? '' : ' ' + differing.join(',')}`);
}
function failed(entry, error) {
  entry.error = String(error.message).slice(0, 300);
  failures.push(`${entry.config}/${entry.path}/${entry.version}: ${entry.error}`);
  console.log(`FAILED    ${entry.config}/${entry.path}/${entry.version}: ${entry.error}`);
}

try {
  const db = await mf.getD1Database('DB'), bucket = await mf.getR2Bucket('BUILDS');
  // Schema DDL only, as the other compiled-Worker checks apply it; no publisher seed content.
  for (const [file, stop] of [['0001_initial.sql', 'INSERT OR IGNORE INTO publishers'], ['0002_publisher_accounts.sql', '-- Politika.rs']]) {
    for (const statement of (await readFile(resolve(root, 'migrations', file), 'utf8')).split(stop)[0].split(';').map(s => s.trim()).filter(Boolean)) await db.prepare(statement).run();
  }
 await applyBidderAccountD1Schema(db);
  const login = await mf.dispatchFetch(origin + '/api/auth/login', {method: 'POST', redirect: 'manual', headers: {origin, 'content-type': 'application/x-www-form-urlencoded'},
    body: new URLSearchParams({email, password}).toString()});
  assert.equal(login.status, 303);
  const cookie = login.headers.get('set-cookie').split(';')[0];
  const call = (path, body) => mf.dispatchFetch(origin + path, {method: body === undefined ? 'GET' : 'POST', redirect: 'manual',
    headers: {cookie, ...(body === undefined ? {} : {origin, 'content-type': 'application/json'})}, body: body === undefined ? undefined : JSON.stringify(body)});
  const json = async (path, body, status = 200) => {
    const response = await call(path, body), data = await response.json();
    if (response.status !== status) throw Error(`${path} ${response.status}: ${data.error ?? ''}`);
    return data;
  };
  const readConfig = async site => JSON.parse((await db.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=?').bind(site).first()).config_json);
  const writeConfig = (site, value) => db.prepare('UPDATE publisher_configs SET config_json=? WHERE publisher_id=?').bind(JSON.stringify(value), site).run();

  async function createSite(site, demand, frequency, sdk = {bytes:PREBID_FILE, modules:MODULES}) {
    assert.equal((await call('/api/sites', {id: site, name: 'Generation parity ' + site, domain: site + '.example.invalid', gamPath: '/123/parity/'})).status, 201);
    for (const [name, rows] of Object.entries(MAPS)) await db.prepare('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)').bind(`${site}-${name}`, site, name, JSON.stringify(rows)).run();
    for (const [index, [code, type, map]] of UNITS.entries()) await db.prepare("INSERT INTO ad_units(id,publisher_id,code,type,media_type,size_map_key,enabled,sort_order) VALUES(?,?,?,?,'banner',?,1,?)").bind(`${site}-${code}`, site, code, type, map, index).run();
    for (const key of ['__ATF__', '__BTF__']) await db.prepare('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)').bind(`${site}-${key}`, site, key, JSON.stringify({timeout: 300})).run();
    const value = await readConfig(site);
    value.runtimeControls = {...value.runtimeControls, sticky: {bottomAdUnitId: ''}};
    if (demand === 'gam') value.enablePrebid = false;
    else {
      await db.prepare('INSERT INTO bidders(id,publisher_id,bidder,params_json,enabled) VALUES(?,?,?,?,1)').bind(site + '-pubmatic', site, 'pubmatic', JSON.stringify(sdk.bidderParams ?? {publisherId:'parity-publisher',adSlot:'default'})).run();
      if (frequency !== null) await db.prepare("INSERT INTO bidder_overrides(id,publisher_id,bidder,scope_type,scope_key,params_json,enabled) VALUES(?,?,'pubmatic','adunit','Overlay',?,1)").bind(site + '-overlay', site, JSON.stringify(sdk.overlayParams ?? {adSlot:'overlay-slot'})).run();
      const id = site + '-prebid', key = `publishers/${site}/prebid-builds/${id}/prebid.js`;
      await bucket.put(key, sdk.bytes, {customMetadata: {sha256: sha(sdk.bytes), version: '11.34.0'}});
      await db.prepare("INSERT INTO prebid_builds(id,publisher_id,version,file_key,modules_json,status) VALUES(?,?,'11.34.0',?,?,'current')").bind(id, site, key, JSON.stringify(sdk.modules)).run();
    }
    await writeConfig(site, value);
  }
  async function setLegacyTakeOver(site, enabled) {
    const value = await readConfig(site);
    value.runtimeControls = {...value.runtimeControls, takeOver: {...defaultTakeOver(), enabled}};
    await writeConfig(site, value);
  }
  const settingsPath = site => `/api/publishers/${site}/builtin-site-settings`;
  async function select(site, runtime, prebid) {
    const state = await json(settingsPath(site));
    const body = {action: state.selected ? 'version' : 'setup', revision: state.revision, runtime: runtime.pin, allowPreview: true};
    if (!state.selected) body.enablePrebid = prebid;
    await json(settingsPath(site), body);
  }
  async function addTakeOver(site, demand, frequencyMinutes) {
    const state = await json(settingsPath(site));
    await json(settingsPath(site), {action: 'position', revision: state.revision, position: {code: 'Overlay', display: 'takeover', lazy: null,
      overlay: {demand: demand === 'prebid' ? 'site' : 'gam', desktopMinWidth: 1024, desktopSeconds: 10, mobileSeconds: 5, countdown: true, frequencyMinutes}}});
  }
  const saved = site => readPreviewSnapshot(db, site, {includePrebid: true});
  // Generate normalizes the chosen kit format in an isolated generation snapshot.
  // Candidate downloads compile the saved snapshot itself. Their normalized
  // public configuration can match while the provenance configHash must differ.
  async function directSiteRuntime(site, buildTimestamp, integrationKitFormat, {route = 'saved-package'} = {}) {
    assert(['saved-package', 'candidate-bundle'].includes(route), 'Choose the exact direct-generation route.');
    const snapshot = await saved(site);
    const selected = await readPinnedSiteRuntime({siteId: site, snapshot, catalog: runtimeCatalog}, bucket);
    let generationSnapshot = selected.snapshot;
    if (route === 'saved-package' && MANAGED_VERSIONS.some(version => selected.pin.runtimeId === 'ad-runtime-' + version && selected.pin.runtimeVersion === version)) {
      generationSnapshot = structuredClone(selected.snapshot);
      const config = JSON.parse(generationSnapshot.config.config_json);
      config.runtimeControls = {...config.runtimeControls, integrationKitFormat: integrationKitFormat ?? 'both'};
      generationSnapshot.config.config_json = JSON.stringify(config);
    }
    const before = DUAL_HTML_VERSIONS.includes(selected.pin.runtimeVersion) ? structuredClone(generationSnapshot) : null;
    const candidate = await buildArtifactCandidate({snapshot: generationSnapshot, pin: selected.pin, prebid: selected.prebid,
      takeOver: takeOverForBuild(snapshot), buildTimestamp, countryTarget: 'main'});
    if (before) {
      assert.deepEqual(generationSnapshot, before, '341 generation must not mutate its requested snapshot.');
      dualHtmlSnapshots.set(`${site}:${buildTimestamp}:${route}`, before);
    }
    return candidate.files;
  }
  // Unbundled equivalent of handleArtifactBundle in worker/runtime/artifact-bundle-service.mjs.
  async function directDefault(site, buildTimestamp, takeOver) {
    const {prebidBuilds, ...snapshot} = await saved(site);
    const requirements = prebidRequirements(previewInput(snapshot, runtimeDescriptor, buildTimestamp, takeOver), JSON.parse(snapshot.config.config_json));
    let prebid = null;
    if (requirements.required) {
      let bytes = null;
      const readOnly = {async get(key) { const object = await bucket.get(key); return object && {size: object.size, customMetadata: object.customMetadata,
        async arrayBuffer() { bytes = await object.arrayBuffer(); return bytes; }}; }};
      const report = await inspectPrebidArtifact({siteId: site, builds: prebidBuilds, requirements}, readOnly);
      assert.equal(report.status, 'checked', 'Direct compile: the synthetic Prebid file did not verify');
      prebid = {report, bytes};
    }
    return (await buildDefaultCandidate({snapshot, pin: pinRuntime(runtimeDescriptor, {allowPreview: true}), takeOver, buildTimestamp, prebid})).files;
  }

  // Generate (SitePackagesPanel): save a package, then read its files as the dashboard does.
  async function savedPackage(site, entry) {
    try {
      const before = entry.managedDisplayCase || entry.publisherCompatibilityCase ? await readConfig(site) : null;
      const state = await json(`/api/publishers/${site}/builtin-releases`);
      if (!state.ready) throw Error(`Generate is not ready: ${state.error}`);
      const generated = await json(`/api/publishers/${site}/builtin-releases`, {action: 'generate', notes: 'Generation parity', revision: state.revision,
        ...(entry.managedDisplayCase ? {integrationKitFormat: entry.integrationKitFormat} : {})}, 201);
      const bundled = {};
      for (const name of ['manifest.json', 'ads.js', 'ads.min.js', 'implementation.html']) {
        const response = await call(`/api/publishers/${site}/builtin-releases/${generated.release.id}/files/${encodeURIComponent(name)}`);
        assert.equal(response.status, 200, `${name} download ${response.status}`);
        bundled[name] = new Uint8Array(await response.arrayBuffer());
      }
      for (const name of Object.keys(manifestOf(bundled).files)) if (!bundled[name] && !REWRITTEN.has(name)) {
        const response = await call(`/api/publishers/${site}/builtin-releases/${generated.release.id}/files/${encodeURIComponent(name)}`);
        assert.equal(response.status, 200, `${name} download ${response.status}`);
        bundled[name] = new Uint8Array(await response.arrayBuffer());
      }
      if (entry.dualHtmlCase) for (const name of ['config.json','README.txt']) {
        const response = await call(`/api/publishers/${site}/builtin-releases/${generated.release.id}/files/${encodeURIComponent(name)}`);
        assert.equal(response.status, 200, 'Original HTML 3.41 saved member: ' + name);
        bundled[name] = new Uint8Array(await response.arrayBuffer());
      }
      if (['3.30.1','3.30.2','3.30.3',REACT_DIV_VERSION].includes(entry.version)) {
        // The saved config is normally excluded from byte parity because staging rewrites it.
        const response = await call(`/api/publishers/${site}/builtin-releases/${generated.release.id}/files/config.json`);
        assert.equal(response.status, 200, 'Classic HTML saved config download');
        const config = await response.json(), prebid = entry.demand === 'prebid';
        const feed = 'https://cdn.jsdelivr.net/gh/prebid/currency-file@1/latest.json';
        assert.equal(config.options.enablePrebid, prebid);
        assert.deepEqual(config.options.currencyConversion, {enabled: prebid, url: prebid ? feed : ''});
        assert.equal(Object.hasOwn(bundled, 'prebid.js'), prebid);
        if (prebid) assert(config.prebidBuild.modules.includes('currency'), 'Currency must be in the selected Prebid build');
        if (entry.version === '3.30.3' || entry.version === REACT_DIV_VERSION) {
          const readme = await call(`/api/publishers/${site}/builtin-releases/${generated.release.id}/files/README.txt`);
          assert.equal(readme.status, 200, 'Saved HTML instructions download');
          for (const file of [await readme.text(), new TextDecoder().decode(bundled['implementation.html'])]) {
            assert.doesNotMatch(file, /data-ad-cmp-|data-ad-message|Optional local text|ExampleSlot/);
          }
        }
        for (const name of ['ads.js', 'ads.min.js']) {
          const source = new TextDecoder().decode(bundled[name]);
          assert.doesNotMatch(source, /__AD_GEO|\/geo\/v1\//, `${name}: unexpected country dependency`);
          assert.equal(source.includes(feed), prebid, `${name}: conversion feed does not match demand`);
          if (entry.version === '3.30.3' || entry.version === REACT_DIV_VERSION) {
            assert.doesNotMatch(source, /\.collapseEmptyDivs\(/, 'Normal display must not turn on page-wide collapse');
            assert.doesNotMatch(source, /data-ad-cmp-|data-ad-message|endInitialPromo|promoTimer/);
          }
          if (entry.version === REACT_DIV_VERSION) {
            assert(source.includes('__ADS_SCAN'), `${name}: React renewal API missing`);
            assert(source.includes('user_action'), `${name}: renewal targeting missing`);
          }
          if (['3.30.2','3.30.3',REACT_DIV_VERSION].includes(entry.version)) {
            assert.equal(source.includes('initTakeOver'), entry.takeover !== 'none', `${name}: TakeOver module mismatch`);
            assert.equal(source.includes('configurePrebidReady'), prebid, `${name}: Prebid module mismatch`);
          }
        }
      }
      if (entry.dynamicFloorsCase) {
        const response = await call(`/api/publishers/${site}/builtin-releases/${generated.release.id}/files/config.json`);
        assert.equal(response.status, 200, 'Dynamic floor saved config download');
        const publicConfig = await response.json();
        assert.deepEqual(publicConfig.dynamicFloors, {enabled: true, endpoint: DYNAMIC_MODEL_ENDPOINT},
          'The saved package must report its actual enabled model configuration');
        assert.equal(publicConfig.bidCache.defaultEnabled, true, 'The dynamic scenario must compile the guarded cache path');
        for (const name of ['ads.js', 'ads.min.js']) assert(new TextDecoder().decode(bundled[name]).includes('__AD_FLOORS'),
          `${name}: the ON controller was silently omitted`);
      }
      if (entry.keywordGateCase) {
        const response=await call(`/api/publishers/${site}/builtin-releases/${generated.release.id}/files/config.json`);
        assert.equal(response.status,200,'Key-value rule saved config download');
        assert.deepEqual((await response.json()).keywordGate,entry.keywordGate,'Saved configuration must retain the exact operator rule');
        for(const name of ['ads.js','ads.min.js'])assert.equal(new TextDecoder().decode(bundled[name]).includes('__AD_KEYWORD_GATE'),entry.keywordGate.enabled,
          `${name}: optional key-value controller differs from the saved choice`);
      }
      if (entry.managedDisplayCase) {
        const response = await call(`/api/publishers/${site}/builtin-releases/${generated.release.id}/files/config.json`);
        assert.equal(response.status, 200, 'Managed saved config download');
        const config = await response.json();
        assert.equal(config.options.enablePrebid, entry.demand === 'prebid', 'The managed package must retain its selected demand');
        if (GAM_MANAGED_VERSIONS.includes(entry.version)) assert.equal(config.options.enablePrebid, false, 'The managed GAM-only profile must remain GAM-only');
        assert.equal(config.integrationKitFormat, entry.integrationKitFormat, 'The saved format must equal the operator choice');
        assert.equal(manifestOf(bundled).integrationKitFormat, entry.integrationKitFormat);
        assert.deepEqual(Object.keys(bundled).filter(name => name.startsWith('integration/')).sort(), expectedIntegrationKitFiles(entry.integrationKitFormat));
        assert.deepEqual(await readConfig(site), before, 'Choosing an integration kit must not rewrite publisher settings');
      }
      const direct = await directSiteRuntime(site, manifestOf(bundled).buildTimestamp, entry.integrationKitFormat);
      if (entry.publisherCompatibilityCase) {
        const response = await call(`/api/publishers/${site}/builtin-releases/${generated.release.id}/files/config.json`);
        assert.equal(response.status, 200, 'Active publisher-integration saved config download');
        const publicConfig = await response.json(), directConfig = JSON.parse(new TextDecoder().decode(direct['config.json']));
        const expected = JSON.parse(novostiFixture().config.config_json).runtimeControls.publisherCompatibility;
        // 3.37.4 keeps the saved 3.37.3 corrected 336/1060 maps. Earlier
        // profiles intentionally retain their original literal fixture maps.
        const expectedMaps = GENERIC_CONTAINER_VERSIONS.includes(entry.version)
          ? Object.fromEntries(novostiReferenceLayoutSnapshot().maps.map(map=>[map.name,JSON.parse(map.map_json)])) : NOVOSTI_MAPS;
        assert.equal(Object.keys(expectedMaps).length,8,'The publisher fixture must retain eight explicit source maps');
        assert.deepEqual(publicConfig.publisherCompatibility, expected, 'Compiled Generate must preserve the active publisher profile');
        assert.deepEqual(publicConfig.publisherCompatibility, directConfig.publisherCompatibility, 'Active profile differs between direct and compiled generation');
        assert.equal(Object.keys(publicConfig.publisherBindings).length, 28, 'All saved publisher positions must be compiled');
        for (const unit of NOVOSTI_UNITS) {
          assert.deepEqual(publicConfig.publisherBindings[unit.domId], {
            code: unit.code, domId: unit.domId, gamPath: unit.gamPath, position: unit.position,
          }, `Saved ${unit.code} must retain its DOM/GAM/position mapping`);
        }
        assert.deepEqual(publicConfig.publisherBindings, directConfig.publisherBindings, 'Publisher bindings differ between direct and compiled generation');
        assert.deepEqual(publicConfig.core.sizeMapsRaw, expectedMaps, 'All eight effective Novosti source maps must survive saved generation');
        assert.deepEqual(publicConfig.core.sizeMapsRaw, directConfig.core.sizeMapsRaw, 'Publisher size maps differ between direct and compiled generation');
        assert.equal(publicConfig.options.sticky.bottomAdUnitId, 'Adhesion');
        assert.equal(publicConfig.options.enablePrebid, false);
        assert.equal(publicConfig.prebidBuild, null);
        assert.equal(Object.hasOwn(publicConfig, 'countrySignal'), false);
        assert.equal(Object.hasOwn(bundled, 'prebid.js'), false);
        assert(bundled['publisher-integration.csv'], 'The saved mapping CSV must be downloaded from the compiled Worker');
        assert(Buffer.from(bundled['publisher-integration.csv']).equals(Buffer.from(direct['publisher-integration.csv'])), 'Saved mapping CSV differs from direct generation');
        assert.deepEqual(await readConfig(site), before, 'Generate must not rewrite the active publisher profile or selected pin');
        entry.publisherCompatibility = {enabled: true, units: 28, sizeMaps: 8,
          selectedRuntimeId: before.builtinRuntimeSelection.runtime.runtimeId,
          selectedRuntimeVersion: before.builtinRuntimeSelection.runtime.runtimeVersion,
          browser: {width: 1440, domIds: NOVOSTI_UNITS.map(unit=>unit.domId),
            enabled: NOVOSTI_UNITS.filter(unit=>[...expectedMaps[unit.map]].sort((a,b)=>b.viewport[0]-a.viewport[0]).find(row=>row.viewport[0]<=1440)?.sizes.length).map(unit=>unit.domId),
            eager: NOVOSTI_UNITS.filter(unit=>unit.type==='ATF'&&[...expectedMaps[unit.map]].sort((a,b)=>b.viewport[0]-a.viewport[0]).find(row=>row.viewport[0]<=1440)?.sizes.length).map(unit=>unit.domId)}};
      }
      await record(entry, bundled, direct, REWRITTEN);
      if(entry.publisherCompatibilityCase){
        const response=await call(`/api/publishers/${site}/builtin-releases`,{action:'download',releaseId:generated.release.id});
        assert.equal(response.status,200,'Saved publisher ZIP download');
        return {id:generated.release.id,bytes:new Uint8Array(await response.arrayBuffer())};
      }
    } catch (error) { failed(entry, error); }
  }

  // Scripts the Worker builds from functions outside packages, against the unbundled route.
  for (const path of ['/geo/v1/client.js']) {
    const response = await mf.dispatchFetch(origin + path), text = await response.text();
    const unbundled = countryResponse(new Request(origin + path)), direct = await unbundled.text();
    const entry = {path, file: 'served/' + path.slice(1).replaceAll('/', '-'), endpoint: origin + '/geo/v1/country', status: response.status,
      contentType: response.headers.get('content-type'), servedSha256: sha(text), directSha256: sha(direct)};
    entry.identical = response.status === 200 && unbundled.status === 200 && entry.contentType === unbundled.headers.get('content-type') && text === direct;
    await mkdir(join(output, 'served'), {recursive: true});
    await writeFile(join(output, entry.file), text);
    served.push(entry);
    if (!entry.identical) failures.push(`${path}: the compiled Worker serves ${response.status} ${entry.servedSha256}, the unbundled route gives ${unbundled.status} ${entry.directSha256}`);
    console.log(`${entry.identical ? 'identical' : 'DIFFERS  '} ${path}`);
  }

  for (const demand of ['gam', 'prebid']) for (const [takeover, frequency] of Object.entries(TAKEOVERS)) {
    if (selectedVersions && !publicCatalog.some(runtime => includesVersion(runtime.version)
      && !DUAL_HTML_VERSIONS.includes(runtime.version)
      && !GAM_MANAGED_VERSIONS.includes(runtime.version)
      && (!([REACT_DIV_VERSION, ...GAM_AUTOSTART_VERSIONS].includes(runtime.version)) || demand === 'gam' && frequency === null)
      && (runtime.version !== reference || frequency === null))) continue;
    const configName = `${demand}-${takeover}`, site = `parity-${configName}`;
    await createSite(site, demand, frequency);
    // No saved selection: the 3.9.1 default candidate, with and without the legacy TakeOver.
    if (includesVersion(reference) && takeover === 'none') for (const enabled of [false, true]) {
      const entry = {config: `${demand}-${enabled ? 'legacy-takeover' : 'none'}`, demand, takeover: enabled ? 'legacy' : 'none', path: 'default-bundle', version: reference};
      try {
        const preview = await json(`/api/publishers/${site}/builtin-runtime-preview`);
        assert.equal(preview.runtime.version, reference);
        const takeOver = {...preview.takeOver, enabled};
        const response = await call(`/api/publishers/${site}/builtin-runtime-bundle`, {reviewHash: preview.reviewHash, runtimeVersion: preview.runtime.version,
          runtimeSha256: preview.runtime.codeSha256, allowPreview: true, takeOver});
        if (response.status !== 200) throw Error(`Candidate ${response.status}: ${(await response.json()).error}`);
        const bundled = await zipFiles(response);
        await record(entry, bundled, await directDefault(site, manifestOf(bundled).buildTimestamp, takeOver));
      } catch (error) { failed(entry, error); }
    }
    const runtimes = (await json(settingsPath(site))).runtimes;
    assert.deepEqual(runtimes.map(r => r.version), publicCatalog.map(r => r.version), 'The Worker offers a different MAIN runtime catalog');
    // The first saved selection (setup) starts from 3.9.1, as in the dashboard.
    await select(site, runtimes.find(r => r.version === reference), demand === 'prebid');
    // 3.9.1 saved with the legacy TakeOver (it predates ad positions).
    if (includesVersion(reference) && takeover === 'none') {
      await setLegacyTakeOver(site, true);
      await savedPackage(site, {config: `${demand}-legacy-takeover`, demand, takeover: 'legacy', path: 'saved-package', version: reference});
      await setLegacyTakeOver(site, false);
    }
    let positioned = false, latest = null;
    for (const runtime of runtimes) {
      if (!includesVersion(runtime.version)) continue;
      if (DUAL_HTML_VERSIONS.includes(runtime.version)) continue;
      // This opt-in GAM-only managed program has its own positive format matrix
      // and explicit Prebid/special-format refusal checks below. All older
      // runtimes retain this exact legacy autostart/Prebid/TakeOver coverage.
      if (GAM_MANAGED_VERSIONS.includes(runtime.version)) continue;
      // Exercise ordinary div generation on GAM and assert unsupported modes below.
      if ([REACT_DIV_VERSION, ...GAM_AUTOSTART_VERSIONS].includes(runtime.version) && (demand !== 'gam' || frequency !== null)) continue;
      const entry = {config: configName, demand, takeover, path: 'saved-package', version: runtime.version};
      try {
        try { await select(site, runtime, demand === 'prebid'); }
        catch (error) {
          if (frequency !== null && runtime.version === reference) { console.log(`refused   ${configName}/${runtime.version} (no ad-position TakeOver before 3.10.0)`); continue; }
          throw error;
        }
        if (frequency !== null && !positioned) { await addTakeOver(site, demand, frequency); positioned = true; }
        const state = await json(settingsPath(site));
        assert.equal(JSON.stringify(state.selected), JSON.stringify(runtime.pin));
        assert.equal(state.positions.some(p => p.display === 'takeover'), frequency !== null, 'TakeOver position state differs from the configuration');
      } catch (error) { failed(entry, error); continue; }
      await savedPackage(site, entry);
      if (entry.dir) latest = runtime;
    }
    if (frequency !== null) assert(positioned, `${configName}: no runtime accepted the TakeOver position`);
    // A review candidate (builtin-site-settings bundle) of the last runtime that saved a package.
    if (latest) {
      const entry = {config: configName, demand, takeover, path: 'candidate-bundle', version: latest.version};
      try {
        await select(site, latest, demand === 'prebid');
        const state = await json(settingsPath(site));
        const response = await call(settingsPath(site), {action: 'bundle', revision: state.revision, acknowledge: true});
        if (response.status !== 200) throw Error(`Candidate ${response.status}: ${(await response.json()).error}`);
        const bundled = await zipFiles(response);
        await record(entry, bundled, await directSiteRuntime(site, manifestOf(bundled).buildTimestamp, undefined, {route: 'candidate-bundle'}));
      } catch (error) { failed(entry, error); }
    }
    // Every serialization in the Worker since the last report (startup included in the first).
    const calls = await guardCalls(mf, origin);
    guard[configName] = describeCalls(calls);
    if (calls.length) failures.push(`${configName}: Function.prototype.toString ran on ${calls.length} non-native functions in the compiled Worker: ${guard[configName].join('; ')}`);
    console.log(`${calls.length ? 'GUARD    ' : 'guard ok '} ${configName}${calls.length ? ': ' + guard[configName].join('; ') : ''}`);
  }
  for (const version of DUAL_HTML_VERSIONS.filter(includesVersion)) {
    const sdkDirectory = resolve(root, 'vendor/prebid/ad-viewability-11.34.0-1');
    const sdkConfig = JSON.parse(await readFile(join(sdkDirectory, 'prebid-config.json'), 'utf8'));
    assert.equal(sdkConfig.version, '11.34.0');
    const sdk = {bytes:new Uint8Array(await readFile(join(sdkDirectory, 'prebid.js'))), modules:[...sdkConfig.modules].sort(),
      bidderParams:{publisherId:'20002',adSlot:'30003@300x250'},overlayParams:{adSlot:'30004@800x600'}};
    const {inspectViewabilityBuild} = await import('../shared/bid-viewability/build-proof.mjs');
    const verified = await inspectViewabilityBuild(sdk.bytes, {version:sdkConfig.version, sha256:sha(sdk.bytes), modules:sdk.modules});
    assert.equal(verified.supported, true, '341 parity requires exact approved native HTML feedback bytes.');
    for (const demand of ['gam', 'prebid']) for (const [takeover, frequency] of Object.entries(TAKEOVERS)) {
      const configName = `html${DUAL_HTML_FAMILIES[version]}-${demand}-${takeover}`, site = `parity-${configName}`;
      await createSite(site, demand, frequency, sdk);
      const runtimes = (await json(settingsPath(site))).runtimes;
      const runtime = runtimes.find(row => row.version === version);
      assert(runtime, 'The compiled Worker must offer explicit dual-mode HTML 3.41.0.');
      await select(site, runtimes.find(row => row.version === reference), demand === 'prebid');
      await select(site, runtime, demand === 'prebid');
      if (frequency !== null) await addTakeOver(site, demand, frequency);
      const common = {config:configName, site, demand, takeover, version, dualHtmlCase:true};
      await savedPackage(site, {...common, path:'saved-package'});
      const entry = {...common, path:'candidate-bundle'};
      try {
        const state = await json(settingsPath(site));
        const response = await call(settingsPath(site), {action:'bundle', revision:state.revision, acknowledge:true});
        if (response.status !== 200) throw Error(`Candidate ${response.status}: ${(await response.json()).error}`);
        const bundled = await zipFiles(response);
        await record(entry, bundled, await directSiteRuntime(site, manifestOf(bundled).buildTimestamp, undefined, {route:'candidate-bundle'}));
      } catch (error) { failed(entry, error); }
      const calls = await guardCalls(mf, origin);
      guard[configName] = describeCalls(calls);
      if (calls.length) failures.push(`${configName}: Function.prototype.toString ran on ${calls.length} non-native functions in the compiled Worker: ${guard[configName].join('; ')}`);
    }
  }
  // The catalog matrix above leaves publisher compatibility dormant. Exercise
  // the actual Novosti aliases and legacy targeting through the compiled
  // authenticated settings, saved selection, Generate and download routes.
  let scopedPublisherPackage;
  for (const version of PUBLISHER_COMPAT_VERSIONS.filter(includesVersion)) {
    const suffix=version==='3.37.0'?'':'-'+version.replaceAll('.','-');
    // This browser fixture uses implementation.html, which has no Owl carrier.
    // Save the explicit centered reference policy separately from the target
    // Novosti package qualified against original templates and native GPT.
    const site = 'parity-novosti-compat'+(version==='3.37.3'?'-3-37-2':suffix), configName = GENERIC_CONTAINER_VERSIONS.includes(version)?'gam-novosti-reference-layout'+suffix:'gam-novosti-compat'+suffix,
      fixture = GENERIC_CONTAINER_VERSIONS.includes(version)?novostiReferenceLayoutSnapshot():novostiFixture();
    // www is normalized by the API. Re-select the same real Novosti publisher
    // for its next profile, retaining both separately reported saved packages.
    if(version!=='3.37.3'){
    assert.equal((await call('/api/sites', {id: site, name: 'Novosti active publisher parity',
      domain: version==='3.37.2'?fixture.site.domain:`${site}.example.invalid`, gamPath: fixture.site.gam_path})).status, 201);
    for (const map of fixture.maps) await db.prepare('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)')
      .bind(`${site}-${map.name}`, site, map.name, map.map_json).run();
    for (const [index, unit] of fixture.units.entries()) await db.prepare("INSERT INTO ad_units(id,publisher_id,code,type,media_type,size_map_key,enabled,sort_order) VALUES(?,?,?,?,?,?,?,?)")
      .bind(`${site}-${unit.code}`, site, unit.code, unit.type, unit.media_type, unit.size_map_key, unit.enabled, index).run();
    for (const rule of fixture.rules) await db.prepare('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)')
      .bind(`${site}-${rule.rule_key}`, site, rule.rule_key, rule.rule_json).run();
    }else assert(scopedPublisherPackage,'The prior scoped publisher package must exist before upgrading');
    const sourceConfig = JSON.parse(fixture.config.config_json), profile = sourceConfig.runtimeControls.publisherCompatibility;
    delete sourceConfig.runtimeControls.publisherCompatibility;
    const originalConfig = await readConfig(site);
    await writeConfig(site, {...originalConfig, ...sourceConfig,
      runtimeControls: {...originalConfig.runtimeControls, ...sourceConfig.runtimeControls}});
    const runtime = (await json(settingsPath(site))).runtimes.find(row => row.version === version);
    assert(runtime, 'The explicit publisher-integration runtime must be offered');
    await select(site, runtime, false);
    const compatibilityPath = `/api/publishers/${site}/publisher-compatibility`;
    const current = await json(compatibilityPath);
    const response = await mf.dispatchFetch(origin + compatibilityPath, {method: 'PUT', redirect: 'manual',
      headers: {cookie, origin, 'content-type': 'application/json'},
      body: JSON.stringify({expectedRevision: current.revision, settings: profile})});
    assert.equal(response.status, 200, 'The compiled Worker must accept the explicit saved publisher profile');
    // The shared control API now makes inactive 3.39 defaults explicit.
    assert.deepEqual((await response.json()).settings, {...profile, articleTagsMode:'legacy', fallbackToTags:false});
    assert.deepEqual((await json(settingsPath(site))).selected, runtime.pin, 'Saving mappings must retain the selected 3.37 pin');
    const currentPublisherPackage=await savedPackage(site, {config: configName, demand: 'gam', takeover: 'none', path: 'saved-package',
      version, publisherCompatibilityCase: true});
    if(version==='3.37.2')scopedPublisherPackage=currentPublisherPackage;
    if(version==='3.37.3'){
      assert(currentPublisherPackage,'The new scoped publisher package must be generated');
      const retained=await call(`/api/publishers/${site}/builtin-releases`,{action:'download',releaseId:scopedPublisherPackage.id});
      assert.equal(retained.status,200,'The previous scoped publisher ZIP remains downloadable');
      assert.deepEqual(new Uint8Array(await retained.arrayBuffer()),scopedPublisherPackage.bytes,'Selecting and saving 3.37.3 must retain the exact 3.37.2 ZIP');
      console.log('retained  scoped Novosti 3.37.2 ZIP after explicit 3.37.3 selection/save');
    }
    const calls = await guardCalls(mf, origin); guard[configName] = describeCalls(calls);
    if (calls.length) failures.push(`${configName}: non-canonical function serialization: ${guard[configName].join('; ')}`);
  }
  // Exercise account compilation through the actual bundled save/download path,
  // with TakeOver timing as well as inherited, custom and omitted upstream chains.
  for (const version of ['3.22.1','3.22.2','3.24.0','3.25.0','3.25.1','3.26.0'].filter(includesVersion)) {
    const site='parity-accounts-'+version.replaceAll('.','-');
    await createSite(site,'prebid',5);
    for (const [bidder,mid,schain] of [
      ['adf_smn',999991,{mode:'inherit'}], ['adf_ag',999992,{mode:'none'}],
      ['adf_other',999993,{mode:'custom',config:{ver:'1.0',complete:1,nodes:[{asi:'other.example',sid:'other',hp:1}]}}],
    ]) await json(`/api/publishers/${site}/bidders`,{bidder,baseAdapter:'adf',params:{mid},schain},201);
    const config=await readConfig(site);
    config.runtimeControls.schain={enabled:true,version:'1.0',complete:1,nodes:[{asi:'seller.example',sid:'site',hp:1}]};
    if (version === '3.24.0' || version === '3.25.0' || version === '3.25.1' || version === '3.26.0') {
      config.prebidBidCache={enabled:true,maxBidAgeSeconds:45};
      config.runtimeControls.bidderRules={schemaVersion:1,enabled:true,rules:[{
        id:'account-scope',name:'Agency account eligibility',enabled:true,bidder:'adf_ag',positions:['P1'],
        countries:{mode:'exclude',values:['DE'],unknown:'allow'},devices:['desktop','mobile'],
      }]};
    }
    await writeConfig(site,config);
    const runtime=(await json(settingsPath(site))).runtimes.find(row=>row.version===version);
    assert(runtime,'The reviewed account runtime must be selectable explicitly');
    await select(site,runtime,true);
    await addTakeOver(site,'prebid',5);
    if(version==='3.26.0'){
      const state=await json(settingsPath(site));
      await json(settingsPath(site),{action:'auction-timeout',revision:state.revision,policy:{enabled:true,minMs:800,maxMs:4000}});
      assert.equal((await json(settingsPath(site))).adaptiveTimeout.policy.enabled,true,'Compiled MAIN service must persist the explicit adaptive policy');
    }
    await savedPackage(site,{config:'prebid-accounts-'+version,demand:'prebid',takeover:'interval-5',path:'saved-package',version,accountCase:true});
    const calls=await guardCalls(mf,origin);
    guard['prebid-accounts-'+version]=describeCalls(calls);
    if(calls.length)failures.push('prebid-accounts: non-canonical function serialization: '+guard['prebid-accounts-'+version].join('; '));
  }
  // The ordinary catalog matrix leaves optional dynamic floors OFF. Exercise
  // its controller and currency-safe cache through authenticated selection,
  // Generate and saved downloads as well. The header-only Prebid artifact is
  // verified configuration input, never an executed native library or network
  // acceptance claim. Neither compilation path may fetch the model endpoint.
  if (includesVersion('3.32.0')) {
    const site = 'parity-native-dynamic-floors', configName = 'native-dynamic-floors';
    await createSite(site, 'prebid', null);
    const config = await readConfig(site);
    config.runtimeControls.floors = {enabled: true, currency: 'EUR', hardFloor: 0.04,
      bidderFloors: {pubmatic: 0.05}, rules: {'banner|300x250|desktop|*|*': 0.06}};
    config.runtimeControls.dynamicFloors = {enabled: true, endpoint: DYNAMIC_MODEL_ENDPOINT};
    config.prebidBidCache = {enabled: true, maxBidAgeSeconds: 45};
    await writeConfig(site, config);
    const runtime = (await json(settingsPath(site))).runtimes.find(row => row.version === '3.32.0');
    assert(runtime?.pin?.capabilities.includes('dynamic-price-floors'), 'The explicit dynamic runtime must be offered');
    await select(site, runtime, true);
    const state = await json(settingsPath(site));
    assert.deepEqual(state.selected, runtime.pin, 'Dynamic generation must keep its explicitly selected runtime');
    await savedPackage(site, {config: configName, demand: 'prebid', takeover: 'none', path: 'saved-package',
      version: '3.32.0', dynamicFloorsCase: true});
    const calls = await guardCalls(mf, origin);
    guard[configName] = describeCalls(calls);
    if (calls.length) failures.push(`${configName}: non-canonical function serialization: ${guard[configName].join('; ')}`);
  }
  // Exercise the new optional program through real compiled Worker selection,
  // authenticated Generate and saved-file downloads, not just a direct compile.
  for(const [label,enabled,pauseRefresh]of[['off',false,true],['pause',true,true],['refresh',true,false]]){
    if (!includesVersion('3.33.0')) continue;
    const site='parity-keyword-'+label,configName='keyword-'+label;
    await createSite(site,'prebid',null);
    const config=await readConfig(site);
    config.runtimeControls.keywordGate={enabled,key:'ad_mode',values:['promo'],pauseRefresh};
    config.prebidBidCache={enabled:true,maxBidAgeSeconds:45};
    await writeConfig(site,config);
    const runtime=(await json(settingsPath(site))).runtimes.find(row=>row.version==='3.33.0');
    assert(runtime?.pin?.capabilities.includes('keyword-prebid-gate'),'Explicit keyword runtime must be selectable');
    await select(site,runtime,true);
    await savedPackage(site,{config:configName,demand:'prebid',takeover:'none',path:'saved-package',version:'3.33.0',
      keywordGateCase:true,keywordGate:config.runtimeControls.keywordGate});
    const calls=await guardCalls(mf,origin);guard[configName]=describeCalls(calls);
    if(calls.length)failures.push(`${configName}: non-canonical serialization: ${guard[configName].join('; ')}`);
  }
  // Managed HTML and React examples share their explicitly selected runtime. Exercise all
  // operator format choices through the actual compiled selection/save/download
  // boundary, comparing every immutable integration file as well as ads bytes.
  for (const version of MANAGED_VERSIONS.filter(includesVersion)) for (const demand of GAM_MANAGED_VERSIONS.includes(version) ? ['gam'] : ['gam', 'prebid']) for (const format of ['html', 'react', 'both']) {
    const configName = 'managed-' + version.replaceAll('.', '-') + '-' + demand + '-' + format, site = 'parity-' + configName;
    await createSite(site, demand, null);
    await db.prepare('UPDATE ad_units SET enabled=0 WHERE publisher_id=? AND code=?').bind(site, 'Overlay').run();
    const config = await readConfig(site);
    config.runtimeControls.keywordGate = {enabled: true, key: 'ad_mode', values: ['promo'], pauseRefresh: true};
    await writeConfig(site, config);
    const runtime = (await json(settingsPath(site))).runtimes.find(row => row.version === version);
    assert(runtime?.pin?.capabilities.includes('managed-display'), 'The explicit managed runtime must be selectable');
    await select(site, runtime, demand === 'prebid');
    await savedPackage(site, {config: configName, demand, takeover: 'none', path: 'saved-package',
      version, managedDisplayCase: true, integrationKitFormat: format});
    const calls = await guardCalls(mf, origin); guard[configName] = describeCalls(calls);
    if (calls.length) failures.push(`${configName}: non-canonical serialization: ${guard[configName].join('; ')}`);
  }
  // Refusal is a positive requirement: neither compiled Generate nor a direct
  // compile may silently accept Prebid or a special format in this pilot.
  for (const version of [...GAM_MANAGED_VERSIONS, REACT_DIV_VERSION].filter(includesVersion)) {
    const reactDivs = version === REACT_DIV_VERSION;
    const label = 'managed-refusals-' + version, site = 'parity-' + label.replaceAll('.', '-');
    await createSite(site, 'prebid', null); // A real checked fixture build exists; missing SDK is not the refusal.
    const config = await readConfig(site); config.enablePrebid = false; await writeConfig(site, config);
    const runtime = (await json(settingsPath(site))).runtimes.find(row => row.version === version);
    assert(runtime); await select(site, runtime, false);
    const baseline = await readConfig(site);
    for (const [name, mutate, reason] of [
      ['prebid', value => {value.enablePrebid = true;}, /GAM\/AdX only|GAM-only|Turn Prebid off|does not support Prebid/i],
      ['sticky', value => {value.runtimeControls.sticky.bottomAdUnitId = 'Billboard';}, /Sticky|ordinary.*display/i],
      ['takeover', value => {value.runtimeControls.takeOver = {...defaultTakeOver(), enabled: true};}, /TakeOver|special.*position|ordinary.*display/i],
    ]) {
      const invalid = structuredClone(baseline); mutate(invalid); await writeConfig(site, invalid);
      const state = await json(`/api/publishers/${site}/builtin-releases`);
      const count = () => db.prepare('SELECT COUNT(*) AS count FROM releases WHERE publisher_id=?').bind(site).first();
      const before = await count(), objects = (await bucket.list({prefix: `publishers/${site}/releases/`})).objects.map(row => row.key).sort();
      const response = await call(`/api/publishers/${site}/builtin-releases`, {action: 'generate', notes: 'Must refuse ' + name, revision: state.revision, ...(reactDivs ? {} : {integrationKitFormat: 'both'})});
      const body = await response.json();
      assert([409, 422].includes(response.status), `${name}: expected a configuration refusal, got ${response.status}`);
      const refusal = reactDivs ? /React 3\.30\.4 supports standard GAM display slots only/ : reason;
      assert.match(body.error, refusal, `${name}: refusal must identify the unsupported pilot feature`);
      await assert.rejects(directSiteRuntime(site, '20261211_120000', reactDivs ? undefined : 'both'), refusal, `${name}: the direct compiler must refuse too`);
      assert.deepEqual(await count(), before, name + ': no release registration');
      assert.deepEqual((await bucket.list({prefix: `publishers/${site}/releases/`})).objects.map(row => row.key).sort(), objects, name + ': no package uploads');
      assert.deepEqual(await readConfig(site), invalid, name + ': refusal must not change publisher settings');
      refusals.push({case: name, runtime: version, compiledStatus: response.status, directRefused: true, writes: 0, passed: true});
      await writeConfig(site, baseline);
    }
    const calls = await guardCalls(mf, origin); guard[label] = describeCalls(calls);
    if (calls.length) failures.push(label + ': non-canonical serialization: ' + guard[label].join('; '));
  }
} finally {
  await mf.dispose();
  await rm(directory, {recursive: true, force: true});
}
for (const version of DUAL_HTML_VERSIONS) {
  const artifacts=dualHtmlFixtures.filter(row=>row.key.endsWith('/'+version));
  if(!artifacts.length)continue;
  const family=DUAL_HTML_FAMILIES[version];
  const {descriptor, sourceComponents} = await import('../.generated/runtime-'+family+'-manifest.mjs');
  const {runtimeReleaseHistory} = await import('../worker/runtime/runtime-release-history.mjs');
  const release = runtimeReleaseHistory.find(row => row.id === descriptor.id && row.version === descriptor.version);
  assert(release && release.codeSha256 === descriptor.codeSha256, '341 qualification needs a registered exact source descriptor.');
  assert.equal(descriptor.id, 'ad-runtime-'+version);
  assert.equal(descriptor.version, version);
  assert.equal(sha(JSON.stringify(sourceComponents)), descriptor.codeSha256, '341 component proof differs from its registered source hash.');
  const seen = new Set();
  for (const component of sourceComponents) {
    assert(!seen.has(component.path), '341 component proof contains a duplicate source.');
    seen.add(component.path);
    const path = component.path === 'reference391.mjs' ? resolve(root,'.generated/reference391.mjs') : resolve(root,component.path);
    assert(path.startsWith(root + '/'), '341 source component escapes the source root.');
    assert.equal(sha(await readFile(path)), component.sha256, '341 source changed after registration: ' + component.path);
  }
  const proofDirectory = join(output,'runtime'+family+'-source');
  await mkdir(proofDirectory, {recursive:true});
  const proofs = {};
  for (const [name,value] of [['descriptor',descriptor],['release',release],['components',sourceComponents]]) {
    const path = join(proofDirectory,name + '.json'), bytes = JSON.stringify(value,null,2) + '\n';
    await writeFile(path,bytes);
    proofs[name] = {path,sha256:sha(bytes)};
  }
  const fixtureManifest = {schemaVersion:1,kind:'runtime'+family+'-native-fixtures',
    source:{runtimeId:descriptor.id,version:descriptor.version,runtimeSha256:descriptor.codeSha256,
      sourceHead:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8'}).trim(),sourceRoot:root,...proofs},
    artifacts};
  await writeFile(join(output,'runtime'+family+'-native-fixtures.json'),JSON.stringify(fixtureManifest,null,2) + '\n');
}
const report = {scope: 'LOCAL Miniflare/workerd with local D1/R2; compiled production Worker (dist) vs unbundled Node compile; NOT hosted',
  selectedVersions: selectedVersions ? [...selectedVersions] : null,
  compiledSha256: sha(script), chunks: Object.fromEntries(chunkModules.map(chunk => [chunk.path, sha(chunk.contents)])), outbound,
  runtimes: publicCatalog.map(r => r.version), internalRuntimes: runtimeCatalog.map(r => r.version), served, guard, entries, refusals, failures, passed: failures.length === 0 && outbound === 0};
await writeFile(join(output, 'manifest.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({entries: entries.length, identical: entries.filter(e => e.identical).length, served: served.filter(e => e.identical).length,
  guardCalls: Object.values(guard).flat().length, refusals: refusals.length, failures: failures.length, outbound}));
assert.equal(outbound, 0, 'The Worker attempted an outbound request');
if (selectedVersions) for (const version of selectedVersions) assert(entries.some(entry => entry.version === version && entry.identical), 'Requested parity version was not generated: ' + version);
assert.deepEqual(failures, [], `${failures.length} checks failed: output differs from the direct compile, a function was serialized without canonical text, or generation failed`);
