/** Actual layout form, synthetic stateful HTTP responses, no ad libraries. */
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from 'esbuild';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),out=resolve(root,'.generated/container-layout-ui3374');await mkdir(out,{recursive:true});
const source=String.raw`
import React from 'react';import {createRoot} from 'react-dom/client';
import ContainerLayoutPanel from './src/components/ContainerLayoutPanel';
import {defaultContainerLayoutSettings,normalizeContainerLayoutSettings} from './shared/container-layout/settings-v2.mjs';
import './src/styles.css';import './src/runtime-controls.css';import './src/app-layout.css';
const units=[{code:'Article',type:'ATF',enabled:true},{code:'SideRight',type:'BTF',enabled:true},{code:'Disabled',type:'BTF',enabled:false}];
const params=new URLSearchParams(location.search),pin={runtimeId:'ad-runtime-3.37.3',runtimeVersion:'3.37.3'};
let saved=params.has('invalid')?{containerRecovery:null,layoutPolicies:{}}:null,revision=1,nextFailure=null,loadFailure=params.has('load-error'),mutations=[],hold=null,mutationHold=null;
const token=()=>String(revision).padStart(64,'0');
const payload=()=>{let settings=defaultContainerLayoutSettings(),validationIssue=null;try{if(saved)settings=normalizeContainerLayoutSettings(saved,units);}catch(error){validationIssue=error.message;}
 return {ok:true,settings,saved:structuredClone(saved),validationIssue,adUnits:units,revision:token(),changed:false,requiredScriptVersion:'3.37.4'};};
const response=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
window.fetch=async(input,options={})=>{
 const url=new URL(typeof input==='string'?input:input.url,location.href);
 if(url.origin!==location.origin||url.pathname!=='/api/publishers/generic-fixture/container-layout')throw Error('Fixture blocks other API requests.');
 const method=options.method||'GET';
 if(method==='GET'&&hold){const current=hold;hold=null;current.started=true;await new Promise(done=>{current.release=done;});}
 if(method!=='GET'&&mutationHold){const current=mutationHold;mutationHold=null;current.started=true;await new Promise(done=>{current.release=done;});}
 await new Promise(done=>setTimeout(done,100));
 if(method==='GET'){if(loadFailure){loadFailure=false;return response({error:'Synthetic load failure.'},503);}return response(payload());}
 if(nextFailure){const code=nextFailure;nextFailure=null;if(code===409)revision++;return response({error:code===409?'Site settings or ad units changed. Review the latest saved values before saving again.':'Synthetic save failure. Your entered values were kept.'},code);}
 const body=JSON.parse(options.body);if(body.expectedRevision!==token())return response({error:'Site settings changed. Reload before saving.'},409);
 if(method==='PUT'){try{saved=normalizeContainerLayoutSettings(body.settings,units);}catch(error){return response({error:error.message},422);}}
 else if(method==='DELETE')saved=null;else return response({error:'Method not allowed.'},405);
 revision++;mutations.push({method,saved:structuredClone(saved)});return response({...payload(),changed:true});
};
window.__layoutFixture={snapshot:()=>({saved:structuredClone(saved),revision:token(),mutations:structuredClone(mutations),pin}),failNext:code=>{nextFailure=code;},holdGet:()=>{hold={started:false,release:null};window.__layoutGetHold=hold;},holdMutation:()=>{mutationHold={started:false,release:null};window.__layoutMutationHold=mutationHold;}};
createRoot(document.getElementById('root')).render(<main style={{maxWidth:1240,margin:'0 auto',padding:20}}><h1>Container layout · local QA</h1><section className="runtime-controls-page"><ContainerLayoutPanel publisherId="generic-fixture"/></section></main>);
`;
await build({absWorkingDir:root,stdin:{contents:source,resolveDir:root,sourcefile:'container-layout-ui3374.tsx',loader:'tsx'},bundle:true,format:'esm',target:'es2022',outfile:resolve(out,'bundle.js'),jsx:'automatic',logLevel:'silent'});
await writeFile(resolve(out,'index.html'),'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Container layout local QA</title><link rel="stylesheet" href="./bundle.css"></head><body><div id="root"></div><script type="module" src="./bundle.js"></script></body></html>\n');
console.log(JSON.stringify({directory:out}));
