import test from 'node:test';
import assert from 'node:assert/strict';
import {createDynamicFloorsController} from '../../worker/runtime-332/browser-dynamic-floors.mjs';

// Independent behavioral probes. All responses, clocks and native state below
// are synthetic; no endpoint, SSP, publisher or GAM network is contacted.
const START = Date.parse('2026-12-09T10:00:00Z');
const clone = value => JSON.parse(JSON.stringify(value));
const drain = async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); };
function envelope(extra = {}) {
  return {schemaVersion: 1, siteId: 'qa-site', modelVersion: 'model-1',
    issuedAt: '2026-12-09T09:59:00Z', expiresAt: '2026-12-09T11:00:00Z', currency: 'EUR',
    schema: {fields: ['adUnitCode', 'mediaType', 'size', 'country'], delimiter: '|'},
    values: {'billboard|banner|300x250|rs': 1.5, 'billboard|banner|300x250|*': 1.1, '*|*|*|*': 0.6}, ...extra};
}
function manual() {
  return {enabled: true, currency: 'EUR', floorMin: 0.3, skipRate: 0,
    enforcement: {enforceJS: true, enforcePBS: true, floorDeals: false, bidAdjustment: true},
    data: {currency: 'EUR', schema: {fields: ['mediaType', 'size', 'deviceType', 'dayType', 'timeOfDay'], delimiter: '|'},
      values: {'banner|300x250|desktop|*|*': 0.8, 'banner|300x250|mobile|*|*': 0.4, '*|*|*|*|*': 0.2}}};
}
function unit(code = 'Billboard') {
  return {code, mediaTypes: {banner: {sizes: [[300, 250], [728, 90]]}},
    ortb2Imp: {ext: {gpid: '/123/site/' + code}}, bids: [{bidder: 'openx', params: {unit: 'original-partner-id'}}]};
}
function response(body, {status = 200, type = 'application/json', length = null, chunks} = {}) {
  const bytes = chunks || [new TextEncoder().encode(typeof body === 'string' ? body : JSON.stringify(body))];
  let index = 0, cancelled = 0;
  return {ok: status >= 200 && status < 300, status,
    headers: {get: key => key === 'content-type' ? type : key === 'content-length' ? length : null},
    body: {getReader: () => ({read: () => Promise.resolve(index < bytes.length ? {done: false, value: bytes[index++]} : {done: true}),
      cancel: () => { cancelled++; return Promise.resolve(); }})},
    cancelled: () => cancelled};
}
function harness({enabled = true, ready = true, country = 'RS', allowedCodes = ['Billboard'], foreign, saved = manual()} = {}) {
  const time = {wall: START, monotonic: 0}, permission = {ready, epoch: 1};
  const timers = new Map(), listeners = new Map(), requests = [];
  let timerId = 0, geo = {version: 1, status: country ? 'known' : 'unknown', source: 'cloudflare', country};
  let currentFloors = foreign;
  const win = {Date: {now: () => time.wall}, performance: {now: () => time.monotonic},
    navigator: {userAgent: 'QA Desktop'}, URL, AbortController, TextDecoder,
    setTimeout: (callback, delay) => { timers.set(++timerId, {callback, at: time.monotonic + delay}); return timerId; },
    clearTimeout: id => timers.delete(id), addEventListener: (event, callback) => listeners.set(event, callback),
    removeEventListener: (event, callback) => { if (listeners.get(event) === callback) listeners.delete(event); },
    __AD_GEO: {version: 1, getSnapshot: () => geo},
    fetch: (url, init) => new Promise((resolve, reject) => requests.push({url, init, resolve, reject}))};
  const pb = {version: 'v11.34.0', getConfig: key => key === 'floors' ? currentFloors : undefined};
  const controller = createDynamicFloorsController(win, {enabled, siteId: 'qa-site',
    endpoint: 'https://floor-model.example.invalid/model.json', allowedCodes}, () => ({...permission}));
  const originalConfig = {floors: saved, schain: {config: {nodes: [{asi: 'seller.example.invalid', sid: '123', hp: 1}]}}};
  const configured = controller.configuration(pb, originalConfig);
  if (Object.hasOwn(configured, 'floors')) currentFloors = configured.floors;
  function advance(ms, run = true) {
    time.wall += ms; time.monotonic += ms;
    if (run) for (const [id, timer] of [...timers]) if (timer.at <= time.monotonic) { timers.delete(id); timer.callback(); }
  }
  async function load(model = envelope(), opts) {
    controller.prepare([unit()], 'fetch-start');
    assert.equal(requests.length, 1, 'a natural prepare starts one model fetch');
    requests[0].resolve(response(model, opts)); await drain();
  }
  return {controller, win, pb, permission, time, timers, listeners, requests, originalConfig, configured,
    prepare: (units = [unit()], id = 'auction-next') => controller.prepare(units, id), load, advance,
    country: next => { geo = next; }, floors: next => { currentFloors = next; }};
}

test('OFF is inert and preserves existing objects without transport or lifecycle work', () => {
  const h = harness({enabled: false}), input = [unit()];
  assert.equal(h.configured, h.originalConfig); assert.equal(h.prepare(input), input);
  h.controller.consentChanged(); h.controller.stop();
  assert.equal(h.requests.length, 0); assert.equal(h.timers.size, 0); assert.equal(h.listeners.size, 0);
});

test('initial native config retains saved minima and enforcement without global model or native fetch', () => {
  const h = harness(), saved = manual(), input = [unit()], before = clone(input);
  assert.equal(h.configured.schain, h.originalConfig.schain);
  assert.equal(h.configured.floors.floorMin, saved.floorMin);
  assert.deepEqual(h.configured.floors.enforcement, saved.enforcement);
  assert.deepEqual(h.configured.floors.endpoint, {}); assert.equal(h.configured.floors.auctionDelay, 0);
  assert.equal(h.configured.floors.data, undefined); assert.equal(h.configured.floors.additionalSchemaFields, undefined);
  const prepared = h.prepare(input);
  assert.deepEqual(input, before); assert.notEqual(prepared, input); assert.notEqual(prepared[0], input[0]);
  assert.notEqual(prepared[0].bids[0], input[0].bids[0]);
  assert.deepEqual(prepared[0].bids[0].params, input[0].bids[0].params);
  assert.deepEqual(prepared[0].ortb2Imp, input[0].ortb2Imp);
  assert.equal(prepared[0].floors.values['banner|300x250'], 0.8);
  assert.equal(prepared[0].floors.modelVersion, 'manual');
});

test('initial foreign native configuration is preserved and controller contribution is bypassed', () => {
  const foreign = {enabled: true, data: {currency: 'USD', schema: {fields: ['size']}, values: {'*': 8}}};
  const h = harness({foreign}), input = [unit()];
  assert.equal(Object.hasOwn(h.configured, 'floors'), false); assert.equal(h.configured.schain, h.originalConfig.schain);
  assert.equal(h.pb.getConfig('floors'), foreign); assert.equal(h.prepare(input), input);
  assert.equal(h.requests.length, 0); assert.equal(h.controller.snapshot().phase, 'conflict');
});

test('model loading is nonblocking and only the following natural auction gets the model', async () => {
  const h = harness(), first = h.prepare(), second = h.prepare();
  assert.equal(first[0].floors.values['banner|300x250'], 0.8);
  assert.equal(second[0].floors.values['banner|300x250'], 0.8); assert.equal(h.requests.length, 1);
  const {init} = h.requests[0];
  assert.equal(init.credentials, 'omit'); assert.equal(init.redirect, 'error'); assert.equal(init.referrerPolicy, 'no-referrer');
  assert.equal(init.cache, 'no-store'); assert.equal(init.method, 'GET');
  h.requests[0].resolve(response(envelope())); await drain();
  assert.equal(first[0].floors.values['banner|300x250'], 0.8);
  assert.equal(h.prepare()[0].floors.values['banner|300x250'], 1.5);
  assert.equal(h.requests.length, 1); assert.equal(h.timers.size, 0);
});

test('concurrent auction snapshots isolate country, model and later mutation', async () => {
  const h = harness(); await h.load();
  const a = h.prepare(undefined, 'auction-a'), aSaved = clone(a);
  h.country({version: 1, status: 'known', source: 'cloudflare', country: 'DE'});
  const b = h.prepare(undefined, 'auction-b');
  assert.equal(a[0].floors.values['banner|300x250'], 1.5);
  assert.equal(b[0].floors.values['banner|300x250'], 1.1);
  b[0].floors.values['banner|300x250'] = 99;
  assert.deepEqual(a, aSaved); assert.equal(h.prepare()[0].floors.values['banner|300x250'], 1.1);
  assert.notEqual(a[0].floors.values, b[0].floors.values);
});

test('expired model falls back to manual during refresh; late replacement cannot rewrite earlier native data', async () => {
  const h = harness(); await h.load(); const old = h.prepare(), oldCopy = clone(old);
  h.advance(3_600_001); const fallback = h.prepare();
  assert.equal(fallback[0].floors.values['banner|300x250'], 0.8); assert.equal(h.requests.length, 2);
  h.requests[1].resolve(response(envelope({modelVersion: 'model-2', issuedAt: '2026-12-09T11:00:00Z',
    expiresAt: '2026-12-09T12:00:00Z', values: {'*|*|*|*': 2.2}}))); await drain();
  assert.equal(h.prepare()[0].floors.values['*|*'], 2.2); assert.deepEqual(old, oldCopy);
});

test('GEO remains unknown unless the existing exact country signal contract is present', async () => {
  const h = harness(); await h.load();
  for (const geo of [null, {version: 1, status: 'unknown', source: 'cloudflare', country: 'RS'},
    {version: 2, status: 'known', source: 'cloudflare', country: 'RS'},
    {version: 1, status: 'known', source: 'publisher', country: 'RS'},
    {version: 1, status: 'known', source: 'cloudflare', country: 'rs'},
    {version: 1, status: 'known', source: 'cloudflare', country: 'ZZ'}]) {
    h.country(geo); assert.equal(h.prepare()[0].floors.values['banner|300x250'], 1.1);
  }
  h.win.navigator.userAgent = 'QA mobile RS';
  h.win.navigator.language = 'sr-RS';
  assert.equal(h.prepare()[0].floors.values['banner|300x250'], 1.1, 'language and UA never guess country');
});

test('special and nonallowed positions retain manual prices; shared metadata never changes their source', async () => {
  const h = harness(); await h.load();
  const result = h.prepare([unit('Billboard'), unit('TakeOver'), unit('Outstream')]);
  assert.equal(result[0].floors.values['banner|300x250'], 1.5);
  assert.equal(result[1].floors.values['banner|300x250'], 0.8);
  assert.equal(result[2].floors.values['banner|300x250'], 0.8);
  const events = h.controller.snapshot().events.slice(-3);
  assert.deepEqual(events.map(row => row.source), ['model', 'manual', 'manual']);
  assert.deepEqual(result.map(row => row.floors.schema.fields), [['mediaType', 'size'], ['mediaType', 'size'], ['mediaType', 'size']]);
});

test('case-ambiguous unit codes cannot acquire another unit model', async () => {
  const h = harness(); await h.load();
  const result = h.prepare([unit('Billboard'), unit('billboard')]);
  assert.equal(result[0].floors.values['banner|300x250'], 0.8);
  assert.equal(result[1].floors.values['banner|300x250'], 0.8);
});

test('raising and lowering model prices do not mutate original bids or drop saved hard floor', async () => {
  for (const price of [0, 0.1, 0.3, 2.4]) {
    const h = harness(); await h.load(envelope({schema: {fields: ['size'], delimiter: '|'}, values: {'*': price}}));
    const input = [unit()], bid = input[0].bids[0]; Object.assign(bid, {originalCpm: 1, originalCurrency: 'USD', auctionId: 'original-auction'});
    const prepared = h.prepare(input);
    assert.equal(prepared[0].floors.values['*|*'], price); assert.equal(h.pb.getConfig('floors').floorMin, 0.3);
    assert.equal(prepared[0].bids[0].originalCpm, 1); assert.equal(prepared[0].bids[0].originalCurrency, 'USD');
    assert.equal(prepared[0].bids[0].auctionId, 'original-auction');
    assert.equal(h.pb.getConfig('floors').enforcement.floorDeals, false);
  }
});

const invalid = [
  ['wrong site', value => { value.siteId = 'another-publisher'; }],
  ['wrong currency without converter', value => { value.currency = 'USD'; }],
  ['expired', value => { value.expiresAt = '2026-12-09T09:59:59Z'; }],
  ['invalid calendar date', value => { value.issuedAt = '2026-11-31T10:00:00Z'; }],
  ['non UTC date', value => { value.issuedAt = '2026-12-09T10:00:00+00:00'; }],
  ['future issue time', value => { value.issuedAt = '2026-12-09T10:02:00Z'; }],
  ['over 24 hour validity', value => { value.expiresAt = '2026-12-10T10:00:01Z'; }],
  ['duplicate schema field', value => { value.schema.fields = ['size', 'size']; value.values = {'*|*': 1}; }],
  ['unsupported user ID dimension', value => { value.schema.fields = ['userId.email']; value.values = {'*': 1}; }],
  ['missing catchall', value => { delete value.values['*|*|*|*']; }],
  ['negative rule', value => { value.values['*|*|*|*'] = -1; }],
  ['string rule', value => { value.values['*|*|*|*'] = '1'; }],
  ['null no-floor rule', value => { value.values['*|*|*|*'] = null; }],
  ['over limit rule', value => { value.values['*|*|*|*'] = 1000.01; }],
  ['bad rule length', value => { value.values['banner|*'] = 1; }],
  ['unknown country', value => { value.values['billboard|banner|300x250|zz'] = 1; }],
  ['case duplicate rules', value => { value.values['Billboard|banner|300x250|RS'] = 7; }],
  ['extra envelope field', value => { value.endpoint = 'https://other.example.invalid'; }],
  ['unsafe ad unit', value => { value.values['constructor|banner|300x250|rs'] = 1; }],
  ['too many rules', value => { for (let i = 0; i < 1000; i++) value.values['unit-' + i + '|banner|300x250|rs'] = 1; }],
];
for (const [name, mutate] of invalid) test('invalid model uses the saved contextual fallback: ' + name, async () => {
  const h = harness(), value = envelope(); mutate(value); await h.load(value);
  assert.equal(h.controller.snapshot().modelVersion, null);
  assert.equal(h.prepare()[0].floors.values['banner|300x250'], 0.8);
  assert.equal(h.requests.length, 1, 'failed response has a bounded retry backoff');
  assert(h.controller.snapshot().events.some(row => row.reason === 'invalid-model'));
});

for (const [name, reply] of [
  ['HTTP error', () => response({}, {status: 503})],
  ['HTML response', () => response('<html>error</html>', {type: 'text/html'})],
  ['malformed JSON', () => response('{')],
  ['oversized declared body', () => response(envelope(), {length: '131073'})],
  ['oversized streamed body', () => response('', {chunks: [new Uint8Array(131073)]})],
  ['invalid UTF-8', () => response('', {chunks: [new Uint8Array([0xc0, 0xaf])]})],
]) test('transport failure retains manual prices and stops reader/timer: ' + name, async () => {
  const h = harness(); h.prepare(); const body = reply(); h.requests[0].resolve(body); await drain();
  assert.equal(h.prepare()[0].floors.values['banner|300x250'], 0.8);
  assert.equal(h.controller.snapshot().pending, false); assert.equal(h.timers.size, 0);
  assert.equal(h.requests[0].init.signal.aborted, true); assert.equal(h.requests.length, 1);
});

test('one deadline covers slow response body; a late successful body cannot activate its model', async () => {
  const h = harness(); h.prepare(); let release, cancelled = 0;
  const body = response(envelope());
  body.body = {getReader: () => ({read: () => new Promise(resolve => { release = resolve; }), cancel: () => { cancelled++; return Promise.resolve(); }})};
  h.requests[0].resolve(body); await drain(); assert.equal(typeof release, 'function');
  h.advance(1000); assert.equal(h.controller.snapshot().pending, false); assert.equal(cancelled, 1);
  release({done: false, value: new TextEncoder().encode(JSON.stringify(envelope()))}); await drain();
  assert.equal(h.prepare()[0].floors.values['banner|300x250'], 0.8);
  h.advance(59_000); h.prepare(); assert.equal(h.requests.length, 2, 'retry occurs only at another natural auction after backoff');
});

test('CMP denies model transport and revocation invalidates pending or previously accepted data', async () => {
  const denied = harness({ready: false}); denied.prepare(); assert.equal(denied.requests.length, 0);
  const h = harness(); h.prepare();
  h.permission.ready = false; h.permission.epoch++; h.controller.consentChanged();
  assert.equal(h.requests[0].init.signal.aborted, true); assert.equal(h.timers.size, 0);
  h.requests[0].resolve(response(envelope())); await drain();
  assert.equal(h.prepare()[0].floors.values['banner|300x250'], 0.8); assert.equal(h.controller.snapshot().modelVersion, null);
  const ready = harness(); await ready.load(); ready.permission.epoch++; ready.controller.consentChanged();
  assert.equal(ready.prepare()[0].floors.values['banner|300x250'], 0.8);
});

test('pagehide stops work and rejects late model completion without new timers or fetch', async () => {
  const h = harness(); h.prepare(); h.listeners.get('pagehide')();
  assert.equal(h.controller.snapshot().stopped, true); assert.equal(h.requests[0].init.signal.aborted, true);
  h.requests[0].resolve(response(envelope())); await drain();
  const input = [unit()], prepared = h.prepare(input);
  assert.equal(prepared[0].floors.values['banner|300x250'], 0.8); assert.equal(h.requests.length, 1);
  assert.equal(h.controller.snapshot().modelVersion, null); assert.equal(h.timers.size, 0); assert.equal(h.listeners.size, 0);
});

test('late foreign native mutation discards remote model and keeps manual per-unit fallback without global writes', async () => {
  const h = harness(); h.prepare(); const foreign = {enabled: true, floorMin: 9}; h.floors(foreign);
  h.requests[0].resolve(response(envelope())); await drain();
  const input = [unit()], prepared = h.prepare(input);
  assert.equal(prepared[0].floors.values['banner|300x250'], 0.8);
  assert.equal(prepared[0].floors.modelVersion, 'manual'); assert.equal(h.pb.getConfig('floors'), foreign);
  assert.equal(input[0].floors, undefined);
  assert.equal(h.controller.snapshot().phase, 'conflict'); assert.equal(h.controller.snapshot().modelVersion, null);
});

test('diagnostics are bounded and omit transport URL and raw consent values', () => {
  const h = harness({ready: false}); for (let i = 0; i < 90; i++) h.prepare();
  const snapshot = h.controller.snapshot(); assert(snapshot.events.length <= 50);
  const serialized = JSON.stringify(snapshot);
  assert(!serialized.includes('floor-model.example.invalid')); assert(!serialized.includes('consentString'));
  snapshot.events[0].floor = 999; assert.notEqual(h.controller.snapshot().events[0].floor, 999);
});

test('large natural request keeps saved contextual floors instead of dropping to hard floor only', () => {
  const h = harness({ready: false}), input = Array.from({length: 129}, (_, index) => unit('position-' + index));
  const prepared = h.prepare(input);
  assert.equal(prepared.length, input.length);
  for (const position of prepared) assert.equal(position.floors?.values?.['banner|300x250'], 0.8);
  assert.equal(h.requests.length, 0);
});

test('foreign ad-unit floors are never silently replaced with owned model data', async () => {
  const h = harness(); await h.load(); const input = [unit()];
  input[0].floors = {currency: 'USD', schema: {fields: ['size'], delimiter: '|'}, values: {'*': 9}};
  const before = clone(input);
  assert.throws(() => h.prepare(input), /foreign|floor/i);
  assert.deepEqual(input, before);
});
