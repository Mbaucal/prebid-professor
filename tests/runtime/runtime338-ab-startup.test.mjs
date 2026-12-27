import test from 'node:test';
import assert from 'node:assert/strict';
import {descriptor,fullDescriptor,staticDescriptor} from '../../.generated/runtime-338-manifest.mjs';
import {buildArtifactCandidate} from '../../worker/runtime-338/artifact-candidate.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {describeCandidate} from '../../worker/runtime/draft-release-store.mjs';
import {checkAbCompatibility,composeAbBundle} from '../../worker/experiments/ab-bundle.mjs';
import {createAbTest} from '../../worker/experiments/ab-store.mjs';
import {genericSnapshot} from '../support/runtime3374-fixture.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {memoryR2} from '../support/memory-r2.mjs';
import {neutralDraft,NEUTRAL_SITE} from '../support/neutral-ab-fixtures.mjs';
import {createNeutralLoaderPage} from '../support/neutral-loader-page.mjs';

for(const selected of [descriptor,fullDescriptor,staticDescriptor])test(selected.version+' cannot create an A/B package with the current GPT-first loader',async()=>{
  const snapshot=selected===descriptor?genericSnapshot().snapshot:bidCacheSite({cache:{enabled:false,maxBidAgeSeconds:60}});
  snapshot.site.id=NEUTRAL_SITE;
  const config=JSON.parse(snapshot.config.config_json);config.enablePrebid=false;config.runtimeControls.consentLifecycle={mode:'recover',stallAfterMs:30000};
  snapshot.config.config_json=JSON.stringify(config);snapshot.bidders=[];
  const candidate=await buildArtifactCandidate({snapshot,pin:pinRuntime(selected,{allowPreview:true}),buildTimestamp:'20261219_150000'});
  const saved=await describeCandidate(NEUTRAL_SITE,candidate),pkg={files:candidate.files,release:{id:saved.descriptor.releaseId,siteId:NEUTRAL_SITE,note:'Actual CMP source',runtime:candidate.manifest.runtime}};
  const old=await neutralDraft();
  for(const [a,b] of [[pkg,pkg],[pkg,old],[old,pkg]]){
    const input={site:NEUTRAL_SITE,a,b,trafficBPercent:50,testId:'cmp_startup',name:'CMP startup boundary',reportingKey:'VersionId'};
    const checked=await checkAbCompatibility(input);
    assert.equal(checked.compatible,false);assert.equal(checked.refusal.code,'cmp-compatible-loader-required');
    assert.match(checked.refusal.message,/starts the wrapper before native ad libraries/);
    await assert.rejects(composeAbBundle(input),error=>error.status===422&&error.code==='cmp-compatible-loader-required');
    const store=memoryR2();
    await assert.rejects(createAbTest(store.bucket,{...input,actor:{email:'qa@example.invalid'}}),error=>error.status===422&&error.code==='cmp-compatible-loader-required');
    assert.equal(store.log.puts.length,0,'Refusal must precede saved A/B writes');
  }
});

test('the unchanged neutral loader waits for GPT before inserting its arm',async()=>{
  const pkg=await neutralDraft(),bundle=await composeAbBundle({site:NEUTRAL_SITE,a:pkg,b:pkg,trafficBPercent:50,testId:'legacy_startup',name:'Legacy startup'});
  const source=new TextDecoder().decode(bundle.files['ads.js']);
  const page=createNeutralLoaderPage(source,'void 0').run();
  assert.equal(page.scripts.length,0,'The immutable loader does not start its arm before GPT');
  page.drain();assert.equal(page.scripts.length,1);
  assert.equal(bundle.record.loader.version,'1.5.0');
});
