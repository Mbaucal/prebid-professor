// Real minified setup/builds React + existing service/HTTP adapters with SQLite.
// DEV catalog is explicitly local; this never qualifies native artifact serving.
import {createInterface} from 'node:readline';
import {build} from 'esbuild';
import {adminAuditStore} from '../tests/support/admin-audit-store.mjs';
import {runtimeCatalog} from '../worker/test-workspace/runtime-catalog.mjs';
import {runtimeReleaseHistory} from '../worker/runtime/runtime-release-history.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {siteRuntimeResponse} from '../worker/site-runtime/service.mjs';
import {listPrebidBuilds,activatePrebidBuild} from '../worker/prebid-builds.ts';
const origin='https://html3412-platform.fixture.invalid',base='/api/publishers/audit-site',savedCatalog=runtimeCatalog.slice(),savedHistory=runtimeReleaseHistory.slice();
const selectedVersion=process.env.TESSERA_SETUP_UI_VERSION??'3.41.2';
if(!['3.41.2','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4'].includes(selectedVersion))throw Error('Use an explicitly reviewed setup UI version.');
const descriptor=runtimeCatalog.find(row=>row.version===selectedVersion);if(!descriptor)throw Error('Prepare the exact selected HTML catalog first.');
const f=adminAuditStore({config:{enablePrebid:false,userSync:false}}),gets=[];
try{
 runtimeCatalog.splice(0,runtimeCatalog.length,...savedCatalog.filter(row=>row.id!==descriptor.id),descriptor);runtimeReleaseHistory.splice(0,runtimeReleaseHistory.length,...savedHistory.filter(row=>row.id!==descriptor.id),{...descriptor,title:'Controlled HTML 3.41 intent fixture',date:'2026-12-21',changes:['Controlled caller/UI validation; no release proof.']});
 const config=f.readConfig();config.builtinRuntimeSelection={schemaVersion:2,runtime:pinRuntime(descriptor,{allowPreview:true}),prebid:null,requestedPrebidBuildId:'saved-A'};config.runtimeControls.floors={enabled:false,currency:'EUR',hardFloor:0.04};config.keep={branding:{center:false},articleTags:['a','b']};f.writeConfig(config);
 const key='publishers/audit-site/prebid-builds/current-B/prebid.js';f.sqlite.prepare("UPDATE prebid_builds SET id='current-B',file_key=?").run(key);f.objects.set(key,f.objects.get('audit/prebid.js'));f.metadata.set(key,f.metadata.get('audit/prebid.js'));
 const get=f.env.BUILDS.get.bind(f.env.BUILDS);f.env.BUILDS.get=async key=>{gets.push(key);return get(key);};f.env.BUILDS.head=async key=>f.objects.has(key)?{size:f.objects.get(key).length,customMetadata:f.metadata.get(key)}:null;
 globalThis.fetch=()=>{throw Error('No outbound requests');};
 const compiled=await build({stdin:{contents:`import{createRoot}from'react-dom/client';import{useState}from'react';import ScriptSetupPanel from'./src/components/ScriptSetupPanel';import PrebidBuildsPanel from'./src/components/PrebidBuildsPanel';import'./src/dashboard-styles';function App(){const[tab,setTab]=useState('setup');return <main style={{maxWidth:1200,height:'100%',overflow:'auto',margin:'0 auto'}}><nav><button onClick={()=>setTab('setup')}>Setup view</button><button onClick={()=>setTab('builds')}>Builds view</button></nav>{tab==='setup'?<ScriptSetupPanel publisherId="audit-site" preserveChoicesOnReload onContinue={()=>{}}/>:<PrebidBuildsPanel publisherId="audit-site" siteName="Synthetic UI site"/>}</main>}createRoot(document.getElementById('root')).render(<App/>);`,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,outdir:'.generated/html3412-platform-ui/fixture',jsx:'automatic',format:'iife',minify:true,define:{'process.env.NODE_ENV':'"production"'}});
 console.log(JSON.stringify({ready:true,origin,base,scope:'Local selected catalog; actual minified React + service/HTTP/SQLite. Synthetic SDK metadata is setup proof only, not native artifact serving proof.'}));
 for await(const line of createInterface({input:process.stdin})){
  try{const input=JSON.parse(line);let response;
   if(input.path==='/')response=new Response('<!doctype html><html><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script></html>',{headers:{'content-type':'text/html'}});
   else if(['/fixture.js','/fixture.css'].includes(input.path)){const ext=input.path.endsWith('.js')?'.js':'.css';response=new Response(compiled.outputFiles.find(file=>file.path.endsWith(ext)).text,{headers:{'content-type':ext==='.js'?'application/javascript':'text/css'}});}
   else if(input.path==='/__fixture/state')response=Response.json({config:f.readConfig(),gets,puts:f.log.puts,builds:f.sqlite.prepare('SELECT id,status FROM prebid_builds ORDER BY id').all()});
   else if(input.path===base+'/builtin-site-settings')response=await siteRuntimeResponse(new Request(origin+input.path,{method:input.method,...(input.body?{headers:{'content-type':'application/json'},body:input.body}:{})}),f.env,'audit-site','fixture@example.invalid',{testOnly:true});
   else if(input.path===base+'/bidders')response=Response.json({bidders:f.sqlite.prepare('SELECT * FROM bidders').all().map(row=>({...row,enabled:!!row.enabled,params:JSON.parse(row.params_json)}))});
   else if(input.path===base+'/prebid-builds'&&input.method==='GET')response=await listPrebidBuilds(f.env,'audit-site');
   else if(input.path===base+'/prebid-builds/current-B/activate')response=await activatePrebidBuild(new Request(origin+input.path,{method:'POST'}),f.env,'audit-site','current-B');
   else throw Error('Unknown fixture route: '+input.path);
   console.log(JSON.stringify({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer()).toString('base64')}));
  }catch(error){console.log(JSON.stringify({error:error.message}));}
 }
}finally{runtimeCatalog.splice(0,runtimeCatalog.length,...savedCatalog);runtimeReleaseHistory.splice(0,runtimeReleaseHistory.length,...savedHistory);f.close();}
