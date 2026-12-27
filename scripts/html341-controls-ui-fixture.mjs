// Actual minified React + controls HTTP/SQLite, explicit development catalog.
// No hosted UI, registered runtime, native auction or SDK readiness acceptance.
import {createInterface} from 'node:readline';
import {build} from 'esbuild';
import {createHtml341ControlsStore,html341ControlsApi} from '../tests/support/html341-controls-store.mjs';
const flags=new Set(process.argv.slice(2));
const f=createHtml341ControlsStore({enablePrebid:flags.has('--pending-on'),omitFeedback:flags.has('--absent-feedback'),invalidFeedback:flags.has('--invalid-feedback')});
globalThis.fetch=()=>{throw Error('Outbound requests are forbidden');};
const origin='https://html341-controls.fixture.invalid',base='/api/publishers/audit-site/runtime-controls';
const bundle=await build({stdin:{contents:`import{createRoot}from'react-dom/client';import RuntimeControlsPanel from'./src/components/RuntimeControlsPanel';import'./src/dashboard-styles';createRoot(document.getElementById('root')).render(<main style={{maxWidth:1200,height:'100%',overflow:'auto',margin:'0 auto'}}><RuntimeControlsPanel publisherId="audit-site"/></main>);`,
  loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,outdir:'.generated/html341-controls-ui/fixture',jsx:'automatic',format:'iife',minify:true,define:{'process.env.NODE_ENV':'"production"'}});
console.log(JSON.stringify({ready:true,origin,base,scope:'Actual minified React + HTTP/SQLite; explicit development catalog, no generated/native runtime proof.'}));
for await(const line of createInterface({input:process.stdin})) {
  try {
    const input=JSON.parse(line);let response;
    if(input.path==='/')response=new Response('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script></html>',{headers:{'content-type':'text/html'}});
    else if(['/fixture.js','/fixture.css'].includes(input.path)) {
      const ext=input.path.endsWith('.js')?'.js':'.css';response=new Response(bundle.outputFiles.find(file=>file.path.endsWith(ext)).text,{headers:{'content-type':ext==='.js'?'application/javascript':'text/css'}});
    } else if(input.path==='/__fixture/config')response=Response.json({config:f.readConfig(),puts:f.log.puts,buildReads:f.reads()});
    else if(input.path===base&&input.method==='PUT')response=await f.save(JSON.parse(input.body));
    else if(input.path===base&&input.method==='GET')response=await f.read();
    else if(input.path==='/api/publishers/audit-site/publisher-compatibility'&&input.method==='GET')response=await html341ControlsApi.getPublisherCompatibility(f.env,'audit-site');
    else if(input.path==='/api/publishers/audit-site/container-layout'&&input.method==='GET')response=await html341ControlsApi.getContainerLayout(f.env,'audit-site');
    else if(input.path==='/api/publishers/audit-site/revenue-optimization'&&input.method==='GET')response=await html341ControlsApi.getRevenueOptimization(f.env,'audit-site');
    else throw Error('Unknown fixture route: '+input.path);
    console.log(JSON.stringify({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer()).toString('base64')}));
  } catch(error){console.log(JSON.stringify({error:error.message}));}
}
f.close();
