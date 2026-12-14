import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {webcrypto} from 'node:crypto';
import {descriptor} from '../../.generated/runtime-3301-manifest.mjs';
import {descriptor as classic} from '../../.generated/runtime-330-manifest.mjs';
import {previewInput as classicInput} from '../../worker/runtime-330/snapshot.mjs';
import {previewInput} from '../../worker/runtime-3301/snapshot.mjs';
import {compileRuntime3301} from '../../worker/runtime-3301/compiler.mjs';
import {buildArtifactCandidate} from '../../worker/runtime-3301/artifact-candidate.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {prebidRequirements, inspectPrebidArtifact, sha256} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
import {mapping} from '../support/conditional-maps-fixture.mjs';
import {onlySerbia} from '../support/country-rules-fixture.mjs';
import {bidCachePage, decided} from './bid-cache323-page.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';

const TS = '20261214_120000';
const pin = pinRuntime(descriptor, {allowPreview:true});
const feed = 'https://cdn.jsdelivr.net/gh/prebid/currency-file@1/latest.json';
const decode = bytes => new TextDecoder().decode(bytes);
const seller = {asi:'seller.example.invalid', sid:'publisher-555', hp:1};
const plain = data => JSON.parse(JSON.stringify(data));

function site(enablePrebid) {
  const snapshot = bidCacheSite();
  const config = JSON.parse(snapshot.config.config_json);
  config.enablePrebid = enablePrebid;
  // Exercise both directions of the profile override, without changing the saved site.
  config.runtimeControls.currencyConversion.enabled = !enablePrebid;
  if (enablePrebid) {
    config.runtimeControls.schain = {enabled:true, version:'1.0', complete:1, nodes:[seller]};
    config.runtimeControls.bidderRules = {schemaVersion:1, enabled:true, rules:[{
      id:'mobile', name:'Mobile', enabled:true, bidder:'pubmatic', positions:['P1'],
      countries:{mode:'all', values:[], unknown:'skip'}, devices:['mobile']
    }]};
    config.userSync = {syncEnabled:true, syncsPerBidder:1, syncDelay:0, auctionDelay:0,
      userIds:[{name:'id5Id', params:{partner:1355}, storage:{type:'html5', name:'id5id', expires:30}}]};
  }
  snapshot.config.config_json = JSON.stringify(config);
  const rule = JSON.parse(snapshot.rules[0].rule_json);
  Object.assign(rule.refresh, {minViewPct:50, exitViewPct:50, accumulateViewTime:false});
  snapshot.rules[0].rule_json = JSON.stringify(rule);
  return snapshot;
}

async function verifiedPrebid(siteId, requirements) {
  const vendor = new URL('../../vendor/prebid/ad-viewability-managed-11.34.0-2/', import.meta.url);
  const {modules,version} = JSON.parse(await readFile(new URL('prebid-config.json',vendor),'utf8'));
  const data = await readFile(new URL('prebid.js',vendor));
  const bytes = data.buffer.slice(data.byteOffset,data.byteOffset + data.byteLength);
  const build = {id:'local', publisher_id:siteId, status:'current', version, modules_json:JSON.stringify(modules),
    file_key:'publishers/' + siteId + '/prebid-builds/local/prebid.js'};
  const object = {size:bytes.byteLength, customMetadata:{version,sha256:await sha256(bytes)}, async arrayBuffer(){return bytes;}};
  const report = await inspectPrebidArtifact({siteId,builds:[build],requirements}, {async get(){return object;}});
  assert.equal(report.status, 'checked');
  return {bytes,report};
}

// Capture targeting at the exact native request, before a later refresh can replace it.
function observe(source, prebid, modules) {
  const page = bidCachePage(source, {
    prebid, modules, keywords:{category:'Sports',pageType:'home',geo_country:'RS'},
    respond:a => a.codes.map(code => ({code,bidder:'openx',cpm:1.25}))
  });
  const {context,service,googletag} = page;
  context.crypto = webcrypto;
  let geoReads = 0;
  const geoWrites = [];
  for (const method of ['setTargeting','clearTargeting']) {
    const previous = service[method];
    service[method] = function(key,...args) {
      if (key === 'geo_country') geoWrites.push(method);
      return previous.call(this,key,...args);
    };
  }
  Object.defineProperty(context, '__AD_GEO', {
    get() {
      geoReads++;
      return {country:'DE', snapshot:() => ({country:'DE',status:'known'})};
    }
  });
  const log = [], visible = [];
  const listen = service.addEventListener;
  service.addEventListener = function(name,fn) {
    if (name==='slotVisibilityChanged') visible.push(fn);
    return listen.call(this,name,fn);
  };
  const refresh = service.refresh;
  const values = t => Object.fromEntries(t.getTargetingKeys().map(k => [k,t.getTargeting(k).join(',')]));
  service.refresh = function(slots,...rest) {
    for (const slot of slots) {
      log.push({at:context.performance.now(),code:slot.getSlotElementId(),page:values(service),keys:values(slot)});
    }
    return refresh.call(this,slots,...rest);
  };
  googletag.setConfig = function({targeting={}}) {
    for (const [k,v] of Object.entries(targeting)) {
      if (v===null) service.clearTargeting(k);
      else service.setTargeting(k,v);
    }
  };
  function visibility(id,top,pct) {
    page.document.getElementById(id).top = top;
    const slot = page.gptSlots().find(s => s.id===id);
    for (const fn of visible) fn({slot,inViewPercentage:pct});
  }
  page.run();
  return {page,log,visibility,geoWrites,geoReads:() => geoReads};
}

async function exercise(source, prebid, modules) {
  const {page,log,visibility,geoWrites,geoReads} = observe(source,prebid,modules);
  const {clock} = page;
  await clock.tick(2000);
  page.consent({gdprApplies:true,cmpStatus:'loaded',eventStatus:'cmpuishown'});
  await clock.tick(13000);
  assert.equal(log.length,0);
  assert.equal(page.prebid?.auctions.length ?? 0,0);
  page.consent(decided());
  await clock.tick(1500);
  assert.equal(log.length,2);
  visibility('Billboard',0,100);
  visibility('P1',300,100);
  await clock.tick(15000);
  visibility('P1',850,20);
  await clock.tick(13000);
  assert.equal(log.length,2);
  await clock.tick(4750);
  assert.equal(log.length,3);
  assert.equal(log[2].code,'Billboard');
  assert.ok(log[2].at - log[0].at >= 30000);
  visibility('P1',300,100);
  visibility('Billboard',-250,0);
  await clock.tick(29999);
  assert.equal(log.length,3,'P1 must earn 30 continuous seconds after becoming visible again');
  await clock.tick(3001);
  assert.deepEqual(log.map(r=>r.code), ['Billboard','P1','Billboard','P1']);
  assert.deepEqual(log.map(r=>r.keys.refresh_count), ['0','0','1','1']);
  assert.deepEqual(log.map(r=>r.keys.aq_page_request), ['first','other','other','other']);
  for (const row of log) {
    assert.equal(row.page.category,'Sports');
    assert.equal(row.page.aq_consent_wait,'timeout');
    assert.equal(row.page.geo_country,undefined);
    assert.equal(row.keys.geo_country,undefined);
    if (prebid) {
      assert.equal(row.keys.hb_bidder,'openx');
      assert.equal(row.keys.aq_bid_origin,'fresh');
    } else assert.equal(row.keys.hb_bidder,undefined);
  }
  if (prebid) {
    const {currency,ortb2,userSync} = plain(page.prebid.config());
    assert.equal(currency.adServerCurrency,'EUR');
    assert.equal(currency.conversionRateFile,feed);
    assert.deepEqual(ortb2.source.schain,{ver:'1.0',complete:1,nodes:[seller]});
    assert.equal(userSync.userIds.find(id=>id.name==='id5Id').params.partner,1355);
    const auctions = plain(page.prebid.auctions);
    assert.equal(new Set(auctions.map(a=>a.id)).size,4);
    assert.deepEqual(auctions.flatMap(a=>a.codes),log.map(r=>r.code));
    for (const unit of auctions.flatMap(a=>a.units)) {
      const openx = {bidder:'openx',params:{unit:'1',delDomain:'synthetic.example.invalid'}};
      const pubmatic = {bidder:'pubmatic',params:{publisherId:'1',adSlot:'a'}};
      assert.deepEqual(unit.bids,unit.code==='P1' ? [openx] : [pubmatic,openx]);
    }
    const simulate = page.context.__AD_BIDDER_RULES.simulate;
    for (const width of [360,1280]) {
      assert.equal(simulate({bidder:'pubmatic',code:'P1',country:'DE',width}).allowed,width===360);
    }
  }
  assert.equal(geoReads(),0);
  assert.deepEqual(geoWrites,[]);
  assert.deepEqual(page.fetches,[]);
  assert.deepEqual(page.errors,[]);
}

for (const enabled of [false,true]) test('3.30.1 HTML ' + (enabled?'Prebid':'GAM-only') + ' delivers without a country provider', async () => {
  const snapshot = site(enabled);
  // The isolated TEST seed contains an internal name. Do not publish it.
  snapshot.site.name = 'Tessera demo';
  const original = structuredClone(snapshot);
  const input = previewInput(snapshot,descriptor,TS);
  const requirements = prebidRequirements(input,JSON.parse(snapshot.config.config_json));
  assert.equal(requirements.modules.includes('currency'),enabled);
  const prebid = enabled ? await verifiedPrebid(snapshot.site.id,requirements) : null;
  const {files,manifest} = await buildArtifactCandidate({snapshot,pin,buildTimestamp:TS,prebid});
  assert.deepEqual(snapshot,original);
  assert.equal(manifest.runtime.runtimeId,'ad-runtime-3.30.1');
  if (enabled) assert.deepEqual(files['prebid.js'],new Uint8Array(prebid.bytes));
  else assert.equal(files['prebid.js'],undefined);
  const reporting = JSON.parse(decode(files['gam-reporting.json']));
  assert.equal(reporting.keys.geo_country,undefined);
  const config = JSON.parse(decode(files['config.json']));
  assert.equal(config.options.currencyConversion.enabled,enabled);
  assert.equal(config.countrySignal,undefined);
  for (const [name,bytes] of Object.entries(files)) {
    if (name==='prebid.js') continue;
    const text = decode(bytes);
    assert.ok(!/workers\.dev|\/geo\/v1|__AD_GEO|tessera|prebid-professor|mbaucal/i.test(text),name);
    if (!enabled && ['ads.js','ads.min.js','config.json'].includes(name)) assert.ok(!/https?:\/\//i.test(text),name);
  }
  const html = decode(files['implementation.html']);
  assert.deepEqual(Array.from(html.matchAll(/src="(https?:\/\/[^"]+)"/g),m=>m[1]),['https://securepubads.g.doubleclick.net/tag/js/gpt.js']);
  assert.match(html, /<title>Ad runtime 3\.30\.1 — HTML integration example<\/title>/);
  assert.equal(html.includes('./prebid.js'),enabled);
  for (const name of ['ads.js','ads.min.js']) await exercise(decode(files[name]),enabled,requirements.modules);
});

test('GAM-only accepts a page URL as comparison data without requesting it', async () => {
  const snapshot = site(false);
  const value = 'https://publisher.example/sports';
  const rule = mapping({sizeMapKey:null,slotAction:'disable',conditions:[{key:'pageUrl',operator:'equals',value}]});
  snapshot.rules.push({rule_key:'P1',rule_json:JSON.stringify({conditionalMappings:[rule]})});
  const {files} = await buildArtifactCandidate({snapshot,pin,buildTimestamp:TS});
  const config = JSON.parse(decode(files['config.json']));
  assert.equal(config.conditionalUnits.P1.rules[0].conditions[0].value,value);
  assert.deepEqual(config.options.currencyConversion,{enabled:false,url:''});
  for (const name of ['ads.js','ads.min.js']) {
    const source = decode(files[name]);
    assert.ok(source.includes(value));
    assert.ok(!source.includes(feed));
    await exercise(source,false,[]);
  }
});

test('3.30.1 requires currency in both Prebid bytes and checked metadata even with conversion originally off', async () => {
  const snapshot = site(true), config = JSON.parse(snapshot.config.config_json);
  const requirements = prebidRequirements(previewInput(snapshot,descriptor,TS),config);
  const prebid = await verifiedPrebid(snapshot.site.id,requirements);
  const build = candidate => buildArtifactCandidate({snapshot,pin,buildTimestamp:TS,prebid:candidate});
  const without = prebid.report.declaredModules.filter(m=>m!=='currency');
  await assert.rejects(build({...prebid, report:{...prebid.report,declaredModules:without}}),/currency/i);
  const bytes = new TextEncoder().encode('/* prebid.js v11.34.0\nModules: ' + without.join(', ') + ' */\nvoid 0;').buffer;
  const changed = {...prebid.report.build,sha256:await sha256(bytes),byteSize:bytes.byteLength};
  await assert.rejects(build({bytes,report:{...prebid.report,build:changed}}),/currency/i);
});

test('3.30.1 rejects active country dependencies before delivery, including interstitial and bidder filters', () => {
  function rejected(snapshot) {
    assert.doesNotThrow(()=>classicInput(snapshot,classic,TS));
    assert.throws(()=>previewInput(snapshot,descriptor,TS),/country|geo/i);
  }
  for (const key of ['P1','__INTERSTITIAL__']) {
    const s = site(false);
    s.rules.push({rule_key:key,rule_json:JSON.stringify({conditionalMappings:[onlySerbia()]})});
    rejected(s);
  }
  const advanced = site(false), settings = JSON.parse(advanced.config.config_json);
  const geo = onlySerbia();
  settings.advancedUnitRules = {P1:{conditionalMappings:[geo]}};
  advanced.config.config_json = JSON.stringify(settings);
  rejected(advanced);
  geo.enabled = false;
  advanced.config.config_json = JSON.stringify(settings);
  assert.doesNotThrow(()=>previewInput(advanced,descriptor,TS));
  for (const mode of ['include','exclude']) {
    const s = site(true), config = JSON.parse(s.config.config_json);
    const rule = config.runtimeControls.bidderRules.rules[0];
    rule.countries = {mode,values:['RS'],unknown:'allow'};
    s.config.config_json = JSON.stringify(config);
    rejected(s);
    rule.enabled = false;
    s.config.config_json = JSON.stringify(config);
    assert.doesNotThrow(()=>previewInput(s,descriptor,TS));
  }
});

test('3.30.1 is explicit, leaves 3.30.0 inputs intact and omits GEO on both generation targets', () => {
  const snapshot = site(true);
  const previous = classicInput(snapshot,classic,TS);
  assert.equal(previous.options.currencyConversion.enabled,false);
  assert.ok(previous.countrySignal.endpoint);
  assert.throws(()=>compileRuntime3301(previous),/3\.30\.1/);
  assert.throws(()=>previewInput(snapshot,classic,TS),/3\.30\.1/);
  for (const target of ['main','test']) {
    const input = previewInput(snapshot,descriptor,TS,{enabled:false},target);
    const source = compileRuntime3301(input).adsJs;
    assert.equal(input.countrySignal,undefined);
    assert.ok(source.includes('ad-runtime-3.30.1'));
    assert.ok(!/__AD_GEO|\/geo\/v1|workers\.dev/.test(source));
    assert.ok(source.includes(feed));
  }
  assert.deepEqual(classicInput(snapshot,classic,TS),previous);
});
