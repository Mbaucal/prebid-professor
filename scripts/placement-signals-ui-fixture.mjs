/** Actual MAIN position editor and authenticated Worker; local SQLite/R2, no ads. */
import assert from 'node:assert/strict';
import {createInterface} from 'node:readline';
import {build} from 'esbuild';
import {mainAbFixture,MAIN_AB_ORIGIN} from '../tests/support/ab-tests-main-fixture.mjs';
const main=await mainAbFixture({seed:false});
for(const site of ['alpha-site','beta-site']){
 const db=main.f.sqlite;
 db.prepare('INSERT INTO publishers(id,name,domain,gam_path) VALUES(?,?,?,?)').run(site,site==='alpha-site'?'Alpha site':'Beta site',site+'.example.invalid','/123/'+site+'/');
 db.prepare('INSERT INTO publisher_configs(id,publisher_id,config_json) VALUES(?,?,?)').run(site+'-config',site,JSON.stringify({enablePrebid:false,partnerMetadata:{exact:site},runtimeControls:{sticky:{bottomAdUnitId:''},floors:{enabled:false},output:{cleanComments:true}}}));
 db.prepare('INSERT INTO ad_units(id,publisher_id,code,type,size_map_key,sort_order) VALUES(?,?,?,?,?,?)').run(site+'-unit',site,'Billboard','ATF','display',0);
 db.prepare('INSERT INTO size_maps(id,publisher_id,name,map_json) VALUES(?,?,?,?)').run(site+'-map',site,'display',JSON.stringify([{minViewPort:[0,0],sizes:[[300,250]]}]));
 db.prepare('INSERT INTO unit_rules(id,publisher_id,rule_key,rule_json) VALUES(?,?,?,?)').run(site+'-rule',site,'__DEFAULT__',JSON.stringify({timeout:800,refresh:{enabled:false}}));
 const endpoint='/api/publishers/'+site+'/builtin-site-settings',state=await main.json(endpoint);
 const runtime=state.runtimes.find(row=>row.version==='3.28.0');assert(runtime);
 await main.json(endpoint,{method:'POST',body:{action:'version',revision:state.revision,runtime:runtime.pin,allowPreview:true}});
}
const bundle=await build({stdin:{contents:`
 import {createRoot} from 'react-dom/client';import {useState} from 'react';
 import SiteRuntimePanel from './src/components/SiteRuntimePanel';
 import './src/dashboard-styles';
 function Fixture(){const[site,setSite]=useState('alpha-site');return <main style={{maxWidth:1000,margin:'24px auto',padding:16}}>
 <h1>Placement settings verification</h1><nav className="runtime-actions"><button onClick={()=>setSite('alpha-site')}>Alpha site</button><button onClick={()=>setSite('beta-site')}>Beta site</button></nav>
 <SiteRuntimePanel publisherId={site} unitCode="Billboard" view="positions"/></main>}
 createRoot(document.getElementById('root')).render(<Fixture/>);`,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,outdir:'.generated/placement-signals-ui/fixture',jsx:'automatic',format:'iife',minify:true,define:{'process.env.NODE_ENV':'"production"'}});
globalThis.fetch=()=>{throw Error('External traffic forbidden in placement UI fixture');};
console.log(JSON.stringify({ready:true,origin:MAIN_AB_ORIGIN,scope:'Actual MAIN PositionEditor and authenticated MAIN Worker, isolated SQLite/R2; no generated ads executed'}));
for await(const line of createInterface({input:process.stdin})){
 try{
  const input=JSON.parse(line);let response;
  if(input.path==='/')response=new Response('<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="icon" href="data:,"><link rel="stylesheet" href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script></html>',{headers:{'content-type':'text/html'}});
  else if(['/fixture.js','/fixture.css'].includes(input.path)){const ext=input.path.endsWith('.js')?'.js':'.css';response=new Response(bundle.outputFiles.find(file=>file.path.endsWith(ext)).text,{headers:{'content-type':ext==='.js'?'application/javascript':'text/css'}});}
  else response=await main.request(input.path,{method:input.method,body:input.body??undefined});
  console.log(JSON.stringify({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer()).toString('base64')}));
 }catch(error){console.log(JSON.stringify({error:error.message}));}
}
main.close();
