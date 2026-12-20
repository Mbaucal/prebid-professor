/** Compile the real controls with stateful synthetic HTTP; no hosted data or ads. */
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {build} from '../tools/node_modules/esbuild/lib/main.js';
const root=resolve(dirname(fileURLToPath(import.meta.url)),'..'),out=resolve(root,'.generated/runtime339-ui');
await mkdir(out,{recursive:true});
const source=String.raw`
import React from 'react';import {createRoot} from 'react-dom/client';
import ContainerLayoutPanel from './src/components/ContainerLayoutPanel';
import PublisherCompatibilityPanel from './src/components/PublisherCompatibilityPanel';
import SupplyChainConsentPanel from './src/components/SupplyChainConsentPanel';
import {defaultContainerLayoutSettings,normalizeContainerLayoutSettings} from './shared/container-layout/settings-v2.mjs';
import {defaultPublisherCompatibility,normalizePublisherCompatibility} from './shared/publisher-compatibility/settings-v2.mjs';
import './src/dashboard-styles';
const units=[{code:'Article',type:'ATF',enabled:true},{code:'SideRight',type:'BTF',enabled:true},{code:'Disabled',type:'BTF',enabled:false}];
const params=new URLSearchParams(location.search),pin={runtimeVersion:'3.38.0',releaseId:'unchanged-saved-package'};
const records={
 'container-layout':{saved:params.has('invalid')?{layoutPolicies:{Article:{centering:'unknown'}}}:null,revision:1,normalizer:normalizeContainerLayoutSettings,defaults:defaultContainerLayoutSettings},
 'publisher-compatibility':{saved:params.has('invalid')?{articleTagsMode:'unknown'}:{...defaultPublisherCompatibility(),enabled:true,keywordSource:'global-binding',units:{Article:{domId:'existing-article',position:'top'}}},revision:1,normalizer:normalizePublisherCompatibility,defaults:defaultPublisherCompatibility},
 'runtime-integrations':{saved:null,revision:1}
};
let mutations=[],requests=[],failure=null,hold=null,loadFailure=params.has('load-error');
const token=record=>String(record.revision).padStart(64,'0');
const consent=()=>({schain:{configured:false,enabled:false,version:'1.0',complete:1,nodes:[]},consent:{mode:'cmp'},consentLifecycle:null});
const payload=kind=>{
 const record=records[kind];if(kind==='runtime-integrations')return {ok:true,revision:token(record),integrations:record.saved??consent(),inheritedFromTemplate:false,consentLifecycleValidationIssue:null,consentGuard:{contextualTestIsStagingOnly:true,contextualTestDisablesDeviceAccess:true,contextualTestDisablesUserSync:true}};
 let settings=record.defaults(),validationIssue=null;try{if(record.saved)settings=record.normalizer(record.saved,units);}catch(error){validationIssue=error.message;}
 return {ok:true,settings,saved:structuredClone(record.saved),validationIssue,adUnits:units,siteGamPath:'/1234/generic/',revision:token(record),changed:false};
};
const response=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json'}});
window.fetch=async(input,options={})=>{
 const url=new URL(typeof input==='string'?input:input.url,location.href),kind=url.pathname.split('/').at(-1),method=options.method??'GET';
 const prefix=params.has('default')?'/api/publishers/generic-fixture/':'/test-api/config-controls/';
 if(url.origin!==location.origin||!Object.hasOwn(records,kind)||url.pathname!==prefix+kind)throw Error('Fixture blocks unexpected HTTP request: '+url.pathname);
 requests.push({path:url.pathname,method});
 if(hold&&hold.kind===kind&&hold.method===method){const current=hold;hold=null;current.started=true;await new Promise(done=>{current.release=done;});}
 await new Promise(done=>setTimeout(done,70));
 if(method==='GET'){if(loadFailure&&kind==='container-layout'){loadFailure=false;return response({error:'Synthetic load failure.'},503);}return response(payload(kind));}
 if(failure&&failure.kind===kind){const code=failure.status;failure=null;if(code===409)records[kind].revision++;return response({error:code===409?'Site settings or ad units changed. Review the latest saved values before saving again.':'Synthetic save failure. Your entered values were kept.'},code);}
 const body=JSON.parse(options.body),record=records[kind];if(body.expectedRevision!==token(record))return response({error:'Site settings changed. Reload before saving.'},409);
 if(method==='DELETE'&&kind==='container-layout')record.saved=null;
 else if(method==='PUT')try{record.saved=kind==='runtime-integrations'?{...consent(),schain:{...consent().schain,...body.schain},consent:body.consent,consentLifecycle:body.consentLifecycle}:record.normalizer(body.settings,units);}catch(error){return response({error:error.message},422);}
 else return response({error:'Method not allowed.'},405);
 record.revision++;mutations.push({kind,method,saved:structuredClone(record.saved)});return response({...payload(kind),changed:true});
};
window.__ui339={snapshot:()=>({saved:Object.fromEntries(Object.entries(records).map(([kind,r])=>[kind,structuredClone(r.saved)])),mutations:structuredClone(mutations),requests:structuredClone(requests),pin}),failNext:(kind,status)=>{failure={kind,status};},hold:(kind,method)=>{hold={kind,method,started:false,release:null};window.__ui339hold=hold;}};
const endpoint=kind=>params.has('default')?undefined:'/test-api/config-controls/'+kind;
createRoot(document.getElementById('root')).render(<main style={{maxWidth:1240,margin:'0 auto',padding:20}}><h1>3.39.0 settings · local QA</h1><section className="runtime-controls-page"><ContainerLayoutPanel publisherId="generic-fixture" endpoint={endpoint('container-layout')}/><PublisherCompatibilityPanel publisherId="generic-fixture" endpoint={endpoint('publisher-compatibility')}/><SupplyChainConsentPanel publisherId="generic-fixture" endpoint={endpoint('runtime-integrations')}/></section></main>);
`;
await build({absWorkingDir:root,stdin:{contents:source,resolveDir:root,sourcefile:'runtime339-ui.tsx',loader:'tsx'},bundle:true,format:'esm',target:'es2022',outfile:resolve(out,'bundle.js'),jsx:'automatic',logLevel:'silent',loader:{'.svg':'dataurl','.woff2':'dataurl','.woff':'dataurl','.png':'dataurl'}});
await writeFile(resolve(out,'index.html'),'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>3.39.0 settings local QA</title><link rel="stylesheet" href="./bundle.css"></head><body><div id="root"></div><script type="module" src="./bundle.js"></script></body></html>\n');
console.log(JSON.stringify({directory:out}));
