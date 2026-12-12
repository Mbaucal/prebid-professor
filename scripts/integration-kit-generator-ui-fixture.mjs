/** Actual minified Generate UI with explicitly synthetic API responses and packages. */
import {createInterface} from 'node:readline';
import {createHash} from 'node:crypto';
import {build} from 'esbuild';
import {buildIntegrationKit} from '../shared/integration-kit/build.mjs';
import {buildIntegrationKit as buildV2} from '../shared/integration-kit-v2/build.mjs';
import {buildIntegrationKit as buildV3} from '../shared/integration-kit-v3/build.mjs';

const old=process.argv.includes('--old'),documentOnly=process.argv.includes('--document-only');
if(old&&documentOnly)throw Error('Choose a legacy or document-only fixture.');
const versionIndex=process.argv.indexOf('--version'),documentVersion=versionIndex<0?'3.35.4':process.argv[versionIndex+1];
if(versionIndex!==process.argv.lastIndexOf('--version')||versionIndex>=0&&!documentOnly||!['3.35.3','3.35.4','3.36.0','3.36.1'].includes(documentVersion))throw Error('Use a document-only --version 3.35.3, 3.35.4, 3.36.0 or 3.36.1.');
const origin='https://integration-generator.fixture.invalid',base='/fixture/releases';
const version=old?'3.33.0':documentOnly?documentVersion:'3.34.0';
const runtime={schemaVersion:1,runtimeId:'ad-runtime-'+version,runtimeVersion:version,runtimeSha256:'a'.repeat(64),configSchemaVersion:1,capabilities:['config-preview','gam-request-reporting']};
const releases=[],packages=new Map(),posts=[];
const encode=value=>new TextEncoder().encode(typeof value==='string'?value:JSON.stringify(value));
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
function generate(body){
 const format=old?undefined:body.integrationKitFormat;
 const files=Object.fromEntries(['README.txt','ads.js','ads.min.js','div-export.csv','implementation.html','min-height.css','sticky.css','gam-reporting.json'].map(name=>[name,encode('synthetic '+name)]));
 const units=documentOnly?[]:[{id:'P1'}];
 if(!old)Object.assign(files,(['3.36.0','3.36.1'].includes(version)?buildV3:documentOnly?buildV2:buildIntegrationKit)({format,units,siteName:'Synthetic UI publisher'}));
 if(documentOnly)files['deals-plan.json']=encode({});
 files['config.json']=encode({schemaVersion:1,siteId:'test-site',runtime,prebidBuild:null,options:{enablePrebid:false,...(documentOnly?{takeOver:{enabled:true,adUnitCode:'Overlay'}}:{})},...(!old?{integrationKitFormat:format,managedDisplay:{units,...(documentOnly?{documentUnits:[{id:'Overlay',format:'takeover'},{id:'Interstitial',format:'interstitial-fallback'}]}:{})}}:{}),...(documentOnly?{adPosition:{code:'Overlay'}}:{})});
 const manifest={schemaVersion:1,kind:'builtin-runtime-candidate',completeRelease:false,siteId:'test-site',runtime,prebidBuild:null,...(!old?{integrationKitFormat:format}:{}),files:{}};
 for(const[name,bytes]of Object.entries(files))manifest.files[name]={sha256:hash(bytes),byteSize:bytes.length};
 files['manifest.json']=encode(manifest);
 const inventory=Object.keys(files).sort().map(name=>({name,sha256:hash(files[name]),byteSize:files[name].length}));
 const id='builtin-draft-'+hash(encode({siteId:'test-site',inventory}));
 const descriptor={releaseId:id,siteId:'test-site',files:inventory,runtime,...(!old?{integrationKitFormat:format}:{})};
 packages.set(id,{descriptor,files});
 const release={id,version:id,notes:body.notes||'Generated package',status:'draft',createdAt:'2026-12-11T00:00:00Z',publishedAt:null};
 if(!releases.some(row=>row.id===id))releases.unshift(release);
 return {release,testOnly:true};
}
const state=()=>({site:{id:'test-site',name:'Synthetic UI publisher'},runtime,enablePrebid:false,revision:'fixture-revision',channelRevision:'fixture-channel',ready:true,error:null,nextStep:null,testOnly:true,releases,earlierReleases:[]});
const bundle=await build({stdin:{contents:`import{createRoot}from'react-dom/client';import SitePackagesPanel from'./src/components/SitePackagesPanel';import'./src/dashboard-styles';createRoot(document.getElementById('root')).render(<main style={{maxWidth:1100,margin:'0 auto'}}><SitePackagesPanel publisherId="test-site" endpoint="${base}"/></main>);`,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,outdir:'.generated/integration-kit-generator-ui/fixture',jsx:'automatic',format:'iife',minify:true,define:{'process.env.NODE_ENV':'"production"'}});
console.log(JSON.stringify({ready:true,origin,base,old,documentOnly,runtimeVersion:version,scope:'Actual production-minified Generate component; explicitly synthetic API responses and package bytes. No real publisher, ads or external requests.'}));
for await(const line of createInterface({input:process.stdin})){
 try{
  const input=JSON.parse(line);let response;
  if(input.path==='/')response=new Response('<!doctype html><html lang="en"><meta name="viewport"content="width=device-width,initial-scale=1"><link rel="stylesheet"href="/fixture.css"><div id="root"></div><script src="/fixture.js"></script></html>',{headers:{'content-type':'text/html'}});
  else if(['/fixture.js','/fixture.css'].includes(input.path)){const ext=input.path.endsWith('.js')?'.js':'.css';response=new Response(bundle.outputFiles.find(file=>file.path.endsWith(ext)).text,{headers:{'content-type':ext==='.js'?'application/javascript':'text/css'}});}
  else if(input.path===base&&input.method==='GET')response=Response.json(state());
  else if(input.path===base&&input.method==='POST'){const body=JSON.parse(input.body);posts.push(body);response=Response.json(generate(body),{status:201});}
  else if(input.path==='/__fixture/state')response=Response.json({posts,releases,settingsChanged:false,formats:[...packages.values()].map(value=>value.descriptor.integrationKitFormat??null)});
  else{
   const match=input.path.match(/^\/test-api\/releases\/(builtin-draft-[a-f0-9]{64})\/(index|files\/(.+))$/);
   if(!match||!packages.has(match[1]))throw Error('Unknown synthetic fixture route: '+input.path);
   const value=packages.get(match[1]);
   if(match[2]==='index')response=Response.json({descriptor:value.descriptor});
   else{const name=decodeURIComponent(match[3]);if(!Object.hasOwn(value.files,name))throw Error('Unknown synthetic file');response=new Response(value.files[name]);}
  }
  console.log(JSON.stringify({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer()).toString('base64')}));
 }catch(error){console.log(JSON.stringify({error:error.message}));}
}
