/** Actual Export panel, synthetic immutable files; no ad scripts are executed. */
import {mkdir,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {expectedIntegrationKitFiles} from '../shared/integration-kit/profiles.mjs';
import {publisherIntegrationCsv} from '../shared/publisher-compatibility/package-profile.mjs';
const root=resolve(import.meta.dirname,'..'),out=resolve(root,'.generated/export-cmp338');await mkdir(out,{recursive:true});
const hash=value=>createHash('sha256').update(value).digest('hex'),versions=['3.35.4','3.38.0','3.38.1','3.38.2'];
const cases=versions.map((version,index)=>{
 const id='builtin-release-'+String(index+1).repeat(64),cmp=version.startsWith('3.38.'),managed=version==='3.38.1',publisher=version==='3.38.0',prebid=version==='3.38.2'||!cmp;
 const runtime={schemaVersion:1,configSchemaVersion:1,runtimeId:'ad-runtime-'+version,runtimeVersion:version,runtimeSha256:'a'.repeat(64),capabilities:cmp?['consent-lifecycle',...(publisher?['publisher-compatibility']:[]),...(managed?['managed-display']:[])]:[]};
 const bindings={Article:{code:'Article',domId:'Article',gamPath:'/123/Article',position:'article'}};
 const html='<!-- Approved CMP stub belongs first in the head. Saved '+version+' instructions. -->\n<div id="Article" class="wrapperAd"></div>\n'+
  (managed?'<script type="module">/* Use the saved managed loader: wrapper, SDK, GPT. */</script>\n':
   '<script src="./ads.min.js"></script>\n'+(prebid?'<script src="./prebid.js"></script>\n':'')+'<script async src="https://securepubads.g.doubleclick.net/tag/js/gpt.js"></script>\n');
 const files={'README.txt':'Exact saved '+version+' README. Approved CMP stub first; wrapper before native SDKs.\n','ads.js':'/* readable synthetic fixture; never execute */','ads.min.js':'/* compact synthetic fixture; never execute */',
  'div-export.csv':'Ad unit name,Div,class\nArticle,Article,wrapperAd\n','implementation.html':html,'min-height.css':'#Article{min-height:250px}','sticky.css':'/* synthetic */','gam-reporting.json':'{}'};
 if(prebid)files['prebid.js']='/* synthetic SDK bytes; never execute */';
 const prebidBuild=prebid?{version:'11.34.0',sha256:hash(files['prebid.js']),byteSize:Buffer.byteLength(files['prebid.js'])}:null;
 const config={schemaVersion:1,siteId:'export-fixture',runtime,options:{enablePrebid:prebid},prebidBuild};
 if(publisher){config.publisherCompatibility={enabled:false};config.publisherBindings=bindings;files['publisher-integration.csv']=publisherIntegrationCsv(bindings);}
 if(managed){
  config.integrationKitFormat='both';config.managedDisplay={units:[{id:'Article'}]};files['deals-plan.json']='{}';
  const kit=expectedIntegrationKitFiles('both');for(const name of kit)files[name]='Saved synthetic integration: '+name;
  files['integration/manifest.json']=JSON.stringify({schemaVersion:1,protocol:'managed-display-v1',format:'both',files:kit.filter(name=>name!=='integration/manifest.json'),positions:['Article']});
 }
 files['config.json']=JSON.stringify(config);
 const manifest={schemaVersion:1,siteId:'export-fixture',runtime,kind:'builtin-runtime-release',completeRelease:true,releaseId:id,version:id,prebidBuild,
  ...(managed?{integrationKitFormat:'both'}:{}),files:Object.fromEntries(Object.entries(files).map(([name,text])=>[name,{sha256:hash(text),byteSize:Buffer.byteLength(text)}]))};
 files['manifest.json']=JSON.stringify(manifest);
 const descriptor={releaseId:id,siteId:'export-fixture',runtime,prebidBuild,...(managed?{integrationKitFormat:'both'}:{}),files:Object.entries(files).map(([name,text])=>({name,sha256:hash(text),byteSize:Buffer.byteLength(text)}))};
 return {version,id,cmp,managed,prebid,files,descriptor};
});
const source=String.raw`
import React from 'react';import {createRoot} from 'react-dom/client';
import ExportPanel from './src/components/ExportPanel';
import './src/styles.css';import './src/app-layout.css';import './src/export.css';
const cases=CASES,site={id:'export-fixture',name:'Export fixture',domain:'example.invalid',gamPath:'/123/site/',currentVersion:cases[0].id};
const calls=[],releases=cases.map((item,index)=>({id:item.id,publisherId:site.id,version:item.id,status:index===0?'production':'draft',createdAt:'2026-12-19T12:00:0'+(9-index)+'Z',publishedAt:null,notes:item.version,
 urls:Object.fromEntries(Object.entries({adsJs:'ads.js',adsMinJs:'ads.min.js',prebidJs:'prebid.js',config:'config.json',manifest:'manifest.json',css:'min-height.css',stickyCss:'sticky.css',divCsv:'div-export.csv',implementation:'implementation.html'}).map(([key,name])=>[key,'/fixture/'+item.version+'/'+name]))}));
let held=null,failNext=false;const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json'}});
window.fetch=async(input,options={})=>{
 const url=new URL(typeof input==='string'?input:input.url,location.href);calls.push(url.pathname);
 if(url.origin!==location.origin)throw Error('External requests blocked');
 if(url.pathname==='/api/publishers/export-fixture/ad-units')return json({ok:true,adUnits:[{id:'u1',code:'Article',type:'ATF',enabled:true,sortOrder:0}]});
 if(url.pathname==='/api/publishers/export-fixture/releases')return json({ok:true,releases,channels:{current:Object.fromEntries(Object.entries(releases[0].urls).map(([key])=>{const name=({adsJs:'ads.js',adsMinJs:'ads.min.js',prebidJs:'prebid.js',config:'config.json',manifest:'manifest.json',css:'min-height.css',stickyCss:'sticky.css',divCsv:'div-export.csv',implementation:'implementation.html'})[key];return[name,'/cdn/export-fixture/current/'+name];})),staging:{}}});
 if(url.pathname.endsWith('/prebid-mode'))return json({ok:true,prebidMode:{enabled:true,mode:'gam-prebid'},savedState:{currentPrebidBuild:null}});
 if(url.pathname.endsWith('/prebid-builds'))return json({ok:true,builds:[]});
 const direct=/^\/fixture\/([^/]+)\/(.+)$/.exec(url.pathname),stored=/^\/api\/publishers\/export-fixture\/builtin-releases\/(builtin-release-[a-f0-9]{64})\/(index|files\/(.+))$/.exec(url.pathname);
 const channel=/^\/cdn\/export-fixture\/current\/(.+)$/.exec(url.pathname);
 const item=direct?cases.find(row=>row.version===direct[1]):stored?cases.find(row=>row.id===stored[1]):channel?cases.find(row=>row.id===releases.find(row=>row.status==='production').id):null;
 if(!item)throw Error('Unexpected fixture request: '+url.pathname);
 const name=direct?decodeURIComponent(direct[2]):channel?channel[1]:stored[2]==='index'?null:decodeURIComponent(stored[3]);
 if(name==='config.json'){
  if(held&&(!held.version||held.version===item.version)){const waiting=held;waiting.started=true;await new Promise(resolve=>waiting.release=resolve);if(held===waiting)held=null;}
  if(failNext){failNext=false;return json({error:'Synthetic setup error'},503);}
 }
 if(stored&&stored[2]==='index')return json({descriptor:item.descriptor});
 return Object.hasOwn(item.files,name)?new Response(item.files[name],{headers:{'content-type':name.endsWith('.json')?'application/json':'text/plain'}}):new Response('Not found',{status:404});
};
window.__exportFixture={cases,releases,calls,hold(version){held={version,started:false,release:null};window.__exportHold=held;},fail(){failNext=true;},promote(version){for(const release of releases)release.status=release.id===cases.find(row=>row.version===version).id?'production':'draft';}};
Object.defineProperty(navigator,'clipboard',{value:{writeText:async text=>{window.__copied=text;}}});
createRoot(document.getElementById('root')).render(<main style={{padding:16}}><ExportPanel publisherId={site.id} site={site}/></main>);
`.replace('const cases=CASES','const cases='+JSON.stringify(cases));
await build({absWorkingDir:root,stdin:{contents:source,resolveDir:root,sourcefile:'export-cmp338.tsx',loader:'tsx'},bundle:true,format:'esm',target:'es2022',outfile:resolve(out,'bundle.js'),jsx:'automatic',logLevel:'silent'});
await writeFile(resolve(out,'index.html'),'<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Export startup QA</title><link rel="stylesheet" href="./bundle.css"></head><body><div id="root"></div><script type="module" src="./bundle.js"></script></body></html>');
console.log(JSON.stringify({directory:out,cases:cases.map(row=>row.version),scope:'Actual React Export with synthetic immutable files; no ad library execution.'}));
