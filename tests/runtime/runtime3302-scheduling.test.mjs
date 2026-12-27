import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {descriptor} from '../../.generated/runtime-3302-manifest.mjs';
import {previewInput} from '../../worker/runtime-3302/snapshot.mjs';
import {compileRuntime3302} from '../../worker/runtime-3302/compiler.mjs';
import {bidCachePage, decided} from './bid-cache323-page.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

function generate(lazy, override = false) {
  const site = bidCacheSite();
  const config = JSON.parse(site.config.config_json);
  config.enablePrebid = false;
  site.config.config_json = JSON.stringify(config);
  site.units[1].type = 'BTF';
  site.rules = [{rule_key:'__DEFAULT__', rule_json:JSON.stringify({
    refresh:{enabled:false},
    ...(lazy === undefined ? {} : {lazy:{enabled:lazy,fetchMarginPx:0,renderMarginPx:0}})
  })}];
  if (override) site.rules.push({rule_key:'Billboard', rule_json:JSON.stringify({
    refresh:{enabled:true,minSeconds:30,minViewPct:0,requirePreviousViewable:false,checkEveryMs:1000}
  })});
  return compileRuntime3302(previewInput(site, descriptor, '20261215_000000')).adsJs;
}

for (const lazy of [undefined, false, true]) {
  test('3.30.2 preserves initial BTF delivery without refresh, lazy ' + (lazy ?? 'inherited'), async () => {
    const source = generate(lazy);
    assert.doesNotMatch(source, /\b(setupAutoRefresh|tryRefresh|enqueueRefresh|scheduleRefreshGuardRetry)\b/);
    assert.equal(source.includes('function wireLazyBtf'), lazy === undefined);
    assert.equal(source.includes('function adWireConfiguredLazy'), lazy !== undefined);
    assert.equal(source.includes('rule.renderMarginPx'), lazy === true);
    const page = bidCachePage(source, {prebid:false});
    page.run();
    await page.clock.tick(15000);
    assert.equal(page.requests.length, 0);
    page.consent(decided());
    await page.clock.tick(95000);
    assert.deepEqual(page.requests.map(r => r.code).sort(), ['Billboard', 'P1']);
    assert.deepEqual(page.errors, []);
  });
}

test('3.30.2 keeps the scheduler when a position opts in over a disabled default', async () => {
  const source = generate(false, true);
  assert.match(source, /function setupAutoRefresh/);
  const page = bidCachePage(source, {prebid:false});
  page.context.crypto = webcrypto;
  page.run();
  page.consent(decided());
  await page.clock.tick(29999);
  assert.equal(page.requestsFor('Billboard').length, 1);
  // As in 3.30.1, the initial check starts after 1.2 s plus the 5 s scan.
  await page.clock.tick(6201);
  assert.equal(page.requestsFor('Billboard').length, 2);
  const [initial, next] = page.requestsFor('Billboard');
  assert.equal(next.at - initial.at, 36200);
  assert.equal(page.requestsFor('P1').length, 1);
  assert.deepEqual(page.errors, []);
});
