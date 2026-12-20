/** Prepare native qualification of unmodified 3.37.4 Novosti package bytes. */
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {pathToFileURL,fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {spawnSync} from 'node:child_process';
import {novostiLayoutSnapshot,novostiReferenceLayoutSnapshot,NOVOSTI_ORIGINAL_ZIP_SHA256} from '../tests/support/novosti-layout3374.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const argument=(name,fallback=null)=>{const index=process.argv.indexOf(name);return index<0?fallback:process.argv[index+1];};
async function writeCandidate(directory,candidate){
  await mkdir(directory,{recursive:true});
  for(const [name,bytes]of Object.entries(candidate.files))await writeFile(join(directory,name),bytes);
}
export async function prepareNovosti3374({output,packageDirectory=null,controlDirectory=null,referenceDirectory=null,originalZip=null,runtimeRoot=fileURLToPath(new URL('..',import.meta.url))}){
  const [{descriptor},{buildArtifactCandidate},{normalizeContainerLayoutSettings},{candidate3373}]=await Promise.all([
    import(pathToFileURL(join(runtimeRoot,'.generated/runtime-3374-manifest.mjs')).href),import(pathToFileURL(join(runtimeRoot,'worker/runtime-3374/artifact-candidate.mjs')).href),
    import(pathToFileURL(join(runtimeRoot,'shared/container-layout/settings.mjs')).href),
    import(pathToFileURL(join(runtimeRoot,'scripts/verify-runtime3373-branding.mjs')).href),
  ]);
  await mkdir(output,{recursive:true});
  const frozen=JSON.parse(await readFile(new URL('../tests/support/runtime3374-frozen3373.json',import.meta.url),'utf8'));
  const history=JSON.parse(await readFile(join(runtimeRoot,'worker/runtime/runtime-releases.json'),'utf8'));
  const boundary=history.findIndex(row=>row.id==='ad-runtime-3.37.4');
  assert(boundary>=0&&history.filter(row=>row.id==='ad-runtime-3.37.4').length===1,'Expected one 3.37.4 history boundary');
  // Releases registered after 3.37.4 may precede it. Its historical predecessors
  // still match the original frozen count and hash without re-baselining them.
  const retained=history.slice(boundary+1);
  assert.equal(retained.length,frozen.priorReleaseRecords);
  assert.equal(hash(JSON.stringify(retained)),frozen.priorReleaseRecordsSha256,'Prior release records changed');
  // Recompile the previous frozen version at its unchanged timestamp. Every
  // canonical byte must still match the baseline captured before this change.
  const previous=await candidate3373();
  assert.deepEqual(Object.keys(previous.files).sort(),Object.keys(frozen.files).sort());
  for(const [name,entry]of Object.entries(frozen.files)){
    assert.equal(hash(previous.files[name]),entry.sha256,'Frozen3373 file changed: '+name);
    assert.equal(previous.files[name].length,entry.byteSize);
  }
  const snapshot=novostiLayoutSnapshot();
  const candidate=source=>buildArtifactCandidate({snapshot:source,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261218_140000'});
  const directory=packageDirectory?resolve(packageDirectory):join(output,'candidate-package');
  if(!packageDirectory)await writeCandidate(directory,await candidate(snapshot));
  const control=controlDirectory?resolve(controlDirectory):join(output,'control3373');
  if(!controlDirectory)await writeCandidate(control,previous);
  const aliasSnapshot=structuredClone(snapshot),aliasConfig=JSON.parse(aliasSnapshot.config.config_json);
  aliasConfig.runtimeControls.publisherCompatibility.units.Billboard={domId:'P1'};
  aliasConfig.runtimeControls.publisherCompatibility.units.P1={domId:'slot:box'};
  aliasSnapshot.config.config_json=JSON.stringify(aliasConfig);
  const aliasCollision=join(output,'alias-collision');await writeCandidate(aliasCollision,await candidate(aliasSnapshot));
  const manifest=JSON.parse(await readFile(join(directory,'manifest.json'),'utf8'));
  assert.equal(manifest.runtime.runtimeId,'ad-runtime-3.37.4');
  assert.equal(manifest.runtime.runtimeVersion,'3.37.4');
  assert.equal(manifest.runtime.runtimeSha256,descriptor.codeSha256,'Package does not attest the currently qualified source');
  const config=JSON.parse(await readFile(join(directory,'config.json'),'utf8'));
  const previousConfig=JSON.parse(new TextDecoder().decode(previous.files['config.json']));
  const controlConfig=JSON.parse(await readFile(join(control,'config.json'),'utf8'));
  assert.equal(controlConfig.runtime.runtimeId,'ad-runtime-3.37.3');
  assert.equal(config.siteId,'novosti-rs');
  const expectedSettings=normalizeContainerLayoutSettings(JSON.parse(snapshot.config.config_json).runtimeControls,snapshot.units);
  assert.deepEqual(config.containerRecovery,expectedSettings.containerRecovery);
  assert.deepEqual(config.layoutPolicies,expectedSettings.layoutPolicies,'Saved target layout policies differ from the explicit real-template configuration');
  assert.equal(config.core.explicitUnits.length,28);
  assert.equal(Object.keys(config.core.sizeMapsRaw).length,8);
  assert.deepEqual(config.core.sizeMapsRaw,previousConfig.core.sizeMapsRaw,'Existing Novosti maps changed');
  assert.deepEqual(config.publisherBindings,previousConfig.publisherBindings,'Existing publisher mappings changed');
  for(const unit of previousConfig.core.explicitUnits){
    const current=config.core.explicitUnits.find(row=>row.id===unit.id);assert(current,'Existing physical position missing: '+unit.id);
    for(const [key,value]of Object.entries(unit))assert.deepEqual(current[key],value,'Existing unit setting changed: '+unit.id+'/'+key);
  }
  assert.deepEqual(config.lazyRules,previousConfig.lazyRules,'Saved lazy-loading rules changed');
  assert.equal(config.options.enablePrebid,false);
  assert.deepEqual(config.core.bidders,[]);assert.equal(config.prebidBuild,null);
  for(const [key,value]of Object.entries(controlConfig.options))if(key!=='buildTimestamp')assert.deepEqual(config.options[key],value,'Existing runtime option changed: '+key);
  const files={};
  for(const name of ['manifest.json',...Object.keys(manifest.files)]){
    const bytes=await readFile(join(directory,name));files[name]={sha256:hash(bytes),byteSize:bytes.length};
    if(name!=='manifest.json'){
      assert.equal(files[name].sha256,manifest.files[name].sha256,name+' checksum mismatch');
      assert.equal(files[name].byteSize,manifest.files[name].byteSize,name+' size mismatch');
    }
  }
  const original=originalZip?{path:resolve(originalZip),sha256:hash(await readFile(originalZip))}:null;
  if(original)assert.equal(original.sha256,NOVOSTI_ORIGINAL_ZIP_SHA256,'Original hosted Novosti ZIP changed');
  assert(referenceDirectory,'Provide the separately generated, saved and reopened client reference ZIP via --reference-dir; do not reuse or edit target JS.');
  const reference=resolve(referenceDirectory),referenceManifest=JSON.parse(await readFile(join(reference,'manifest.json'),'utf8'));
  assert.equal(referenceManifest.runtime.runtimeId,'ad-runtime-3.37.4');
  assert.equal(referenceManifest.runtime.runtimeSha256,descriptor.codeSha256);
  const referenceConfig=JSON.parse(await readFile(join(reference,'config.json'),'utf8'));
  assert.equal(referenceConfig.siteId,'novosti-rs');
  const referenceSnapshot=novostiReferenceLayoutSnapshot(),referenceSettings=normalizeContainerLayoutSettings(JSON.parse(referenceSnapshot.config.config_json).runtimeControls,referenceSnapshot.units);
  assert.deepEqual(referenceConfig.containerRecovery,referenceSettings.containerRecovery);
  assert.deepEqual(referenceConfig.layoutPolicies,referenceSettings.layoutPolicies,'Saved centered reference policy differs from its separately declared profile');
  assert.deepEqual(referenceConfig.core.sizeMapsRaw,config.core.sizeMapsRaw);
  assert.deepEqual(referenceConfig.publisherBindings,config.publisherBindings);
  const referenceFiles={};
  for(const name of ['manifest.json',...Object.keys(referenceManifest.files)]){
    const bytes=await readFile(join(reference,name));referenceFiles[name]={sha256:hash(bytes),byteSize:bytes.length};
    if(name!=='manifest.json'){
      assert.equal(referenceFiles[name].sha256,referenceManifest.files[name].sha256);
      assert.equal(referenceFiles[name].byteSize,referenceManifest.files[name].byteSize);
    }
  }
  const inputs={schemaVersion:1,runtime:manifest.runtime,packageOrigin:packageDirectory?'unchanged downloaded package':'direct fixture candidate; not a hosted saved release',
    directory,control,aliasCollision,siteId:config.siteId,files,originalZip:original,
    referenceDirectory:reference,referenceFiles,referencePackageOrigin:'Separate saved/reopened client ZIP with explicit centered Citulje policy for frozen synthetic reference markup. Not the actual target package.',
    frozen3373:{records:retained.length,recordsSha256:hash(JSON.stringify(retained)),files:frozen.files},
    originalTemplates:'tests/support/novosti-original-templates3372',
    diagnosticBridge:'Test-only read-through alias maps the previous native geometry helpers to the new generic inspector; generated programs are not edited.',
    priorCoverage:'Reuses original template, branding, ordinary-size, lifecycle, Sticky, reference and alias checks. A new transition harness retains the original CMP, stale-event, insertion and no-fill checks, and replaces destroy-while-hidden with initialized-slot retention, no hidden send/refresh and retirement on active-copy change. Site-specific old CSS marker and identity-gate assertions are replaced by generic recovery checks and the separate universal QA suite.'};
  await writeFile(join(output,'inputs.json'),JSON.stringify(inputs,null,2)+'\n');
  return inputs;
}
async function main(){
  const output=resolve(argument('--out','.generated/runtime3374-novosti'));
  const inputs=await prepareNovosti3374({output,packageDirectory:argument('--package-dir'),controlDirectory:argument('--control-dir'),referenceDirectory:argument('--reference-dir'),originalZip:argument('--original-zip'),runtimeRoot:resolve(argument('--runtime-repo',fileURLToPath(new URL('..',import.meta.url))))});
  if(process.argv.includes('--prepare-only')){console.log(JSON.stringify({prepared:true,output,files:inputs.files}));return;}
  const result=spawnSync(process.env.CODEX_PRIMARY_RUNTIME_PYTHON||'python3',['scripts/verify-runtime3374-novosti.py',inputs.directory,'--control-dir',inputs.control,'--inputs',join(output,'inputs.json'),'--json',join(output,'report.json')],{stdio:'inherit',env:process.env});
  if(result.error)throw result.error;process.exitCode=result.status??1;
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)await main();
