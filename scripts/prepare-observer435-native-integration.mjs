/** Test-only native integration build. The extra audit provider is never a production artifact. */
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir,readFile,readdir,writeFile,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {observer435Sha as sha} from './observer435-patch.mjs';
import {observer435SitePatchedSource,normalizeObserver435SiteBanner} from './observer435-site-pins.mjs';
import {observer435IntegrationCandidate} from './observer435-integration-candidate.mjs';
import {parsePrebidHeader} from '../worker/runtime/prebid-artifact-check-v2.mjs';
const root=resolve(import.meta.dirname,'..'),args=process.argv.slice(2),options={};
for(let i=0;i<args.length;i+=2){
  assert(['--upstream','--out','--candidate'].includes(args[i])&&args[i+1]&&!Object.hasOwn(options,args[i]),
    'Use --upstream <owned patched checkout> --out <empty fixture directory> [--candidate <production candidate directory>].');
  options[args[i]]=resolve(args[i+1]);
}
assert(options['--upstream']&&options['--out'],'An owned upstream checkout and empty output directory are required.');
const upstream=options['--upstream'],out=options['--out'];
assert.equal((await readdir(out).catch(error=>{if(error.code==='ENOENT')return[];throw error;})).length,0,'Fixture directory must be empty.');
function run(command,argv,capture=false,trim=true){const result=spawnSync(command,argv,{cwd:upstream,encoding:'utf8',stdio:capture?'pipe':'inherit',env:{...process.env,PUPPETEER_SKIP_DOWNLOAD:'true'}});assert.equal(result.status,0,result.stderr||result.error||'Native fixture build failed.');return trim?(result.stdout??'').trim():(result.stdout??'');}
const selected=await observer435IntegrationCandidate(options['--candidate']??resolve(root,'vendor/prebid/observer-lifecycle-11.34.0-tessera-1'));
const {candidate,pin,modules,extraModules}=selected;
assert.equal(run('git',['rev-parse','HEAD'],true),pin.commit);
assert.equal(sha(await readFile(resolve(upstream,'package-lock.json'))),pin.lockSha256);
for(const file of candidate.patches){
  const original=run('git',['show',`HEAD:${file.name}`],true,false);
  const expected=observer435SitePatchedSource(file.name,original,pin.version);
  assert.equal(sha(expected),file.afterSha256,'Candidate patch differs from the reviewed source patch.');
  assert.equal((await readFile(resolve(upstream,file.name),'utf8')),expected,'Patched source changed.');
}
assert.deepEqual(run('git',['diff','--name-only'],true).split('\n').filter(Boolean).sort(),Object.keys(pin.before).sort(),'Unexpected upstream changes.');
if(candidate.canonicalContextualModule){
  const declared=candidate.canonicalContextualModule;
  assert.equal(declared.path,'worker/runtime-321/prebid-module.mjs','Unknown canonical contextual source path.');
  assert.equal(sha(await readFile(resolve(root,declared.path))),declared.sourceFileSha256,'Canonical contextual module source changed.');
  assert.equal(sha(await readFile(resolve(upstream,'modules/contextualSignalsRtdProvider.js'))),declared.contentSha256,'Upstream contextual provider changed.');
}
const customModules=run('git',['ls-files','--others','--exclude-standard','--','modules'],true).split('\n').filter(Boolean);
assert(customModules.every(name=>candidate.canonicalContextualModule&&name==='modules/contextualSignalsRtdProvider.js'),'Undeclared custom source in the upstream checkout.');
const moduleName='contextualAuditRtdProvider',path=`modules/${moduleName}.js`;
assert.equal(run('git',['ls-files',path],true),'','Audit provider must not overwrite tracked source.');
assert(!existsSync(resolve(upstream,path)),'Audit provider must not replace an existing untracked source.');
const audit=await readFile(resolve(root,'tests/contextual-native/audit-rtd-provider.js'));
await writeFile(resolve(upstream,path),audit,{flag:'wx'});
try{
run('npx',['--no-install','gulp','build',`--modules=${modules.join(',')}`]);
for(const file of candidate.patches)assert.equal(sha(await readFile(resolve(upstream,file.name))),file.afterSha256);
assert.equal(sha(await readFile(resolve(upstream,'package-lock.json'))),pin.lockSha256);
const normalized=normalizeObserver435SiteBanner(await readFile(resolve(upstream,'build/dist/prebid.js')),candidate.buildDate,pin.version),{bytes}=normalized;
assert.deepEqual(parsePrebidHeader(bytes.toString('utf8').slice(0,500000)),{version:pin.version,modules},'Native fixture changed the declared full module profile.');
const manifest={...candidate,kind:'observer435-native-integration-fixture',variant:'fixture-only-with-audit-provider',isProductionCandidate:false,
  modules,byteSize:bytes.length,buildSha256:sha(bytes),productionCandidateSha256:candidate.buildSha256,
  productionManifestSha256:selected.manifestSha256,
  upstreamBannerDate:normalized.upstreamBannerDate,executableBodySha256:normalized.executableBodySha256,
  moduleSelection:{kind:'synthetic-integration-extension',productionProfile:candidate.moduleSelection,productionModules:candidate.modules,extraModules},
  auditModule:{path:'tests/contextual-native/audit-rtd-provider.js',sha256:sha(audit)},
  scope:`Synthetic native regression instrumentation only. All ${candidate.modules.length} production modules are retained with ${extraModules.length} declared test modules. Not for publisher upload.`};
delete manifest.rendererSha256;delete manifest.patchSha256;
await mkdir(out,{recursive:true});
await writeFile(resolve(out,'prebid.js'),bytes,{flag:'wx'});
await writeFile(resolve(out,'prebid-config.json'),JSON.stringify({version:pin.version,modules},null,2)+'\n',{flag:'wx'});
await writeFile(resolve(out,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify({fixture:true,output:out,modules:modules.length,buildSha256:manifest.buildSha256}));
}finally{
  assert.equal(sha(await readFile(resolve(upstream,path))),sha(audit),'Refusing to remove changed audit source.');
  await unlink(resolve(upstream,path));
}
