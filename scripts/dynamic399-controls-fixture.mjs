// Local controls contract fixture, not proof of a compiled Prebid implementation.
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {build} from 'esbuild';
import {createDynamicControlsStore, controlsApi, fixtureRuntime} from '../tests/support/dynamic399-controls-store.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';

const origin = 'https://dynamic-controls.fixture.invalid';
let stores;
function reset() {
  if (stores) for (const store of Object.values(stores)) store.close();
  stores = {a: createDynamicControlsStore(), b: createDynamicControlsStore({enabled: true, endpoint: 'https://publisher.fixture.invalid/site-b.json'})};
}
reset();
const bundle = await build({stdin: {contents: `import {createRoot} from 'react-dom/client';
import {useState} from 'react';
import RuntimeControlsPanel from './src/components/RuntimeControlsPanel';
import './src/dashboard-styles';
function Fixture(){const[site,setSite]=useState('a');return <main style={{maxWidth:1200,margin:'24px auto'}}>
<nav aria-label="Fixture sites"><button onClick={()=>setSite('a')}>Site A</button><button onClick={()=>setSite('b')}>Site B</button></nav>
<h1>Fixture Site {site.toUpperCase()}</h1><RuntimeControlsPanel publisherId={site} onChanged={()=>{(window.__DYNAMIC_CONTROLS_CHANGED??=[]).push(site);}}/>
</main>;}createRoot(document.getElementById('root')).render(<Fixture/>);`, loader: 'tsx', resolveDir: process.cwd()},
  bundle: true, write: false, outdir: '.generated/dynamic399-controls-fixture', jsx: 'automatic',
  minify: true, format: 'iife', define: {'process.env.NODE_ENV': '"production"'}});
globalThis.fetch = () => { throw new Error('Outbound network forbidden in controls fixture.'); };
console.log(JSON.stringify({ready: true, scope: 'Minified React and actual local controls API with explicit catalog/site proof fixtures'}));
for await (const line of createInterface({input: process.stdin})) {
  try {
    const input = JSON.parse(line), url = new URL(input.path, origin); assert.equal(url.origin, origin);
    let response;
    if (url.pathname === '/') {
      response = new Response('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script></html>', {headers: {'content-type': 'text/html'}});
    } else if (['/fixture.js', '/fixture.css'].includes(url.pathname)) {
      const suffix = url.pathname.endsWith('.js') ? '.js' : '.css';
      response = new Response(bundle.outputFiles.find(file => file.path.endsWith(suffix)).text, {headers: {'content-type': suffix === '.js' ? 'application/javascript' : 'text/css'}});
    } else if (url.pathname === '/__fixture/reset') {
      reset(); response = Response.json({ok: true});
    } else if (url.pathname === '/__fixture/settings') {
      const body = JSON.parse(input.body), store = stores[body.site ?? 'a']; assert(store, 'Unknown fixture site');
      const config = store.readConfig();
      if (Object.hasOwn(body, 'dynamicFloors')) config.runtimeControls.dynamicFloors = body.dynamicFloors;
      if (Object.hasOwn(body, 'runtimeSupported')) config.builtinRuntimeSelection.runtime = body.runtimeSupported
        ? pinRuntime(fixtureRuntime, {allowPreview: true}) : {...pinRuntime(fixtureRuntime, {allowPreview: true}), runtimeVersion: '3.31.0'};
      store.writeConfig(config); response = Response.json({ok: true});
    } else if (url.pathname === '/__fixture/snapshot') {
      response = Response.json(Object.fromEntries(Object.entries(stores).map(([key, store]) => [key, {
        dynamicFloors: store.readConfig().runtimeControls.dynamicFloors,
        floors: store.readConfig().runtimeControls.floors,
        auditCount: store.sqlite.prepare('SELECT COUNT(*) n FROM audit_log').get().n,
      }])));
    } else if (/^\/api\/publishers\/[ab]\/publisher-compatibility$/.test(url.pathname)) {
      assert.equal(input.method, 'GET', 'Publisher integration fixture is read-only');
      const store = stores[url.pathname.split('/')[3]];
      response = await controlsApi.getPublisherCompatibility(store.env, 'audit-site');
    } else if (/^\/api\/publishers\/[ab]\/container-layout$/.test(url.pathname)) {
      assert.equal(input.method, 'GET', 'Container layout fixture is read-only');
      response = await controlsApi.getContainerLayout(stores[url.pathname.split('/')[3]].env, 'audit-site');
    } else if (/^\/api\/publishers\/[ab]\/revenue-optimization$/.test(url.pathname)) {
      assert.equal(input.method, 'GET', 'Revenue settings fixture is read-only');
      response = await controlsApi.getRevenueOptimization(stores[url.pathname.split('/')[3]].env, 'audit-site');
    } else {
      const match = url.pathname.match(/^\/api\/publishers\/([ab])\/runtime-controls$/); assert(match, 'Unexpected fixture endpoint');
      const store = stores[match[1]];
      if (input.method === 'PUT') {
        const request = controlsApi.withAuthenticatedActor(new Request(url, {method: 'PUT', headers: {'content-type': 'application/json'}, body: input.body}), 'operator@fixture.invalid');
        response = await controlsApi.updateRuntimeControls(request, store.env, 'audit-site');
      } else response = await controlsApi.getRuntimeControls(store.env, 'audit-site');
    }
    console.log(JSON.stringify({status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()).toString('base64')}));
  } catch (error) { console.log(JSON.stringify({error: error.message})); }
}
for (const store of Object.values(stores)) store.close();
