import test from 'node:test';
import assert from 'node:assert/strict';
import {integrationRuntimeProfile, managedPackageInventory, expectedIntegrationKitFiles} from '../../shared/integration-kit/profiles.mjs';
import {expectedIntegrationKitFiles as v1} from '../../shared/integration-kit/build.mjs';
import {expectedIntegrationKitFiles as v2} from '../../shared/integration-kit-v2/build.mjs';
import {expectedIntegrationKitFiles as v3} from '../../shared/integration-kit-v3/build.mjs';

const pin = version => ({runtimeId: `ad-runtime-${version}`, runtimeVersion: version});
test('only exact integration identities select a profile', () => {
  for (const version of ['3.34.0', '3.34.1', '3.35.0', '3.35.1', '3.35.2', '3.35.3', '3.35.4', '3.36.0', '3.36.1']) assert.equal(integrationRuntimeProfile(pin(version)).version, version);
  for (const value of [null, {}, pin('3.36.2'), {runtimeId: 'ad-runtime-3.36.1', runtimeVersion: '3.36.0'}, {runtimeId: 'ad-runtime-3.36.0', runtimeVersion: '3.35.4'}, {runtimeId: 'ad-runtime-3.34.0', runtimeVersion: '3.35.0'}, {capabilities: ['managed-display']}]) assert.equal(integrationRuntimeProfile(value), null);
});
test('mutable storage inventory matches all frozen kit builders for every format', () => {
  for (const format of ['html', 'react', 'both']) {
    assert.deepEqual(expectedIntegrationKitFiles(format), v1(format));
    assert.deepEqual(expectedIntegrationKitFiles(format), v2(format));
    assert.deepEqual(expectedIntegrationKitFiles(format), v3(format));
    for (const version of ['3.34.0', '3.34.1']) {
      const names = managedPackageInventory(pin(version), format);
      assert.equal(names.length, 10 + expectedIntegrationKitFiles(format).length);
      assert(!names.includes('prebid.js')); assert(!names.includes('deals-plan.json'));
      assert.throws(() => managedPackageInventory(pin(version), format, {prebidEnabled: true}), /Prebid mode/);
    }
  }
});
test('full managed demand has exact GAM and Prebid inventories without widening legacy limits', () => {
  for (const version of ['3.35.0','3.35.1','3.35.2','3.35.3','3.35.4','3.36.0','3.36.1']) for (const format of ['html', 'react', 'both']) {
    const gam = managedPackageInventory(pin(version), format);
    const pb = managedPackageInventory(pin(version), format, {prebidEnabled: true});
    assert(gam.includes('deals-plan.json')); assert(!gam.includes('prebid.js'));
    assert.deepEqual(pb, [...gam, 'prebid.js'].sort());
    assert.deepEqual(managedPackageInventory(pin(version), format, {prebidEnabled: true, includeManifest: false}), pb.filter(name => name !== 'manifest.json'));
  }
  assert.equal(managedPackageInventory(pin('3.33.0'), 'both'), null);
  assert.throws(() => managedPackageInventory(pin('3.35.0'), 'unknown'), /Choose HTML/);
  assert.throws(() => managedPackageInventory(pin('3.35.0'), 'both', {prebidEnabled: 'yes'}), /Prebid mode/);
});
