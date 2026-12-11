/** Prepare exact managed-display programs for offline native GPT verification.
 * No publisher configuration, hosted write, demand fetch or deployment occurs.
 */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {gzipSync} from 'node:zlib';
import {validateRuntimeDescriptor} from '../worker/runtime/version-pin.mjs';

const ROOT=resolve(import.meta.dirname,'..');
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');

/** Synthetic inventory only; these are not a publisher's production identifiers. */
export function managedDisplayNativeInput(){
  const refresh=()=>({enabled:true,minSeconds:30,minViewPct:0,exitViewPct:0,accumulateViewTime:true,
    minGapSeconds:0,maxRefreshes:20,requirePreviousViewable:false,checkEveryMs:1000,
    schedule:{mode:'fixed',fixedSeconds:30,firstSeconds:30,nextSeconds:30,growthPercent:0,maxSeconds:120,sequenceSeconds:[],repeatLast:true}});
  return {
    core:{generatorProfileId:'ad-runtime-3.34.0'},options:{enablePrebid:false},
    managedDisplay:{schemaVersion:1,protocol:'managed-display-v1',runtimeVersion:'3.34.0',
      siteId:'managed-native-qa',gamPath:'/12345/managed-pilot/',cmpTimeoutMs:5000,
      keywordGate:{enabled:true,key:'control_mode',values:['promo'],pauseRefresh:true},
      units:[
        {id:'P1',type:'ATF',cmpTimeoutMs:1000,sizes:[[728,90],[300,250]],
          sizeMap:[{viewport:[1024,0],sizes:[[728,90]]},{viewport:[0,0],sizes:[[300,250]]}],
          refresh:refresh(),
          lazy:{enabled:false,fetchMarginPx:100,renderMarginPx:0}},
        {id:'P2',type:'BTF',cmpTimeoutMs:5000,sizes:[[300,250]],sizeMap:[{viewport:[0,0],sizes:[[300,250]]}],
          refresh:refresh(),
          lazy:{enabled:true,fetchMarginPx:100,renderMarginPx:0}}
      ]}
  };
}

export async function prepareManagedDisplayNative({out,compilerPath=resolve(ROOT,'worker/runtime-334/compiler.mjs'),allowUnregistered=false,reactFixture=null}){
  out=resolve(out);
  assert.equal((await readdir(out).catch(error=>{if(error.code==='ENOENT')return [];throw error;})).length,0,
    'Do not overwrite native QA evidence.');
  compilerPath=resolve(compilerPath);
  const compiler=await import(pathToFileURL(compilerPath));
  assert.equal(typeof compiler.compileRuntime334,'function','Use the managed-display compiler entry point.');
  const descriptorPath=resolve(dirname(compilerPath),'../../.generated/runtime-334-manifest.mjs');
  let descriptor=null,qualification='unregistered-candidate',registrationReason=null;
  try{
    const raw=(await import(pathToFileURL(descriptorPath))).descriptor;
    descriptor=validateRuntimeDescriptor(raw);
    assert.equal(descriptor.id,'ad-runtime-3.34.0');assert.equal(descriptor.version,'3.34.0');
    const history=JSON.parse(await readFile(resolve(dirname(compilerPath),'../runtime/runtime-releases.json'),'utf8'));
    const records=history.filter(row=>row.id===descriptor.id&&row.version===descriptor.version&&row.codeSha256===descriptor.codeSha256);
    assert.equal(records.length,1,'The exact source SHA must have one registered release record.');
    assert.match(records[0].sourceCommit,/^[a-f0-9]{40}$/,'The release must name its frozen source commit.');
    descriptor={...descriptor,sourceCommit:records[0].sourceCommit};
    qualification='registered-runtime';
  }catch(error){
    if(!allowUnregistered)throw error;
    registrationReason=String(error.message).slice(0,300);
    descriptor=null;
  }
  const input=managedDisplayNativeInput();
  const compiled=await compiler.compileRuntime334(input);
  const {finalizeJavaScript}=await import(pathToFileURL(resolve(dirname(compilerPath),'../runtime/artifact-minifier.mjs')));
  const generated=await finalizeJavaScript(compiled.adsJs,{cleanComments:true});
  assert.notEqual(generated.adsJs,generated.adsMinJs,'Exercise genuinely formatted readable and compact programs.');
  const files={},storage={},packages=[];
  async function put(relative,bytes){
    bytes=typeof bytes==='string'?Buffer.from(bytes):Buffer.from(bytes);
    const compressed=relative.endsWith('.js'),path=resolve(out,relative+(compressed?'.gz':''));
    await mkdir(dirname(path),{recursive:true});
    await writeFile(path,compressed?gzipSync(bytes):bytes,{flag:'wx'});
    files[relative]=sha(bytes);if(compressed)storage[relative]='gzip';
    return bytes;
  }
  for(const [program,key] of [['ads.js','adsJs'],['ads.min.js','adsMinJs']]){
    assert.equal(typeof generated[key],'string','Compiler must return '+key);
    assert(!/tessera/i.test(generated[key]),'No owned public branding in '+program);
    const bytes=await put(program,generated[key]);
    packages.push({program,path:program,sha256:sha(bytes),runtime:descriptor,qualification});
  }
  await put('config.json',JSON.stringify(input,null,2)+'\n');
  const {buildIntegrationKit}=await import(pathToFileURL(resolve(dirname(compilerPath),'../../shared/integration-kit/build.mjs')));
  const htmlFiles=buildIntegrationKit({format:'html',units:[{id:'P1'}],siteName:'Controlled HTML integration fixture'});
  const htmlIdentity={};
  for(const [name,bytes]of Object.entries(htmlFiles)){
    const path='html-kit/'+name;await put(path,bytes);htmlIdentity[name]={path,sha256:sha(bytes)};
  }
  // Layout-only fixture CSS. The HTML module/loader above are the actual
  // generated package sources; no replacement installer is written here.
  await put('min-height.css','#P1{min-height:250px;width:100%;}\n');
  const html={index:'html-kit/integration/html/index.html',resources:htmlIdentity};
  let react=null;
  if(reactFixture){
    const folder=resolve(reactFixture),identity=JSON.parse(await readFile(resolve(folder,'manifest.json'),'utf8'));
    assert.equal(identity.nodeEnv,'development');assert.equal(identity.strictMode,true);
    assert.equal(typeof identity.react,'string');assert.equal(typeof identity.reactDom,'string');
    assert.equal(identity.bundle.file,'bundle.js');
    const bundle=await readFile(resolve(folder,'bundle.js'));
    assert.equal(sha(bundle),identity.bundle.sha256,'Use the exact actual generated React development fixture.');
    const sourceFiles=[];
    for(const [name,record]of Object.entries(identity.generatedKit)){
      const path=resolve(folder,name);assert(path.startsWith(folder+'/'),'Generated kit source must stay inside its fixture.');
      const bytes=await readFile(path);assert.equal(sha(bytes),record.sha256,'Generated kit source identity: '+name);
      await put('react-kit-source/'+name,bytes);sourceFiles.push('react-kit-source/'+name);
    }
    await put('react-kit.js',bundle);
    react={bundle:'react-kit.js',sourceFiles,identity};
  }
  const gpt=JSON.parse(await readFile(resolve(ROOT,'vendor/gpt/m202611120201/manifest.json'),'utf8'));
  for(const entry of gpt.files){
    const bytes=await readFile(resolve(ROOT,'vendor/gpt/m202611120201',entry.file));
    assert.equal(sha(bytes),entry.sha256,'Pinned GPT byte identity: '+entry.file);
  }
  const manifest={schemaVersion:1,protocol:'managed-display-v1',runtimeVersion:'3.34.0',qualification,minifier:generated.minifier,
    registrationReason,runtime:descriptor,gpt,files,storage,packages,reactFixture:react,htmlFixture:html,
    scope:'Exact managed GAM-only readable/minified compiler output with pinned native GPT. Optional React fixture is the actual generated kit bundled with locked development React/StrictMode. Every HTTP request is locally intercepted. No hosted publisher, paid traffic, campaign selection or Prebid acceptance is implied.'};
  await put('manifest.json',JSON.stringify(manifest,null,2)+'\n');
  console.log(JSON.stringify({out,protocol:manifest.protocol,programs:packages.length,qualification}));
  return manifest;
}

if(process.argv[1]&&resolve(process.argv[1])===resolve(import.meta.filename)){
  const options={};
  for(let i=2;i<process.argv.length;i++){
    const key=process.argv[i];
    assert(['--out','--compiler','--allow-unregistered','--react-fixture'].includes(key)&&!Object.hasOwn(options,key),
      'Use --out <empty evidence directory> [--compiler <candidate entry>] [--allow-unregistered] [--react-fixture <actual generated dev bundle>].');
    if(key==='--allow-unregistered'){options[key]=true;continue;}
    const value=process.argv[++i];assert(value&&!value.startsWith('--'),'Missing '+key+' value');options[key]=value;
  }
  await prepareManagedDisplayNative({out:options['--out']??resolve(ROOT,'.generated/managed-display-native'),
    compilerPath:options['--compiler'],allowUnregistered:options['--allow-unregistered']===true,reactFixture:options['--react-fixture']});
}
