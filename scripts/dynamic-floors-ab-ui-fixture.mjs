// Existing React panels + real A/B store API, with synthetic saved files and strict memory R2 only.
import {createInterface} from 'node:readline';
import {build} from 'esbuild';
import {NEUTRAL_SITE as site} from '../tests/support/neutral-ab-fixtures.mjs';
import {runtime332AbDraft} from '../tests/support/runtime332-ab-fixtures.mjs';
import {syntheticDraft,versionReader} from '../tests/support/ab-synthetic-drafts.mjs';
import {memoryR2} from '../tests/support/memory-r2.mjs';
import {abTestsResponse} from '../worker/experiments/ab-tests-api.mjs';
const drafts=[await runtime332AbDraft({label:'Manual floor control'}),await runtime332AbDraft({label:'Dynamic floor model',enabled:true,endpoint:'https://publisher.example.invalid/floors/model-v1.json'}),await syntheticDraft({siteId:site,note:'Earlier source'})];
const reader=versionReader(drafts),r2=memoryR2(),base='/api/publishers/'+site+'/ab-tests',origin='https://dynamic-floors-ab-qa.example.invalid';
const versions=drafts.map(d=>({id:d.release.id,name:d.release.note,createdAt:'2026-12-07T12:00:00.000Z',runtimeVersion:d.release.runtime.runtimeVersion,prebidVersion:'11.34.0'}));
const bundle=await build({stdin:{contents:`import {createRoot} from 'react-dom/client';import {useState} from 'react';import AbTestsPanel from './src/components/AbTestsPanel';import DebugConsolePanel from './src/components/DebugConsolePanel';import './src/dashboard-styles';
function Fixture(){const[debug,setDebug]=useState(false);return <main style={{maxWidth:1200,margin:'24px auto',padding:16}}><nav><button onClick={()=>setDebug(false)}>Packages</button><button onClick={()=>setDebug(true)}>Diagnostics</button></nav>{debug?<DebugConsolePanel publisherId="${site}" siteName="Synthetic site" domain="publisher.example.invalid"/>:<AbTestsPanel publisherId="${site}" endpoint="${base}"/>}</main>}createRoot(document.getElementById('root')).render(<Fixture/>);`,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,outdir:'.generated/dynamic-floors-ab-ui/fixture',jsx:'automatic',format:'iife',minify:true,define:{'process.env.NODE_ENV':'"production"'}});
console.log(JSON.stringify({ready:true,origin,base,versions:versions.map(v=>v.id),scope:'Actual production-minified React + A/B API; synthetic 3.32 floor OFF/ON saved packages and memory R2; no endpoint fetch, ads or outbound requests'}));
for await(const line of createInterface({input:process.stdin})){
 try{
  const input=JSON.parse(line);let response;
  if(input.path==='/')response=new Response('<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script>',{headers:{'content-type':'text/html'}});
  else if(['/fixture.js','/fixture.css'].includes(input.path)){const ext=input.path.endsWith('.js')?'.js':'.css';response=new Response(bundle.outputFiles.find(f=>f.path.endsWith(ext)).text,{headers:{'content-type':ext==='.js'?'application/javascript':'text/css'}});}
  else if(input.path==='/api/publishers/'+site+'/ad-units')response=Response.json({adUnits:[]});
  else if(input.path==='/api/publishers/'+site+'/bidders')response=Response.json({bidders:[]});
  else if(input.path==='/__qa/inspect')response=Response.json({puts:r2.log.puts.length,objects:r2.objects.size});
  else response=await abTestsResponse(new Request(origin+input.path,{method:input.method||'GET',...(input.body?{headers:{'content-type':'application/json'},body:input.body}:{})}),{bucket:r2.bucket,site,actor:{email:'qa@example.invalid'},base,headers:{},testOnly:true,readVersion:reader.readVersion,listVersions:async()=>versions,current:()=>versions[0].id,defaults:{trafficBPercent:50}});
  if(!(response instanceof Response))throw Error('Unknown fixture request: '+input.path);
  console.log(JSON.stringify({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer()).toString('base64')}));
 }catch(error){console.log(JSON.stringify({error:error.message}));}
}
