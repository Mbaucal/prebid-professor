// Actual minified React + controls API + SQLite, with explicit test-owned
// runtime catalog and unused sibling readiness stubs. No hosted acceptance.
import {createInterface} from 'node:readline';
import {build} from 'esbuild';
import {createKeywordControlsStore, fixtureOldRuntime, keywordControlsApi} from '../tests/support/keyword-gate-controls-store.mjs';
const old = process.argv.includes('--old-on');
const invalid = process.argv.includes('--invalid-saved');
const f = createKeywordControlsStore({...(old ? {runtime: fixtureOldRuntime} : {}),
  ...((old || invalid) ? {keywordGate: {enabled: true, key: 'audience', values: ['welcome'], pauseRefresh: true,
    ...(invalid ? {unknown: 'keep'} : {})}} : {})});
globalThis.fetch = () => {throw Error('Outbound requests are forbidden');};
const origin = 'https://keyword-controls.fixture.invalid', base = '/api/publishers/audit-site/runtime-controls';
const bundle = await build({stdin: {contents: `import{createRoot}from'react-dom/client';import RuntimeControlsPanel from'./src/components/RuntimeControlsPanel';import'./src/dashboard-styles';createRoot(document.getElementById('root')).render(<main style={{maxWidth:1200,height:'100%',overflow:'auto',margin:'0 auto'}}><RuntimeControlsPanel publisherId="audit-site"/></main>);`,
  loader: 'tsx', resolveDir: process.cwd()}, bundle: true, write: false, outdir: '.generated/keyword-gate-controls-ui/fixture',
  jsx: 'automatic', format: 'iife', minify: true, define: {'process.env.NODE_ENV': '"production"'}});
console.log(JSON.stringify({ready: true, origin, base, scope: 'Actual production-minified React + controls API + SQLite; explicit fixture runtime catalog; no hosted UI, ads or external requests'}));
for await (const line of createInterface({input: process.stdin})) {
  try {
    const input = JSON.parse(line); let response;
    if (input.path === '/') response = new Response('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script></html>', {headers: {'content-type': 'text/html'}});
    else if (['/fixture.js', '/fixture.css'].includes(input.path)) {
      const ext = input.path.endsWith('.js') ? '.js' : '.css';
      response = new Response(bundle.outputFiles.find(file => file.path.endsWith(ext)).text, {headers: {'content-type': ext === '.js' ? 'application/javascript' : 'text/css'}});
    } else if (input.path === '/__fixture/config') response = Response.json({config: f.readConfig(), puts: f.log.puts});
    else if (input.path === base && input.method === 'PUT') response = await f.save(JSON.parse(input.body));
    else if (input.path === base && input.method === 'GET') response = await f.read();
    else if (input.path === '/api/publishers/audit-site/publisher-compatibility' && input.method === 'GET')
      response = await keywordControlsApi.getPublisherCompatibility(f.env, 'audit-site');
    else if (input.path === '/api/publishers/audit-site/container-layout' && input.method === 'GET')
      response = await keywordControlsApi.getContainerLayout(f.env, 'audit-site');
    else if (input.path === '/api/publishers/audit-site/revenue-optimization' && input.method === 'GET')
      response = await keywordControlsApi.getRevenueOptimization(f.env, 'audit-site');
    else throw Error('Unknown fixture route: ' + input.path);
    console.log(JSON.stringify({status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()).toString('base64')}));
  } catch (error) {console.log(JSON.stringify({error: error.message}));}
}
f.close();
