/** Independent fixture preparation. No runtime edits, registry writes or traffic. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,readdir,writeFile,symlink} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import {managedMonetizationSite} from '../tests/runtime/managed-monetization-site.mjs';
import {finalizeJavaScript} from '../worker/runtime/artifact-minifier.mjs';

const root=resolve(import.meta.dirname,'..'),args={};
for(let i=2;i<process.argv.length;i+=2){assert(['--runtime-root','--out','--prebid','--mode','--native-sha256','--version'].includes(process.argv[i])&&process.argv[i+1]);args[process.argv[i]]=['--mode','--native-sha256','--version'].includes(process.argv[i])?process.argv[i+1]:resolve(process.argv[i+1]);}
const candidate=args['--runtime-root']??root,out=args['--out']??resolve(root,'.generated/managed-monetization-qa'),native=args['--prebid']??resolve(root,'vendor/prebid/ad-viewability-11.34.0-1');
const mode=args['--mode']??'candidate';assert(['candidate','registered'].includes(mode));
const selected=args['--version']??'3350';assert(['3350','3351','3352','3353','3354','336','3361'].includes(selected),'Select the exact 3350, 3351, 3352, 3353, 3354, 336 or 3361 QA version.');const runtimeSuffix=selected==='3350'?'335':selected,runtimeVersion={'3350':'3.35.0','3351':'3.35.1','3352':'3.35.2','3353':'3.35.3','3354':'3.35.4','336':'3.36.0','3361':'3.36.1'}[selected],runtimeId='ad-runtime-'+runtimeVersion;
assert.equal((await readdir(out).catch(error=>{if(error.code==='ENOENT')return [];throw error;})).length,0,'Use an empty immutable evidence directory.');
const load=path=>import(pathToFileURL(resolve(candidate,path)).href),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const compiler=await load('worker/runtime-'+runtimeSuffix+'/compiler.mjs'),compileRuntime=compiler['compileRuntime'+runtimeSuffix],{previewInput}=await load('worker/runtime-'+runtimeSuffix+'/snapshot.mjs'),preparer=await load('scripts/prepare-runtime'+runtimeSuffix+'.mjs'),runtimeSource=preparer['runtime'+runtimeSuffix+'Source'];assert.equal(typeof compileRuntime,'function');assert.equal(typeof runtimeSource,'function');
const {descriptor:parent}=await load('.generated/runtime-333-manifest.mjs'),{prebidRequirements}=await load('worker/runtime-'+runtimeSuffix+'/prebid-requirements.mjs');
const sdk=await readFile(resolve(native,'prebid.js')),prebid=JSON.parse(await readFile(resolve(native,'prebid-config.json'),'utf8')),nativeBuild=JSON.parse(await readFile(resolve(native,'manifest.json'),'utf8'));
assert.equal(prebid.version,'11.34.0');assert.equal(nativeBuild.sourceCommit,'195e0c6069928ed906bde550cb4e4183d1dc8474');if(nativeBuild.protocol==='ad-viewability-2'){if(mode!=='registered'){const expected=args['--native-sha256']??'93a85af9160a719f4199e2593056b49bf51bb057e930649f9be6f10e6586ead0';assert(/^[a-f0-9]{64}$/.test(expected));assert.equal(sha(sdk),expected,'Exact explicitly selected managed-native QA candidate required.');}assert.deepEqual(nativeBuild.capabilities,['retire-slots','bfcache-resume']);}else assert.equal(sha(sdk),'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc');assert.equal(nativeBuild.buildSha256,sha(sdk));
assert.deepEqual(prebid.modules,nativeBuild.modules);assert(!prebid.modules.includes('viewability401Qa'));
const before=await runtimeSource(candidate),headBefore=execFileSync('git',['rev-parse','HEAD'],{cwd:candidate,encoding:'utf8'}).trim();
let descriptor={...parent,id:runtimeId,version:runtimeVersion,capabilities:[...new Set([...parent.capabilities,'managed-display','keyword-gam-control'])],channel:'preview',codeSha256:before.codeSha256},registration=null,artifactBuilder=null,inspectPrebid=null,pinRuntime=null;
if(mode==='registered'){
 const generated=await load('.generated/runtime-'+runtimeSuffix+'-manifest.mjs'),history=await load('worker/runtime/runtime-release-history.mjs');
 const metadata=await load('worker/runtime/version-pin.mjs');descriptor=metadata.validateRuntimeDescriptor(generated.descriptor);pinRuntime=metadata.pinRuntime;
 assert.equal(descriptor.id,runtimeId);assert.equal(descriptor.version,runtimeVersion);assert.equal(descriptor.codeSha256,before.codeSha256);assert.deepEqual(generated.sourceComponents,before.components,'Generated source closure must match current exact source bytes.');
 const rows=history.runtimeReleaseHistory.filter(row=>row.id===descriptor.id&&row.version===descriptor.version);assert.equal(rows.length,1,'Exactly one immutable release row required.');const release=rows[0];history.assertRuntimeReleaseSource(before.codeSha256,release);
 assert.deepEqual([...release.capabilities].sort(),[...descriptor.capabilities]);assert.equal(release.configSchemaVersion,descriptor.configSchemaVersion);assert.equal(release.channel,descriptor.channel);
 const kitComponents=['shared/integration-kit-v2/build.mjs','shared/integration-kit-v2/build.d.mts',...(['3.36.0','3.36.1'].includes(runtimeVersion)?['shared/integration-kit-v3/build.mjs']:[])].map(path=>{const component=before.components.find(row=>row.path===path);assert(component,'The registered runtime must bind the actual kit source closure: '+path);return component;});
 for(const component of kitComponents)assert.equal(sha(await readFile(resolve(candidate,component.path))),component.sha256);
 assert.equal(nativeBuild.protocol,'ad-viewability-2','Registered full feature QA requires the managed native profile.');
 const {inspectManagedViewabilityBuild}=await load('shared/bid-viewability/managed-build-proof.mjs');const nativeProof=await inspectManagedViewabilityBuild(new Uint8Array(sdk),{version:prebid.version,sha256:sha(sdk),modules:prebid.modules});assert.equal(nativeProof.supported,true,nativeProof.reason);
 ({buildArtifactCandidate:artifactBuilder}=await load('worker/runtime-'+runtimeSuffix+'/artifact-candidate.mjs'));({inspectPrebidArtifact:inspectPrebid}=await load('worker/runtime/prebid-artifact-check-v2.mjs'));
 registration={descriptor,release,kitComponents,nativeProof:nativeProof.proof,sourceHead:headBefore};
}

const variants=[{name:'cache-on'},{name:'gam-only',enablePrebid:false},{name:'promo-operations',pauseRefresh:false},{name:'route-context',enablePrebid:false,routeRules:true},{name:'cache-off',cache:false},{name:'accounts',aliases:true},{name:'cache-two',ids:['P1','P2']},{name:'manual',manual:true},{name:'dynamic',dynamic:true},{name:'feedback',feedback:true},{name:'feedback-pixels',feedback:true,pixels:true},{name:'feedback-two',feedback:true,ids:['P1','P2']},{name:'schedule',schedule:{mode:'firstThenFixed',firstSeconds:30,nextSeconds:60}}];
const files={},packages=[];async function put(path,bytes){await mkdir(dirname(resolve(out,path)),{recursive:true});await writeFile(resolve(out,path),bytes,{flag:'wx'});files[path]=sha(bytes);}
for(const variant of variants){
 const snapshot=managedMonetizationSite(variant),input=previewInput(snapshot,descriptor,'20261211_120000'),requirements=prebidRequirements(input,JSON.parse(snapshot.config.config_json),prebid.version);assert.deepEqual(requirements.issues,[]);assert(requirements.modules.every(module=>prebid.modules.includes(module)));
 let generated;
 if(artifactBuilder){
  const bytes=sdk.buffer.slice(sdk.byteOffset,sdk.byteOffset+sdk.byteLength),build={id:'native',publisher_id:snapshot.site.id,status:'current',version:prebid.version,file_key:`publishers/${snapshot.site.id}/prebid-builds/native/prebid.js`,modules_json:JSON.stringify(prebid.modules)};
  const report=requirements.required?await inspectPrebid({siteId:snapshot.site.id,builds:[build],requirements},{async get(){return{size:bytes.byteLength,customMetadata:{sha256:sha(sdk),version:prebid.version},async arrayBuffer(){return bytes;}};}}):null;if(requirements.required)assert.equal(report.status,'checked',JSON.stringify(report));
  const artifact=await artifactBuilder({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261211_120000',prebid:requirements.required?{bytes,report}:null});
  generated={adsJs:artifact.files['ads.js'],adsMinJs:artifact.files['ads.min.js']};await put(variant.name+'/artifact-manifest.json',artifact.files['manifest.json']);await put(variant.name+'/artifact-config.json',artifact.files['config.json']);
 }else{const source=compileRuntime(input);generated=await finalizeJavaScript(source.adsJs,{cleanComments:true});}
 for(const program of ['ads.js','ads.min.js']){const path=variant.name+'/'+program;await put(path,generated[program==='ads.js'?'adsJs':'adsMinJs']);packages.push({variant:variant.name,program,path,sha256:files[path]});}
 await put(variant.name+'/input.json',JSON.stringify(input,null,2)+'\n');await put(variant.name+'/snapshot.json',JSON.stringify(snapshot,null,2)+'\n');
}
const after=await runtimeSource(candidate);assert.equal(after.codeSha256,before.codeSha256,'Candidate changed during fixture generation; discard and regenerate a coherent receipt.');
if(registration)assert.equal(execFileSync('git',['rev-parse','HEAD'],{cwd:candidate,encoding:'utf8'}).trim(),headBefore,'Registered qualification must cover one exact source head.');
await symlink(resolve(native,'prebid.js'),resolve(out,'prebid.js'));files['prebid.js']=sha(sdk);
const gpt=JSON.parse(await readFile(resolve(root,'vendor/gpt/m202611120201/manifest.json'),'utf8'));for(const row of gpt.files)assert.equal(sha(await readFile(resolve(root,'vendor/gpt/m202611120201',row.file))),row.sha256);
const manifest={schemaVersion:1,kind:'independent-managed-monetization-qa',runtimeSuffix,runtimeVersion,runtimeId,productionReady:false,registered:!!registration,registration,candidateRoot:candidate,candidateCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:candidate,encoding:'utf8'}).trim(),candidateDirty:!!execFileSync('git',['status','--porcelain'],{cwd:candidate,encoding:'utf8'}).trim(),source:before,prebid,nativeBuild,gpt,files,packages,scope:(registration?'Exact registered artifact-builder output, matching current source, generated descriptor, immutable history and kit closure.':'Explicit unregistered compiler candidate only.')+' Real pinned Prebid/GPT with locally intercepted synthetic transport. No publisher change, SSP acceptance, revenue or complete-format parity claim.'};
await put('manifest.json',JSON.stringify(manifest,null,2)+'\n');console.log(JSON.stringify({out,runtimeVersion,registered:!!registration,sourceSha256:before.codeSha256,variants:variants.map(row=>row.name),programs:packages.length}));
