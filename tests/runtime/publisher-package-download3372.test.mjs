import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {unzipSync} from 'fflate';
import {downloadStoredPackage} from '../../src/download/saved-package.mjs';

const encode = value => new TextEncoder().encode(typeof value === 'string' ? value : JSON.stringify(value));
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const CORE = ['README.txt', 'ads.js', 'ads.min.js', 'div-export.csv', 'implementation.html', 'min-height.css', 'sticky.css', 'gam-reporting.json'];
const csvField = value => '"' + String(value ?? '').replace(/"/g, '""') + '"';
const mappingCsv = bindings => ['ad_unit,div_id,gam_path,position', ...Object.values(bindings).map(row => [row.code, row.domId, row.gamPath, row.position].map(csvField).join(','))].join('\n') + '\n';

// Synthetic bytes exercise the actual browser download boundary. No compiler,
// database, demand endpoint or publisher page is needed for admission controls.
function fixture({version = '3.37.2', main = true, publisher = true, mutateRuntime, mutateConfig, mutateFiles, mutateManifest} = {}) {
  const runtime = {schemaVersion: 1, runtimeId: 'ad-runtime-' + version, runtimeVersion: version, runtimeSha256: 'a'.repeat(64), configSchemaVersion: 1, capabilities: ['config-preview', 'gam-request-reporting', ...(publisher ? ['publisher-compatibility'] : [])]};
  mutateRuntime?.(runtime);
  const siteId = main ? 'novosti-download-test' : 'test-site';
  const files = Object.fromEntries(CORE.map(name => [name, encode('controlled ' + name)]));
  const config = {schemaVersion: 1, siteId, runtime: structuredClone(runtime), options: {enablePrebid: false}, prebidBuild: null, publisherCompatibility: {enabled: true}, publisherBindings: {
    Adhesion: {code: 'Sticky', domId: 'Adhesion', gamPath: '/34670701/novosti.rs/Sticky', position: 'Adhesion'},
    Citulje_P1: {code: 'Citulje_P1', domId: 'Citulje_P1', gamPath: '/34670701/citulje.novosti.rs/P1', position: 'citulje'},
    P1: {code: 'P1', domId: 'P1', gamPath: '/34670701/novosti.rs/P1', position: null},
  }};
  mutateConfig?.(config);
  files['config.json'] = publisher ? encode(config) : encode('legacy config bytes remain opaque');
  if (publisher) files['publisher-integration.csv'] = encode(mappingCsv(config.publisherBindings ?? {}));
  mutateFiles?.(files);
  const manifest = {schemaVersion: 1, kind: main ? 'builtin-runtime-release' : 'builtin-runtime-candidate', completeRelease: main, siteId, runtime: structuredClone(runtime), prebidBuild: null, files: {}};
  let id = 'builtin-release-' + 'b'.repeat(64);
  if (main) { manifest.releaseId = id; manifest.version = id; }
  for (const [name, bytes] of Object.entries(files)) manifest.files[name] = {byteSize: bytes.length, sha256: sha(bytes)};
  mutateManifest?.(manifest);
  files['manifest.json'] = encode(manifest);
  const inventory = Object.keys(files).sort().map(name => ({name, byteSize: files[name].length, sha256: sha(files[name])}));
  if (!main) id = 'builtin-draft-' + sha(encode({siteId, inventory}));
  return {id, siteId, files, descriptor: {releaseId: id, siteId, runtime, files: inventory}};
}

async function runDownload(value, {mutateDescriptor, mutateResponse} = {}) {
  const previous = {fetch: globalThis.fetch, document: globalThis.document, create: URL.createObjectURL, revoke: URL.revokeObjectURL, timer: globalThis.setTimeout};
  const descriptor = structuredClone(value.descriptor); mutateDescriptor?.(descriptor);
  const calls = [], progress = []; let blob = null, clicked = false, filename = null;
  const main = value.siteId !== 'test-site';
  const base = main ? '/api/publishers/' + value.siteId + '/builtin-releases/' + value.id : '/test-api/releases/' + value.id;
  globalThis.fetch = async (url, options) => {
    assert.deepEqual(options, {credentials: 'same-origin', cache: 'no-store'});
    assert(url.startsWith(base + '/')); calls.push(url);
    if (url.endsWith('/index')) return Response.json({descriptor});
    const name = decodeURIComponent(url.slice(url.indexOf('/files/') + 7));
    const bytes = mutateResponse?.(name, value.files[name]) ?? value.files[name];
    return bytes ? new Response(bytes) : new Response('Missing', {status: 404});
  };
  globalThis.document = {body: {append() {}}, createElement(tag) {assert.equal(tag, 'a'); return {click() {clicked = true; filename = this.download;}, remove() {}};}};
  URL.createObjectURL = value => {blob = value; return 'blob:publisher-download';};
  URL.revokeObjectURL = () => {};
  globalThis.setTimeout = fn => {fn(); return 0;};
  let error = null;
  try {await downloadStoredPackage(value.id, message => progress.push(message), main ? {siteId: value.siteId} : {});}
  catch (caught) {error = caught;}
  finally {
    globalThis.fetch = previous.fetch; globalThis.document = previous.document;
    URL.createObjectURL = previous.create; URL.revokeObjectURL = previous.revoke; globalThis.setTimeout = previous.timer;
  }
  return {error, blob, clicked, filename, calls, progress};
}

async function assertRejected(value, expected = /publisher|saved file|inventory|identity|mapping/i, options) {
  const result = await runDownload(value, options);
  assert.match(result.error?.message ?? '', expected);
  assert.equal(result.clicked, false); assert.equal(result.blob, null);
  return result;
}

for (const version of ['3.37.0', '3.37.1', '3.37.2', '3.37.3', '3.37.4']) for (const main of [true, false]) test(`${version} ${main ? 'MAIN' : 'TEST'} publisher download includes exact saved mapping CSV and all immutable bytes`, async () => {
  const value = fixture({version, main}), result = await runDownload(value);
  assert.equal(result.error, null); assert(result.clicked); assert.equal(result.filename, value.id + '.zip');
  assert.equal(result.blob.type, 'application/zip');
  assert.deepEqual(unzipSync(new Uint8Array(await result.blob.arrayBuffer())), value.files);
  assert.equal(result.calls.length, Object.keys(value.files).length + 1);
  assert(result.calls.includes((main ? '/api/publishers/' + value.siteId + '/builtin-releases/' : '/test-api/releases/') + value.id + '/files/publisher-integration.csv'));
  assert.equal(result.progress.at(-1), 'Saved ZIP downloaded.');
});

for (const main of [true, false]) test(`ordinary legacy ${main ? 'MAIN' : 'TEST'} package retains its previous file set and opaque config bytes`, async () => {
  const value = fixture({version: '3.33.0', publisher: false, main}), result = await runDownload(value);
  assert.equal(result.error, null); assert(result.clicked);
  assert.deepEqual(unzipSync(new Uint8Array(await result.blob.arrayBuffer())), value.files);
});

test('publisher CSV retains quoted physical IDs and null positions without narrowing previous package support', async () => {
  const value = fixture({mutateConfig: config => {
    delete config.publisherBindings.P1;
    const domId = 'ad["header"]&<slot>';
    config.publisherBindings[domId] = {code: 'P1', domId, gamPath: '/34670701/novosti.rs/P1', position: null};
  }}), result = await runDownload(value);
  assert.equal(result.error, null); assert(result.clicked);
  assert.deepEqual(unzipSync(new Uint8Array(await result.blob.arrayBuffer())), value.files);
});

test('publisher capability alone, unknown versions and mismatched version pairs never admit the CSV', async () => {
  for (const mutateRuntime of [
    runtime => {runtime.runtimeId = 'ad-runtime-3.36.0'; runtime.runtimeVersion = '3.36.0';},
    runtime => {runtime.runtimeId = 'ad-runtime-3.37.5'; runtime.runtimeVersion = '3.37.5';},
    runtime => {runtime.runtimeId = 'ad-runtime-3.37.1';},
    runtime => {runtime.runtimeVersion = '3.37.1';},
    runtime => {runtime.capabilities = ['config-preview'];},
    runtime => {runtime.capabilities = 'publisher-compatibility';},
  ]) await assertRejected(fixture({mutateRuntime}), /Invalid saved file/);
  await assertRejected(fixture({version: '3.33.0', publisher: false, mutateFiles: files => {files['publisher-integration.csv'] = encode('unexpected');}}), /Invalid saved file/);
});

test('publisher pin schema and SHA syntax are validated before any files are downloaded', async () => {
  for (const mutateRuntime of [
    runtime => {runtime.schemaVersion = 2;}, runtime => {runtime.configSchemaVersion = 2;},
    runtime => {delete runtime.runtimeSha256;}, runtime => {runtime.runtimeSha256 = 'f'.repeat(63);},
    runtime => {runtime.runtimeSha256 = 'F'.repeat(64);},
  ]) {
    const result = await assertRejected(fixture({mutateRuntime}), /Invalid publisher package identity/);
    assert.equal(result.calls.length, 1);
  }
});

test('descriptor, config and manifest publisher pins must match even with recomputed file hashes', async () => {
  const pinChanges = [
    runtime => {runtime.runtimeSha256 = 'c'.repeat(64);},
    runtime => {runtime.runtimeId = 'ad-runtime-3.37.1'; runtime.runtimeVersion = '3.37.1';},
    runtime => {runtime.capabilities = runtime.capabilities.filter(value => value !== 'publisher-compatibility');},
  ];
  for (const change of pinChanges) {
    await assertRejected(fixture({mutateConfig: config => change(config.runtime)}), /Publisher package identity differs/);
    await assertRejected(fixture({mutateManifest: manifest => change(manifest.runtime)}), /Publisher package identity differs/);
    await assertRejected(fixture(), /Publisher package identity differs|Invalid saved file/, {mutateDescriptor: descriptor => change(descriptor.runtime)});
  }
});

test('publisher TEST candidates retain schema, site and incomplete-candidate identity before producing a ZIP', async t => {
  const cases = [
    ['manifest schema', {mutateManifest: manifest => {manifest.schemaVersion = 2;}}],
    ['config schema', {mutateConfig: config => {config.schemaVersion = 2;}}],
    ['manifest site', {mutateManifest: manifest => {manifest.siteId = 'other-site';}}],
    ['config site', {mutateConfig: config => {config.siteId = 'other-site';}}],
    ['release kind', {mutateManifest: manifest => {manifest.kind = 'builtin-runtime-release';}}],
    ['complete release', {mutateManifest: manifest => {manifest.completeRelease = true;}}],
  ];
  for (const [name, options] of cases) await t.test(name, () => assertRejected(fixture({main: false, ...options}), /Publisher package identity differs/));
});

test('publisher downloads reject missing mappings and wrong CSV content despite internally correct checksums', async t => {
  const changes = [
    ['missing CSV', files => {delete files['publisher-integration.csv'];}],
    ['wrong rows', files => {files['publisher-integration.csv'] = encode('ad_unit,div_id,gam_path,position\n"P1","P1","/wrong/P1","P1"\n');}],
    ['wrong Citulje GAM path', files => {files['publisher-integration.csv'] = encode(new TextDecoder().decode(files['publisher-integration.csv']).replace('/34670701/citulje.novosti.rs/P1', '/34670701/novosti.rs/Citulje_P1'));}],
    ['wrong Sticky DOM id', files => {files['publisher-integration.csv'] = encode(new TextDecoder().decode(files['publisher-integration.csv']).replace('"Adhesion","/34670701/novosti.rs/Sticky"', '"Sticky","/34670701/novosti.rs/Sticky"'));}],
    ['wrong position', files => {files['publisher-integration.csv'] = encode(new TextDecoder().decode(files['publisher-integration.csv']).replace('"citulje"', '"P1"'));}],
    ['config mapping changed after CSV creation', files => {const config = JSON.parse(new TextDecoder().decode(files['config.json'])); config.publisherBindings.Citulje_P1.gamPath = '/wrong/P1'; files['config.json'] = encode(config);}],
  ];
  for (const main of [true, false]) for (const [name, mutateFiles] of changes) await t.test(`${main ? 'MAIN' : 'TEST'} ${name}`, () => assertRejected(fixture({main, mutateFiles})));
  for (const mutateConfig of [config => {delete config.publisherBindings;}, config => {delete config.publisherCompatibility;}]) await assertRejected(fixture({mutateConfig}));
});

test('malformed binding rows cannot claim a valid mapping CSV after hashes are recomputed', async () => {
  const changes = [
    config => {config.publisherBindings = [];},
    config => {config.publisherBindings.P1 = null;},
    config => {config.publisherBindings.P1.domId = 'other-id';},
    config => {config.publisherBindings.P1.code = 1;},
    config => {config.publisherBindings.P1.gamPath = '';},
    config => {delete config.publisherBindings.P1.position;},
    config => {config.publisherBindings.P1.position = ['P1'];},
  ];
  for (const change of changes) await assertRejected(fixture({mutateFiles: files => {
    const config = JSON.parse(new TextDecoder().decode(files['config.json'])); change(config); files['config.json'] = encode(config);
  }}), /publisher mapping/i);
});

test('publisher GAM-only package identity rejects enabled Prebid, attached builds and Prebid files', async () => {
  for (const mutateConfig of [config => {config.options.enablePrebid = true;}, config => {config.prebidBuild = {id: 'not-allowed'};}]) await assertRejected(fixture({mutateConfig}), /Publisher package identity differs/);
  await assertRejected(fixture({mutateManifest: manifest => {manifest.prebidBuild = {id: 'not-allowed'};}}), /Publisher package identity differs/);
  await assertRejected(fixture({mutateFiles: files => {files['prebid.js'] = encode('unexpected demand');}}), /Publisher package identity differs/);
});

test('publisher file hash tampering never creates a downloadable ZIP', async () => {
  for (const name of ['ads.js', 'ads.min.js', 'publisher-integration.csv', 'config.json', 'manifest.json']) {
    await assertRejected(fixture(), /Saved file checksum differs/, {mutateResponse: (current, bytes) => current === name ? encode('tampered bytes') : bytes});
  }
});

test('publisher MAIN manifest inventory remains bound to every downloaded mapping file', async () => {
  await assertRejected(fixture({mutateManifest: manifest => {manifest.files['publisher-integration.csv'].sha256 = 'd'.repeat(64);}}), /Manifest inventory differs/);
  await assertRejected(fixture({mutateManifest: manifest => {delete manifest.files['publisher-integration.csv'];}}), /Manifest inventory differs/);
});
