/** Real version-specific React adapter and frozen A/B loader around independent native candidates. */
import assert from 'node:assert/strict';
import {readFile,mkdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {AB_LOADER_CONFIG_SCHEMA,AB_LOADER_VERSION,renderAbLoader} from '../worker/experiments/ab-loader-1.5.0.mjs';
import registry from '../worker/experiments/ab-loader-registry.json' with {type:'json'};
const root=resolve(import.meta.dirname,'..'),folder=resolve(process.argv[2]??''),manifest=JSON.parse(await readFile(resolve(folder,'manifest.json'),'utf8'));
assert(['independent-unregistered-managed-monetization-qa','independent-managed-monetization-qa'].includes(manifest.kind));
const {buildIntegrationKit}=await import(['3.36.0','3.36.1'].includes(manifest.runtimeVersion)?'../shared/integration-kit-v3/build.mjs':'../shared/integration-kit-v2/build.mjs');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),files=buildIntegrationKit({format:'react',units:[{id:'P1'}],siteName:'Independent native React A/B QA',prebidUrl:'../../prebid.js',prebidVersion:'11.34.0'}),out=resolve(folder,'react-ab');
if(manifest.registered){for(const component of manifest.registration.kitComponents)assert.equal(sha(await readFile(resolve(root,component.path))),component.sha256,'React proof must use the registered exact helper bytes.');}
await mkdir(out,{recursive:true});const hashes={};async function put(path,bytes){await mkdir(dirname(resolve(out,path)),{recursive:true});await writeFile(resolve(out,path),bytes,{flag:'wx'});hashes[path]=sha(bytes);}
for(const[path,bytes]of Object.entries(files))await put(path,bytes);
const entry=String.raw`import React,{Activity,StrictMode,startTransition,useLayoutEffect,useMemo,useState}from'react';
import{createRoot}from'react-dom/client';import{flushSync}from'react-dom';import{AdRuntimeProvider,AdSlot}from'./integration/react/AdRuntime';
window.__reactState={errors:[],statuses:[]};
function App(){const[route,setRoute]=useState('A'),[ready,setReady]=useState(false),[promo,setPromo]=useState(false);const keywords=useMemo(()=>({route_name:route,control_mode:promo?'promo':'regular'}),[route,promo]);
useLayoutEffect(()=>{window.__reactApi={getState:()=>({route,ready,promo}),ready:value=>flushSync(()=>setReady(value)),navigate:value=>startTransition(()=>setRoute(value)),promo:value=>flushSync(()=>setPromo(value)),unmount:()=>flushSync(()=>window.__reactRoot.unmount())};});
return <AdRuntimeProvider runtimeUrl="/ads.js" prebidUrl="/prebid.js" prebidVersion="11.34.0" pageKey={route} keywords={keywords} signalsReady={ready}
onError={error=>__reactState.errors.push(error.message)}onStatus={status=>{if(__reactState.statuses.length<100)__reactState.statuses.push(status);}}>
<h1>Native React A/B QA</h1><p>{route}</p><Activity mode={route==='A'?'visible':'hidden'}><section data-route="A"><AdSlot id="P1"style={{width:300,minHeight:250}}/></section></Activity><Activity mode={route==='B'?'visible':'hidden'}><section data-route="B"><AdSlot id="P1"style={{width:300,minHeight:250}}/></section></Activity></AdRuntimeProvider>;}
window.__reactRoot=createRoot(document.getElementById('app'));__reactRoot.render(<StrictMode><App/></StrictMode>);`;
await put('entry.tsx',entry);
// Resolve locked dependencies from this worktree, not the artifact directory.
const built=await build({stdin:{contents:entry,resolveDir:out,sourcefile:'entry.tsx',loader:'tsx'},write:false,bundle:true,platform:'browser',format:'iife',jsx:'automatic',nodePaths:[resolve(root,'node_modules')],define:{'process.env.NODE_ENV':'"development"'},logLevel:'silent'});await put('react-client.js',built.outputFiles[0].contents);
for(const program of ['ads.js','ads.min.js']){
 const prefix=program==='ads.js'?'readable':'minified';
 const arm=async(side,variant)=>{const source=await readFile(resolve(folder,variant,program)),path='r/qa-'+side.toLowerCase()+'/ads.js';await put(prefix+'/'+path,source);return{release:'qa-'+side.toLowerCase(),name:side,runtimeVersion:manifest.runtimeVersion??'3.35.0',path,sha256:sha(source),integrity:'sha384-'+createHash('sha384').update(source).digest('base64')};};
 const config={schema:AB_LOADER_CONFIG_SCHEMA,id:'abx-'+'e'.repeat(64),site:'managed-monetization-qa',testId:'managed_native_335',name:'Independent native React cache comparison',trafficBPercent:100,arms:{A:await arm('A','cache-off'),B:await arm('B','cache-on')},loader:{version:AB_LOADER_VERSION,sha256:registry[AB_LOADER_VERSION].sha256}};
 await put(prefix+'/ads.js',renderAbLoader(config));
}
await put('manifest.json',JSON.stringify({schemaVersion:1,kind:'independent-react-ab-native-qa',registered:manifest.registered,productionReady:false,react:JSON.parse(await readFile(resolve(root,'node_modules/react/package.json'),'utf8')).version,loaderVersion:AB_LOADER_VERSION,loaderSha256:registry[AB_LOADER_VERSION].sha256,sourceSha256:manifest.source.codeSha256,lockfileSha256:sha(await readFile(resolve(root,'package-lock.json'))),files:hashes},null,2)+'\n');
console.log(JSON.stringify({out,registered:false,productionReady:false,loader:AB_LOADER_VERSION,files:Object.keys(hashes).length}));
