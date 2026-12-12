/** Actual React status observer. Only new QA assets; the base manifest is immutable. */
import assert from 'node:assert/strict';
import {readFile,mkdir,readdir,writeFile} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';

const root=resolve(import.meta.dirname,'..'),args={};
for(let i=2;i<process.argv.length;i+=2){assert(['--fixtures','--out'].includes(process.argv[i])&&process.argv[i+1]);args[process.argv[i]]=resolve(process.argv[i+1]);}
const folder=args['--fixtures'];assert(folder,'Provide the source-bound base fixture folder.');
const baseBytes=await readFile(resolve(folder,'manifest.json')),base=JSON.parse(baseBytes),out=args['--out']??resolve(folder,'status-react');
assert(['independent-managed-visibility-status-qa','independent-managed-monetization-qa'].includes(base.kind));
assert.equal((await readdir(out).catch(error=>{if(error.code==='ENOENT')return[];throw error;})).length,0,'Preserve earlier evidence.');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex'),sourceRoot=base.candidateRoot??root;
const kitSource=['3.36.0','3.36.1'].includes(base.runtimeVersion)?'shared/integration-kit-v3/build.mjs':'shared/integration-kit-v2/build.mjs',kitBytes=await readFile(resolve(sourceRoot,kitSource));
const expected=base.source.components.find(component=>component.path===kitSource);assert(expected);assert.equal(sha(kitBytes),expected.sha256);
const {buildIntegrationKit}=await import(pathToFileURL(resolve(sourceRoot,kitSource)));
const kit=buildIntegrationKit({format:'react',units:[{id:'P1'}],siteName:'Independent React status observer QA'}),files={};
async function put(path,bytes){await mkdir(dirname(resolve(out,path)),{recursive:true});await writeFile(resolve(out,path),bytes,{flag:'wx'});files[path]=sha(bytes);}
for(const[path,bytes]of Object.entries(kit))await put(path,bytes);
const entry=String.raw`import React,{StrictMode,useCallback,useLayoutEffect,useMemo,useState}from'react';
import{createRoot}from'react-dom/client';import{flushSync}from'react-dom';import{AdRuntimeProvider,AdSlot}from'./integration/react/AdRuntime';
const probe=window.__statusProbe={renders:0,commits:0,callbacks:[],late:[],errors:[],current:null};
function App(){probe.renders++;const[route,setRoute]=useState('A'),[ready,setReady]=useState(window.__STATUS_READY!==false),[status,setStatus]=useState(null);
 const keywords=useMemo(()=>({route_name:route}),[route]);
 const onStatus=useCallback(snapshot=>{probe.callbacks.push({at:performance.now(),snapshot});setStatus(snapshot);},[]);
 const onError=useCallback(error=>probe.errors.push(String(error.message||error)),[]);
 useLayoutEffect(()=>{probe.commits++;probe.current={route,ready,status};window.__statusApi={ready:value=>flushSync(()=>setReady(value)),navigate:(name,loaded)=>flushSync(()=>{setRoute(name);setReady(loaded);}),unmount:()=>flushSync(()=>window.__statusRoot.unmount())};});
 return <AdRuntimeProvider runtimeUrl='/ads.js' pageKey={route} keywords={keywords} signalsReady={ready} onStatus={onStatus} onError={onError}><h1>Native status observer</h1><output data-status>{status?status.phase:'initial'}</output><AdSlot id='P1' style={{width:300,minHeight:250}}/></AdRuntimeProvider>;}
window.__statusRoot=createRoot(document.getElementById('app'));__statusRoot.render(<StrictMode><App/></StrictMode>);`;
await put('entry.tsx',entry);
const built=await build({stdin:{contents:entry,resolveDir:out,sourcefile:'entry.tsx',loader:'tsx'},write:false,bundle:true,platform:'browser',format:'iife',jsx:'automatic',nodePaths:[resolve(root,'node_modules')],define:{'process.env.NODE_ENV':'"development"'},logLevel:'silent'});
await put('react-client.js',built.outputFiles[0].contents);
const manifest={schemaVersion:1,kind:'independent-managed-status-react-assets',baseManifestSha256:sha(baseBytes),sourceSha256:base.source.codeSha256,registered:base.registered,react:JSON.parse(await readFile(resolve(root,'node_modules/react/package.json'),'utf8')).version,lockfileSha256:sha(await readFile(resolve(root,'package-lock.json'))),kitSourceSha256:sha(kitBytes),kitFiles:Object.fromEntries(Object.keys(kit).map(path=>[path,files[path]])),bundlePath:'react-client.js',bundleSha256:files['react-client.js'],usesActualReact:true,strictMode:true,statusHandler:'Stable useCallback receives every status and invokes setState(snapshot); no custom equality filter.',files};
await put('manifest.json',JSON.stringify(manifest,null,2)+'\n');
assert.equal(sha(await readFile(resolve(folder,'manifest.json'))),sha(baseBytes),'Base fixture manifest changed.');
console.log(JSON.stringify({out,sourceSha256:base.source.codeSha256,registered:base.registered,react:manifest.react,files:Object.keys(files).length}));
