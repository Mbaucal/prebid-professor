import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'acorn';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {descriptor,fullDescriptor,staticDescriptor} from '../../.generated/runtime-338-manifest.mjs';
import {buildArtifactCandidate} from '../../worker/runtime-338/artifact-candidate.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {describeCandidate,saveDraftRelease,readDraftRelease} from '../../worker/runtime/draft-release-store.mjs';
import {verifyDeliveryZip} from '../../worker/test-workspace/deployment-contract.mjs';
import {isolatedStore} from '../support/isolated-draft-store.mjs';
import {zipSync} from 'fflate';
import {genericSnapshot} from '../support/runtime3374-fixture.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {previewInput} from '../../worker/runtime-338/snapshot.mjs';
import {prebidRequirements} from '../../worker/runtime-338/prebid-requirements.mjs';
import {inspectPrebidArtifact} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
const decode=bytes=>new TextDecoder().decode(bytes);
async function roundtrip(result){
  assert.match(decode(result.files['README.txt']),/CMP stub first, this wrapper second, and native GPT\/Prebid libraries afterwards/);
  for(const [name,bytes]of Object.entries(result.files))if(/README\.txt$/.test(name)){
    assert.doesNotMatch(decode(bytes),/loads GPT, (?:then ads\.js|the exact selected prebid\.js)|load prebid\.js before the ad script|load ads\.js with the defer tag|helper loads GPT and the ad runtime/,name+' must describe its actual startup order');
  }
  const described=await describeCandidate('test-site',result),fixture=isolatedStore(),store=fixture.store;
  try{
    const saved=await saveDraftRelease(store,{siteId:'test-site',candidate:result,actor:'fixture@example.invalid',note:'Offline CMP package qualification'});
    const reopened=await readDraftRelease(store,{siteId:'test-site',releaseId:saved.draft.id});
    assert.ok(reopened);
    assert.deepEqual(reopened.files['ads.js'],result.files['ads.js']);
    assert.deepEqual(reopened.files['ads.min.js'],result.files['ads.min.js']);
    await verifyDeliveryZip(zipSync(result.files),{siteId:'test-site',packageSha256:described.descriptor.packageSha256});
  }finally{fixture.close();}
}

for(const publisherIntegration of [false,true]) test('CMP Preview package remains valid for draft storage: publisher integration '+publisherIntegration,async()=>{
  const {snapshot}=genericSnapshot({publisherIntegration});
  snapshot.site.id='test-site';
  const config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.consentLifecycle={mode:'recover',stallAfterMs:30000};
  snapshot.config.config_json=JSON.stringify(config);
  const original=structuredClone(snapshot),pin=pinRuntime(descriptor,{allowPreview:true});
  const result=await buildArtifactCandidate({snapshot,pin,buildTimestamp:'20261219_150000'});
  assert.deepEqual(snapshot,original,'Building cannot change the saved configuration');
  assert.equal(result.manifest.runtime.runtimeVersion,'3.38.0');
  const publicConfig=JSON.parse(decode(result.files['config.json']));
  assert.deepEqual(publicConfig.runtime,pin);
  assert.deepEqual(publicConfig.consentLifecycle,config.runtimeControls.consentLifecycle);
  assert.equal(publicConfig.options.enablePrebid,false);
  for(const name of ['ads.js','ads.min.js'])parse(decode(result.files[name]),{ecmaVersion:2015});
  const described=await describeCandidate(snapshot.site.id,result);
  assert.ok(described,'The real package validator accepts the new file family and checksums');
  await roundtrip(result);
});

test('CMP profile still requires an exact explicit Preview pin',async()=>{
  assert.throws(()=>pinRuntime(descriptor),/explicit opt-in/);
  const {snapshot}=genericSnapshot();
  const pin={...pinRuntime(descriptor,{allowPreview:true}),runtimeSha256:'0'.repeat(64)};
  await assert.rejects(buildArtifactCandidate({snapshot,pin,buildTimestamp:'20261219_150000'}),/Pinned runtime/);
});

test('full CMP profile retains the actual managed integration package contract',async()=>{
  const snapshot=bidCacheSite({cache:{enabled:false,maxBidAgeSeconds:60}});
  snapshot.site.id='test-site';
  const config=JSON.parse(snapshot.config.config_json);
  config.enablePrebid=false;config.runtimeControls.consentLifecycle={mode:'observe',stallAfterMs:30000};
  snapshot.config.config_json=JSON.stringify(config);snapshot.bidders=[];
  const pin=pinRuntime(fullDescriptor,{allowPreview:true});
  const result=await buildArtifactCandidate({snapshot,pin,buildTimestamp:'20261219_150000'});
  assert.equal(result.manifest.runtime.runtimeVersion,'3.38.1');
  assert.ok(result.files['integration/manifest.json']);
  assert.ok(result.files['deals-plan.json']);
  await describeCandidate(snapshot.site.id,result);
  await roundtrip(result);
});

for(const selected of [fullDescriptor,staticDescriptor])test(selected.version+' CMP archive preserves checked native Prebid bytes through save and delivery',async()=>{
  const snapshot=bidCacheSite({cache:{enabled:true,maxBidAgeSeconds:60}});snapshot.site.id='test-site';
  const config=JSON.parse(snapshot.config.config_json);
  config.runtimeControls.consentLifecycle={mode:'recover',stallAfterMs:30000};
  snapshot.config.config_json=JSON.stringify(config);
  const folder=new URL('../../vendor/prebid/ad-viewability-managed-11.34.0-2/',import.meta.url);
  const sdk=await readFile(new URL('prebid.js',folder)),nativeConfig=JSON.parse(await readFile(new URL('prebid-config.json',folder),'utf8'));
  const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
  const input=previewInput(snapshot,selected,'20261219_150000'),requirements=prebidRequirements(input,config,nativeConfig.version);
  assert.deepEqual(requirements.issues,[]);
  const bytes=sdk.buffer.slice(sdk.byteOffset,sdk.byteOffset+sdk.byteLength);
  const build={id:'native',publisher_id:snapshot.site.id,status:'current',version:nativeConfig.version,file_key:'publishers/test-site/prebid-builds/native/prebid.js',modules_json:JSON.stringify(nativeConfig.modules)};
  const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},{async get(){return {size:sdk.length,customMetadata:{sha256:digest(sdk),version:nativeConfig.version},async arrayBuffer(){return bytes;}};}});
  assert.equal(report.status,'checked');
  const result=await buildArtifactCandidate({snapshot,pin:pinRuntime(selected,{allowPreview:true}),buildTimestamp:'20261219_150000',prebid:{bytes,report}});
  assert.equal(digest(result.files['prebid.js']),digest(sdk));
  assert.equal(Boolean(result.files['integration/manifest.json']),selected===fullDescriptor);
  assert.equal(result.manifest.runtime.runtimeVersion,selected.version);
  await roundtrip(result);
});
