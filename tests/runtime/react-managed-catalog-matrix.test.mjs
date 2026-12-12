import assert from 'node:assert/strict';
import test from 'node:test';
import {runtimeCatalog,runtimeDescriptor,previewInput} from '../../worker/test-workspace/runtime-catalog.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

const at='20261211_120000';
function exact(version){
  const value=runtimeCatalog.find(row=>row.id==='ad-runtime-'+version&&row.version===version);
  assert(value,'The exact '+version+' profile must be explicitly selectable.');
  return value;
}
function snapshot(prebid){
  const value=bidCacheSite({cache:{enabled:true,maxBidAgeSeconds:60}}),config=JSON.parse(value.config.config_json);
  config.enablePrebid=prebid;
  config.runtimeControls.keywordGate={enabled:true,key:'ad_mode',values:['promo'],pauseRefresh:true};
  value.config.config_json=JSON.stringify(config);return value;
}

test('the corrected GAM profile retains its scoped capabilities while full React preserves every 3.33 capability',()=>{
  const old=exact('3.34.0'),gam=exact('3.34.1'),base=exact('3.33.0'),full=exact('3.35.0'),patch=exact('3.35.1'),corrected=exact('3.35.2'),document=exact('3.35.3'),audited=exact('3.35.4'),responsive=exact('3.36.0'),refresh=exact('3.36.1');
  assert.deepEqual(refresh.capabilities,responsive.capabilities,'The refresh correction must retain every responsive capability.');
  assert.deepEqual([...responsive.capabilities].sort(),[...audited.capabilities,'container-width-guard','parallel-script-preload'].sort());
  assert.deepEqual(patch.capabilities,full.capabilities,'The patch must retain every full managed capability.');
  assert.deepEqual(corrected.capabilities,full.capabilities,'The native acknowledgement correction must retain every full managed capability.');
  assert.deepEqual(document.capabilities,full.capabilities,'The document-only initialization correction must retain every full managed capability.');
  assert.deepEqual(audited.capabilities,full.capabilities,'The hidden-layout and waiting-diagnostic correction must retain every full managed capability.');
  assert.deepEqual(gam.capabilities,old.capabilities,'A lifecycle correction must not silently promise Prebid or special formats.');
  for(const capability of base.capabilities)assert(full.capabilities.includes(capability),'Full React lost '+capability);
  for(const runtime of [gam,full,patch,corrected,document,audited,responsive,refresh]){
    assert.equal(runtime.channel,'preview');
    for(const capability of ['managed-display','keyword-gam-control'])assert(runtime.capabilities.includes(capability),runtime.version+' '+capability);
    assert.notEqual(runtimeDescriptor,runtime,'New profiles must never change the default selection.');
  }
  for(const capability of ['bid-cache','bidder-rules','bidder-accounts','bidder-schain','prebid-deals','outstream-pilot','dynamic-price-floors','bid-viewability']){
    assert(full.capabilities.includes(capability),'Full React requires '+capability);
    assert(!gam.capabilities.includes(capability),'GAM-only must not advertise '+capability);
  }
});

for(const version of ['3.35.0','3.35.1','3.35.2','3.35.3','3.35.4','3.36.0','3.36.1'])test(version+' full React accepts existing Prebid cache and keyword gate without changing saved partner intent',()=>{
  const saved=snapshot(true),before=structuredClone(saved);
  const input=previewInput(saved,exact(version),at);
  assert.equal(input.core.generatorProfileId,'ad-runtime-'+version);
  assert.equal(input.options.enablePrebid,true);
  assert.equal(input.bidCache.defaultEnabled,true);
  assert.deepEqual(input.keywordGate,{enabled:true,key:'ad_mode',values:['promo'],pauseRefresh:true});
  assert.deepEqual(saved,before);
});

test('GAM-only generations still refuse Prebid with their own exact actionable version error',()=>{
  for(const version of ['3.34.0','3.34.1']){
    const saved=snapshot(true),before=structuredClone(saved);
    assert.throws(()=>previewInput(saved,exact(version),at),{message:'Managed display '+version+' supports GAM/AdX only. Turn Prebid off explicitly before generating.'});
    assert.deepEqual(saved,before);
  }
});
