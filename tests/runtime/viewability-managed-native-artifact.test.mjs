import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {inspectManagedViewabilityBuild,inspectRuntimeViewabilityBuild} from '../../shared/bid-viewability/managed-build-proof.mjs';
import {approvedManagedViewabilityBuilds} from '../../shared/bid-viewability/managed-approved-builds.mjs';
import {approvedViewabilityBuilds} from '../../shared/bid-viewability/approved-builds.mjs';
import {VIEWABILITY401_UPSTREAM} from '../../scripts/viewability401-patch.mjs';
import {AD_VIEWABILITY_LIFECYCLE_SOURCE,nativeAdViewabilityModuleSource} from '../../worker/native-viewability-managed/native-module.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const approved=approvedManagedViewabilityBuilds[0],folder=new URL('../../vendor/prebid/ad-viewability-managed-11.34.0-2/',import.meta.url);
const bytes=new Uint8Array(await readFile(new URL('prebid.js',folder))),manifest=JSON.parse(await readFile(new URL('manifest.json',folder),'utf8'));
const config=JSON.parse(await readFile(new URL('prebid-config.json',folder),'utf8')),options={version:config.version,modules:config.modules,sha256:manifest.buildSha256};
const legacy=approvedViewabilityBuilds[0],oldBytes=new Uint8Array(await readFile(new URL('../../'+legacy.artifact,import.meta.url))),oldOptions={version:legacy.version,modules:[...legacy.modules],sha256:legacy.sha256};

test('managed native production bytes bind the same upstream/lock/profile to newly committed lifecycle sources',async()=>{
  assert.equal(manifest.sourceCommit,VIEWABILITY401_UPSTREAM.commit);assert.equal(manifest.upstreamLockSha256,VIEWABILITY401_UPSTREAM.lockSha256);
  assert.equal(sha(bytes),approved.sha256);assert.equal(manifest.buildSha256,approved.sha256);assert.notEqual(approved.sha256,legacy.sha256);
  assert.equal(bytes.byteLength,manifest.byteSize);assert.equal(manifest.protocol,'ad-viewability-2');assert.equal(manifest.variant,'ad-viewability-managed-2');
  assert.deepEqual(manifest.capabilities,['retire-slots','bfcache-resume']);assert.deepEqual(config.modules,[...legacy.modules]);assert.deepEqual(manifest.modules,config.modules);
  assert.equal(manifest.moduleContentSha256,sha(nativeAdViewabilityModuleSource()));assert.equal(manifest.lifecycleSourceSha256,sha(AD_VIEWABILITY_LIFECYCLE_SOURCE));
  for(const row of manifest.canonicalSources){
    assert.equal(sha(await readFile(new URL('../../'+row.path,import.meta.url))),row.sha256,row.path);
    assert.equal(sha(execFileSync('git',['show',manifest.integrationSourceCommit+':'+row.path])),row.sha256,'committed '+row.path);
  }
  for(const name of ['display','native'])assert.equal(sha(await readFile(new URL('renderer-'+name+'.js',folder))),manifest.rendererSha256[name]);
  assert.equal(manifest.observerPatches.length,3);assert.equal(manifest.viewabilityPatches.length,3);assert(!config.modules.includes('viewability401Qa'));
  const reproduction=JSON.parse(await readFile(new URL('reproduction.json',folder),'utf8'));
  assert.equal(reproduction.passed,true);assert.equal(reproduction.sha256,sha(bytes));assert.equal(reproduction.byteSize,bytes.byteLength);
});

test('managed proof accepts only the exact executable/module set with retirement and restore capabilities',async()=>{
  const result=await inspectManagedViewabilityBuild(bytes,options);assert.equal(result.supported,true,result.reason);
  assert.equal(result.proof.protocol,'ad-viewability-2');assert.deepEqual(result.proof.capabilities,['retire-slots','bfcache-resume']);
  assert.equal(result.proof.sha256,approved.sha256);assert.equal(result.proof.integrationSourceCommit,manifest.integrationSourceCommit);
  assert.equal((await inspectManagedViewabilityBuild(bytes,{...options,modules:[...config.modules].reverse()})).supported,true);
  assert(Object.isFrozen(approvedManagedViewabilityBuilds));assert(Object.isFrozen(approved));assert(Object.isFrozen(approved.modules));assert(Object.isFrozen(approved.capabilities));
});

test('old native profile, wrong metadata, module claims and altered actual bytes never qualify managed feedback',async()=>{
  const altered=bytes.slice();altered[altered.length-1]^=1;
  for(const[content,input]of [[oldBytes,oldOptions],[oldBytes,{...oldOptions,protocol:'ad-viewability-2',capabilities:['retire-slots','bfcache-resume']}],
    [altered,options],[altered,{...options,sha256:sha(altered)}],[bytes,{...options,version:'11.11.0'}],[bytes,{...options,sha256:'0'.repeat(64)}],
    [bytes,{...options,modules:config.modules.filter(name=>name!=='adViewability')}],[bytes,{...options,modules:[...config.modules,'viewability401Qa']}],
    [bytes,{...options,modules:[...config.modules,config.modules[0]]}],[new Uint8Array(),options],[new Uint8Array(8*1024*1024+1),options]]){
    assert.equal((await inspectManagedViewabilityBuild(content,input)).supported,false);
  }
});

test('runtime proof keeps old profiles on their original allowlist and requires v2 only for exact full335',async()=>{
  for(const version of ['3.31.0','3.32.0','3.33.0']){
    assert.equal((await inspectRuntimeViewabilityBuild(oldBytes,oldOptions,{id:'ad-runtime-'+version,version})).supported,true);
    assert.equal((await inspectRuntimeViewabilityBuild(bytes,options,{id:'ad-runtime-'+version,version})).supported,false);
  }
  assert.equal((await inspectRuntimeViewabilityBuild(bytes,options,{runtimeId:'ad-runtime-3.35.0',runtimeVersion:'3.35.0'})).supported,true);
  assert.equal((await inspectRuntimeViewabilityBuild(oldBytes,oldOptions,{id:'ad-runtime-3.35.0',version:'3.35.0'})).supported,false);
  for(const runtime of [{id:'ad-runtime-3.35.0',version:'3.35.1'},{id:'ad-runtime-3.34.1',version:'3.34.1'},{id:'other',version:'3.35.0'}])assert.equal((await inspectRuntimeViewabilityBuild(bytes,options,runtime)).supported,false);
});
