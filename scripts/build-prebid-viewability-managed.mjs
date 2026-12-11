/** Separate pinned managed-lifecycle display-feedback build. Existing native releases remain unchanged. */
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir,readFile,readdir,realpath,writeFile,open,unlink} from 'node:fs/promises';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {pathToFileURL} from 'node:url';
import {OBSERVER435_BEFORE,applyObserver435Patch,observer435PatchedSource,observer435BuildDate,normalizeObserver435Banner} from './observer435-patch.mjs';
import {VIEWABILITY401_BEFORE,VIEWABILITY401_UPSTREAM,viewability401Sha as sha,viewability401Modules,viewability401PatchedSource,applyViewability401Patch} from './viewability401-patch.mjs';
import {AD_VIEWABILITY_LIFECYCLE_SOURCE,nativeAdViewabilityModuleSource} from '../worker/native-viewability-managed/native-module.mjs';

const root=resolve(import.meta.dirname,'..'),args=process.argv.slice(2),options={};
for(let index=0;index<args.length;index+=2) {
  const key=args[index],value=args[index+1];
  assert(['--out','--modules','--build-date','--audit-module','--upstream'].includes(key) && value && !Object.hasOwn(options,key),
    'Use --modules <complete profile JSON> [--out <empty generated directory>] [--upstream <generated checkout>] [--build-date YYYY-MM-DD] [--audit-module <test-only viewability401Qa.js>].');
  options[key]=key==='--build-date'?value:resolve(value);
}
assert(options['--modules'],'Select an explicit complete module profile with --modules.');
const pin=VIEWABILITY401_UPSTREAM,output=options['--out']??resolve(root,'.generated/viewability-managed-native-build');
const upstream=options['--upstream']??resolve(output,'upstream');
const buildDate=observer435BuildDate(options['--build-date']??new Date().toISOString().slice(0,10));
for(const path of [output,upstream]) {
  assert(path.startsWith(resolve(root,'.generated')+'/'),'Native candidates must stay in this worktree generated directory.');
  await mkdir(path,{recursive:true});
  assert.equal(await realpath(path),path,'Generated build paths must not redirect through symlinks.');
}
for(const label of ['production',...(options['--audit-module']?['audit']:[])]) assert.equal((await readdir(resolve(output,label)).catch(()=>[])).length,0,`Refusing to overwrite ${label} artifact.`);
const moduleInput=await readFile(options['--modules']),productionModules=viewability401Modules(JSON.parse(moduleInput));
function run(command,argv,cwd,capture=false) {
  const result=spawnSync(command,argv,{cwd,encoding:'utf8',stdio:capture?'pipe':'inherit',env:{...process.env,PUPPETEER_SKIP_DOWNLOAD:'true'}});
  assert.equal(result.status,0,`${command} ${argv.join(' ')} failed: ${result.stderr||result.error||''}`);
  return (result.stdout??'').trim();
}
if(!existsSync(resolve(upstream,'.git'))) {
  run('git',['init','-q'],upstream);run('git',['remote','add','origin','https://github.com/prebid/Prebid.js.git'],upstream);
  run('git',['fetch','--depth=1','origin',pin.commit],upstream);run('git',['checkout','--detach','FETCH_HEAD'],upstream);
}
assert.equal(run('git',['rev-parse','HEAD'],upstream,true),pin.commit,'Unreviewed native upstream commit.');
assert.equal(sha(await readFile(resolve(upstream,'package-lock.json'))),pin.lockSha256,'Native lock differs from reviewed pin.');
assert.equal(JSON.parse(await readFile(resolve(upstream,'package.json'),'utf8')).version,pin.version);
const buildLock=resolve(upstream,'.ad-viewability-build.lock'),lockHandle=await open(buildLock,'wx');
try {
  const allPatchedNames=[...new Set([...Object.keys(OBSERVER435_BEFORE),...Object.keys(VIEWABILITY401_BEFORE)])].sort();
  const sourceBefore={},sourceAfter={};
  for(const name of allPatchedNames) {
    const originalResult=spawnSync('git',['show',`${pin.commit}:${name}`],{cwd:upstream,encoding:'utf8'});
    assert.equal(originalResult.status,0);
    const original=originalResult.stdout;
    sourceBefore[name]=original;let expected=original;
    if(Object.hasOwn(OBSERVER435_BEFORE,name)) expected=observer435PatchedSource(name,expected);
    if(Object.hasOwn(VIEWABILITY401_BEFORE,name)) expected=viewability401PatchedSource(name,expected);
    sourceAfter[name]=expected;
    assert([sha(original),sha(expected)].includes(sha(await readFile(resolve(upstream,name)))),`Unexpected local native source: ${name}`);
  }
  const changed=run('git',['diff','--name-only'],upstream,true).split('\n').filter(Boolean);
  assert(changed.every(name=>allPatchedNames.includes(name)),'Unexpected modified upstream source.');
  const untracked=run('git',['ls-files','--others','--exclude-standard','--','modules','libraries'],upstream,true).split('\n').filter(Boolean);
  const allowedCustom=['modules/adViewability.js','modules/contextualSignalsRtdProvider.js','modules/viewability401Qa.js','libraries/adViewability401/lifecycle.js'];
  assert(untracked.every(name=>allowedCustom.includes(name)),'Undeclared native custom source.');
  for(const [name,source] of Object.entries(sourceBefore)) await writeFile(resolve(upstream,name),source);
  const canonicalPaths=['worker/native-viewability-managed/native-engine.mjs','worker/native-viewability-managed/native-module.mjs','scripts/viewability401-patch.mjs','scripts/build-prebid-viewability-managed.mjs','scripts/observer435-patch.mjs'];
  if(productionModules.includes('contextualSignalsRtdProvider')) canonicalPaths.push('worker/runtime-321/prebid-module.mjs');
  const integrationSourceCommit=run('git',['rev-parse','HEAD'],root,true),canonicalSources=[];
  for(const path of canonicalPaths) {
    const bytes=await readFile(resolve(root,path));
    const committed=spawnSync('git',['show',`${integrationSourceCommit}:${path}`],{cwd:root,encoding:null});
    assert.equal(committed.status,0,`Commit canonical native input before building: ${path}`);
    assert.equal(sha(committed.stdout),sha(bytes),`Uncommitted native input: ${path}`);
    canonicalSources.push({path,sha256:sha(bytes)});
  }
  const moduleSource=nativeAdViewabilityModuleSource();
  await mkdir(resolve(upstream,'libraries/adViewability401'),{recursive:true});
  await writeFile(resolve(upstream,'modules/adViewability.js'),moduleSource);
  await writeFile(resolve(upstream,'libraries/adViewability401/lifecycle.js'),AD_VIEWABILITY_LIFECYCLE_SOURCE);
  let contextualModuleSha256=null;
  if(productionModules.includes('contextualSignalsRtdProvider')) {
    const {PREBID_CONTEXTUAL_MODULE_SOURCE}=await import(pathToFileURL(resolve(root,'worker/runtime-321/prebid-module.mjs')));
    assert.equal(typeof PREBID_CONTEXTUAL_MODULE_SOURCE,'string');
    await writeFile(resolve(upstream,'modules/contextualSignalsRtdProvider.js'),PREBID_CONTEXTUAL_MODULE_SOURCE);
    contextualModuleSha256=sha(PREBID_CONTEXTUAL_MODULE_SOURCE);
  }
  for(const name of productionModules) assert(['.js','.ts',''].some(extension=>existsSync(resolve(upstream,'modules',name+extension))),`Missing actual upstream module: ${name}`);
  const observerPatches=await applyObserver435Patch(upstream),viewabilityPatches=await applyViewability401Patch(upstream);
  for(const [name,expected] of Object.entries(sourceAfter)) assert.equal(sha(await readFile(resolve(upstream,name))),sha(expected));
  const receiptPath=resolve(upstream,'.ad-viewability-install.json'),installedLock=resolve(upstream,'node_modules/.package-lock.json');
  const tools={nodeVersion:process.version,npmVersion:run('npm',['--version'],upstream,true)};
  if(!existsSync(receiptPath)) {
    run('npm',['ci','--ignore-scripts','--no-audit','--no-fund'],upstream);
    await writeFile(receiptPath,JSON.stringify({sourceCommit:pin.commit,lockSha256:pin.lockSha256,installedLockSha256:sha(await readFile(installedLock)),...tools},null,2)+'\n',{flag:'wx'});
  } else {
    const installed=JSON.parse(await readFile(receiptPath,'utf8'));
    assert.equal(installed.sourceCommit,pin.commit);assert.equal(installed.lockSha256,pin.lockSha256);
    assert.equal(installed.installedLockSha256,sha(await readFile(installedLock)),'Installed native lock changed; use a fresh generated checkout.');
    assert.equal(installed.nodeVersion,tools.nodeVersion);assert.equal(installed.npmVersion,tools.npmVersion);
  }
  const variants=[{label:'production',modules:productionModules}];
  if(options['--audit-module']) {
    const audit=await readFile(options['--audit-module']);
    assert(audit.byteLength>0 && audit.byteLength<=200000,'Invalid synthetic audit module.');
    await writeFile(resolve(upstream,'modules/viewability401Qa.js'),audit);
    variants.push({label:'audit',modules:[...productionModules,'viewability401Qa'].sort(),audit:{path:options['--audit-module'],sha256:sha(audit)}});
  }
  const results={};
  for(const variant of variants) {
    run('npx',['--no-install','gulp','build',`--modules=${variant.modules.join(',')}`],upstream);
    assert.equal(sha(await readFile(resolve(upstream,'package-lock.json'))),pin.lockSha256,'Native build changed pinned lock.');
    assert.deepEqual(run('git',['diff','--name-only'],upstream,true).split('\n').filter(Boolean).sort(),allPatchedNames);
    for(const [name,expected] of Object.entries(sourceAfter)) assert.equal(sha(await readFile(resolve(upstream,name))),sha(expected),'Build changed patched source.');
    assert.equal(sha(await readFile(resolve(upstream,'modules/adViewability.js'))),sha(moduleSource));
    const raw=await readFile(resolve(upstream,'build/dist/prebid.js'));
    const normalized=normalizeObserver435Banner(raw,buildDate),folder=resolve(output,variant.label);
    await mkdir(folder,{recursive:true});
    await writeFile(resolve(folder,'prebid.js'),normalized.bytes,{flag:'wx'});
    await writeFile(resolve(folder,'prebid-config.json'),JSON.stringify({version:pin.version,modules:variant.modules},null,2)+'\n',{flag:'wx'});
    const rendererSha256={};
    for(const renderer of ['display','native']) {
      const declaration=await readFile(resolve(upstream,`dist/src/creative-renderers/${renderer}.js`),'utf8');
      const prefix='export const RENDERER = ',start=declaration.indexOf(prefix);
      assert(start>=0,'Compiled renderer source missing.');
      const source=JSON.parse(declaration.slice(start+prefix.length).trim().replace(/;$/,''));
      assert.equal(typeof source,'string');assert(source.includes('window.render='),'Compiled renderer missing.');
      rendererSha256[renderer]=sha(source);
      await writeFile(resolve(folder,`renderer-${renderer}.js`),source,{flag:'wx'});
    }
    const manifest={schemaVersion:1,kind:variant.audit?'ad-prebid-audit-fixture':'ad-prebid-build-candidate',
      protocol:'ad-viewability-2',variant:'ad-viewability-managed-2',capabilities:['retire-slots','bfcache-suspend-resume'],prebidVersion:pin.version,sourceRepository:'https://github.com/prebid/Prebid.js',
      sourceCommit:pin.commit,upstreamLockSha256:pin.lockSha256,integrationSourceCommit,canonicalSources,
      modules:variant.modules,moduleSelection:{kind:'explicit-complete-profile',inputSha256:sha(moduleInput)},
      moduleContentSha256:sha(moduleSource),lifecycleSourceSha256:sha(AD_VIEWABILITY_LIFECYCLE_SOURCE),contextualModuleSha256,
      observerPatches,viewabilityPatches,rendererSha256,byteSize:normalized.bytes.length,buildSha256:sha(normalized.bytes),
      buildDate,upstreamBannerDate:normalized.upstreamBannerDate,executableBodySha256:normalized.executableBodySha256,...tools,
      feedbackScope:'Stock modern banner renderer with exact GPT slot retirement and retained-document suspension/resume; unknown legacy/custom/video/native/SafeFrame feedback is skipped. Other ad delivery is unchanged.',
      feedbackPolicy:'Known native TCF purpose 7 AND native activity rules. Higher-priority activity allow cannot override TCF denial for optional feedback.',
      scope:'Separate opt-in build. No publisher activation, SSP acceptance or revenue claim.',...(variant.audit?{syntheticAuditModule:variant.audit}:{})};
    await writeFile(resolve(folder,'manifest.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
    await writeFile(resolve(folder,'native-source.patch'),run('git',['diff','--',...allPatchedNames],upstream,true)+'\n',{flag:'wx'});
    await writeFile(resolve(folder,'LICENSE'),await readFile(resolve(upstream,'LICENSE')),{flag:'wx'});
    run(process.execPath,['--check',resolve(folder,'prebid.js')],root);
    results[variant.label]=manifest;
  }
  await writeFile(resolve(output,'comparison.json'),JSON.stringify({kind:'ad-viewability-managed-native-builds',results},null,2)+'\n',{flag:'wx'});
  console.log(JSON.stringify({built:true,output,productionSha256:results.production.buildSha256,auditSha256:results.audit?.buildSha256,modules:productionModules.length}));
} finally { await lockHandle.close();await unlink(buildLock); }
