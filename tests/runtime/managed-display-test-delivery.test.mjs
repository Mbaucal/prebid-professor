import test from 'node:test';
import assert from 'node:assert/strict';
import {zipSync} from 'fflate';
import {runtimeCatalog,buildArtifactCandidate} from '../../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {describeCandidate} from '../../worker/runtime/draft-release-store.mjs';
import {verifyDeliveryZip} from '../../worker/test-workspace/deployment-contract.mjs';
import {describeDelivery,selectDelivery,SCRIPT_LAYOUT} from '../../worker/test-workspace/delivery-layout.mjs';

async function candidate(version,format){
 const controls={sticky:{bottomAdUnitId:''},floors:{enabled:false}};
 if(format)controls.integrationKitFormat=format;
 const snapshot={site:{id:'test-site',name:'Synthetic managed pilot',gam_path:'/999/pilot/'},
  config:{config_json:JSON.stringify({enablePrebid:false,runtimeControls:controls})},
  units:[{code:'P1',type:'ATF',media_type:'banner',enabled:1,size_map_key:'display'}],
  maps:[{name:'display',map_json:JSON.stringify([{viewport:[0,0],sizes:[[300,250]]}])}],
  rules:[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout:1500,refresh:{enabled:false}})}],bidders:[],overrides:[]};
 const descriptor=runtimeCatalog.find(row=>row.version===version);assert(descriptor);
 return describeCandidate('test-site',await buildArtifactCandidate({snapshot,takeOver:{enabled:false},pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261211_000000'}));
}

test('TEST verifies each complete managed ZIP before selecting only the compact publisher script',async()=>{
 for(const format of ['html','react','both']){
  const original=await candidate('3.34.0',format);
  const checked=await verifyDeliveryZip(zipSync(original.files),{siteId:'test-site',packageSha256:original.descriptor.packageSha256});
  assert.deepEqual(checked.files,original.files);
  assert.equal(checked.descriptor.integrationKitFormat,format);
  const layout=await describeDelivery(checked.descriptor,SCRIPT_LAYOUT);
  const selected=await selectDelivery(checked.files,checked.descriptor,layout);
  assert.deepEqual(Object.keys(selected.files),['ads.js']);
  assert.deepEqual(selected.files['ads.js'],original.files['ads.min.js']);
  const missing={...original.files};delete missing['integration/shared/ad-runtime-loader.js'];
  await assert.rejects(verifyDeliveryZip(zipSync(missing),{siteId:'test-site',packageSha256:original.descriptor.packageSha256}),/inventory differs/);
 }
});

test('managed kit admission does not grant historical TEST ZIPs nested files or unknown profiles',async()=>{
 const old=await candidate('3.33.0');
 assert.deepEqual((await verifyDeliveryZip(zipSync(old.files),{siteId:'test-site',packageSha256:old.descriptor.packageSha256})).files,old.files);
 const modified={...old.files,'integration/shared/ad-runtime-loader.js':new TextEncoder().encode('unexpected')};
 await assert.rejects(verifyDeliveryZip(zipSync(modified),{siteId:'test-site',packageSha256:old.descriptor.packageSha256}),/Unexpected or duplicate ZIP entry/);
 const current=await candidate('3.34.0','both');
 const manifest=JSON.parse(new TextDecoder().decode(current.files['manifest.json']));
 manifest.runtime.runtimeSha256='0'.repeat(64);
 await assert.rejects(verifyDeliveryZip(zipSync({...current.files,'manifest.json':new TextEncoder().encode(JSON.stringify(manifest))}),{siteId:'test-site',packageSha256:current.descriptor.packageSha256}),/checksum|pin|identity/i);
});
