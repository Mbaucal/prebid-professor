import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {descriptor} from '../../.generated/runtime-332-manifest.mjs';
import {previewInput} from '../../worker/runtime-332/snapshot.mjs';
import {prebidRequirements} from '../../worker/runtime-332/prebid-requirements.mjs';
import {buildArtifactCandidate} from '../../worker/runtime-332/artifact-candidate.mjs';
import {inspectPrebidArtifact} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {describeCandidate} from '../../worker/runtime/draft-release-store.mjs';
import {composeAbBundle} from '../../worker/experiments/ab-bundle.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

test('actual generated/saved OFF and ON packages preserve the model policy and expose its A/B difference',async()=>{
  const content=await readFile(new URL('../../vendor/prebid/ad-viewability-11.34.0-1/prebid.js',import.meta.url));
  const native=JSON.parse(await readFile(new URL('../../vendor/prebid/ad-viewability-11.34.0-1/prebid-config.json',import.meta.url),'utf8'));
  const bytes=content.buffer.slice(content.byteOffset,content.byteOffset+content.byteLength),sha=createHash('sha256').update(content).digest('hex');
  const sides={};
  for(const [side,enabled]of[['a',false],['b',true]]){
    const snapshot=bidCacheSite({cache:{enabled:true,maxBidAgeSeconds:120}}),config=JSON.parse(snapshot.config.config_json);
    config.runtimeControls.floors={enabled:true,currency:'EUR',hardFloor:0.04,bidderFloors:{},rules:{}};
    config.runtimeControls.dynamicFloors={enabled,endpoint:'https://floor-model.example.invalid/model.json'};
    config.runtimeControls.schain={enabled:true,version:'1.0',complete:1,nodes:[{asi:'example.invalid',sid:'saved-seller',hp:1}]};
    snapshot.config.config_json=JSON.stringify(config);
    const requirements=prebidRequirements(previewInput(snapshot,descriptor,'20261209_100000'),config,native.version);
    const row={id:'native',publisher_id:snapshot.site.id,status:'current',version:native.version,file_key:'publishers/bc-site/prebid-builds/native/prebid.js',modules_json:JSON.stringify(native.modules)};
    const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[row],requirements},{get:async()=>({size:bytes.byteLength,customMetadata:{sha256:sha,version:native.version},arrayBuffer:async()=>bytes})});
    assert.equal(report.status,'checked');
    const candidate=await buildArtifactCandidate({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261209_100000',prebid:{bytes,report}});
    const publicConfig=JSON.parse(new TextDecoder().decode(candidate.files['config.json']));
    assert.deepEqual(publicConfig.dynamicFloors,config.runtimeControls.dynamicFloors);
    assert.equal(publicConfig.options.schain.nodes[0].sid,'saved-seller');
    const receipt=await describeCandidate(snapshot.site.id,candidate);
    sides[side]={files:candidate.files,release:{id:receipt.descriptor.releaseId,siteId:snapshot.site.id,note:side}};
  }
  const bundle=await composeAbBundle({site:'bc-site',a:sides.a,b:sides.b,trafficBPercent:50,testId:'floors_package_1',name:'Floor model',reportingKey:'VersionId',loaderVersion:'1.5.0'});
  assert.deepEqual(bundle.record.configDiff,[{field:'dynamicFloors.enabled',a:false,b:true},{field:'dynamicFloors.endpoint',a:null,b:'https://floor-model.example.invalid/model.json'}]);
  assert.equal(bundle.record.loader.version,'1.5.0');assert.equal(bundle.record.pageCounting,undefined);
  assert.deepEqual(sides.a.files['prebid.js'],sides.b.files['prebid.js']);
});
