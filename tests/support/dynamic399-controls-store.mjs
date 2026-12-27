// Contract fixture: actual controls API/SQLite/R2, explicit test-owned runtime
// catalog and site proof. This does not establish compiled native support.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {adminAuditStore} from './admin-audit-store.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';

export const fixtureRuntime = Object.freeze({id: 'ad-runtime-3.32.0', version: '3.32.0', channel: 'preview',
  configSchemaVersion: 1, codeSha256: 'd'.repeat(64), capabilities: ['bid-viewability', 'dynamic-price-floors', 'config-preview']});
export const fixtureModules = ['adViewability', 'allowActivities', 'consentManagementTcf', 'currency', 'priceFloors', 'pubmaticBidAdapter', 'tcfControl'];
export const fixtureMarker = '// verified-dynamic-floor-controls-fixture';
const oldRuntime = {...fixtureRuntime, id: 'ad-runtime-3.31.0', version: '3.31.0', codeSha256: 'a'.repeat(64),
  capabilities: ['bid-viewability', 'config-preview']};
const stubCatalog = `export const runtimeCatalog=${JSON.stringify([oldRuntime, fixtureRuntime])};`;
const stubDynamicSite = `
export async function inspectDynamicFloorsSite(snapshot, bytes, {runtime,prebidPin}) {
  const hook=globalThis.__DYNAMIC_CONTROLS_TEST_PROOF;
  if(hook){hook.calls.push({byteLength:bytes.byteLength,...prebidPin});if(hook.throw)throw Error('Synthetic site proof failure');}
  if(!new TextDecoder().decode(bytes).endsWith(${JSON.stringify(fixtureMarker)}))
    return {compatible:false,reason:'Fixture native byte proof refused.'};
  if(snapshot.bidders.some(row=>row.enabled===1&&row.bidder==='fixturecustom')&&!prebidPin.modules.includes('fixturecustomBidAdapter'))
    return {compatible:false,reason:'Fixture site requires fixturecustomBidAdapter.'};
  return {compatible:true,reason:null};
}
export async function inspectViewabilitySite(){return {compatible:true,reason:null};}
`;
const stubViewabilitySite = 'export async function inspectViewabilitySite(){return {compatible:true,reason:null};}';
const compiled = await build({stdin: {contents: `export {getRuntimeControls,updateRuntimeControls} from './worker/runtime-controls.ts';
export {getPublisherCompatibility} from './worker/publisher-compatibility.ts';
export {getContainerLayout} from './worker/container-layout.ts';
export {getRevenueOptimization} from './worker/revenue-optimization.ts';
export {withAuthenticatedActor} from './worker/http.ts';`, resolveDir: process.cwd(), loader: 'ts'},
  bundle: true, write: false, platform: 'node', format: 'esm', plugins: [{name: 'explicit-dynamic-controls-contract-fixtures', setup(builder) {
    builder.onResolve({filter: /runtime-catalog\.mjs$/}, () => ({path: 'catalog', namespace: 'dynamic-controls-fixture'}));
    builder.onResolve({filter: /^\.\/site-eligibility\.mjs$/}, args => {
      if (args.resolveDir.endsWith('/worker/runtime-332')) return {path: 'dynamic-site', namespace: 'dynamic-controls-fixture'};
      if (args.resolveDir.endsWith('/worker/runtime-331')) return {path: 'viewability-site', namespace: 'dynamic-controls-fixture'};
    });
    builder.onLoad({filter: /.*/, namespace: 'dynamic-controls-fixture'}, args => ({contents:
      args.path === 'catalog' ? stubCatalog : args.path === 'dynamic-site' ? stubDynamicSite : stubViewabilitySite, loader: 'js'}));
  }}]});
export const controlsApi = await import('data:text/javascript;base64,' + Buffer.from(compiled.outputFiles[0].text).toString('base64'));
const hash = bytes => createHash('sha256').update(bytes).digest('hex');

export function createDynamicControlsStore({enabled = false, endpoint = 'https://publisher.fixture.invalid/floors.json',
  supported = true, nativeVersion = '11.34.0', modules = fixtureModules, ...configOverrides} = {}) {
  const f = adminAuditStore({modules, version: nativeVersion, config: {enablePrebid: true,
    runtimeControls: {sticky: {bottomAdUnitId: '', topAdUnitId: null, allowClosePortal: false},
      floors: {enabled: true, currency: 'EUR', hardFloor: 0.04, bidderFloors: {pubmatic: 0.08}, rules: {'banner|300x250|*|*|*': 0.12}},
      output: {cleanComments: true}, bidViewability: {enabled: false, firePixels: false}, dynamicFloors: {enabled, endpoint}},
    ...configOverrides}});
  const key = 'publishers/audit-site/prebid-builds/audit-prebid/prebid.js';
  f.sqlite.prepare('UPDATE prebid_builds SET file_key=?').run(key);
  let gets = 0;
  const get = f.env.BUILDS.get.bind(f.env.BUILDS);
  f.env.BUILDS.get = async value => { gets++; return get(value); };
  const bytes = new TextEncoder().encode(`/* prebid.js v${nativeVersion}\nModules: ${modules.join(', ')} */\nvoid 0;\n${supported ? fixtureMarker : '// unverified fixture'}`);
  f.objects.set(key, bytes); f.metadata.set(key, {sha256: hash(bytes)});
  const config = f.readConfig();
  if (!Object.hasOwn(configOverrides, 'builtinRuntimeSelection')) config.builtinRuntimeSelection = {
    schemaVersion: 1, runtime: pinRuntime(fixtureRuntime, {allowPreview: true}),
    prebid: {id: 'audit-prebid', version: nativeVersion, sha256: hash(bytes), byteSize: bytes.byteLength, modules}};
  f.writeConfig(config);
  const hook = {calls: [], throw: false}; globalThis.__DYNAMIC_CONTROLS_TEST_PROOF = hook;
  const request = body => controlsApi.withAuthenticatedActor(new Request('https://controls.fixture.invalid/api/publishers/audit-site/runtime-controls', {
    method: 'PUT', headers: {'content-type': 'application/json'}, body: JSON.stringify(body),
  }), 'operator@fixture.invalid');
  return {...f, hook, reads: () => gets,
    read: () => controlsApi.getRuntimeControls(f.env, 'audit-site'),
    save: body => controlsApi.updateRuntimeControls(request(body), f.env, 'audit-site'),
    replaceBytes(value) { f.objects.set(key, typeof value === 'string' ? new TextEncoder().encode(value) : value); },
    pinBytes() {
      const value = f.objects.get(key); assert(value);
      const current = f.readConfig(); Object.assign(current.builtinRuntimeSelection.prebid, {sha256: hash(value), byteSize: value.byteLength});
      f.metadata.set(key, {sha256: hash(value)}); f.writeConfig(current);
    },
  };
}
