// Actual controls API + SQLite. Only other-feature readiness and the runtime
// catalog are explicit fixtures; no hosted or native build acceptance is claimed.
import {build} from 'esbuild';
import {adminAuditStore} from './admin-audit-store.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';

export const fixtureKeywordRuntime = Object.freeze({id: 'ad-runtime-3.33.0', version: '3.33.0', channel: 'preview',
  configSchemaVersion: 1, codeSha256: 'd'.repeat(64), capabilities: ['keyword-prebid-gate', 'config-preview']});
export const fixtureOldRuntime = Object.freeze({...fixtureKeywordRuntime, id: 'ad-runtime-3.32.0', version: '3.32.0',
  codeSha256: 'a'.repeat(64), capabilities: ['config-preview']});
const bundle = await build({stdin: {contents: `export {getRuntimeControls,updateRuntimeControls} from './worker/runtime-controls.ts';
export {getPublisherCompatibility} from './worker/publisher-compatibility.ts';
export {getContainerLayout} from './worker/container-layout.ts';
export {getRevenueOptimization} from './worker/revenue-optimization.ts';
export {withAuthenticatedActor} from './worker/http.ts';`, resolveDir: process.cwd(), loader: 'ts'},
  bundle: true, write: false, platform: 'node', format: 'esm', plugins: [{name: 'keyword-controls-explicit-fixtures', setup(builder) {
    builder.onResolve({filter: /runtime-catalog\.mjs$/}, () => ({path: 'catalog', namespace: 'keyword-fixture'}));
    builder.onResolve({filter: /(?:^|\/)(?:controls-availability|dynamic-availability)\.mjs$/}, () => ({path: 'other-availability', namespace: 'keyword-fixture'}));
    builder.onLoad({filter: /.*/, namespace: 'keyword-fixture'}, args => ({contents: args.path === 'catalog'
      ? `export const runtimeCatalog=${JSON.stringify([fixtureOldRuntime, fixtureKeywordRuntime])};`
      : `export async function bidViewabilityAvailability(){return {eligible:false,reason:'Fixture: unused feedback'}};
         export async function dynamicFloorsAvailability(){return {eligible:false,reason:'Fixture: unused model'}};`, loader: 'js'}));
  }}]});
export const keywordControlsApi = await import('data:text/javascript;base64,' + Buffer.from(bundle.outputFiles[0].text).toString('base64'));

export function createKeywordControlsStore({keywordGate, runtime = fixtureKeywordRuntime, ...overrides} = {}) {
  const f = adminAuditStore({config: {enablePrebid: true, ...overrides,
    runtimeControls: {sticky: {bottomAdUnitId: '', topAdUnitId: null, allowClosePortal: false},
      floors: {enabled: false, currency: 'EUR', hardFloor: 0.04, bidderFloors: {}, rules: {}}, output: {cleanComments: true},
      ...(keywordGate === undefined ? {} : {keywordGate})},
    builtinRuntimeSelection: {schemaVersion: 1, runtime: runtime ? pinRuntime(runtime, {allowPreview: true}) : null, prebid: null}}});
  return {...f,
    read: () => keywordControlsApi.getRuntimeControls(f.env, 'audit-site'),
    save: body => keywordControlsApi.updateRuntimeControls(keywordControlsApi.withAuthenticatedActor(new Request('https://keyword.fixture.invalid/api/publishers/audit-site/runtime-controls', {
      method: 'PUT', headers: {'content-type': 'application/json'}, body: JSON.stringify(body),
    }), 'operator@fixture.invalid'), f.env, 'audit-site'),
  };
}
