import test from 'node:test';
import assert from 'node:assert/strict';
import {webcrypto} from 'node:crypto';
import {minify} from 'terser';
import {descriptor as parent} from '../../.generated/runtime-3301-manifest.mjs';
import {descriptor} from '../../.generated/runtime-3302-manifest.mjs';
import {buildArtifactCandidate as buildParent} from '../../worker/runtime-3301/artifact-candidate.mjs';
import {buildArtifactCandidate} from '../../worker/runtime-3302/artifact-candidate.mjs';
import {previewInput} from '../../worker/runtime-3302/snapshot.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {inspectPrebidArtifact, prebidRequirements, sha256} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {mapping} from '../support/conditional-maps-fixture.mjs';
import {bidCachePage, decided} from './bid-cache323-page.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

const stamp = '20261215_000000';
const text = bytes => new TextDecoder().decode(bytes);
const feed = 'https://cdn.jsdelivr.net/gh/prebid/currency-file@1/latest.json';
const pin = runtime => pinRuntime(runtime, {allowPreview:true});

function site({prebid, sticky, takeOver, contextual, identity, cache, outstream}) {
  const snapshot = bidCacheSite({takeOver, outstream, cache:cache ? {enabled:true, maxBidAgeSeconds:60} : undefined});
  const config = JSON.parse(snapshot.config.config_json);
  config.enablePrebid = !!prebid;
  config.runtimeControls.currencyConversion.enabled = !prebid;
  config.runtimeControls.output = {cleanComments:!!(sticky || takeOver)};
  config.userSync = {syncEnabled:!!identity, syncsPerBidder:identity ? 1 : 0, syncDelay:0, auctionDelay:0,
    userIds:identity ? [{name:'id5Id', params:{partner:1355}, storage:{type:'html5',name:'id5id',expires:30}}] : []};
  if (sticky) {
    snapshot.units.push({...snapshot.units[0], code:'Rail', sort_order:4});
    config.runtimeControls.sticky = {bottomAdUnitId:'Rail'};
  }
  if (contextual) config.runtimeControls.contextualSignals = {
    schemaVersion:1, enabled:true, sourceKey:'category', gam:{enabled:true}, bidders:[],
    mappings:[{value:'Sports', taxonomies:{'iab-content-2.2':['483']}}]
  };
  snapshot.config.config_json = JSON.stringify(config);
  return snapshot;
}

// Header-only synthetic build. Auctions run exclusively against the VM fake.
async function checked(siteId, requirements) {
  if (!requirements.required) return null;
  const version = '11.34.0';
  const bytes = new TextEncoder().encode(`/* prebid.js v${version}\nModules: ${requirements.modules.join(', ')} */\nvoid 0;`).buffer;
  const build = {id:'fixture', publisher_id:siteId, version, status:'current',
    file_key:`publishers/${siteId}/prebid-builds/fixture/prebid.js`, modules_json:JSON.stringify(requirements.modules)};
  const object = {size:bytes.byteLength, customMetadata:{version,sha256:await sha256(bytes)}, async arrayBuffer(){return bytes;}};
  const report = await inspectPrebidArtifact({siteId, builds:[build], requirements}, {async get(){return object;}});
  assert.equal(report.status, 'checked');
  return {bytes, report};
}

// Also catch dangling references in dormant or try/catch-protected paths.
async function globals(source) {
  const {ast} = await minify(source, {compress:false, mangle:false, format:{ast:true, code:false}});
  ast.figure_out_scope();
  return new Set(ast.globals.keys());
}

async function trace(source, modules, flags, modular = false) {
  const first = new Set(), requests = [], pps = [];
  const page = bidCachePage(source, {
    prebid:!!flags.prebid, modules, containers:flags.outstream ? ['Billboard','P1','P2'] : ['Billboard','P1'],
    respond:auction => auction.codes.flatMap(code => {
      const prices = first.has(code) ? [1] : [4,10];
      first.add(code);
      return prices.map(cpm => ({code, bidder:'pubmatic', cpm, mediaType:code === 'P2' ? 'video' : 'banner'}));
    })
  });
  page.context.crypto = webcrypto;
  let pbjsAccesses = 0;
  if (modular && !flags.prebid) Object.defineProperty(page.context, 'pbjs', {
    get() { pbjsAccesses++; return {}; }, set() { pbjsAccesses++; }
  });
  const {createElement} = page.document;
  page.document.createElement = tag => {
    const el = createElement(tag);
    el.style.setProperty = (k,v) => { el.style[k] = v; };
    return el;
  };
  if (page.prebid) {
    // The legacy fake omits native per-bidder admissions. Explicitly supply
    // only the ad units requested from that bidder, as required by the cache.
    const {onEvent} = page.prebid.pb;
    page.prebid.pb.onEvent = (key,fn) => onEvent(key,key === 'bidRequested' ? event => {
      const bids = page.prebid.auctions.at(-1).units.filter(unit => unit.bids.some(b => b.bidder === event.bidderCode))
        .map(unit => ({adUnitCode:unit.code}));
      fn({...event,bids});
    } : fn);
  }
  page.googletag.setConfig = config => {
    if (config.pps) pps.push([...config.pps.taxonomies.IAB_CONTENT_2_2.values]);
    for (const [k,v] of Object.entries(config.targeting || {})) {
      if (v === null) page.service.clearTargeting(k);
      else page.service.setTargeting(k,v);
    }
  };
  const {refresh} = page.service;
  const targeting = item => Object.fromEntries(item.getTargetingKeys().map(k => [k,item.getTargeting(k).join(',')]));
  page.service.refresh = function(slots,...args) {
    for (const slot of slots) requests.push({
      code:slot.id, at:page.context.performance.now(), page:targeting(page.service), keys:targeting(slot)
    });
    return refresh.call(this, slots, ...args);
  };
  page.run();
  await page.clock.tick(15000);
  assert.equal(requests.length, 0, 'CMP timeout does not authorize GAM');
  assert.equal(page.prebid?.auctions.length ?? 0, 0);
  page.consent(decided());
  await page.clock.tick(37000);
  assert.deepEqual(page.errors, []);
  assert.deepEqual(page.fetches, []);
  assert.equal(requests.filter(r => r.keys.aq_page_request === 'first').length, 1);
  const display = requests.filter(r => r.code === 'Billboard');
  assert.deepEqual(display.map(r => r.keys.aq_page_request), ['first','other']);
  assert.deepEqual(display.map(r => r.keys.refresh_count), ['0','1']);
  assert.ok(display[1].at - display[0].at >= 30000);
  assert.equal(display[0].page.aq_consent_wait, 'timeout');
  assert.equal(display[0].page.category, 'Sports');
  assert.equal(requests.some(r => r.code === 'adsx-takeover-slot'), !!flags.takeOver);
  assert.equal(page.requestsFor('Rail').length, flags.sticky ? 2 : 0);
  assert.equal(!!page.document.getElementById('adsx-sticky-css'), !!flags.sticky);
  assert.deepEqual(pps[0], flags.contextual ? ['483'] : undefined);
  assert.equal(page.context.ID5EspConfig?.partnerId, flags.identity ? 1355 : undefined);
  if (page.prebid) {
    assert.equal(page.prebid.config().currency.conversionRateFile, feed);
    assert.equal(page.prebid.auctions.filter(a => a.codes.includes('Billboard')).length, 2);
    assert.deepEqual(display.map(r => r.keys.aq_bid_origin), ['fresh',flags.cache ? 'cached' : 'fresh']);
    assert.deepEqual(display.map(r => r.keys.hb_pb), ['10.00',flags.cache ? '4.00' : '1.00']);
    if (flags.outstream) {
      const video = page.prebid.auctions.flatMap(a => a.units).filter(u => u.code === 'P2');
      assert.equal(video.length, 1, 'Outstream must not auto-refresh');
      assert.equal(video[0].mediaTypes.video.context, 'outstream');
      assert.equal(video[0].mediaTypes.video.playerSize[0].join('x'), '640x360');
      assert.equal(video[0].bids.length, 1);
      assert.equal(video[0].bids[0].bidder, 'pubmatic');
      assert.equal(video[0].bids[0].params.outstreamAU, 'synthetic-au');
    }
  } else if (modular) {
    page.context.console.table = () => {};
    assert.equal(page.context.adopsDebug.bidders().length, 0);
    assert.equal(page.context.adopsDebug.check().pbjsExists, false);
    assert.equal(pbjsAccesses, 0, 'GAM-only must not touch publisher pbjs even through diagnostics');
  }
  return {requests, pps};
}

for (const [name,flags] of [
  ['GAM display', {}],
  ['GAM + bottom Sticky', {sticky:true}],
  ['GAM + TakeOver + contextual', {takeOver:true, contextual:true}],
  ['Prebid display', {prebid:true}],
  ['Prebid with cache, identity and special formats',
    {prebid:true, cache:true, identity:true, sticky:true, takeOver:true, contextual:true, outstream:true}]
]) test('3.30.2 automatic modules and request parity with 3.30.1 — ' + name, async () => {
  const snapshot = site(flags), original = structuredClone(snapshot);
  const input = previewInput(snapshot,descriptor,stamp);
  const requirements = prebidRequirements(input,JSON.parse(snapshot.config.config_json));
  assert.equal(requirements.modules.includes('currency'), !!flags.prebid);
  const params = {snapshot, buildTimestamp:stamp, prebid:await checked(snapshot.site.id,requirements)};
  const previous = await buildParent({...params, pin:pin(parent)});
  const {files,manifest} = await buildArtifactCandidate({...params, pin:pin(descriptor)});
  assert.deepEqual(snapshot, original);
  assert.equal(manifest.runtime.runtimeId, 'ad-runtime-3.30.2');
  assert.equal(!!files['prebid.js'], !!flags.prebid);
  const baseline = text(previous.files['ads.min.js']);
  const allowed = await globals(baseline);
  const expected = await trace(baseline, requirements.modules, flags);
  for (const file of ['ads.js','ads.min.js']) {
    const source = text(files[file]);
    assert.ok(!/__AD_GEO|workers\.dev|\/geo\/v1|tessera|Politika/i.test(source));
    if (!flags.takeOver) assert.ok(!source.includes('TAKEOVER MODULE'));
    assert.equal(source.includes(feed), !!flags.prebid);
    assert.equal(source.includes('function initTakeOver('), !!flags.takeOver);
    assert.equal(source.includes('function ensureStickyCss('), !!flags.sticky);
    assert.ok(!source.includes('function ensureStickyTopCss('));
    assert.equal(source.includes('function createContextualSignals('), !!flags.contextual);
    assert.equal(source.includes('function configurePrebidReady('), !!flags.prebid);
    for (const helper of ['applyOutstreamUnit','outstreamPlayerSize','installOutstreamRenderGuard']) {
      assert.equal(source.includes('function ' + helper + '('), !!flags.outstream, helper);
    }
    assert.equal(source.includes('ID5_PARTNER_ID'), !!flags.identity);
    assert.equal(source.includes('var AD_BID_CACHE'), !!flags.cache);
    if (!flags.prebid) assert.ok(!/createAdAuctionId|applyPrebidTargetingToSlots|createAdPlacementSignals|createBidderRules|CURRENCY_CONVERSION_URL/.test(source));
    assert.deepEqual(await trace(source, requirements.modules, flags, true), expected);
  }
  const compact = text(files['ads.min.js']);
  assert.deepEqual([...(await globals(compact))].filter(k => !allowed.has(k)), []);
  if (!flags.sticky && !flags.takeOver) assert.ok(compact.length < baseline.length);
});

test('3.30.2 treats names of disabled helpers and previous versions in CMS rules as data', async () => {
  const snapshot = site({});
  const value = 'ad-runtime-3.30.1 function initTakeOver(){} ensureStickyCss createContextualSignals';
  const rule = mapping({sizeMapKey:null,slotAction:'disable',conditions:[{key:'category',operator:'equals',value}]});
  snapshot.rules.push({rule_key:'P1', rule_json:JSON.stringify({conditionalMappings:[rule]})});
  const {files} = await buildArtifactCandidate({snapshot, pin:pin(descriptor), buildTimestamp:stamp});
  for (const file of ['ads.js','ads.min.js']) {
    const source = text(files[file]);
    assert.ok(source.includes(value));
    const page = bidCachePage(source, {prebid:false, keywords:{category:value}}).run();
    await page.clock.tick(10);
    page.consent(decided());
    await page.clock.tick(2000);
    assert.deepEqual(page.requests.map(r => r.code), ['Billboard']);
    assert.deepEqual(page.errors, []);
  }
});

test('3.30.2 rechecks responsive Outstream at GAM handoff even with contextual signals off', async () => {
  const snapshot = site({prebid:true, outstream:true});
  const config = JSON.parse(snapshot.config.config_json);
  const video = config.runtimeControls.outstream.units.P2;
  delete video.playerSize;
  Object.assign(video, {playerSizing:'size-map', playerSizes:{}});
  snapshot.config.config_json = JSON.stringify(config);
  snapshot.maps.find(m => m.name === 'video').map_json = JSON.stringify([
    {viewport:[0,0], sizes:[]}, {viewport:[1024,0], sizes:[[640,360]]}
  ]);
  const requirements = prebidRequirements(previewInput(snapshot,descriptor,stamp),config);
  const {files} = await buildArtifactCandidate({
    snapshot, pin:pin(descriptor), buildTimestamp:stamp, prebid:await checked(snapshot.site.id, requirements)
  });
  for (const file of ['ads.js','ads.min.js']) {
    const source = text(files[file]);
    assert.ok(!source.includes('function createContextualSignals('));
    const page = bidCachePage(source, {modules:requirements.modules, containers:['Billboard','P1','P2']});
    page.context.crypto = webcrypto;
    page.run();
    await page.clock.tick(10);
    page.consent(decided());
    await page.clock.tick(20);
    assert.ok(page.prebid.auctions.some(a => a.codes.includes('P2')));
    assert.equal(page.requests.length, 0);
    page.context.innerWidth = 400;
    await page.clock.tick(2000);
    assert.deepEqual(page.requests.map(r => r.code), ['Billboard','P1']);
    assert.deepEqual(page.errors, []);
  }
});
