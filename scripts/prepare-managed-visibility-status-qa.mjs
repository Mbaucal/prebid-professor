/** Independent hidden-layout, CMP timing and React status audit fixtures. */
import assert from 'node:assert/strict';
import {mkdir,readFile,readdir,writeFile,symlink} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {managedMonetizationSite} from '../tests/runtime/managed-monetization-site.mjs';
const root=resolve(import.meta.dirname,'..'),args={};
for(let i=2;i<process.argv.length;i+=2){assert(['--out','--runtime-root','--mode','--version'].includes(process.argv[i])&&process.argv[i+1]);args[process.argv[i]]=['--mode','--version'].includes(process.argv[i])?process.argv[i+1]:resolve(process.argv[i+1]);}
const candidate=args['--runtime-root']??root,out=args['--out'],mode=args['--mode']??'candidate',suffix=args['--version']??'3353';
assert(out);assert(['candidate','registered'].includes(mode));assert(['3353','3354','336','3361'].includes(suffix));
const version={'3353':'3.35.3','3354':'3.35.4','336':'3.36.0','3361':'3.36.1'}[suffix],runtimeId='ad-runtime-'+version,sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const load=path=>import(pathToFileURL(resolve(candidate,path))),git=(...values)=>execFileSync('git',values,{cwd:candidate,encoding:'utf8'}).trim();
assert.equal((await readdir(out).catch(e=>{if(e.code==='ENOENT')return[];throw e;})).length,0,'Preserve old evidence.');
const head=git('rev-parse','HEAD'),dirty=!!git('status','--porcelain'),preparation=await load(`scripts/prepare-runtime${suffix}.mjs`),sourceFunction=preparation[`runtime${suffix}Source`],source=await sourceFunction(candidate);
const {previewInput}=await load(`worker/runtime-${suffix}/snapshot.mjs`),compiler=await load(`worker/runtime-${suffix}/compiler.mjs`),compile=compiler[`compileRuntime${suffix}`];
const {descriptor:parent}=await load('.generated/runtime-333-manifest.mjs'),{pinRuntime,validateRuntimeDescriptor}=await load('worker/runtime/version-pin.mjs');
let descriptor={...parent,id:runtimeId,version,codeSha256:source.codeSha256,channel:'preview',capabilities:[...new Set([...parent.capabilities,'managed-display','keyword-gam-control'])]},registration=null,artifactBuilder=null;
const native=resolve(root,'vendor/prebid/ad-viewability-managed-11.34.0-2'),sdk=await readFile(resolve(native,'prebid.js')),nativeBuild=JSON.parse(await readFile(resolve(native,'manifest.json'),'utf8')),prebid=JSON.parse(await readFile(resolve(native,'prebid-config.json'),'utf8'));
assert.equal(sha(sdk),'46503f6e911d8a3c27cbee86f886033ab78cef99521b43f7e4cfb1a09952af88');assert.equal(nativeBuild.buildSha256,sha(sdk));
if(mode==='registered'){
 assert.equal(dirty,false,'Registered fixtures require a clean source checkout.');
 const generated=await load(`.generated/runtime-${suffix}-manifest.mjs`),rows=JSON.parse(await readFile(resolve(candidate,'worker/runtime/runtime-releases.json'),'utf8')).filter(row=>row.id===runtimeId&&row.version===version);assert.equal(rows.length,1);
 descriptor=generated.descriptor;const release=rows[0];assert.deepEqual(validateRuntimeDescriptor(descriptor),validateRuntimeDescriptor(release));assert.equal(release.codeSha256,source.codeSha256);assert.deepEqual(generated.sourceComponents,source.components);git('merge-base','--is-ancestor',release.sourceCommit,head);
 for(const item of source.components)if(item.path!=='reference391.mjs')assert.equal(sha(execFileSync('git',['show',`${release.sourceCommit}:${item.path}`],{cwd:candidate})),item.sha256,item.path);
 const kitComponents=['shared/integration-kit-v2/build.mjs','shared/integration-kit-v2/build.d.mts',...(['3.36.0','3.36.1'].includes(version)?['shared/integration-kit-v3/build.mjs']:[])].map(path=>{const item=source.components.find(row=>row.path===path);assert(item);assert.equal(sha(awaitableFile(path)),item.sha256);return item;});
 function awaitableFile(path){return execFileSync('git',['show',`${head}:${path}`],{cwd:candidate});}
 const {inspectManagedViewabilityBuild}=await load('shared/bid-viewability/managed-build-proof.mjs'),proof=await inspectManagedViewabilityBuild(new Uint8Array(sdk),{version:prebid.version,sha256:sha(sdk),modules:prebid.modules});assert.equal(proof.supported,true,proof.reason);
 registration={descriptor,release,kitComponents,nativeProof:proof.proof,sourceHead:head};({buildArtifactCandidate:artifactBuilder}=await load(`worker/runtime-${suffix}/artifact-candidate.mjs`));
}
const {prebidRequirements}=await load(`worker/runtime-${suffix}/prebid-requirements.mjs`),{inspectPrebidArtifact}=await load('worker/runtime/prebid-artifact-check-v2.mjs'),{finalizeJavaScript}=await load('worker/runtime/artifact-minifier.mjs');
const files={},packages=[];async function put(path,value){await mkdir(dirname(resolve(out,path)),{recursive:true});await writeFile(resolve(out,path),value,{flag:'wx'});files[path]=sha(value);}
for(const variant of ['gam-only','gam-lazy','gam-btf','prebid-lazy']){
 const enablePrebid=variant==='prebid-lazy',snapshot=managedMonetizationSite({enablePrebid,cache:false});
 snapshot.units[0].type=variant==='gam-only'?'ATF':'BTF';const rule=JSON.parse(snapshot.rules[0].rule_json);rule.refresh.enabled=false;rule.lazy={enabled:variant.endsWith('lazy'),fetchMarginPx:500,renderMarginPx:200};rule.cmpTimeout=1500;snapshot.rules[0].rule_json=JSON.stringify(rule);
 const input=previewInput(snapshot,descriptor,'20261211_120000');let generated;
 if(artifactBuilder){
  const requirements=prebidRequirements(input,JSON.parse(snapshot.config.config_json),prebid.version);assert.deepEqual(requirements.issues,[]);
  const bytes=sdk.buffer.slice(sdk.byteOffset,sdk.byteOffset+sdk.byteLength),build={id:'native',publisher_id:snapshot.site.id,status:'current',version:prebid.version,file_key:`publishers/${snapshot.site.id}/prebid-builds/native/prebid.js`,modules_json:JSON.stringify(prebid.modules)};
  const report=requirements.required?await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},{async get(){return{size:bytes.byteLength,customMetadata:{sha256:sha(sdk),version:prebid.version},async arrayBuffer(){return bytes;}};}}):null;
  if(requirements.required)assert.equal(report.status,'checked',JSON.stringify(report));
  const artifact=await artifactBuilder({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261211_120000',prebid:requirements.required?{bytes,report}:null});generated={adsJs:artifact.files['ads.js'],adsMinJs:artifact.files['ads.min.js']};
  await put(variant+'/artifact-manifest.json',artifact.files['manifest.json']);await put(variant+'/artifact-config.json',artifact.files['config.json']);
 }else generated=await finalizeJavaScript(compile(input).adsJs,{cleanComments:true});
 for(const program of ['ads.js','ads.min.js']){const path=variant+'/'+program;await put(path,generated[program==='ads.js'?'adsJs':'adsMinJs']);packages.push({variant,program,path,sha256:files[path]});}
 await put(variant+'/input.json',JSON.stringify(input,null,2)+'\n');await put(variant+'/snapshot.json',JSON.stringify(snapshot,null,2)+'\n');
}
await symlink(resolve(native,'prebid.js'),resolve(out,'prebid.js'));files['prebid.js']=sha(sdk);
const gpt=JSON.parse(await readFile(resolve(root,'vendor/gpt/m202611120201/manifest.json'),'utf8'));for(const item of gpt.files)assert.equal(sha(await readFile(resolve(root,'vendor/gpt/m202611120201',item.file))),item.sha256);
assert.deepEqual(await sourceFunction(candidate),source);assert.equal(git('rev-parse','HEAD'),head);assert.equal(!!git('status','--porcelain'),dirty);
await put('manifest.json',JSON.stringify({schemaVersion:1,kind:'independent-managed-visibility-status-qa',runtimeSuffix:suffix,runtimeVersion:version,registered:!!registration,registration,candidateRoot:candidate,candidateCommit:head,candidateDirty:dirty,source,nativeBuild,prebid,gpt,files,packages,productionReady:false,scope:'Exact selected source; registered mode uses actual saved artifact-builder output and source witnesses. Every native HTTP exchange must remain local/synthetic.'},null,2)+'\n');
console.log(JSON.stringify({out,mode,version,sourceSha256:source.codeSha256,programs:packages.length}));
