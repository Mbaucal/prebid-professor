/** Actual generated React kit + locked development React. No network or ad request. */
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {buildIntegrationKit} from '../shared/integration-kit/build.mjs';

const args=process.argv.slice(2),at=args.indexOf('--out');
const output=resolve(at>=0?args[at+1]:'.generated/react-integration-fixture');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const files=buildIntegrationKit({format:'react',units:[{id:'P1'}],siteName:'Controlled React integration fixture'});
const generated={};
for(const [name,bytes] of Object.entries(files)){
 const path=resolve(output,name);await mkdir(dirname(path),{recursive:true});await writeFile(path,bytes);
 generated[name]={sha256:sha(bytes),byteSize:bytes.byteLength};
}
const entry=`import React,{StrictMode,useLayoutEffect,useMemo,useState}from'react';
import{createRoot}from'react-dom/client';import{flushSync}from'react-dom';
import{AdRuntimeProvider,AdSlot}from'./integration/react/AdRuntime';
const options=window.__REACT_KIT_OPTIONS||{};
const errors=[];
let root;
function App(){
 const[pageKey,setPageKey]=useState(options.pageKey||'A');
 const[ready,setReady]=useState(options.initialReady===true);
 const[mode,setMode]=useState(options.initialMode||'promo');
 const[shown,setShown]=useState(true);
 const[providerEpoch,setProviderEpoch]=useState(0);
 const keywords=useMemo(()=>({[options.signalKey||'control_mode']:mode,route_name:pageKey,category:pageKey}),[mode,pageKey]);
 useLayoutEffect(()=>{window.__REACT_KIT_TEST={errors,
  setReady:value=>flushSync(()=>setReady(value)),
  setMode:value=>flushSync(()=>setMode(value)),
  navigate:value=>flushSync(()=>setPageKey(value)),
  rapidNavigate:values=>{for(const value of values)flushSync(()=>setPageKey(value));},
  showSlot:value=>flushSync(()=>setShown(value)),
  remount:next=>flushSync(()=>{if(next&&typeof next.ready==='boolean')setReady(next.ready);if(next&&next.mode)setMode(next.mode);if(next&&next.pageKey)setPageKey(next.pageKey);setShown(true);setProviderEpoch(value=>value+1);}),
  unmount:()=>flushSync(()=>root.unmount()),
  getState:()=>({pageKey,ready,mode,shown,providerEpoch})
 };});
 return <AdRuntimeProvider key={providerEpoch} runtimeUrl={options.runtimeUrl||'/ads.js'}pageKey={pageKey}
  keywords={keywords}signalsReady={ready}onError={error=>{if(errors.length<50)errors.push(error.message);}}>
  <main data-route={pageKey}><h1>Controlled React integration fixture</h1>
   {shown?<AdSlot id={options.positionId||'P1'}/>:null}
  </main>
 </AdRuntimeProvider>;
}
root=createRoot(document.getElementById('app'));
root.render(<StrictMode><App/></StrictMode>);
`;
await writeFile(resolve(output,'entry.tsx'),entry);
const result=await build({entryPoints:[resolve(output,'entry.tsx')],bundle:true,write:false,jsx:'automatic',format:'iife',minify:false,
 define:{'process.env.NODE_ENV':'"development"'},logLevel:'silent'});
const bundle=result.outputFiles[0].contents;await writeFile(resolve(output,'bundle.js'),bundle);
const react=JSON.parse(await readFile('node_modules/react/package.json','utf8'));
const reactDom=JSON.parse(await readFile('node_modules/react-dom/package.json','utf8'));
const html='<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport"content="width=device-width,initial-scale=1"></head><body><div id="app"></div><script src="./bundle.js"></script></body></html>\n';
await writeFile(resolve(output,'index.html'),html);
const manifest={schemaVersion:1,scope:'Actual generated React kit with locked development React/StrictMode; serve only with intercepted synthetic GPT/GAM.',react:react.version,reactDom:reactDom.version,nodeEnv:'development',strictMode:true,
 generatedKit:generated,bundle:{file:'bundle.js',sha256:sha(bundle),byteSize:bundle.byteLength},html:{file:'index.html',sha256:sha(html)},
 controls:'window.__REACT_KIT_TEST',options:'window.__REACT_KIT_OPTIONS',networkPassThrough:0};
await writeFile(resolve(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');
console.log(JSON.stringify({output,react:react.version,reactDom:reactDom.version,strictMode:true,bundleSha256:manifest.bundle.sha256,generatedFiles:Object.keys(generated).length}));
