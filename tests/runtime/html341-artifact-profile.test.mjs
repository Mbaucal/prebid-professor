import test from 'node:test';
import assert from 'node:assert/strict';
import {html341PackageInventory, isHtml341Runtime, assertHtml341PackageMetadata, assertHtml341NativeIntegrity} from '../../shared/runtime-341/artifact-profile.mjs';
import {html341PackageFixture} from '../support/html341-package-fixture.mjs';
import {hasPublisherIntegration} from '../../shared/publisher-compatibility/package-profile.mjs';
import {isManagedIntegrationRuntime} from '../../shared/integration-kit/profiles.mjs';

const runtime = () => ({schemaVersion:1, runtimeId:'ad-runtime-3.41.0', runtimeVersion:'3.41.0',
  runtimeSha256:'a'.repeat(64), configSchemaVersion:1,
  capabilities:['config-preview','gam-request-reporting','publisher-compatibility']});

test('HTML 3.41 has exact separate ON and OFF inventories without entering managed integration', () => {
  const pin = runtime();
  const off = html341PackageInventory(pin,{prebidEnabled:false});
  const on = html341PackageInventory(pin,{prebidEnabled:true});
  assert.deepEqual(off, ['README.txt','ads.js','ads.min.js','config.json','div-export.csv',
    'gam-reporting.json','implementation.html','manifest.json','min-height.css','publisher-integration.csv','sticky.css']);
  assert.equal(off.length,11);
  assert.equal(on.length,13);
  assert.deepEqual(on.filter(name=>!off.includes(name)),['deals-plan.json','prebid.js']);
  assert.equal(isManagedIntegrationRuntime(pin),false);
  assert.ok(Object.isFrozen(off));
  assert.ok(Object.isFrozen(on));
  assert.throws(()=>off.push('extra.js'),TypeError);
  assert.deepEqual(html341PackageInventory(pin,{prebidEnabled:true,includeManifest:false}),on.filter(name=>name!=='manifest.json'));
});

for(const main of [false,true])for(const prebidEnabled of [false,true])test(`HTML 3.41 ${main?'release':'candidate'} binds ${prebidEnabled?'ON':'OFF'} mode and separate original/effective configuration lineage`,async()=>{
  const value=html341PackageFixture({main,prebidEnabled});
  const result=assertHtml341PackageMetadata(value);
  assert.equal(result.prebidEnabled,prebidEnabled);
  assert.equal(result.sourceKind,main?'release':'candidate');
  assert.equal(result.requestedSnapshotSha256,'b'.repeat(64));
  assert.equal(result.effectiveConfigSha256,value.manifest.files['config.json'].sha256);
  assert.notEqual(result.requestedSnapshotSha256,result.effectiveConfigSha256);
  await assertHtml341NativeIntegrity(value.manifest,value.files['prebid.js']);
});

test('HTML 3.41 rejects rehashed metadata substitutions, mixed mode and unknown inventory',()=>{
  const cases=[
    value=>{value.config.runtime.runtimeSha256='c'.repeat(64);},
    value=>{value.manifest.mode.requestedPrebid=false;},
    value=>{value.manifest.mode.effectivePrebid=false;},
    value=>{value.manifest.mode.projection='gam-only';},
    value=>{value.manifest.mode.extra=true;},
    value=>{value.manifest.mode.inactiveFormats=['../bad code'];},
    value=>{value.manifest.mode.inactiveFormats=['Duplicate','Duplicate'];},
    value=>{value.config.nativeBootstrap.asset='https://foreign.invalid/prebid.js';},
    value=>{value.manifest.nativeBootstrap.namespace='constructor';},
    value=>{value.manifest.nativeBootstrap.byteSize++;},
    value=>{value.manifest.nativeBootstrap.requiredModules=['unavailable'];},
    value=>{value.prebidBuild=null;},
    value=>{value.manifest.files['config.json'].sha256='c'.repeat(64);},
    value=>{value.inventory.push({name:'extra.js',byteSize:1,sha256:'c'.repeat(64)});},
    value=>{value.inventory=value.inventory.filter(entry=>entry.name!=='deals-plan.json');},
    value=>{value.sourceKind='release';},
  ];
  for(const mutate of cases){const value=html341PackageFixture({prebidEnabled:true});mutate(value);assert.throws(()=>assertHtml341PackageMetadata(value),/HTML 3.41/);}
  const off=html341PackageFixture();off.config.nativeBootstrap=undefined;
  assert.throws(()=>assertHtml341PackageMetadata(off),/must not retain/);
  const released=html341PackageFixture({main:true});released.manifest.configHash=released.manifest.snapshotHash;
  assert.throws(()=>assertHtml341PackageMetadata(released),/release lineage/);
});

test('HTML 3.41 SDK integrity proves exact packaged bytes rather than plausible SRI syntax',async()=>{
  const value=html341PackageFixture({prebidEnabled:true});
  await assertHtml341NativeIntegrity(value.manifest,value.files['prebid.js']);
  const changed=value.files['prebid.js'].slice();changed[0]^=1;
  await assert.rejects(assertHtml341NativeIntegrity(value.manifest,changed),/integrity differs/);
  value.manifest.nativeBootstrap.integrity='sha384-'+'a'.repeat(64);
  await assert.rejects(assertHtml341NativeIntegrity(value.manifest,value.files['prebid.js']),/integrity differs/);
  await assert.rejects(assertHtml341NativeIntegrity(value.manifest,new Uint8Array([1])),/differ in length/);
});

test('HTML 3.41 native pins use exact inspected fields and bounded artifact-v2 identities',()=>{
  for(const mutate of [pin=>{pin.fileKey='foreign';},pin=>{pin.id='../build';},pin=>{pin.version='latest';},
    pin=>{pin.byteSize=1.5;},pin=>{pin.modules=['bad-module'];},pin=>{pin.modules=Array(1001).fill('module');}]){
    const value=html341PackageFixture({prebidEnabled:true});
    for(const pin of [value.prebidBuild,value.config.prebidBuild,value.manifest.prebidBuild])mutate(pin);
    assert.throws(()=>assertHtml341PackageMetadata(value),/Prebid bytes differ/);
  }
  const value=html341PackageFixture({prebidEnabled:true});
  value.manifest.nativeBootstrap.requiredModules=value.config.nativeBootstrap.requiredModules=['invalid.module'];
  assert.throws(()=>assertHtml341PackageMetadata(value),/bootstrap identity/);
  for(const pin of [value.prebidBuild,value.config.prebidBuild,value.manifest.prebidBuild])pin.modules=['1plusXRtdProvider','consentManagementTcf'];
  value.manifest.nativeBootstrap.requiredModules=value.config.nativeBootstrap.requiredModules=['1plusXRtdProvider'];
  assert.doesNotThrow(()=>assertHtml341PackageMetadata(value));
});

test('HTML 3.41 metadata keeps the serving limits of 8 MB per file and 12 MB per package',()=>{
  const oversized=html341PackageFixture();
  const first=oversized.inventory.find(entry=>entry.name==='ads.js');first.byteSize=8*1024*1024+1;
  oversized.manifest.files['ads.js'].byteSize=first.byteSize;
  assert.throws(()=>assertHtml341PackageMetadata(oversized),/file metadata/);
  const total=html341PackageFixture();
  for(const name of ['ads.js','ads.min.js']){
    total.inventory.find(entry=>entry.name===name).byteSize=7*1024*1024;
    total.manifest.files[name].byteSize=7*1024*1024;
  }
  assert.throws(()=>assertHtml341PackageMetadata(total),/exceeds 12 MB/);
});

test('HTML 3.41 requires explicit booleans rather than guessing from capabilities or mode-like values', () => {
  for(const value of [undefined,null,0,1,'false','true',{},[]]) {
    assert.throws(()=>html341PackageInventory(runtime(),{prebidEnabled:value}),/mode must be explicit/);
  }
  assert.throws(()=>html341PackageInventory(runtime()),/mode must be explicit/);
  for(const value of [null,0,1,'false',{}]) {
    assert.throws(()=>html341PackageInventory(runtime(),{prebidEnabled:false,includeManifest:value}),/mode must be explicit/);
  }
});

test('HTML 3.41 inventory requires a coherent pin and its reporting and publisher contracts', () => {
  for(const change of [
    {schemaVersion:2},{configSchemaVersion:2},{runtimeSha256:'not-a-sha'},{sourceUrl:'https://foreign.invalid/runtime.js'},
    {capabilities:['publisher-compatibility']},{capabilities:['gam-request-reporting']},
    {capabilities:['gam-request-reporting','publisher-compatibility','publisher-compatibility']},
    {capabilities:['gam-request-reporting','publisher-compatibility',42]},
  ]) {
    assert.throws(()=>html341PackageInventory({...runtime(),...change},{prebidEnabled:false}),/runtime identity/);
  }
});

test('the new inventory does not widen historical, future, mismatched or capability-only profiles', () => {
  for(const pin of [null,{},
    {...runtime(),runtimeId:'ad-runtime-3.40.1',runtimeVersion:'3.40.1'},
    {...runtime(),runtimeId:'ad-runtime-3.33.0',runtimeVersion:'3.33.0'},
    {...runtime(),runtimeId:'ad-runtime-3.41.0',runtimeVersion:'3.40.1'},
    {...runtime(),runtimeId:'ad-runtime-3.40.1',runtimeVersion:'3.41.0'},
    {...runtime(),runtimeId:'ad-runtime-3.42.0',runtimeVersion:'3.42.0'},
  ]) {
    assert.equal(isHtml341Runtime(pin),false);
    assert.equal(html341PackageInventory(pin),null);
  }
  const historical={...runtime(),runtimeId:'ad-runtime-3.40.1',runtimeVersion:'3.40.1'};
  assert.equal(hasPublisherIntegration(historical),true);
  assert.equal(html341PackageInventory(historical,{prebidEnabled:true}),null);
});
