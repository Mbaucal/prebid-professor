import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import test from 'node:test';
import {inspectViewabilityBuild} from '../../shared/bid-viewability/build-proof.mjs';
import {approvedViewabilityBuilds} from '../../shared/bid-viewability/approved-builds.mjs';
import {VIEWABILITY401_UPSTREAM,VIEWABILITY401_BEFORE,viewability401Sha as sha,viewability401Modules,viewability401PatchedSource} from '../../scripts/viewability401-patch.mjs';
import {AD_VIEWABILITY_LIFECYCLE_SOURCE,nativeAdViewabilityModuleSource} from '../../worker/runtime-331/native-module.mjs';

const root=resolve(import.meta.dirname,'../..'),folder=resolve(root,'vendor/prebid/ad-viewability-11.34.0-1');
const bytes=new Uint8Array(await readFile(resolve(folder,'prebid.js')));
const manifest=JSON.parse(await readFile(resolve(folder,'manifest.json'),'utf8'));
const config=JSON.parse(await readFile(resolve(folder,'prebid-config.json'),'utf8'));
const options={version:config.version,modules:config.modules,sha256:manifest.buildSha256};

test('the checked native artifact preserves its pinned upstream, both source patches and exact full profile',async()=>{
  assert.equal(manifest.kind,'ad-prebid-build-candidate');
  assert.equal(manifest.sourceCommit,VIEWABILITY401_UPSTREAM.commit);
  assert.equal(manifest.upstreamLockSha256,VIEWABILITY401_UPSTREAM.lockSha256);
  assert.equal(config.version,VIEWABILITY401_UPSTREAM.version);
  assert.equal(sha(bytes),manifest.buildSha256);
  assert.equal(bytes.length,manifest.byteSize);
  const profile=JSON.parse(await readFile(resolve(root,'shared/bid-viewability/display-profile.json'),'utf8'));
  assert.deepEqual(config.modules,viewability401Modules(profile));
  assert.deepEqual(manifest.modules,config.modules);
  assert.equal(manifest.moduleContentSha256,sha(nativeAdViewabilityModuleSource()));
  assert.equal(manifest.lifecycleSourceSha256,sha(AD_VIEWABILITY_LIFECYCLE_SOURCE));
  for(const row of manifest.canonicalSources) assert.equal(sha(await readFile(resolve(root,row.path))),row.sha256,row.path);
  assert.equal(manifest.observerPatches.length,3);
  assert.equal(manifest.viewabilityPatches.length,3);
  for(const [name,before] of Object.entries(VIEWABILITY401_BEFORE)) assert.equal(manifest.viewabilityPatches.find(row=>row.name===name).beforeSha256,before);
  for(const name of ['display','native']) assert.equal(sha(await readFile(resolve(folder,`renderer-${name}.js`))),manifest.rendererSha256[name]);
  assert(!config.modules.includes('viewability401Qa'));
  assert(!config.modules.includes('bidViewability'));
  assert(!config.modules.includes('bidViewabilityIO'));
});

test('only an approved complete executable and matching module metadata enable native feedback',async()=>{
  const result=await inspectViewabilityBuild(bytes,options);
  assert.equal(result.supported,true,result.reason);
  assert.equal(result.proof.sha256,manifest.buildSha256);
  assert.equal(result.proof.protocol,'ad-viewability-1');
  assert.equal(result.proof.sourceCommit,VIEWABILITY401_UPSTREAM.commit);
  assert.deepEqual(result.proof.modules,config.modules);
  assert.equal((await inspectViewabilityBuild(bytes,{...options,modules:[...config.modules].reverse()})).supported,true);
  assert(Object.isFrozen(approvedViewabilityBuilds));
  assert(approvedViewabilityBuilds.every(row=>Object.isFrozen(row)&&Object.isFrozen(row.modules)));
});

test('mutated files, old pins and forged or incomplete module metadata stay disabled',async()=>{
  const mutated=bytes.slice();mutated[mutated.length-20]^=1;
  const attempts=[
    [mutated,options],
    [mutated,{...options,sha256:sha(mutated)}],
    [bytes,{...options,version:'11.11.0'}],
    [bytes,{...options,sha256:'0'.repeat(64)}],
    [bytes,{...options,modules:config.modules.filter(name=>name!=='tcfControl')}],
    [bytes,{...options,modules:[...config.modules,'unknownBidAdapter']}],
    [bytes,{...options,modules:[...config.modules,config.modules[0]]}],
    [bytes,{...options,modules:['adViewability']}],
    [new Uint8Array(),options],
    [new Uint8Array(8*1024*1024+1),options],
    [new Uint8Array([1,2,3]),{...options,sha256:sha(new Uint8Array([1,2,3]))}],
  ];
  for(const [body,metadata] of attempts) assert.equal((await inspectViewabilityBuild(body,metadata)).supported,false);
});

test('explicit new profiles retain all requested modules and refuse incompatible or synthetic combinations',()=>{
  const profile={version:'11.34.0',modules:['consentManagementTcf','tcfControl','allowActivities','adfBidAdapter','openxBidAdapter','currency']};
  const built=viewability401Modules(profile);
  for(const name of profile.modules) assert(built.includes(name));
  assert(built.includes('adViewability'));
  assert(!built.includes('pubmaticBidAdapter'));
  for(const modules of [
    [...profile.modules,'bidViewability'],[...profile.modules,'bidViewabilityIO'],
    [...profile.modules,'viewability401Qa'],[...profile.modules,'contextualAuditRtdProvider'],
    profile.modules.filter(name=>name!=='consentManagementTcf'),
    profile.modules.filter(name=>name!=='tcfControl'),
  ]) assert.throws(()=>viewability401Modules({...profile,modules}));
  assert.throws(()=>viewability401Modules({...profile,version:'11.11.0'}));
  assert.throws(()=>viewability401Modules(profile.modules));
  for(const name of Object.keys(VIEWABILITY401_BEFORE)) assert.throws(()=>viewability401PatchedSource(name,'unreviewed source'));
});
