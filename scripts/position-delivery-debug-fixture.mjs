/** Existing Debug Console only, with synthetic API responses and an offline publisher page. */
import {createInterface} from 'node:readline';
import {build} from 'esbuild';
const origin='https://position-debug.example.invalid',site='position-debug';
const units=['Billboard','P1'].map((code,index)=>({id:'unit-'+index,publisherId:site,code,type:index?'BTF':'ATF',enabled:true,sortOrder:index,sizeMapKey:'display'}));
const bidders=['openx','criteo'].map((bidder,index)=>({id:'bidder-'+index,publisherId:site,bidder,enabled:true,params:{unit:'synthetic-unit'}}));
const bundle=await build({stdin:{contents:`import {createRoot} from 'react-dom/client';import DebugConsolePanel from './src/components/DebugConsolePanel';import './src/dashboard-styles';createRoot(document.getElementById('root')).render(<main style={{maxWidth:1200,margin:'24px auto',padding:16}}><DebugConsolePanel publisherId="${site}" siteName="Synthetic publisher" domain="publisher.example.invalid"/></main>);`,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,outdir:'.generated/position-delivery-debug-evidence/fixture',jsx:'automatic',format:'iife',minify:true,define:{'process.env.NODE_ENV':'"production"'}});
console.log(JSON.stringify({ready:true,origin,site,scope:'Actual Debug Console React; synthetic GET responses and offline publisher diagnostics; no live demand or writes'}));
for await(const line of createInterface({input:process.stdin})){
 try{
  const input=JSON.parse(line);let response;
  if(input.path==='/')response=new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script></html>',{headers:{'content-type':'text/html'}});
  else if(input.path==='/publisher-fixture')response=new Response('<!doctype html><html lang="en"><meta charset="utf-8"><title>Offline publisher diagnostics</title><div id="Billboard"></div><div id="P1"></div></html>',{headers:{'content-type':'text/html'}});
  else if(['/fixture.js','/fixture.css'].includes(input.path)){const extension=input.path.endsWith('.js')?'.js':'.css';response=new Response(bundle.outputFiles.find(file=>file.path.endsWith(extension)).text,{headers:{'content-type':extension==='.js'?'application/javascript':'text/css'}});}
  else if(input.path==='/api/publishers/'+site+'/ad-units')response=Response.json({adUnits:units});
  else if(input.path==='/api/publishers/'+site+'/bidders')response=Response.json({bidders});
  else response=Response.json({error:'Unknown offline fixture request.'},{status:404});
  console.log(JSON.stringify({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer()).toString('base64')}));
 }catch(error){console.log(JSON.stringify({error:error.message}));}
}
