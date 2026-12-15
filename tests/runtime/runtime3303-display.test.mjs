import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {descriptor} from '../../.generated/runtime-3303-manifest.mjs';
import {previewInput} from '../../worker/runtime-3303/snapshot.mjs';
import {compileRuntime3303} from '../../worker/runtime-3303/compiler.mjs';
import {descriptor as prior} from '../../.generated/runtime-3302-manifest.mjs';
import {previewInput as priorInput} from '../../worker/runtime-3302/snapshot.mjs';
import {compileRuntime3302} from '../../worker/runtime-3302/compiler.mjs';
import {bidCachePage, decided} from './bid-cache323-page.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

function build(prebid, legacy = false) {
  const site = bidCacheSite();
  const config = JSON.parse(site.config.config_json);
  config.enablePrebid = prebid;
  site.config.config_json = JSON.stringify(config);
  const rule = JSON.parse(site.rules[0].rule_json);
  rule.refresh.minViewPct = 50;
  site.rules[0].rule_json = JSON.stringify(rule);
  const stamp = '20261215_000000';
  return legacy ? compileRuntime3302(priorInput(site, prior, stamp)).adsJs :
    compileRuntime3303(previewInput(site, descriptor, stamp)).adsJs;
}

function fixture(source, options, enabled = false) {
  const page = bidCachePage(source, options);
  page.context.crypto = webcrypto;
  const root = page.document.documentElement;
  if (enabled) root.setAttribute('data-ad-cmp-promo', 'local');
  page.message = () => root.getAttribute('data-ad-cmp-waiting');
  return page;
}

for (const prebid of [false, true]) {
  const mode = prebid ? 'Prebid' : 'GAM';
  test('3.30.3 ' + mode + ' keeps empty space without enabling GPT collapse', async () => {
    const source = build(prebid);
    assert.doesNotMatch(source, /\.collapseEmptyDivs\(/);
    const page = fixture(source, {prebid});
    const collapse = [];
    page.service.collapseEmptyDivs = value => { collapse.push(value); return page.service; };
    const set = page.googletag.setConfig;
    page.googletag.setConfig = function(config) {
      if (config?.collapseDiv) collapse.push(config.collapseDiv);
      return set?.call(this, config);
    };
    page.run();
    await page.clock.tick(8000);
    assert.equal(page.message(), null);
    assert.equal(page.requests.length, 0);
    page.consent(decided());
    await page.clock.tick(3000);
    assert.equal(page.requestsFor('Billboard').length, 1);
    assert.deepEqual(collapse, []);
    assert.deepEqual(page.errors, []);
  });

  test('3.30.3 ' + mode + ' delayed CMP can show local copy only, then releases each initial request once', async () => {
    const page = fixture(build(prebid), {prebid}, true);
    const before = [];
    const refresh = page.service.refresh;
    page.service.refresh = function(...args) {
      before.push(page.message());
      return refresh.apply(this, args);
    };
    const api = page.context.__tcfapi;
    delete page.context.__tcfapi;
    page.run();
    await page.clock.tick(2999);
    assert.equal(page.message(), null);
    await page.clock.tick(1);
    assert.equal(page.message(), 'true');
    await page.clock.tick(12000);
    page.context.__tcfapi = api;
    await page.clock.tick(500);
    page.consent({cmpStatus:'loading'});
    await page.clock.tick(500);
    assert.equal(page.message(), 'true');
    assert.equal(page.requests.length, 0);
    if (prebid) assert.equal(page.prebid.auctions.length, 0);
    page.consent(decided());
    assert.equal(page.message(), null);
    await page.clock.tick(5000);
    assert.ok(before.length && before.every(value => value === null));
    assert.deepEqual(page.requests.map(r => r.code).sort(), ['Billboard','P1']);
    page.consent({cmpStatus:'loading'});
    await page.clock.tick(4000);
    assert.equal(page.message(), null);
    assert.deepEqual(page.errors, []);
  });
}

test('3.30.3 does not show local copy while the CMP asks for a decision', async () => {
  const source = build(false);
  for (const delay of [100, 4000]) {
    const page = fixture(source, {prebid:false}, true);
    page.run();
    await page.clock.tick(delay);
    page.consent({cmpStatus:'loaded', eventStatus:'cmpuishown', gdprApplies:true});
    await page.clock.tick(5000);
    assert.equal(page.message(), null);
    assert.equal(page.requests.length, 0);
    page.consent({gdprApplies:false});
    await page.clock.tick(5000);
    assert.equal(page.requestsFor('Billboard').length, 1);
    assert.equal(page.message(), null);
  }
});

test('3.30.3 pages without ad containers do not spam console errors or request ads', async () => {
  const page = fixture(build(false), {prebid:false, containers:[]});
  page.run();
  page.consent(decided());
  await page.clock.tick(10000);
  assert.deepEqual(page.errors, []);
  assert.equal(page.requests.length, 0);
});

test('3.30.3 keeps 3.30.2 refresh timing at 50% and preserves an already qualified request after scroll', async () => {
  async function trace(legacy, scrollAt, prebid, remaining = 0) {
    const page = fixture(build(prebid, legacy), {prebid, latencyMs:300});
    const counts = [];
    const refresh = page.service.refresh;
    page.service.refresh = function(slots, ...rest) {
      for (const slot of slots) if (slot.getSlotElementId() === 'Billboard') {
        counts.push(slot.getTargeting('refresh_count').join(','));
      }
      return refresh.call(this, slots, ...rest);
    };
    page.run();
    page.consent(decided());
    await page.clock.tick(scrollAt);
    if (!prebid) assert.equal(page.requestsFor('Billboard').length, 1);
    else assert.ok(page.prebid.auctions.length && page.requestsFor('Billboard').length);
    page.document.getElementById('Billboard').top = 900 - 250 * remaining / 100;
    await page.clock.tick(40000 - scrollAt);
    assert.deepEqual(page.errors, []);
    const requests = page.requestsFor('Billboard');
    return {counts, times:requests.map(request => request.at - requests[0].at)};
  }
  for (const [at, prebid, remaining] of [
    [15000, false, 0], [35000, false, 0], [15000, false, 49], [15000, false, 50],
    [35000, true, 0], [36300, true, 0]
  ]) {
    const previous = await trace(true, at, prebid, remaining);
    if (!prebid && remaining === 0) assert.equal(previous.times.length, at === 35000 ? 2 : 1);
    console.log('3.30.3 control', {at, prebid, remaining, ...previous});
    assert.deepEqual(await trace(false, at, prebid, remaining), previous,
      JSON.stringify({at,prebid,remaining}));
  }
});
