import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import {buildIntegrationKit} from '../../shared/integration-kit/build.mjs';
import {buildIntegrationKit as buildV2} from '../../shared/integration-kit-v2/build.mjs';
import {buildIntegrationKit as buildV3} from '../../shared/integration-kit-v3/build.mjs';
import {downloadStoredPackage} from '../../src/download/saved-package.mjs';

const encode = value => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const CORE = ['README.txt', 'ads.js', 'ads.min.js', 'div-export.csv', 'implementation.html', 'min-height.css', 'sticky.css', 'gam-reporting.json'];
function fixture({format = 'both', main = true, manifestFormat = format, configFormat = format, version = '3.34.0', documentOnly = false, mutateConfig} = {}) {
  const runtime = {schemaVersion: 1, runtimeId: 'ad-runtime-'+version, runtimeVersion: version, runtimeSha256: 'a'.repeat(64), configSchemaVersion: 1, capabilities: ['config-preview', 'gam-request-reporting']};
  const siteId = main ? 'kit-site' : 'test-site';
  const files = Object.fromEntries(CORE.map(name => [name, encode('controlled ' + name)]));
  const v3 = version === '3.36.0' || version === '3.36.1';
  if(version.startsWith('3.35.')||v3)files['deals-plan.json']=encode({});
  const units=documentOnly?[]:[{id:'P1'}];
  Object.assign(files, (version==='3.34.0'?buildIntegrationKit:v3?buildV3:buildV2)({format, units, siteName: 'Synthetic publisher'}));
  const config={schemaVersion: 1, siteId, runtime, options: {enablePrebid: false}, prebidBuild: null, integrationKitFormat: configFormat, managedDisplay: {units}};
  if(documentOnly){config.adPosition={code:'Overlay'};config.options.takeOver={enabled:true,adUnitCode:'Overlay'};config.managedDisplay.documentUnits=[{id:'Overlay',format:'takeover'},{id:'Interstitial',format:'interstitial-fallback'}];}
  mutateConfig?.(config);files['config.json'] = encode(config);
  const manifest = {schemaVersion: 1, kind: main ? 'builtin-runtime-release' : 'builtin-runtime-candidate', completeRelease: main, siteId, runtime, prebidBuild: null, integrationKitFormat: manifestFormat, files: {}};
  let id = 'builtin-release-' + 'b'.repeat(64);
  if (main) { manifest.releaseId = id; manifest.version = id; }
  for (const [name, bytes] of Object.entries(files)) manifest.files[name] = {byteSize: bytes.length, sha256: sha(bytes)};
  files['manifest.json'] = encode(manifest);
  const inventory = Object.keys(files).sort().map(name => ({name, byteSize: files[name].length, sha256: sha(files[name])}));
  if (!main) id = 'builtin-draft-' + sha(encode({siteId, inventory}));
  return {id, siteId, files, descriptor: {releaseId: id, siteId, runtime, integrationKitFormat: format, files: inventory}};
}

async function runDownload(value, {mutateDescriptor, mutateResponse} = {}) {
  const previous = {fetch: globalThis.fetch, document: globalThis.document, create: URL.createObjectURL, revoke: URL.revokeObjectURL, timer: globalThis.setTimeout};
  const calls = [], progress = []; let blob = null, clicked = false;
  const descriptor = structuredClone(value.descriptor); mutateDescriptor?.(descriptor);
  globalThis.fetch = async url => {
    calls.push(url);
    if (url.endsWith('/index')) return Response.json({descriptor});
    const name = decodeURIComponent(url.slice(url.indexOf('/files/') + 7));
    const bytes = mutateResponse?.(name, value.files[name]) ?? value.files[name];
    return bytes ? new Response(bytes) : new Response('Missing', {status: 404});
  };
  globalThis.document = {body: {append() {}}, createElement() { return {click() { clicked = true; }, remove() {}}; }};
  URL.createObjectURL = value => { blob = value; return 'blob:integration-kit'; };
  URL.revokeObjectURL = () => {};
  globalThis.setTimeout = fn => { fn(); return 0; };
  let error = null;
  try { await downloadStoredPackage(value.id, message => progress.push(message), value.siteId === 'test-site' ? {} : {siteId: value.siteId}); }
  catch (caught) { error = caught; }
  finally {
    globalThis.fetch = previous.fetch; globalThis.document = previous.document;
    URL.createObjectURL = previous.create; URL.revokeObjectURL = previous.revoke; globalThis.setTimeout = previous.timer;
  }
  return {error, blob, clicked, calls, progress};
}

for (const version of ['3.34.0','3.36.0','3.36.1']) for (const format of ['html', 'react', 'both']) for (const main of [true, false]) test(`immutable ${version} ${main ? 'MAIN' : 'TEST'} ${format} kit download preserves every exact byte`, async () => {
  const value = fixture({format, main, version}), result = await runDownload(value);
  assert.equal(result.error, null); assert(result.clicked); assert(result.blob);
  const zip = unzipSync(new Uint8Array(await result.blob.arrayBuffer()));
  assert.deepEqual(Object.keys(zip).sort(), Object.keys(value.files).sort());
  for (const name of Object.keys(value.files)) assert.deepEqual(zip[name], value.files[name], name);
  assert(result.calls.some(url => url.includes('integration%2Fshared%2Fad-runtime-loader.js')));
  assert.equal(result.progress.at(-1), 'Saved ZIP downloaded.');
});

for(const format of ['html','react','both'])for(const main of [true,false])test(`document-only ${main?'MAIN':'TEST'} ${format} download preserves every saved byte`,async()=>{
 const value=fixture({format,main,version:'3.35.3',documentOnly:true}),result=await runDownload(value);
 assert.equal(result.error,null);assert(result.clicked);assert.deepEqual(unzipSync(new Uint8Array(await result.blob.arrayBuffer())),value.files);
});

test('legacy Interstitial-only metadata downloads without a fabricated display position',async()=>{
 const result=await runDownload(fixture({version:'3.35.3',documentOnly:true,mutateConfig:config=>{delete config.adPosition;config.managedDisplay.documentUnits=[{id:'Interstitial',format:'interstitial-fallback'}];}}));
 assert.equal(result.error,null);assert(result.clicked);
});

test('document-only download rejects arbitrary empty or inconsistent format metadata before creating a ZIP',async()=>{
 const rows=[undefined,[],[{id:'Overlay',format:'unknown'}],[{id:'Overlay',format:'takeover'},{id:'Overlay',format:'takeover'}],[{id:'Other',format:'takeover'},{id:'Interstitial',format:'interstitial-fallback'}],[{id:'Overlay',format:'takeover',extra:true},{id:'Interstitial',format:'interstitial-fallback'}]];
 const mutations=[...rows.map(value=>config=>{config.managedDisplay.documentUnits=value;}),config=>{config.options.takeOver.enabled=false;},config=>{config.options.takeOver.adUnitCode='Other';},config=>{config.adPosition.code='/invalid';config.options.takeOver.adUnitCode='/invalid';},config=>{delete config.managedDisplay.units;}];
 for(const mutateConfig of mutations){const result=await runDownload(fixture({version:'3.35.3',documentOnly:true,mutateConfig}));assert.match(result.error?.message??'',/Managed integration positions differ/);assert.equal(result.clicked,false);assert.equal(result.blob,null);}
 for(const version of ['3.34.0','3.34.1']){const result=await runDownload(fixture({version,documentOnly:true}));assert.match(result.error?.message??'',/Managed integration positions differ/);assert.equal(result.clicked,false);assert.equal(result.blob,null);}
});

test('managed download rejects missing format, unpinned identity and extra/path traversal entries before fetching files', async () => {
  const cases = [
    descriptor => { delete descriptor.integrationKitFormat; },
    descriptor => { descriptor.runtime.runtimeSha256 = 'unknown'; },
    descriptor => { descriptor.files[0].name = 'integration/../../unexpected.js'; },
    descriptor => { descriptor.files.pop(); },
    descriptor => { descriptor.files.push({...descriptor.files[0]}); },
  ];
  for (const mutateDescriptor of cases) {
    const result = await runDownload(fixture(), {mutateDescriptor});
    assert(result.error); assert.equal(result.clicked, false); assert.equal(result.blob, null);
    assert.equal(result.calls.length, 1);
  }
});

test('manifest/config format mismatch is rejected even when every declared file checksum is correct', async () => {
  for (const options of [{manifestFormat: 'react'}, {configFormat: 'react'}]) {
    const result = await runDownload(fixture(options));
    assert.match(result.error?.message ?? '', /Managed package identity differs/);
    assert.equal(result.clicked, false); assert.equal(result.blob, null);
  }
});

test('managed file checksum corruption never creates a downloadable ZIP', async () => {
  const result = await runDownload(fixture(), {mutateResponse: (name, bytes) => name === 'integration/react/AdRuntime.tsx' ? encode('changed source') : bytes});
  assert.match(result.error?.message ?? '', /checksum differs/);
  assert.equal(result.clicked, false); assert.equal(result.blob, null);
});

test('older runtime identities do not gain the larger kit inventory allowance', async () => {
  const result = await runDownload(fixture(), {mutateDescriptor: descriptor => { descriptor.runtime.runtimeId = 'ad-runtime-3.33.0'; descriptor.runtime.runtimeVersion = '3.33.0'; }});
  assert.match(result.error?.message ?? '', /Invalid package inventory/);
  assert.equal(result.calls.length, 1); assert.equal(result.clicked, false);
});
