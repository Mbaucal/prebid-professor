/** Build exact HTML and React integration artifacts for isolated, synthetic tests. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {dirname, resolve} from 'node:path';
import {parseArgs} from 'node:util';
import {build} from 'esbuild';
import {managedMonetizationSite} from '../tests/runtime/managed-monetization-site.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {inspectPrebidArtifact} from '../worker/runtime/prebid-artifact-check-v2.mjs';

const {values} = parseArgs({options: {out: {type: 'string'}, version: {type: 'string', default: '336'}}});
const target = {336: '3.36.0', 3361: '3.36.1'};
assert(Object.hasOwn(target, values.version), 'Select --version 336 or 3361.');
assert(values.out, 'Supply --out with a new evidence directory.');
const root = resolve(import.meta.dirname, '..');
const folder = resolve(values.out);
await mkdir(folder, {recursive: true});
assert.deepEqual(await readdir(folder), [], 'Preserve prior evidence.');
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const files = {};
async function save(name, bytes) {
  const path = resolve(folder, name);
  await mkdir(dirname(path), {recursive: true});
  await writeFile(path, bytes, {flag: 'wx'});
  files[name] = sha(bytes);
}

const gpt = JSON.parse(await readFile(resolve(root, 'vendor/gpt/m202611120201/manifest.json')));
for (const item of gpt.files) {
  assert.equal(sha(await readFile(resolve(root, 'vendor/gpt/m202611120201', item.file))), item.sha256);
}
const native = resolve(root, 'vendor/prebid/ad-viewability-managed-11.34.0-2');
const sdk = await readFile(resolve(native, 'prebid.js'));
const sdkConfig = JSON.parse(await readFile(resolve(native, 'prebid-config.json')));
assert.equal(sha(sdk), '46503f6e911d8a3c27cbee86f886033ab78cef99521b43f7e4cfb1a09952af88');

async function prebidArtifact(snapshot, requirements) {
  const bytes = sdk.buffer.slice(sdk.byteOffset, sdk.byteOffset + sdk.byteLength);
  const {version, modules} = sdkConfig;
  const selected = {
    id: 'native', publisher_id: snapshot.site.id, status: 'current', version,
    file_key: 'publishers/' + snapshot.site.id + '/prebid-builds/native/prebid.js',
    modules_json: JSON.stringify(modules),
  };
  const report = await inspectPrebidArtifact({siteId: snapshot.site.id, builds: [selected], requirements}, {
    async get() {
      return {size: bytes.byteLength, customMetadata: {sha256: sha(sdk), version}, async arrayBuffer() { return bytes; }};
    },
  });
  assert.equal(report.status, 'checked');
  return {bytes, report};
}

const entry = `
import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import {flushSync} from 'react-dom';
import {AdRuntimeProvider, AdSlot} from './integration/react/AdRuntime';
const root = createRoot(document.getElementById('app'));
const sdk = PREBID ? {prebidVersion: VERSION, prebidUrl: '/prebid.js'} : {};
window.show = (route, width, ready = true) => flushSync(() => root.render(
  <StrictMode>
    {route && <AdRuntimeProvider runtimeUrl="/ads.js" {...sdk} pageKey={route}
       signalsReady={ready} keywords={{route_name:route}}
       onError={error=>window.errors.push(error.message)}>
       <div style={{width}}><AdSlot id="P1" /></div>
    </AdRuntimeProvider>}
  </StrictMode>
));
`;

async function prepare(profile, suffix, version, enablePrebid) {
  const {descriptor} = await import('../.generated/runtime-' + suffix + '-manifest.mjs');
  assert.equal(descriptor.version, version);
  const preparer = await import('./prepare-runtime' + suffix + '.mjs');
  const source = await preparer['runtime' + suffix + 'Source'](root);
  assert.equal(source.codeSha256, descriptor.codeSha256);
  const {previewInput} = await import('../worker/runtime-' + suffix + '/snapshot.mjs');
  const {prebidRequirements} = await import('../worker/runtime-' + suffix + '/prebid-requirements.mjs');
  const {buildArtifactCandidate} = await import('../worker/runtime-' + suffix + '/artifact-candidate.mjs');
  const snapshot = managedMonetizationSite({enablePrebid, cache: enablePrebid});
  snapshot.maps[0].map_json = JSON.stringify([
    {viewport: [0, 0], sizes: []},
    {viewport: [600, 0], sizes: [[728, 90], [300, 250]]},
  ]);
  const rule = JSON.parse(snapshot.rules[0].rule_json);
  rule.refresh.exitViewPct = 50;
  snapshot.rules[0].rule_json = JSON.stringify(rule);
  const buildTimestamp = '20261212_120000';
  const input = previewInput(snapshot, descriptor, buildTimestamp);
  const requirements = prebidRequirements(input, JSON.parse(snapshot.config.config_json), sdkConfig.version);
  assert.deepEqual(requirements.issues, []);
  const prebid = enablePrebid ? await prebidArtifact(snapshot, requirements) : null;
  const pin = pinRuntime(descriptor, {allowPreview: true});
  const artifact = await buildArtifactCandidate({snapshot, pin, buildTimestamp, prebid});
  for (const [path, bytes] of Object.entries(artifact.files)) {
    if (path !== 'manifest.json') assert.equal(sha(bytes), artifact.manifest.files[path].sha256);
    await save(profile + '/' + path, bytes);
  }
  const bundle = await build({
    stdin: {contents: entry, resolveDir: resolve(folder, profile), loader: 'tsx'},
    platform: 'browser', format: 'iife', jsx: 'automatic', bundle: true, write: false,
    nodePaths: [resolve(root, 'node_modules')],
    define: {PREBID: JSON.stringify(enablePrebid), VERSION: JSON.stringify(sdkConfig.version), 'process.env.NODE_ENV': '"development"'},
  });
  await save(profile + '/react-client.js', bundle.outputFiles[0].contents);
  return pin;
}

const profiles = {
  control: await prepare('control', '3354', '3.35.4', false),
  display: await prepare('display', values.version, target[values.version], false),
  auction: await prepare('auction', values.version, target[values.version], true),
};
await save('manifest.json', JSON.stringify({profiles, files, gpt}, null, 2) + '\n');
console.log(JSON.stringify({folder, profiles: Object.keys(profiles), files: Object.keys(files).length}));
