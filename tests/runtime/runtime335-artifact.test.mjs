import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {descriptor} from '../../.generated/runtime-335-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {buildArtifactCandidate} from '../../worker/runtime-335/artifact-candidate.mjs';
import {previewInput} from '../../worker/runtime-335/snapshot.mjs';
import {prebidRequirements} from '../../worker/runtime-335/prebid-requirements.mjs';
import {inspectPrebidArtifact} from '../../worker/runtime/prebid-artifact-check-v2.mjs';

const decode=bytes=>new TextDecoder().decode(bytes),digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function snapshot(format){const saved=bidCacheSite({cache:{enabled:false,maxBidAgeSeconds:60}}),config=JSON.parse(saved.config.config_json);config.enablePrebid=false;config.runtimeControls.keywordGate={enabled:true,key:'Mode',values:['promo'],pauseRefresh:true};config.runtimeControls.integrationKitFormat=format;saved.config.config_json=JSON.stringify(config);return saved;}
for(const format of ['html','react','both'])test(`full managed GAM-only archive is concrete and self-consistent: ${format}`,async()=>{
  const saved=snapshot(format),result=await buildArtifactCandidate({snapshot:saved,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261211_120000'});
  const config=JSON.parse(decode(result.files['config.json'])),kit=JSON.parse(decode(result.files['integration/manifest.json']));
  assert.equal(config.runtime.runtimeId,'ad-runtime-3.35.0');assert.equal(config.integrationKitFormat,format);assert.equal(config.options.enablePrebid,false);
  assert.deepEqual(kit.positions,config.managedDisplay.units.map(unit=>unit.id));assert.equal(result.files['prebid.js'],undefined);assert(result.files['deals-plan.json']);
  assert(decode(result.files['ads.js']).includes('managed-display-v1'));assert(!/tessera/i.test(decode(result.files['ads.js'])));
  assert(decode(result.files['implementation.html']).includes('updatePublisherAdSignals'));assert.match(decode(result.files['implementation.html']),/signalsReady:\s*false/);assert(!decode(result.files['implementation.html']).includes('prebidUrl:'));
  assert(decode(result.files['README.txt']).includes('same full demand engine'));assert(!decode(result.files['README.txt']).includes('discover configured wrappers for at most 20 seconds'));
  assert.equal(!!result.files['integration/react/AdRuntime.tsx'],format!=='html');assert.equal(!!result.files['integration/html/index.html'],format!=='react');
  for(const unit of config.managedDisplay.units)assert(decode(result.files['min-height.css']).includes('[data-ad-position='+JSON.stringify(unit.id)+']'));
  for(const[path,metadata]of Object.entries(result.manifest.files)){assert.equal(result.files[path].byteLength,metadata.byteSize,path);assert.equal(digest(result.files[path]),metadata.sha256,path);}
  assert.equal(JSON.parse(decode(result.files['manifest.json'])).runtime.runtimeSha256,config.runtime.runtimeSha256);
});
test('full archive binds actual managed native SDK bytes and generates its loading order',async()=>{
  const saved=bidCacheSite({cache:{enabled:true,maxBidAgeSeconds:60}}),config=JSON.parse(saved.config.config_json);
  config.runtimeControls.bidViewability={enabled:true,firePixels:false};config.runtimeControls.integrationKitFormat='both';saved.config.config_json=JSON.stringify(config);
  const native=new URL('../../vendor/prebid/ad-viewability-managed-11.34.0-2/',import.meta.url),sdk=await readFile(new URL('prebid.js',native));
  const nativeConfig=JSON.parse(await readFile(new URL('prebid-config.json',native),'utf8')),input=previewInput(saved,descriptor,'20261211_120000');
  const requirements=prebidRequirements(input,config,nativeConfig.version);assert.deepEqual(requirements.issues,[]);
  const bytes=sdk.buffer.slice(sdk.byteOffset,sdk.byteOffset+sdk.byteLength),build={id:'native',publisher_id:saved.site.id,status:'current',version:nativeConfig.version,
    file_key:`publishers/${saved.site.id}/prebid-builds/native/prebid.js`,modules_json:JSON.stringify(nativeConfig.modules)};
  const report=await inspectPrebidArtifact({siteId:saved.site.id,builds:[build],requirements},{async get(){return {size:sdk.length,customMetadata:{sha256:digest(sdk),version:nativeConfig.version},async arrayBuffer(){return bytes;}};}});
  assert.equal(report.status,'checked');
  const result=await buildArtifactCandidate({snapshot:saved,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261211_120000',prebid:{bytes,report}});
  assert.equal(digest(result.files['prebid.js']),digest(sdk));assert(decode(result.files['ads.js']).includes('ad-viewability-2'));
  const configOutput=JSON.parse(decode(result.files['config.json']));assert.equal(configOutput.prebidBuild.sha256,digest(sdk));assert.equal(configOutput.bidViewability.enabled,true);
  assert.match(decode(result.files['implementation.html']),/prebidUrl:/);assert(decode(result.files['implementation.html']).includes('11.34.0'));
  assert(decode(result.files['integration/react/Example.tsx']).includes('prebidVersion'));
});
