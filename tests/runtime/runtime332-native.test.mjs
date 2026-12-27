import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import test from 'node:test';

const root = resolve(import.meta.dirname, '../..');
const vendor = resolve(root, 'vendor/prebid/ad-viewability-11.34.0-1');
const sdkHash = 'ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc';
const nativeCases = ['per-unit-wire-and-rejection', 'deferred-before-native-snapshot', 'overlapping-active-auctions',
  'foreign-global-model-precedence', 'native-disabled-authority', 'native-zero-is-empty-quote',
  'native-deals-and-mandatory-threshold', 'hard-and-bidder-minima', 'requested-currency-conversion', 'missing-currency-conversion-native-baseline'];

test('3.32 floor proof uses the approved full native SDK with unchanged floor and bidder paths', async () => {
  const receipt = JSON.parse(await readFile(resolve(vendor, 'manifest.json'), 'utf8'));
  const bytes = await readFile(resolve(vendor, 'prebid.js'));
  assert.equal(receipt.sourceCommit, '195e0c6069928ed906bde550cb4e4183d1dc8474');
  assert.equal(receipt.buildSha256, sdkHash);
  assert.equal(createHash('sha256').update(bytes).digest('hex'), sdkHash);
  for (const module of ['priceFloors', 'currency', 'openxBidAdapter', 'pubmaticBidAdapter', 'schain', 'consentManagementTcf']) {
    assert(receipt.modules.includes(module), 'Missing real native ' + module);
  }
  const patches = [...receipt.viewabilityPatches, ...receipt.observerPatches].map(row => row.name);
  for (const pattern of [/priceFloors/, /openx.*BidAdapter/, /pubmaticBidAdapter/]) {
    assert(!patches.some(path => pattern.test(path)), 'Native floor/adapter path must remain unchanged');
  }
});

test('compiled native floor HTTP, rejection, snapshots and manual boundaries', {
  skip: process.env.RUN_RUNTIME332_NATIVE !== '1' ? 'Set RUN_RUNTIME332_NATIVE=1 with Python Playwright and Chromium installed; all traffic is locally intercepted.' : false,
  timeout: 120_000,
}, async () => {
  const folder = await mkdtemp(resolve(tmpdir(), 'runtime332-native-'));
  try {
    const output = resolve(folder, 'report.json');
    const result = spawnSync(process.env.PYTHON ?? 'python3', [resolve(root, 'scripts/verify-runtime332-native.py'), '--out', output], {
      cwd: root, env: process.env, timeout: 110_000, encoding: 'utf8', maxBuffer: 2 * 1024 * 1024,
    });
    assert.equal(result.status, 0, result.stdout + '\n' + result.stderr);
    const report = JSON.parse(await readFile(output, 'utf8'));
    assert.equal(report.passed, true);
    assert.equal(report.sdkSha256, sdkHash);
    assert.equal(report.networkPassThrough, 0);
    assert.equal(report.coverage.compiledNative, true);
    assert.equal(report.productionReady, false);
    assert.deepEqual(report.cases.map(row => row.name), nativeCases);
    for (const row of report.cases) {
      assert.equal(row.passed, true, row.name);
      assert(row.wire.some(request => request.bidder === 'openx'));
      assert(row.wire.some(request => request.bidder === 'pubmatic'));
      assert(row.checks.every(check => check.passed));
    }
  } finally {
    await rm(folder, {recursive: true, force: true});
  }
});
