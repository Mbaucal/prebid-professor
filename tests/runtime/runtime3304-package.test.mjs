import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {descriptor} from '../../.generated/runtime-3304-manifest.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {describeCandidate} from '../../worker/runtime/draft-release-store.mjs';
import {buildArtifactCandidate, descriptorForPin, runtimeDescriptor} from '../../worker/test-workspace/runtime-catalog.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

const text = bytes => new TextDecoder().decode(bytes);
const pin = pinRuntime(descriptor, {allowPreview:true});
const buildTimestamp = '20261215_010101';

test('React HTML divs are opt-in and generate a verifiable neutral display package through the catalog', async () => {
  assert.equal(descriptor.channel, 'preview');
  assert.notEqual(runtimeDescriptor.id, descriptor.id);
  assert.equal(descriptorForPin(pin).id, 'ad-runtime-3.30.4');
  const snapshot = bidCacheSite();
  snapshot.bidders = [];
  snapshot.units[1].type = 'BTF';
  const config = JSON.parse(snapshot.config.config_json);
  config.enablePrebid = false;
  snapshot.config.config_json = JSON.stringify(config);
  const saved = structuredClone(snapshot);
  const candidate = await buildArtifactCandidate({snapshot, pin, buildTimestamp});
  assert.deepEqual(snapshot, saved);
  const {files, manifest} = candidate;
  assert.deepEqual(manifest.runtime, pin);
  assert.equal(manifest.prebidBuild, null);
  assert.ok((await describeCandidate(snapshot.site.id, candidate)).descriptor.releaseId);
  for (const [name, info] of Object.entries(manifest.files)) {
    assert.equal(createHash('sha256').update(files[name]).digest('hex'), info.sha256, name);
  }
  for (const name of ['ads.js','ads.min.js']) {
    const js = text(files[name]);
    assert.match(js, /ad-runtime-3\.30\.4/);
    assert.match(js, /__ADS_SCAN/);
    assert.match(js, /user_action/);
    assert.match(js, /renewalsCapped/);
    assert.match(js, /renewCounts/);
    assert.match(js, /MAX_RENEWALS_PER_SLOT\s*=\s*20\b/);
    assert.doesNotMatch(js, /tessera|prebid-professor|workers\.dev|\/geo\/v1|currency-file|collapseEmptyDivs\(/i);
  }
  const guide = text(files['README.txt']);
  assert.match(guide, /className="wrapperAd" id="P1"/);
  assert.match(guide, /renew:\["P1"\]/);
  assert.match(guide, /50% visibility/);
  assert.match(guide, /20 renewals per document/);
  assert.match(guide, /renewalsCapped/);
  assert.match(text(files['implementation.html']), /id="P1" class="wrapperAd lazyAd"/);
  assert.deepEqual(JSON.parse(text(files['gam-reporting.json'])).keys.refresh_policy.values, ['initial','user_action','gam_only']);
  await assert.rejects(buildArtifactCandidate({snapshot:bidCacheSite(), pin, buildTimestamp}), /GAM display slots only/);
});
