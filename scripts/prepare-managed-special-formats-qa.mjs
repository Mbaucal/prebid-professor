/** Independent special-format fixtures. No publisher data or registry writes. */
import assert from 'node:assert/strict';
import {mkdir,readFile,readdir,writeFile,symlink} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {bidCacheSite} from '../tests/runtime/bid-cache323-site.mjs';

const root=resolve(import.meta.dirname,'..'),args={};
for(let i=2;i<process.argv.length;i+=2){assert(['--runtime-root','--out','--mode','--version'].includes(process.argv[i])&&process.argv[i+1]);args[process.argv[i]]=['--mode','--version'].includes(process.argv[i])?process.argv[i+1]:resolve(process.argv[i+1]);}
const source=args['--runtime-root']??root,out=args['--out']??resolve(root,'.generated/managed-special-formats');
const mode=args['--mode']??'development';assert(['development','registered'].includes(mode),'Choose development or registered qualification.');
const selectedVersion=args['--version']??'3350',profiles={3350:{version:'3.35.0',suffix:'335'},3351:{version:'3.35.1',suffix:'3351'},3352:{version:'3.35.2',suffix:'3352'}};
assert(Object.hasOwn(profiles,selectedVersion),'Choose --version 3350, 3351 or 3352.');
const {version,suffix}=profiles[selectedVersion],runtimeId=`ad-runtime-${version}`;
assert.equal((await readdir(out).catch(error=>{if(error.code==='ENOENT')return[];throw error;})).length,0,'Preserve earlier evidence.');await mkdir(out,{recursive:true});
const load=path=>import(pathToFileURL(resolve(source,path))),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const git=(...args)=>execFileSync('git',args,{cwd:source,encoding:'utf8'}).trim(),head=git('rev-parse','HEAD'),dirty=!!git('status','--porcelain');
const compiler=await load(`worker/runtime-${suffix}/compiler.mjs`),{previewInput}=await load(`worker/runtime-${suffix}/snapshot.mjs`),preparation=await load(`scripts/prepare-runtime${suffix}.mjs`);
const compile=compiler[`compileRuntime${suffix}`],{idempotentStickyStyles}=compiler,runtimeSource=preparation[`runtime${suffix}Source`];assert.equal(typeof compile,'function');assert.equal(typeof runtimeSource,'function');
const {finalizeJavaScript}=await load('worker/runtime/artifact-minifier.mjs'),{stickyStyles,installSharedStickyStyles}=await load('worker/runtime-3191/styles.mjs');
const {descriptor:parent}=await load('.generated/runtime-333-manifest.mjs'),before=await runtimeSource(source);
let descriptor={...parent,id:runtimeId,version,codeSha256:before.codeSha256,channel:'preview'},release=null;
if(mode==='registered'){
 assert.equal(dirty,false,'Registered qualification requires a clean, committed source worktree.');
 const generated=await load(`.generated/runtime-${suffix}-manifest.mjs`),{validateRuntimeDescriptor}=await load('worker/runtime/version-pin.mjs');
 const history=JSON.parse(await readFile(resolve(source,'worker/runtime/runtime-releases.json'),'utf8'));
 release=history.find(row=>row.id===runtimeId&&row.version===version);assert(release,'The exact runtime must be registered.');
 assert.match(release.sourceCommit,/^[a-f0-9]{40}$/);assert.equal(release.codeSha256,before.codeSha256,'Registered source closure differs from current runtime bytes.');
 assert.deepEqual(validateRuntimeDescriptor(generated.descriptor),validateRuntimeDescriptor(release),'Generated descriptor differs from the immutable registered row.');
 assert.deepEqual(generated.sourceComponents,before.components,'Generated source component manifest differs from the recomputed closure.');
 git('merge-base','--is-ancestor',release.sourceCommit,head);
 for(const component of before.components){
  if(component.path==='reference391.mjs')continue; // Virtual locked reference is verified by canonical preparation.
  assert.equal(sha(execFileSync('git',['show',`${release.sourceCommit}:${component.path}`],{cwd:source})),component.sha256,`Registered sourceCommit differs: ${component.path}`);
 }
 descriptor=generated.descriptor;
}
const files={},packages=[];async function put(path,value){await mkdir(dirname(resolve(out,path)),{recursive:true});await writeFile(resolve(out,path),value,{flag:'wx'});files[path]=sha(value);}
for(const variant of ['sticky-gam','takeover-gam','outstream-prebid','interstitial-gam']){
 const snapshot=bidCacheSite({takeOver:variant==='takeover-gam'||variant==='interstitial-gam',outstream:variant==='outstream-prebid'}),config=JSON.parse(snapshot.config.config_json);
 snapshot.site={id:'managed-special-qa',name:'Synthetic managed formats',domain:'managed-special.example.invalid',gam_path:'/12345/managed-special/'};
 config.enablePrebid=variant==='outstream-prebid';config.runtimeControls.integrationKitFormat='both';config.userSync={syncEnabled:false,syncsPerBidder:0,syncDelay:0,auctionDelay:0,userIds:[]};
 if(!config.enablePrebid)snapshot.bidders=[];
 if(config.runtimeControls.adPositions)config.runtimeControls.adPositions.Overlay.demand='gam';
 config.runtimeControls.sticky.bottomAdUnitId=variant==='sticky-gam'?'P1':'';
 if(variant==='outstream-prebid'){
  snapshot.bidders=snapshot.bidders.filter(row=>row.bidder==='pubmatic');
  config.runtimeControls.outstream.units.P2={...config.runtimeControls.outstream.units.P2,playerSizing:'size-map',playerSizes:{'video@768x0':[640,360]}};
  delete config.runtimeControls.outstream.units.P2.playerSize;
  snapshot.maps.find(row=>row.name==='video').map_json=JSON.stringify([{viewport:[0,0],sizes:[[320,180]]},{viewport:[768,0],sizes:[[640,360]]},{viewport:[1600,0],sizes:[]}]);
 }
 snapshot.config.config_json=JSON.stringify(config);
 const input=previewInput(snapshot,descriptor,'20261211_120000'),compiled=compile(input),styled=idempotentStickyStyles(installSharedStickyStyles(compiled.adsJs,stickyStyles(input.options.sticky.bottomAdUnitId))),result=await finalizeJavaScript(styled,{cleanComments:true});
 await put(variant+'/snapshot.json',JSON.stringify(snapshot,null,2)+'\n');await put(variant+'/input.json',JSON.stringify(input,null,2)+'\n');await put(variant+'/sticky.css',stickyStyles(input.options.sticky.bottomAdUnitId));
 for(const program of ['ads.js','ads.min.js']){const path=variant+'/'+program;await put(path,result[program==='ads.js'?'adsJs':'adsMinJs']);packages.push({variant,program,path,sha256:files[path]});}
}
const sdkProfile=selectedVersion==='3350'?'ad-viewability-11.34.0-1':'ad-viewability-managed-11.34.0-2',sdkSha=selectedVersion==='3350'?'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc':'46503f6e911d8a3c27cbee86f886033ab78cef99521b43f7e4cfb1a09952af88';
const native=resolve(root,'vendor/prebid',sdkProfile),pb=await readFile(resolve(native,'prebid.js')),sdkManifest=JSON.parse(await readFile(resolve(native,'manifest.json'),'utf8'));assert.equal(sha(pb),sdkSha);assert.equal(sdkManifest.buildSha256,sdkSha);await symlink(resolve(native,'prebid.js'),resolve(out,'prebid.js'));files['prebid.js']=sha(pb);
const gpt=JSON.parse(await readFile(resolve(root,'vendor/gpt/m202611120201/manifest.json'),'utf8'));for(const row of gpt.files)assert.equal(sha(await readFile(resolve(root,'vendor/gpt/m202611120201',row.file))),row.sha256);
const after=await runtimeSource(source);assert.equal(after.codeSha256,before.codeSha256,'Runtime source changed during preparation.');
assert.equal(git('rev-parse','HEAD'),head,'Source HEAD changed during qualification.');assert.equal(!!git('status','--porcelain'),dirty,'Source worktree changed during qualification.');
await put('manifest.json',JSON.stringify({schemaVersion:1,kind:'independent-managed-special-format-qa',mode,version,selectedVersion,qualification:mode==='registered'?'registered-runtime':'unregistered-development-candidate',registered:mode==='registered',productionReady:false,runtime:descriptor,prebidBuild:{profile:sdkProfile,sha256:sdkSha,sourceCommit:sdkManifest.sourceCommit},registeredSourceCommit:release?.sourceCommit??null,registeredSourceSha256:release?.codeSha256??null,source:before,sourceRoot:source,sourceCommit:head,sourceDirty:dirty,files,packages,gpt,scope:'Synthetic saved configuration and locally intercepted unmodified native GPT/Prebid only. No publisher, live GAM, SSP acceptance or paid traffic.'},null,2)+'\n');
console.log(JSON.stringify({out,mode,version,sourceSha256:before.codeSha256,variants:packages.length/2}));
