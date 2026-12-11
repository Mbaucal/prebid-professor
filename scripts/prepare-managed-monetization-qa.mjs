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
for(let i=2;i<process.argv.length;i+=2){assert(['--runtime-root','--out','--prebid'].includes(process.argv[i])&&process.argv[i+1]);args[process.argv[i]]=resolve(process.argv[i+1]);}
const candidate=args['--runtime-root']??root,out=args['--out']??resolve(root,'.generated/managed-monetization-qa'),native=args['--prebid']??resolve(root,'vendor/prebid/ad-viewability-11.34.0-1');
assert.equal((await readdir(out).catch(error=>{if(error.code==='ENOENT')return [];throw error;})).length,0,'Use an empty immutable evidence directory.');
const load=path=>import(pathToFileURL(resolve(candidate,path)).href),sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const {compileRuntime335}=await load('worker/runtime-335/compiler.mjs'),{previewInput}=await load('worker/runtime-335/snapshot.mjs'),{runtime335Source}=await load('scripts/prepare-runtime335.mjs');
const {descriptor:parent}=await load('.generated/runtime-333-manifest.mjs'),{prebidRequirements}=await load('worker/runtime-335/prebid-requirements.mjs');
const sdk=await readFile(resolve(native,'prebid.js')),prebid=JSON.parse(await readFile(resolve(native,'prebid-config.json'),'utf8')),nativeBuild=JSON.parse(await readFile(resolve(native,'manifest.json'),'utf8'));
assert.equal(prebid.version,'11.34.0');assert.equal(nativeBuild.sourceCommit,'195e0c6069928ed906bde550cb4e4183d1dc8474');assert.equal(sha(sdk),'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc');assert.equal(nativeBuild.buildSha256,sha(sdk));
assert.deepEqual(prebid.modules,nativeBuild.modules);assert(!prebid.modules.includes('viewability401Qa'));
const before=await runtime335Source(candidate),descriptor={...parent,id:'ad-runtime-3.35.0',version:'3.35.0',channel:'preview',codeSha256:before.codeSha256};

const variants=[{name:'cache-on'},{name:'cache-off',cache:false},{name:'accounts',aliases:true},{name:'manual',manual:true},{name:'dynamic',dynamic:true},{name:'feedback',feedback:true},{name:'feedback-pixels',feedback:true,pixels:true},{name:'feedback-two',feedback:true,ids:['P1','P2']},{name:'schedule',schedule:{mode:'firstThenFixed',firstSeconds:30,nextSeconds:60}}];
const files={},packages=[];async function put(path,bytes){await mkdir(dirname(resolve(out,path)),{recursive:true});await writeFile(resolve(out,path),bytes,{flag:'wx'});files[path]=sha(bytes);}
for(const variant of variants){
 const snapshot=managedMonetizationSite(variant),input=previewInput(snapshot,descriptor,'20261211_120000'),requirements=prebidRequirements(input,JSON.parse(snapshot.config.config_json),prebid.version);assert.deepEqual(requirements.issues,[]);assert(requirements.modules.every(module=>prebid.modules.includes(module)));
 const source=compileRuntime335(input),generated=await finalizeJavaScript(source.adsJs,{cleanComments:true});
 for(const program of ['ads.js','ads.min.js']){const path=variant.name+'/'+program;await put(path,generated[program==='ads.js'?'adsJs':'adsMinJs']);packages.push({variant:variant.name,program,path,sha256:files[path]});}
 await put(variant.name+'/input.json',JSON.stringify(input,null,2)+'\n');await put(variant.name+'/snapshot.json',JSON.stringify(snapshot,null,2)+'\n');
}
const after=await runtime335Source(candidate);assert.equal(after.codeSha256,before.codeSha256,'Candidate changed during fixture generation; discard and regenerate a coherent receipt.');
await symlink(resolve(native,'prebid.js'),resolve(out,'prebid.js'));files['prebid.js']=sha(sdk);
const gpt=JSON.parse(await readFile(resolve(root,'vendor/gpt/m202611120201/manifest.json'),'utf8'));for(const row of gpt.files)assert.equal(sha(await readFile(resolve(root,'vendor/gpt/m202611120201',row.file))),row.sha256);
const manifest={schemaVersion:1,kind:'independent-unregistered-managed-monetization-qa',productionReady:false,registered:false,candidateRoot:candidate,candidateCommit:execFileSync('git',['rev-parse','HEAD'],{cwd:candidate,encoding:'utf8'}).trim(),candidateDirty:!!execFileSync('git',['status','--porcelain'],{cwd:candidate,encoding:'utf8'}).trim(),source:before,prebid,nativeBuild,gpt,files,packages,scope:'Exact unregistered compiler candidates; real pinned Prebid/GPT with locally intercepted synthetic transport. No publisher change, SSP acceptance, revenue, positive tracking-pixel or complete-format parity claim.'};
await put('manifest.json',JSON.stringify(manifest,null,2)+'\n');console.log(JSON.stringify({out,unregistered:true,sourceSha256:before.codeSha256,variants:variants.map(row=>row.name),programs:packages.length}));
