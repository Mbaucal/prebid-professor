import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {runtimeCatalog,prepareSiteRuntimeSelection,readPinnedSiteRuntime,buildArtifactCandidate,previewInput} from '../../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {digest} from '../../worker/runtime/preview-snapshot.mjs';
import {sha256} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {inspectViewabilitySite} from '../../worker/runtime-331/site-eligibility.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
const current=runtimeCatalog.find(row=>row.version==='3.31.0'),previous=runtimeCatalog.find(row=>row.version==='3.30.0');
const folder=new URL('../../vendor/prebid/ad-viewability-11.34.0-1/',import.meta.url);
const bytes=new Uint8Array(await readFile(new URL('prebid.js',folder)));
const profile=JSON.parse(await readFile(new URL('prebid-config.json',folder),'utf8'));
const hash=await sha256(bytes),stamp='20261209_100000';
function fixture({enabled=true,body=bytes}={}){
 const snapshot=bidCacheSite({cache:{enabled:true,maxBidAgeSeconds:120},takeOver:true});
 const config=JSON.parse(snapshot.config.config_json);config.runtimeControls.bidViewability={enabled,firePixels:false};
 snapshot.config.config_json=JSON.stringify(config);
 const row={id:'native401',publisher_id:snapshot.site.id,version:profile.version,file_key:`publishers/${snapshot.site.id}/prebid-builds/native401/prebid.js`,modules_json:JSON.stringify(profile.modules),status:'current',uploaded_at:'2026-12-09T08:00:00.000Z'};
 snapshot.prebidBuilds=[row];const reads=[];
 const bucket={async get(key){reads.push(key);assert.equal(key,row.file_key);return{size:body.byteLength,customMetadata:{sha256:hash,version:profile.version},async arrayBuffer(){return body.buffer.slice(body.byteOffset,body.byteOffset+body.byteLength);}};}};
 return{snapshot,bucket,reads,row};
}
async function selected(f){
 const planned=await prepareSiteRuntimeSelection({siteId:f.snapshot.site.id,snapshot:f.snapshot,catalog:runtimeCatalog,expectedRevision:await digest(f.snapshot),selection:{runtime:pinRuntime(current,{allowPreview:true}),allowPreview:true,enablePrebid:true,prebidBuildId:f.row.id}},f.bucket);
 const snapshot=structuredClone(f.snapshot);snapshot.config.config_json=planned.configJson;return{planned,snapshot};
}
test('the real registered selection checks full executable bytes and preserves every saved field',async()=>{
 const f=fixture(),original=structuredClone(f.snapshot),{planned,snapshot}=await selected(f);
 assert.deepEqual(f.snapshot,original);assert.equal(planned.persisted,false);assert.equal(planned.publishable,false);
 assert.equal(planned.selection.runtime.runtimeVersion,'3.31.0');assert.equal(planned.selection.prebid.sha256,hash);
 assert.deepEqual(planned.selection.prebid.modules,profile.modules);assert.equal(f.reads.length,1);
 const resolved=await readPinnedSiteRuntime({siteId:snapshot.site.id,snapshot,catalog:runtimeCatalog},f.bucket);
 assert.equal(resolved.descriptor.id,current.id);assert.deepEqual(new Uint8Array(resolved.prebid.bytes),bytes);assert.equal(f.reads.length,2);
 const result=await inspectViewabilitySite(snapshot,bytes,{runtime:current,prebidPin:planned.selection.prebid});
 assert.equal(result.compatible,true,result.reason);
});
test('generation rechecks the actual selection and emits only matched approved executable bytes',async()=>{
 const f=fixture(),{snapshot}=await selected(f),resolved=await readPinnedSiteRuntime({siteId:f.snapshot.site.id,snapshot,catalog:runtimeCatalog},f.bucket);
 const generated=await buildArtifactCandidate({snapshot,pin:resolved.pin,buildTimestamp:stamp,prebid:resolved.prebid});
 const config=JSON.parse(new TextDecoder().decode(generated.files['config.json']));
 assert.deepEqual(config.bidViewability,{enabled:true,firePixels:false});assert.equal(config.runtime.runtimeSha256,current.codeSha256);
 assert.deepEqual(generated.files['prebid.js'],bytes);assert.equal(generated.manifest.prebidBuild.sha256,hash);
 for(const name of ['ads.js','ads.min.js']){
  const source=new TextDecoder().decode(generated.files[name]);assert(source.includes('__AD_VIEWABILITY'));assert(!/tessera/i.test(source));assert(!source.includes('viewability401Qa'));
 }
 assert(new TextDecoder().decode(generated.files['README.txt']).includes('SSP receipt'));
});
test('same-version unapproved bytes, forged modules and changed native pins cannot activate or regenerate',async()=>{
 const f=fixture(),{snapshot,planned}=await selected(f);
 const mutated=bytes.slice();mutated[mutated.length-10]^=1;
 const wrong=fixture({body:mutated});await assert.rejects(selected(wrong),/Prebid|checksum|verification|verified/i);
 const metadata=structuredClone(snapshot);metadata.prebidBuilds[0].modules_json=JSON.stringify([...profile.modules,'unknownBidAdapter']);
 await assert.rejects(readPinnedSiteRuntime({siteId:metadata.site.id,snapshot:metadata,catalog:runtimeCatalog},f.bucket),/module|verification|Prebid|review/i);
 const changed=structuredClone(snapshot),config=JSON.parse(changed.config.config_json);config.builtinRuntimeSelection.prebid.sha256='0'.repeat(64);changed.config.config_json=JSON.stringify(config);
 await assert.rejects(readPinnedSiteRuntime({siteId:changed.site.id,snapshot:changed,catalog:runtimeCatalog},f.bucket),/changed|checksum/);
 assert.equal((await inspectViewabilitySite(snapshot,mutated,{runtime:current,prebidPin:planned.selection.prebid})).compatible,false);
});
test('an approved profile missing a configured custom site adapter is still incompatible',async()=>{
 const f=fixture();f.snapshot.bidders.push({bidder:'rubicon',params_json:'{"accountId":1,"siteId":2,"zoneId":3}',enabled:1});
 await assert.rejects(selected(f),/module|missing|Prebid|configured/i);
 const pin={version:profile.version,sha256:hash,byteSize:bytes.length,modules:profile.modules};
 const result=await inspectViewabilitySite(f.snapshot,bytes,{runtime:current,prebidPin:pin});assert.equal(result.compatible,false);assert.match(result.reason,/rubiconBidAdapter/);
});
test('old runtime and GAM-only requests refuse saved ON; explicit OFF remains eligible without new module',()=>{
 const f=fixture();assert.throws(()=>previewInput(f.snapshot,previous,stamp),/3.31/);
 const config=JSON.parse(f.snapshot.config.config_json);config.enablePrebid=false;f.snapshot.config.config_json=JSON.stringify(config);
 assert.throws(()=>previewInput(f.snapshot,current,stamp),/requires Prebid/);
 config.runtimeControls.bidViewability={enabled:false,firePixels:false};config.runtimeControls.adPositions.Overlay.demand='gam';f.snapshot.config.config_json=JSON.stringify(config);
 assert.deepEqual(previewInput(f.snapshot,current,stamp).bidViewability,{enabled:false,firePixels:false});
 assert.equal(previewInput(f.snapshot,previous,stamp).core.generatorProfileId,previous.id);
});
