/** Complete generated 3.27/3.28 programs behind the shipped A/B loader.
 * Reuses the existing pinned native Prebid build; does not fetch or deploy.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, readdir, symlink, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {gzipSync} from 'node:zlib';
import {runtimeCatalog, previewInput, buildArtifactCandidate} from '../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {prebidRequirements, inspectPrebidArtifact} from '../worker/runtime/prebid-artifact-check-v2.mjs';
import {describeCandidate} from '../worker/runtime/draft-release-store.mjs';
import {composeAbBundle} from '../worker/experiments/ab-bundle.mjs';
import {AB_LOADER_CONFIG_SCHEMA, renderAbLoader} from '../worker/experiments/ab-loader-1.2.0.mjs';
import {runtime325BrowserSite} from '../tests/runtime/runtime325-browser-site.mjs';
import {bidCacheSite} from '../tests/runtime/bid-cache323-site.mjs';

const root = resolve(import.meta.dirname, '..');
const options = {};
for (let i = 2; i < process.argv.length; i += 2) {
  const name = process.argv[i], value = process.argv[i + 1];
  assert(['--prebid', '--out'].includes(name) && value && !Object.hasOwn(options, name),
    'Usage: node --experimental-strip-types --experimental-loader ./tests/support/ts-extension-loader.mjs scripts/prepare-runtime328-browser-fixtures.mjs --prebid <pinned build directory> [--out <empty directory>]');
  options[name] = resolve(value);
}
assert(options['--prebid'], 'Supply the existing pinned 11.11.0 or11.34.0 native build directory.');
const native = options['--prebid'];
const out = options['--out'] ?? resolve(root, '.generated/runtime328-browser');
assert.equal((await readdir(out).catch(error => {
  if (error.code === 'ENOENT') return [];
  throw error;
})).length, 0, 'Use an empty fixture directory; existing evidence is not overwritten.');

const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const integrity = bytes => 'sha384-' + createHash('sha384').update(bytes).digest('base64');
const prebidBytes = await readFile(resolve(native, 'prebid.js'));
const prebid = JSON.parse(await readFile(resolve(native, 'prebid-config.json'), 'utf8'));
const nativeBuild = JSON.parse(await readFile(resolve(native, 'manifest.json'), 'utf8'));
const pins={'11.11.0':'0f6ba177203d5f63e0a11453ed0c887fcf5efe33','11.34.0':'195e0c6069928ed906bde550cb4e4183d1dc8474'};
assert.equal(nativeBuild.sourceCommit,pins[prebid.version]);
assert.equal(hash(prebidBytes), nativeBuild.buildSha256);

function snapshotFor(kind, cache) {
  if (kind !== 'takeover-lazy-gam') return runtime325BrowserSite({kind, cache});
  const snapshot = bidCacheSite({cache: {enabled: cache, maxBidAgeSeconds: 60}, takeOver: true});
  snapshot.site = {id: 'reporting-site', name: 'Initial request QA', domain: 'reporting.example.invalid', gam_path: '/999/reporting/'};
  const config = JSON.parse(snapshot.config.config_json);
  config.enablePrebid = false;
  config.runtimeControls.adPositions.Overlay = {
    ...config.runtimeControls.adPositions.Overlay,
    demand: 'gam', frequencyMinutes: 5, desktopSeconds: 1, mobileSeconds: 1,
  };
  config.userSync = {syncEnabled: false, syncsPerBidder: 0, syncDelay: 0, auctionDelay: 0, userIds: []};
  snapshot.config.config_json = JSON.stringify(config);
  snapshot.units = snapshot.units.filter(unit => unit.code !== 'Billboard')
    .map(unit => ({...unit, type: unit.code === 'P1' ? 'BTF' : unit.type}));
  snapshot.rules = [
    {rule_key: '__DEFAULT__', rule_json: JSON.stringify({
      lazy: {enabled: false, fetchMarginPx: 0, renderMarginPx: 0}, timeout: 800, cmpTimeout: 10000,
      refresh: {enabled: true, minSeconds: 30, minViewPct: 0, requirePreviousViewable: false, checkEveryMs: 1000},
    })},
    {rule_key: 'P1', rule_json: JSON.stringify({
      lazy: {enabled: true, fetchMarginPx: 200, renderMarginPx: 0}, refresh: {enabled: false},
    })},
  ];
  snapshot.maps = snapshot.maps.map(map => ({...map, map_json: JSON.stringify([{viewport: [0, 0], sizes: [[300, 250]]}])}));
  return snapshot;
}

const versions = ['3.27.0', '3.28.0'];
const kinds = ['standard', 'gam', 'takeover-lazy-gam'];
const files = {}, storage = {}, packages = [];
async function put(relative, bytes) {
  const compressed = relative.endsWith('.js');
  const path = resolve(out, relative + (compressed ? '.gz' : ''));
  await mkdir(dirname(path), {recursive: true});
  await writeFile(path, compressed ? gzipSync(bytes) : bytes, {flag: 'wx'});
  files[relative] = hash(bytes);
  if (compressed) storage[relative] = 'gzip';
}

for (const version of versions) {
  const descriptor = runtimeCatalog.find(row => row.version === version);
  assert(descriptor, 'Missing explicitly selected runtime ' + version);
  for (const kind of kinds) {
    const arms = {};
    for (const side of ['A', 'B']) {
      const snapshot = snapshotFor(kind, side === 'B');
      const requirements = prebidRequirements(previewInput(snapshot, descriptor, '20261206_020000'), JSON.parse(snapshot.config.config_json));
      assert.deepEqual(requirements.issues, []);
      let checked = null;
      if (requirements.required) {
        const bytes = prebidBytes.buffer.slice(prebidBytes.byteOffset, prebidBytes.byteOffset + prebidBytes.byteLength);
        const build = {id: 'native', publisher_id: snapshot.site.id, status: 'current', version: prebid.version,
          file_key: `publishers/${snapshot.site.id}/prebid-builds/native/prebid.js`, modules_json: JSON.stringify(prebid.modules)};
        const object = {size: bytes.byteLength, customMetadata: {sha256: hash(prebidBytes), version: prebid.version}, async arrayBuffer() { return bytes; }};
        const report = await inspectPrebidArtifact({siteId: snapshot.site.id, builds: [build], requirements}, {async get() { return object; }});
        assert.equal(report.status, 'checked', JSON.stringify(report));
        checked = {bytes, report};
      }
      const generated = await buildArtifactCandidate({snapshot, pin: pinRuntime(descriptor, {allowPreview: true}),
        buildTimestamp: '20261206_020000', prebid: checked});
      const {descriptor: saved} = await describeCandidate(snapshot.site.id, generated);
      arms[side] = {files: generated.files, release: {id: saved.releaseId, siteId: snapshot.site.id, note: `Exact ${version} ${kind} ${side}`}};
    }
    const bundle = await composeAbBundle({site: 'reporting-site', a: arms.A, b: arms.B, trafficBPercent: 50,
      testId: 'origin_328', name: 'Local bounded origin proof', loaderVersion: '1.2.0'});
    assert.equal(bundle.record.loader.version, '1.2.0');
    for (const program of ['ads.js', 'ads.min.js']) {
      const folder = `${version}/${kind}/${program === 'ads.js' ? 'readable' : 'minified'}`;
      const config = {schema: AB_LOADER_CONFIG_SCHEMA, id: bundle.record.id, site: bundle.record.site,
        testId: bundle.record.testId, name: bundle.record.name, trafficBPercent: bundle.record.trafficBPercent,
        arms: structuredClone(bundle.record.arms), loader: bundle.record.loader};
      for (const side of ['A', 'B']) {
        const source = arms[side].files[program];
        config.arms[side].sha256 = hash(source);
        config.arms[side].integrity = integrity(source);
        await put(`${folder}/${config.arms[side].path}`, source);
      }
      const entry = new TextEncoder().encode(renderAbLoader(config));
      if (program === 'ads.min.js') assert.deepEqual(entry, bundle.files['ads.js'], 'Use the actual saved composer loader for minified arms.');
      await put(`${folder}/ads.js`, entry);
      if (bundle.files['prebid.js']) {
        // Reuse one checked native input without duplicating it across fixtures.
        await symlink(resolve(native, 'prebid.js'), resolve(out, folder, 'prebid.js'));
        files[`${folder}/prebid.js`] = hash(prebidBytes);
      }
      packages.push({version, kind, program, folder, runtime: descriptor, config,
        scope: program === 'ads.min.js' ? 'Actual saved bundle composer entry and exact generated minified arms'
          : 'Shipped loader template with readable-arm paths/SRI and exact generated readable bytes',
        generated: Object.fromEntries(['A', 'B'].map(side => [side, {sha256: hash(arms[side].files[program]), release: arms[side].release.id}]))});
    }
  }
}
const gpt = JSON.parse(await readFile(resolve(root, 'vendor/gpt/m202611120201/manifest.json'), 'utf8'));
for (const entry of gpt.files) assert.equal(hash(await readFile(resolve(root, 'vendor/gpt/m202611120201', entry.file))), entry.sha256);
await put('manifest.json', JSON.stringify({schemaVersion: 1, versions, kinds, prebid, nativeBuild, gpt, files, storage, packages,
  scope: 'Exact generated programs and shipped loader1.2; native pinned GPT/Prebid with synthetic demand. HTTP intercepted locally, not GAM server reporting acceptance. Gzip storage is QA-only; exact original bytes are hash-verified and served.'}, null, 2) + '\n');
console.log(JSON.stringify({out, versions, kinds, packages: packages.length, nativePrebid: prebid.version}));
