// Contract fixture only. Real controls/SQLite/R2 handlers, test-owned catalog and
// site eligibility dependency; this does not establish compiled native support.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {adminAuditStore} from './admin-audit-store.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';

export const fixtureRuntime = Object.freeze({id: 'ad-runtime-3.31.0', version: '3.31.0', channel: 'preview',
  configSchemaVersion: 1, codeSha256: 'a'.repeat(64), capabilities: ['bid-viewability', 'config-preview']});
export const fixtureModules = ['adViewability', 'pubmaticBidAdapter', 'consentManagementTcf', 'tcfControl', 'currency'];
export const fixtureMarker = '// verified-viewability-controls-fixture';
const stubCatalog = `export const runtimeCatalog=${JSON.stringify([fixtureRuntime])};`;
const stubSite = `import {createHash} from 'node:crypto';
// This historical fixture proves no dynamic-floor support.
export async function inspectDynamicFloorsSite() { return {compatible:false,reason:'Dynamic floors are outside the 331 contract fixture.'}; }
export async function inspectViewabilitySite(snapshot, bytes, {runtime,prebidPin:options}) {
  const hook = globalThis.__VIEWABILITY_CONTROLS_TEST_PROOF;
  if (hook) { hook.calls.push({byteLength:bytes.byteLength,...options}); if (hook.throw) throw Error('Synthetic storage/proof failure'); }
  const supported = createHash('sha256').update(bytes).digest('hex') === options.sha256
    && new TextDecoder().decode(bytes).endsWith(${JSON.stringify(fixtureMarker)})
    && options.version === '11.34.0' && options.modules.includes('adViewability');
  if (!supported) return {compatible:false,reason:'Fixture native byte proof refused.'};
  if(snapshot.bidders.some(row=>row.enabled===1&&row.bidder==='fixturecustom')&&!options.modules.includes('fixturecustomBidAdapter'))
    return {compatible:false,reason:'Fixture site requires fixturecustomBidAdapter.'};
  return {compatible:true, reason:null};
}`;
const compiled = await build({stdin: {contents: `export {getRuntimeControls,updateRuntimeControls} from './worker/runtime-controls.ts';
export {getPublisherCompatibility} from './worker/publisher-compatibility.ts';
export {getContainerLayout} from './worker/container-layout.ts';
export {getRevenueOptimization} from './worker/revenue-optimization.ts';
export {withAuthenticatedActor} from './worker/http.ts';`, resolveDir: process.cwd(), loader: 'ts'},
  bundle: true, write: false, platform: 'node', format: 'esm', plugins: [{name: 'explicit-viewability-controls-contract-fixtures', setup(builder) {
    builder.onResolve({filter: /runtime-catalog\.mjs$/}, () => ({path: 'catalog', namespace: 'controls-fixture'}));
    builder.onResolve({filter: /site-eligibility\.mjs$/}, () => ({path: 'site', namespace: 'controls-fixture'}));
    builder.onLoad({filter: /.*/, namespace: 'controls-fixture'}, args => ({contents: args.path === 'catalog' ? stubCatalog : stubSite, loader: 'js'}));
  }}]});
export const controlsApi = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export function createViewabilityControlsStore({supported = true, enabled = false, firePixels = false, ...configOverrides} = {}) {
  const f = adminAuditStore({modules: fixtureModules, config: {
    enablePrebid: true,
    runtimeControls: {sticky: {bottomAdUnitId: '', topAdUnitId: null, allowClosePortal: false},
      floors: {enabled: false, currency: 'EUR', hardFloor: 0.04, bidderFloors: {}, rules: {}},
      output: {cleanComments: true}, bidViewability: {enabled, firePixels}},
    ...configOverrides,
  }});
  f.sqlite.prepare("UPDATE prebid_builds SET file_key='publishers/audit-site/prebid-builds/audit-prebid/prebid.js'").run();
  let gets = 0;
  const get = f.env.BUILDS.get.bind(f.env.BUILDS);
  f.env.BUILDS.get = async key => { gets++; return get(key); };
  const bytes = new TextEncoder().encode(`/* prebid.js v11.34.0\nModules: ${fixtureModules.join(', ')} */\nvoid 0;\n${supported ? fixtureMarker : '// unverified fixture'}`);
  f.objects.set('publishers/audit-site/prebid-builds/audit-prebid/prebid.js', bytes);
  f.metadata.set('publishers/audit-site/prebid-builds/audit-prebid/prebid.js', {sha256: hash(bytes)});
  const config = f.readConfig();
  if (!Object.hasOwn(configOverrides, 'builtinRuntimeSelection')) {
    config.builtinRuntimeSelection = {schemaVersion: 1, runtime: pinRuntime(fixtureRuntime, {allowPreview: true}),
      prebid: {id: 'audit-prebid', version: '11.34.0', sha256: hash(bytes), byteSize: bytes.byteLength, modules: fixtureModules}};
  }
  f.writeConfig(config);
  const hook = {calls: [], throw: false};
  globalThis.__VIEWABILITY_CONTROLS_TEST_PROOF = hook;
  const request = body => controlsApi.withAuthenticatedActor(new Request('https://controls.fixture.invalid/api/publishers/audit-site/runtime-controls', {
    method: 'PUT', headers: {'content-type': 'application/json'}, body: JSON.stringify(body),
  }), 'operator@fixture.invalid');
  return {...f, hook, reads: () => gets,
    read: () => controlsApi.getRuntimeControls(f.env, 'audit-site'),
    save: body => controlsApi.updateRuntimeControls(request(body), f.env, 'audit-site'),
    replaceBytes(value) {
      const next = typeof value === 'string' ? new TextEncoder().encode(value) : value;
      f.objects.set('publishers/audit-site/prebid-builds/audit-prebid/prebid.js', next);
    },
    pinBytes() {
      const bytes = f.objects.get('publishers/audit-site/prebid-builds/audit-prebid/prebid.js'); assert(bytes);
      const current = f.readConfig();
      Object.assign(current.builtinRuntimeSelection.prebid, {sha256: hash(bytes), byteSize: bytes.byteLength});
      f.metadata.set('publishers/audit-site/prebid-builds/audit-prebid/prebid.js', {sha256: hash(bytes)}); f.writeConfig(current);
    },
  };
}
