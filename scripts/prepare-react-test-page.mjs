/** Compile only code-owned, exact archived adapter/loader profiles. No Worker TSX compiler. */
import {build} from 'esbuild';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {buildIntegrationKit as v1Kit} from '../shared/integration-kit/build.mjs';
import {buildIntegrationKit as v2Kit} from '../shared/integration-kit-v2/build.mjs';

const sha=value=>createHash('sha256').update(value).digest('hex');
const b64=value=>Buffer.from(value).toString('base64');
const names={adapter:'integration/react/AdRuntime.tsx',loader:'integration/shared/ad-runtime-loader.js',types:'integration/shared/ad-runtime-loader.d.ts'};
const bridge={
 'react':`const R=window.__AD_REACT_PREVIEW_VENDOR.React;export default R;export const {Activity,Children,Component,Fragment,Profiler,PureComponent,StrictMode,Suspense,cloneElement,createContext,createElement,createRef,forwardRef,isValidElement,lazy,memo,startTransition,use,useActionState,useCallback,useContext,useDebugValue,useDeferredValue,useEffect,useEffectEvent,useId,useImperativeHandle,useInsertionEffect,useLayoutEffect,useMemo,useOptimistic,useReducer,useRef,useState,useSyncExternalStore,useTransition,version}=R;`,
 'react/jsx-runtime':`const J=window.__AD_REACT_PREVIEW_VENDOR.JSX;export const {jsx,jsxs,Fragment}=J;`,
 'react-dom':`const D=window.__AD_REACT_PREVIEW_VENDOR.DOM;export const {flushSync,createPortal}=D;`,
 'react-dom/client':`const D=window.__AD_REACT_PREVIEW_VENDOR.Client;export const {createRoot,hydrateRoot}=D;`,
 'react-dom/server.browser':`const S=window.__AD_REACT_PREVIEW_VENDOR.Server;export const {renderToString}=S;`,
 '@saved-react-adapter':`const A=window.__AD_SAVED_REACT_ADAPTER;export const {AdRuntimeProvider,AdSlot}=A;`,
};
function bridgePlugin(){return{name:'verified-preview-react-vendor',setup(plugin){
 plugin.onResolve({filter:/^(?:react(?:\/jsx-runtime)?|react-dom(?:\/(?:client|server\.browser))?|@saved-react-adapter)$/},args=>({path:args.path,namespace:'react-preview-vendor'}));
 plugin.onLoad({filter:/.*/,namespace:'react-preview-vendor'},args=>({contents:bridge[args.path],loader:'js'}));
}};}
const options={bundle:true,write:false,platform:'browser',format:'iife',target:'es2022',jsx:'automatic',minify:true,legalComments:'none',define:{'process.env.NODE_ENV':'"development"'}};
function packed(bytes){return{sha256:sha(bytes),byteSize:bytes.byteLength,base64:b64(bytes)};}

export async function prepareReactTestPage(root){
 const {startupManagedLoader}=await import('../worker/runtime-338/artifact-candidate.mjs');
 const cmpKit=options=>{const files=v2Kit(options);files[names.loader]=new TextEncoder().encode(startupManagedLoader(new TextDecoder().decode(files[names.loader])));return files;};
 const directory=resolve(root,'.generated/react-test-page-source');await mkdir(directory,{recursive:true});
 const vendor=await build({...options,absWorkingDir:root,stdin:{resolveDir:root,sourcefile:'react-preview-vendor.js',contents:`import*as React from'react';import*as JSX from'react/jsx-runtime';import*as DOM from'react-dom';import*as Client from'react-dom/client';import*as Server from'react-dom/server.browser';window.__AD_REACT_PREVIEW_VENDOR=Object.freeze({React,JSX,DOM,Client,Server});`}});
 const driver=await build({...options,absWorkingDir:root,entryPoints:[resolve(root,'src/runtime-preview/react-test-page-client.tsx')],plugins:[bridgePlugin()]});
 const profiles=[];
 for(const [id,make]of [['kit-v1',v1Kit],['kit-v2',v2Kit],['kit-v2-cmp3381',cmpKit]]){
  const files=make({format:'react',units:[{id:'P1'}],siteName:'Verified adapter profile'}),out=resolve(directory,id);
  const sources={};
  for(const[key,name]of Object.entries(names)){
   const bytes=files[name];if(!(bytes instanceof Uint8Array))throw Error('React preview source profile is incomplete: '+id);
   sources[key]={name,sha256:sha(bytes),byteSize:bytes.byteLength,base64:b64(bytes)};
   await mkdir(dirname(resolve(out,name)),{recursive:true});await writeFile(resolve(out,name),bytes);
  }
  const adapter=await build({...options,absWorkingDir:root,entryPoints:[resolve(out,names.adapter)],globalName:'__AD_SAVED_REACT_ADAPTER',plugins:[bridgePlugin()]});
  profiles.push({id,protocol:'managed-display-v1',sourceSetSha256:sha(JSON.stringify(Object.fromEntries(Object.entries(sources).map(([key,row])=>[key,row.sha256])))),sources,adapter:packed(adapter.outputFiles[0].contents)});
 }
 const react=JSON.parse(await readFile(resolve(root,'node_modules/react/package.json'),'utf8'));
 const metadata={schemaVersion:1,reactVersion:react.version,nodeEnv:'development',vendor:packed(vendor.outputFiles[0].contents),driver:packed(driver.outputFiles[0].contents),profiles};
 await writeFile(resolve(root,'.generated/react-test-page-clients.mjs'),'// Exact code-owned source profiles; never compile arbitrary saved TSX in a Worker.\nexport const reactTestClients='+JSON.stringify(metadata)+';\n');
 await writeFile(resolve(directory,'provenance.json'),JSON.stringify({...metadata,vendor:{...metadata.vendor,base64:undefined},driver:{...metadata.driver,base64:undefined},profiles:profiles.map(p=>({...p,adapter:{...p.adapter,base64:undefined},sources:Object.fromEntries(Object.entries(p.sources).map(([k,v])=>[k,{...v,base64:undefined}]))}))},null,2)+'\n');
 return{profiles:profiles.map(p=>p.id),reactVersion:react.version,vendorBytes:metadata.vendor.byteSize,driverBytes:metadata.driver.byteSize};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(await prepareReactTestPage(resolve(dirname(fileURLToPath(import.meta.url)),'..'))));
