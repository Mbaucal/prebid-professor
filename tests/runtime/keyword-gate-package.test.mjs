import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {runtimeCatalog,previewInput,buildArtifactCandidate,prebidRequirementsForRuntime} from '../../worker/test-workspace/runtime-catalog.mjs';
import {inspectPrebidArtifact} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {describeCandidate} from '../../worker/runtime/draft-release-store.mjs';
import {composeAbBundle} from '../../worker/experiments/ab-bundle.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

test('actual OFF/ON saved packages preserve native bytes and SChain and show the effective rule in neutral A/B',async()=>{
  const runtime=runtimeCatalog.find(row=>row.id==='ad-runtime-3.33.0');
  const content=await readFile(new URL('../../vendor/prebid/ad-viewability-11.34.0-1/prebid.js',import.meta.url));
  const native=JSON.parse(await readFile(new URL('../../vendor/prebid/ad-viewability-11.34.0-1/prebid-config.json',import.meta.url),'utf8'));
  const bytes=content.buffer.slice(content.byteOffset,content.byteOffset+content.byteLength),hash=createHash('sha256').update(content).digest('hex');
  const sides={};
  for(const [side,enabled] of [['a',false],['b',true]]){
    const snapshot=bidCacheSite({cache:{enabled:true,maxBidAgeSeconds:120}}),config=JSON.parse(snapshot.config.config_json);
    config.runtimeControls.keywordGate={enabled,key:'ad_mode',values:['promo'],pauseRefresh:true};
    config.runtimeControls.schain={enabled:true,version:'1.0',complete:1,nodes:[{asi:'example.invalid',sid:'saved-seller',hp:1}]};
    snapshot.config.config_json=JSON.stringify(config);const before=structuredClone(snapshot);
    const requirements=prebidRequirementsForRuntime(previewInput(snapshot,runtime,'20261210_100000'),config,native.version);
    const build={id:'native',publisher_id:snapshot.site.id,status:'current',version:native.version,
      file_key:'publishers/bc-site/prebid-builds/native/prebid.js',modules_json:JSON.stringify(native.modules)};
    const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},{get:async()=>({size:bytes.byteLength,customMetadata:{sha256:hash,version:native.version},arrayBuffer:async()=>bytes})});
    assert.equal(report.status,'checked');
    const candidate=await buildArtifactCandidate({snapshot,pin:pinRuntime(runtime,{allowPreview:true}),buildTimestamp:'20261210_100000',prebid:{bytes,report}});
    assert.deepEqual(snapshot,before);
    const archived=JSON.parse(new TextDecoder().decode(candidate.files['config.json']));
    assert.deepEqual(archived.keywordGate,config.runtimeControls.keywordGate);
    assert.equal(archived.options.schain.nodes[0].sid,'saved-seller');
    assert.deepEqual(candidate.files['prebid.js'],new Uint8Array(bytes));
    for(const name of ['ads.js','ads.min.js'])assert.doesNotMatch(new TextDecoder().decode(candidate.files[name]),/tessera/i);
    const receipt=await describeCandidate(snapshot.site.id,candidate);
    sides[side]={files:candidate.files,release:{id:receipt.descriptor.releaseId,siteId:snapshot.site.id,note:side}};
  }
  const bundle=await composeAbBundle({site:'bc-site',a:sides.a,b:sides.b,trafficBPercent:50,testId:'keyword_policy_1',name:'Publisher policy',reportingKey:'VersionId',loaderVersion:'1.5.0'});
  assert.deepEqual(bundle.record.configDiff,[
    {field:'keywordGate.enabled',a:false,b:true},{field:'keywordGate.key',a:null,b:'ad_mode'},
    {field:'keywordGate.values',a:[],b:['promo']},{field:'keywordGate.pauseRefresh',a:false,b:true}
  ]);
  assert.equal(bundle.record.loader.version,'1.5.0');assert.equal(bundle.record.pageCounting,undefined);
  assert.deepEqual(sides.a.files['prebid.js'],sides.b.files['prebid.js']);
});
