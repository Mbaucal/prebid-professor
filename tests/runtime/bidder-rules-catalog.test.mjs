import test from 'node:test';
import assert from 'node:assert/strict';
import {runtimeCatalog,previewInput,descriptorForPin,buildArtifactCandidate} from '../../worker/test-workspace/runtime-catalog.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {fixture,configure,checkedFixture,TS} from './artifact-fixture.mjs';
import {defaultBidderRules} from '../../shared/bidder-rules/settings.mjs';
import {BIDDER_RULES_WITHOUT_BID_CACHE_MESSAGE} from '../../worker/test-workspace/bid-cache-messages.mjs';
import {scriptVersionText} from '../../worker/site-runtime/script-version-guidance.mjs';
const current=runtimeCatalog.find(row=>row.version==='3.22.0');
const policy=()=>({schemaVersion:1,enabled:true,rules:[{id:'rs',name:'RS only',bidder:'ix',enabled:true,positions:['P1'],countries:{mode:'include',values:['RS'],unknown:'skip'},devices:['desktop']}]});

test('every older bundled runtime rejects enabled rules with an actionable version choice',()=>{
  assert(current?.capabilities.includes('bidder-rules'));
  const snapshot=configure(fixture(),c=>{c.runtimeControls.bidderRules=policy();});
  // The historical 3.23.0 cache script still refuses rules; the combined Preview supports them.
  const cache=runtimeCatalog.filter(row=>row.capabilities.includes('bid-cache')&&!row.capabilities.includes('bidder-rules'));
  assert.deepEqual(cache.map(row=>row.version),['3.23.0']);
  // Without saved bid caching, the shared guidance names the version that applies bidder rules.
  for(const descriptor of cache)assert.throws(()=>previewInput(snapshot,descriptor,TS),error=>error.message===`Script 3.23.0 cannot apply enabled bidder rules. Select ${scriptVersionText(['bidder-rules'])} in Script setup and save, or turn off bidder rules. Your saved settings and previous packages are unchanged.`&&error.status===422);
  // With saved bid caching, the TEST reason for the cache script applies.
  const cached=configure(fixture(),c=>{c.runtimeControls.bidderRules=policy();c.prebidBidCache={enabled:true,maxBidAgeSeconds:60};});
  for(const descriptor of cache)assert.throws(()=>previewInput(cached,descriptor,TS),error=>error.message===BIDDER_RULES_WITHOUT_BID_CACHE_MESSAGE&&error.status===422&&!/or later/.test(error.message));
  for(const descriptor of runtimeCatalog.filter(row=>!row.capabilities.includes('bidder-rules')&&!cache.includes(row)))assert.throws(()=>previewInput(snapshot,descriptor,TS),['ad-runtime-3.40.0','ad-runtime-3.40.1'].includes(descriptor.id)?{message:'GAM / AdX '+descriptor.version+' does not support Prebid.'}:descriptor.id==='ad-runtime-3.39.0'?{message:'GAM / AdX layout and tags 3.39.0 does not support Prebid.'}:error=>error.message.includes(`cannot apply enabled bidder rules. Select ${scriptVersionText(['bidder-rules'])} in Script setup and save, or turn off bidder rules.`));
  assert.deepEqual(previewInput(snapshot,current,TS).bidderRules,policy());
  const combined=runtimeCatalog.find(row=>row.version==='3.24.0');
  assert(combined?.capabilities.includes('bid-cache'));assert(combined.capabilities.includes('bidder-rules'));
  assert.deepEqual(previewInput(snapshot,combined,TS).bidderRules,policy());
  assert.equal(descriptorForPin(pinRuntime(current)).version,'3.22.0');
});
test('unconfigured rules and disabled rules preserve older script selections',()=>{
  const previous=runtimeCatalog.find(row=>row.version==='3.21.0'),snapshot=fixture();
  assert.doesNotThrow(()=>previewInput(snapshot,previous,TS));
  configure(snapshot,c=>{c.runtimeControls.bidderRules={...policy(),enabled:false};});
  assert.doesNotThrow(()=>previewInput(snapshot,previous,TS));
  assert.deepEqual(previewInput(fixture(),current,TS).bidderRules,defaultBidderRules());
});
test('catalog routes generation through 3.22 and keeps the exact enabled policy in exported config',async()=>{
  const snapshot=configure(fixture(),c=>{c.runtimeControls.bidderRules=policy();}),before=structuredClone(snapshot);
  const candidate=await buildArtifactCandidate({snapshot,pin:pinRuntime(current),buildTimestamp:TS,prebid:await checkedFixture(snapshot)});
  const config=JSON.parse(new TextDecoder().decode(candidate.files['config.json']));
  assert.equal(config.runtime.runtimeVersion,'3.22.0');assert.deepEqual(config.bidderRules,policy());
  assert.match(new TextDecoder().decode(candidate.files['ads.js']),/__AD_BIDDER_RULES/);
  assert.deepEqual(snapshot,before);
});
