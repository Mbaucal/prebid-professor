/** Current TEST compiled originals only; no SDK, GPT or browser execution. */
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {descriptor,sourceComponents} from '../.generated/runtime-3414-manifest.mjs';
import {runtimeReleaseHistory} from '../worker/runtime/runtime-release-history.mjs';
import {runtime3414Source} from './prepare-runtime3414.mjs';
import {digest} from '../worker/runtime/preview-snapshot.mjs';
import {pinRuntime} from '../worker/runtime/version-pin.mjs';
import {assertHtml341PackageMetadata,assertHtml341NativeIntegrity} from '../shared/runtime-html/artifact-profile.mjs';
import {assertHtml3414ProgramContract} from './html3414-parity-contract.mjs';

export const isHtml3414TestRuntime=runtime=>(runtime?.id??runtime?.pin?.runtimeId)==='ad-runtime-3.41.4'&&runtime?.version==='3.41.4'&&
  (!runtime.pin||runtime.pin.runtimeId==='ad-runtime-3.41.4'&&runtime.pin.runtimeVersion==='3.41.4');
export const html3414TestKeys=Object.freeze(['gam','prebid'].flatMap(mode=>['none','interval-0','interval-5'].flatMap(takeover=>
  ['site-runtime','saved-package'].map(route=>`html3414-${mode}-${takeover}/${route}/3.41.4`))));
const sha=raw=>createHash('sha256').update(raw).digest('hex'),decode=raw=>new TextDecoder().decode(raw);
const canonical=value=>JSON.stringify(value,(_key,item)=>item&&typeof item==='object'&&!Array.isArray(item)?
  Object.fromEntries(Object.keys(item).sort().map(key=>[key,item[key]])):item);

export async function captureHtml3414TestOriginal({entry,bundled,direct,snapshot,output,compiledSha256}){
  entry.dir=`${entry.config}/${entry.path}/${entry.version}`;
  assert(html3414TestKeys.includes(entry.dir),'Use one of the twelve current TEST acquisitions.');
  assert.deepEqual(Object.keys(bundled).sort(),Object.keys(direct).sort());
  for(const name of Object.keys(bundled))assert.deepEqual(bundled[name],direct[name],name+' compiled/direct bytes differ');
  const config=JSON.parse(decode(bundled['config.json'])),manifest=JSON.parse(decode(bundled['manifest.json']));
  const enabled=entry.demand==='prebid',expectedProjection=enabled?'native':entry.takeover==='none'?'gam-only':'extended-gam';
  assert.deepEqual(manifest.runtime,pinRuntime(descriptor,{allowPreview:true}));
  assert.equal(manifest.kind,'builtin-runtime-candidate');assert.equal(manifest.completeRelease,false);
  assert.equal(manifest.siteId,'test-site');assert.equal(config.siteId,'test-site');
  assert.equal(manifest.mode.projection,expectedProjection);assert.equal(manifest.mode.effectivePrebid,enabled);
  assert.deepEqual(manifest.mode.inactiveFormats,[]);
  const inventory=Object.entries(bundled).map(([name,raw])=>({name,byteSize:raw.length,sha256:sha(raw)}));
  assertHtml341PackageMetadata({runtime:manifest.runtime,manifest,config,prebidBuild:manifest.prebidBuild,sourceKind:'candidate',inventory});
  if(enabled){
    const actual=await readFile(new URL('../vendor/prebid/ad-viewability-11.34.0-1/prebid.js',import.meta.url));
    assert(Buffer.from(bundled['prebid.js']).equals(actual),'Current TEST parity needs the actual approved SDK.');
    await assertHtml341NativeIntegrity(manifest,bundled['prebid.js']);
  }
  const originalSnapshotSha256=await digest(snapshot);assert.equal(manifest.configHash,originalSnapshotSha256);
  const folder=resolve(output,entry.dir),input=resolve(output,'runtime3414-test-inputs',entry.dir);
  await mkdir(folder,{recursive:true});await mkdir(input,{recursive:true});entry.files={};
  for(const[name,raw]of Object.entries(bundled)){await writeFile(resolve(folder,name),raw);entry.files[name]=sha(raw);}
  const snapshotBytes=JSON.stringify(snapshot,null,2)+'\n',digestInput=canonical(snapshot);
  assert.equal(sha(digestInput),originalSnapshotSha256);
  const path=resolve(input,'original-snapshot.json'),digestInputPath=resolve(input,'digest-input.txt');
  await writeFile(path,snapshotBytes);await writeFile(digestInputPath,digestInput);
  const programContract=Object.fromEntries(['ads.js','ads.min.js'].map(name=>[name,assertHtml3414ProgramContract(decode(bundled[name]),{mode:manifest.mode,config})]));
  assert.deepEqual(programContract['ads.js'],programContract['ads.min.js']);
  Object.assign(entry,{runtimeId:descriptor.id,dualHtmlCase:true,compiledOnly:true,qualified:false,fullAcceptance:false,
    dualHtmlExecution:{runtimeSha256:descriptor.codeSha256,mode:manifest.mode,sourceKind:manifest.kind,
      originalSnapshotSha256,effectiveConfigSha256:sha(bundled['config.json']),nativeBootstrap:manifest.nativeBootstrap,programContract}});
  return {key:entry.dir,filesDir:folder,sourceKind:manifest.kind,
    acquisition:{kind:'local-test-parity',route:entry.path,compiledWorkerSha256:compiledSha256},
    originalSnapshot:{path,sha256:sha(snapshotBytes),digestInputPath,digestInputSha256:sha(digestInput),expectedConfigHash:originalSnapshotSha256},
    sdkReference:enabled?{profile:'feature1134',sha256:sha(bundled['prebid.js'])}:null};
}

export async function writeHtml3414TestFixture({root,output,sourceHead,artifacts}){
  assert.equal(artifacts.length,12);assert.deepEqual(artifacts.map(row=>row.key).sort(),[...html3414TestKeys].sort());
  const current=await runtime3414Source(root);assert.deepEqual(current.components,sourceComponents);assert.equal(current.codeSha256,descriptor.codeSha256);
  const release=runtimeReleaseHistory.find(row=>row.id===descriptor.id&&row.version===descriptor.version);
  assert.equal(release.codeSha256,descriptor.codeSha256);
  const folder=resolve(output,'runtime3414-test-source');await mkdir(folder,{recursive:true});const refs={};
  for(const[name,value]of Object.entries({descriptor,release,components:sourceComponents})){
    const path=resolve(folder,name+'.json'),raw=JSON.stringify(value,null,2)+'\n';await writeFile(path,raw);refs[name]={path,sha256:sha(raw)};
  }
  await writeFile(resolve(output,'runtime3414-test-compiled-fixtures.json'),JSON.stringify({schemaVersion:1,kind:'runtime3414-test-compiled-fixtures',
    source:{runtimeId:descriptor.id,version:descriptor.version,runtimeSha256:descriptor.codeSha256,sourceRoot:root,sourceHead,...refs},artifacts},null,2)+'\n');
}
