/** Actual generated kit + locked React/SSR/Activity; controlled ad API, no demand. */
import assert from 'node:assert/strict';
import {mkdir,writeFile,readFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {createHash} from 'node:crypto';
import {createRequire} from 'node:module';
import {build} from 'esbuild';
import {buildIntegrationKit} from '../shared/integration-kit-v2/build.mjs';
import {buildIntegrationKit as oldKit} from '../shared/integration-kit/build.mjs';
const root=resolve(import.meta.dirname,'..'),out=resolve(root,'.generated/integration-kit-v2-browser');
const require=createRequire(import.meta.url),React=require('react'),server=require('react-dom/server');
const sha=value=>createHash('sha256').update(value).digest('hex');
await mkdir(out,{recursive:true});
const entry=String.raw`import React,{Activity,StrictMode,startTransition,useLayoutEffect,useMemo,useState}from'react';
import{hydrateRoot}from'react-dom/client';import{flushSync}from'react-dom';
import{AdRuntimeProvider,AdSlot}from'./integration/react/AdRuntime';
export function App(){
 const[route,setRoute]=useState('A'),[ready,setReady]=useState(false),[shown,setShown]=useState(true);
 const keywords=useMemo(()=>({category:route,ad_mode:'promo'}),[route]);
 const state=window.__KIT_FRAMEWORK_STATE;
 useLayoutEffect(()=>{window.__KIT_FRAMEWORK_TEST={
  navigate:value=>startTransition(()=>setRoute(value)),ready:value=>flushSync(()=>setReady(value)),
  show:value=>flushSync(()=>setShown(value)),unmount:()=>flushSync(()=>window.__KIT_ROOT.unmount()),
  status:value=>window.__AD_API.status(value),getState:()=>({route,ready,shown})};});
 return <AdRuntimeProvider runtimeUrl="/ads.js"pageKey={route}keywords={keywords}signalsReady={ready}
  onError={error=>{if(state.errors.length<50)state.errors.push(error.message);}}
  onStatus={status=>{if(state.statuses.length<100)state.statuses.push(status);}}>
  <h1>Controlled React integration</h1><p data-active-route>{route}</p>
  <Activity mode={route==='A'?'visible':'hidden'}><section data-route="A"><h2>Route A</h2>{shown?<AdSlot id="P1"/>:null}</section></Activity>
  <Activity mode={route==='B'?'visible':'hidden'}><section data-route="B"><h2>Route B</h2>{shown?<AdSlot id="P1"/>:null}</section></Activity>
 </AdRuntimeProvider>;
}
window.__KIT_FRAMEWORK_STATE={errors:[],statuses:[],hydration:[]};
window.__KIT_ROOT=hydrateRoot(document.getElementById('app'),<StrictMode><App/></StrictMode>,{onRecoverableError:error=>window.__KIT_FRAMEWORK_STATE.hydration.push(error.message)});
`;
const controlledApi=String.raw`(()=>{const subscribers=new Set(),records=new Map();let current=null,serial=0;
const stats={begun:0,registered:0,disposed:0,signals:[],status:{phase:'signals-pending',waitingMs:0,stalled:false}};
function active(page){return page===current;}
function emit(){const value={...stats.status,pageEpoch:serial,resources:{activePages:current?1:0,activeSlots:records.size},totals:{registered:stats.registered,disposed:stats.disposed,requests:0}};queueMicrotask(()=>{for(const callback of subscribers)callback(value);});}
const api={protocol:'managed-display-v1',beginPage(context){for(const handle of records.keys()){records.delete(handle);stats.disposed++;}current={key:context.key};serial++;stats.begun++;stats.signals.push({ready:context.signalsReady,keywords:context.keywords});stats.status.phase=context.signalsReady?'ready':'signals-pending';emit();return current;},
setSignals(page,value){if(!active(page))return false;stats.signals.push({ready:value.signalsReady,keywords:value.keywords});stats.status.phase=value.signalsReady?'ready':'signals-pending';emit();return true;},
registerSlot(page,{id,element}){if(!active(page)||window.__FORCE_NULL_SLOT)return null;if(element.id!==id||document.getElementById(id)!==element||[...document.querySelectorAll('[id]')].filter(node=>node.id===id).length!==1)throw Error('Duplicate or missing configured ID.');const handle={};records.set(handle,{id,element,page});stats.registered++;emit();return handle;},
disposeSlot(handle){if(!records.has(handle))return false;records.delete(handle);stats.disposed++;emit();return true;},
disposePage(page){if(!active(page))return false;for(const handle of records.keys()){records.delete(handle);stats.disposed++;}current=null;emit();return true;},
subscribeStatus(callback){subscribers.add(callback);emit();return()=>subscribers.delete(callback);},inspect(){return{phase:stats.status.phase,pageEpoch:serial,resources:{activeSlots:records.size,subscribers:subscribers.size},totals:{...stats},activePage:current?.key??null}}};
window.adRuntime=api;window.__AD_API={...api,status(value){stats.status={...stats.status,...value};emit();}};})();`;
const manifests=[];
for(const [name,generator]of[['before',oldKit],['after',buildIntegrationKit]]){
 const folder=resolve(out,name);await mkdir(folder,{recursive:true});
 const files=generator({format:'react',units:[{id:'P1'}],siteName:'Controlled framework fixture'}),hashes={};
 for(const [file,bytes]of Object.entries(files)){const target=resolve(folder,file);await mkdir(dirname(target),{recursive:true});await writeFile(target,bytes);hashes[file]=sha(bytes);}
 await writeFile(resolve(folder,'entry.tsx'),entry);
 const bundle=await build({entryPoints:[resolve(folder,'entry.tsx')],write:false,bundle:true,platform:'browser',format:'iife',jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},logLevel:'silent'});
 await writeFile(resolve(folder,'bundle.js'),bundle.outputFiles[0].contents);
 // The SSR component uses exactly the generated provider and slot source.
 const module=await build({entryPoints:[resolve(folder,'integration/react/AdRuntime.tsx')],write:false,bundle:true,platform:'node',format:'cjs',external:['react','react/jsx-runtime'],jsx:'automatic',define:{'process.env.NODE_ENV':'"development"'},logLevel:'silent'});
 const target={exports:{}};Function('require','module','exports',module.outputFiles[0].text)(require,target,target.exports);
 const{AdRuntimeProvider,AdSlot}=target.exports;
 const app=React.createElement(React.StrictMode,null,React.createElement(AdRuntimeProvider,{runtimeUrl:'/ads.js',pageKey:'A',keywords:{category:'A',ad_mode:'promo'},signalsReady:false},
  React.createElement('h1',null,'Controlled React integration'),React.createElement('p',{'data-active-route':true},'A'),
  React.createElement(React.Activity,{mode:'visible'},React.createElement('section',{'data-route':'A'},React.createElement('h2',null,'Route A'),React.createElement(AdSlot,{id:'P1'}))),
  React.createElement(React.Activity,{mode:'hidden'},React.createElement('section',{'data-route':'B'},React.createElement('h2',null,'Route B'),React.createElement(AdSlot,{id:'P1'})))));
 const markup=server.renderToString(app);
 let outsideError=null;try{server.renderToString(React.createElement(AdSlot,{id:'P1'}));}catch(error){outsideError=error.message;}
 if(name==='after'){assert(!markup.includes('id="P1"'));assert(markup.includes('data-ad-position="P1"'));assert.match(outsideError,/inside AdRuntimeProvider/);}
 const html='<!doctype html><html><head><meta charset="utf-8"><meta name="viewport"content="width=device-width,initial-scale=1"><style>body{font:16px sans-serif;margin:24px}.wrapperAd{min-height:250px;width:300px;max-width:100%;border:1px dashed #888}</style></head><body><div id="app">'+markup+'</div><script>'+controlledApi+'</script><script src="./bundle.js"></script></body></html>';
 await writeFile(resolve(folder,'index.html'),html);manifests.push({name,sourceHashes:hashes,ssrSha256:sha(markup),bundleSha256:sha(bundle.outputFiles[0].contents),outsideError});
}
const react=JSON.parse(await readFile(resolve(root,'node_modules/react/package.json'),'utf8'));
await writeFile(resolve(out,'manifest.json'),JSON.stringify({scope:'Actual generated adapters and locked React SSR/hydration/StrictMode/Activity/startTransition; controlled ad API, not native GPT qualification.',react:react.version,fixtures:manifests},null,2)+'\n');
console.log(JSON.stringify({out,react:react.version,fixtures:manifests.length}));
