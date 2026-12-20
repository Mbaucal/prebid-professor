/** Local synthetic UI fixture. No publisher pages, ad libraries or live APIs. */
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';

const root=resolve(dirname(fileURLToPath(import.meta.url)),'..');
const out=resolve(root,'.generated/publisher-compatibility-ui');
await mkdir(out,{recursive:true});
const source=String.raw`
import React from 'react';
import {createRoot} from 'react-dom/client';
import PublisherCompatibilityPanel from './src/components/PublisherCompatibilityPanel';
import {defaultPublisherCompatibility,normalizePublisherCompatibility} from './shared/publisher-compatibility/settings-v2.mjs';
import './src/styles.css';
import './src/runtime-controls.css';
import './src/app-layout.css';
const codes=['Billboard','Billboard_M','P1','P2','P3','P4','P5','P6','P7','P8','Branding_L','Branding_R','Sticky','Sticky_M','InFeed_1','InFeed_2','InFeed_3','InFeed_4','InFeed_5','InText_1','InText_2','InText_3','InText_4','InText_5','InText_6','Under_Article','Footer','Draft_Example'];
const units=codes.map((code,index)=>({code,type:index===27?'DRAFT':index<2||code==='Sticky'?'ATF':'BTF',enabled:index!==27}));
let saved=new URLSearchParams(location.search).has('empty')?defaultPublisherCompatibility():{
  ...defaultPublisherCompatibility(),enabled:true,keywordSource:'global-binding',duplicateDomIds:'visible-only',sendPosition:true,legacyRefreshBucket:true,
  units:{Billboard:{domId:'div-gpt-ad-Billboard',gamCode:'Novosti_Billboard',position:'billboard'},Sticky:{domId:'div-gpt-ad-Sticky',gamPath:'/123456/Novosti.rs/Sticky',position:'sticky'}}
};
let revision=1,nextFailure=null,mutations=[];
const token=()=>String(revision).padStart(64,'0');
const payload=()=>({ok:true,settings:structuredClone(saved),saved:structuredClone(saved),validationIssue:null,
  siteGamPath:'/123456/Novosti.rs/',adUnits:units,revision:token(),changed:false,requiredScriptVersion:'3.37.3'});
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
window.fetch=async (input,options={})=>{
  const url=new URL(typeof input==='string'?input:input.url,location.href);
  if(url.origin!==location.origin||url.pathname!=='/api/publishers/novosti-fixture/publisher-compatibility')throw Error('Fixture blocks all other fetch requests.');
  await new Promise(done=>setTimeout(done,100));
  if(!options.method||options.method==='GET')return response(payload());
  if(options.method!=='PUT')return response({error:'Method not allowed.'},405);
  if(nextFailure){const reason=nextFailure;nextFailure=null;if(reason===409)revision++;return response({error:reason===409?'Site settings or ad units changed. Review the latest saved values before saving again.':'Synthetic save failure. Your entered values were kept.'},reason);}
  const body=JSON.parse(options.body);
  if(body.expectedRevision!==token())return response({error:'Site settings or ad units changed. Review the latest saved values before saving again.'},409);
  try{saved=normalizePublisherCompatibility(body.settings,units);}catch(error){return response({error:error.message},422);}
  revision++;mutations.push(structuredClone(saved));return response({...payload(),changed:true});
};
window.__publisherCompatibilityFixture={getSnapshot:()=>({saved:structuredClone(saved),revision:token(),mutations:structuredClone(mutations)}),failNext:status=>{nextFailure=status;}};
createRoot(document.getElementById('root')).render(<main style={{maxWidth:1240,margin:'0 auto',padding:20}}>
  <div className="runtime-controls-card"><h1>Novosti publisher integration · local QA</h1><p>28 synthetic positions. No ad network or live API requests. Use ?empty=1 for disabled defaults.</p>
    <div className="runtime-controls-actions"><button className="button secondary" onClick={()=>{nextFailure=500;}}>Fail next save</button><button className="button secondary" onClick={()=>{nextFailure=409;}}>Conflict on next save</button></div>
  </div><section className="runtime-controls-page"><PublisherCompatibilityPanel publisherId="novosti-fixture"/></section>
</main>);
`;
await build({absWorkingDir:root,stdin:{contents:source,resolveDir:root,sourcefile:'publisher-compatibility-ui.tsx',loader:'tsx'},
  bundle:true,format:'esm',target:'es2022',outfile:resolve(out,'bundle.js'),jsx:'automatic',logLevel:'silent'});
await writeFile(resolve(out,'index.html'),'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Publisher integration local QA</title><link rel="stylesheet" href="./bundle.css"></head><body><div id="root"></div><script type="module" src="./bundle.js"></script></body></html>\n');
console.log(JSON.stringify({directory:out,url:'http://127.0.0.1:4187/',serve:`python3 -m http.server 4187 --bind 127.0.0.1 --directory ${out}`}));
