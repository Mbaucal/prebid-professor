/** Independent special-format fixtures. No publisher data or registry writes. */
import assert from 'node:assert/strict';
import {mkdir,readFile,readdir,writeFile,symlink} from 'node:fs/promises';
import {resolve,dirname} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {bidCacheSite} from '../tests/runtime/bid-cache323-site.mjs';

const root=resolve(import.meta.dirname,'..'),args={};
for(let i=2;i<process.argv.length;i+=2){assert(['--runtime-root','--out','--mode'].includes(process.argv[i])&&process.argv[i+1]);args[process.argv[i]]=process.argv[i]==='--mode'?process.argv[i+1]:resolve(process.argv[i+1]);}
const source=args['--runtime-root']??root,out=args['--out']??resolve(root,'.generated/managed-special-formats');
const mode=args['--mode']??'development';assert(['development','registered'].includes(mode),'Choose development or registered qualification.');
assert.equal((await readdir(out).catch(error=>{if(error.code==='ENOENT')return[];throw error;})).length,0,'Preserve earlier evidence.');await mkdir(out,{recursive:true});
const load=path=>import(pathToFileURL(resolve(source,path))),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const git=(...args)=>execFileSync('git',args,{cwd:source,encoding:'utf8'}).trim(),head=git('rev-parse','HEAD'),dirty=!!git('status','--porcelain');
const {compileRuntime335,idempotentStickyStyles}=await load('worker/runtime-335/compiler.mjs'),{previewInput}=await load('worker/runtime-335/snapshot.mjs'),{runtime335Source}=await load('scripts/prepare-runtime335.mjs');
const {finalizeJavaScript}=await load('worker/runtime/artifact-minifier.mjs'),{stickyStyles,installSharedStickyStyles}=await load('worker/runtime-3191/styles.mjs');
const {descriptor:parent}=await load('.generated/runtime-333-manifest.mjs'),before=await runtime335Source(source);
let descriptor={...parent,id:'ad-runtime-3.35.0',version:'3.35.0',codeSha256:before.codeSha256,channel:'preview'},release=null;
if(mode==='registered'){
 assert.equal(dirty,false,'Registered qualification requires a clean, committed source worktree.');
 const generated=await load('.generated/runtime-335-manifest.mjs'),{validateRuntimeDescriptor}=await load('worker/runtime/version-pin.mjs');
 const history=JSON.parse(await readFile(resolve(source,'worker/runtime/runtime-releases.json'),'utf8'));
 release=history.find(row=>row.id==='ad-runtime-3.35.0'&&row.version==='3.35.0');assert(release,'The exact runtime must be registered.');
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
 const input=previewInput(snapshot,descriptor,'20261211_120000'),compiled=compileRuntime335(input),styled=idempotentStickyStyles(installSharedStickyStyles(compiled.adsJs,stickyStyles(input.options.sticky.bottomAdUnitId))),result=await finalizeJavaScript(styled,{cleanComments:true});
 await put(variant+'/snapshot.json',JSON.stringify(snapshot,null,2)+'\n');await put(variant+'/input.json',JSON.stringify(input,null,2)+'\n');await put(variant+'/sticky.css',stickyStyles(input.options.sticky.bottomAdUnitId));
 for(const program of ['ads.js','ads.min.js']){const path=variant+'/'+program;await put(path,result[program==='ads.js'?'adsJs':'adsMinJs']);packages.push({variant,program,path,sha256:files[path]});}
}
const native=resolve(root,'vendor/prebid/ad-viewability-11.34.0-1'),pb=await readFile(resolve(native,'prebid.js'));assert.equal(sha(pb),'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc');await symlink(resolve(native,'prebid.js'),resolve(out,'prebid.js'));files['prebid.js']=sha(pb);
const gpt=JSON.parse(await readFile(resolve(root,'vendor/gpt/m202611120201/manifest.json'),'utf8'));for(const row of gpt.files)assert.equal(sha(await readFile(resolve(root,'vendor/gpt/m202611120201',row.file))),row.sha256);
const after=await runtime335Source(source);assert.equal(after.codeSha256,before.codeSha256,'Runtime source changed during preparation.');
assert.equal(git('rev-parse','HEAD'),head,'Source HEAD changed during qualification.');assert.equal(!!git('status','--porcelain'),dirty,'Source worktree changed during qualification.');
await put('manifest.json',JSON.stringify({schemaVersion:1,kind:'independent-managed-special-format-qa',mode,qualification:mode==='registered'?'registered-runtime':'unregistered-development-candidate',registered:mode==='registered',productionReady:false,runtime:descriptor,registeredSourceCommit:release?.sourceCommit??null,registeredSourceSha256:release?.codeSha256??null,source:before,sourceRoot:source,sourceCommit:head,sourceDirty:dirty,files,packages,gpt,scope:'Synthetic saved configuration and locally intercepted unmodified native GPT/Prebid only. No publisher, live GAM, SSP acceptance or paid traffic.'},null,2)+'\n');
console.log(JSON.stringify({out,mode,sourceSha256:before.codeSha256,variants:packages.length/2}));
