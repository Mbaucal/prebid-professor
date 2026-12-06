import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const source=readFileSync(new URL('../../worker/runtime-328/browser-bid-cache.mjs',import.meta.url),'utf8');
const program=source.replace('export function createTesseraBidCache(', 'function createTesseraBidCache(');
const CODE='Billboard',START=1_700_000_000_000;
export function harness({maxAgeSeconds = 60, floors, floor = 0, sizes = [[300, 250]]} = {}) {
  const clock = {value: START}, win = {}, handlers = {}, config = floors ? {floors} : {};
  const state = {allows: true, floor, sizes, reads: 0, epoch: 1, native: () => ({})};
  const context = vm.createContext({Date: {now: () => clock.value}});
  vm.runInContext(program, context);
  const cache = context.createTesseraBidCache(win, {
    version: '3.28.0', defaultEnabled: true, maxAgeSeconds, positions: [[CODE, true]],
  }, {
    sizes: () => state.sizes, currentAllows: () => state.allows,
    floorsRequired: !!floors, floorOwnedBidders: [],
  });
  const pb = {
    version: 'v11.34.0', bidderSettings: {},
    setConfig: value => Object.assign(config, value), getConfig: key => config[key],
    onEvent: (name, fn) => { handlers[name] = fn; },
    getAdserverTargetingForAdUnitCode(code) { state.reads++; return state.native(code); },
  };
  cache.install(pb); cache.consent(true, state.epoch);
  function bid(id, extra = {}) {
    return {adId: id, adUnitCode: CODE, auctionId: 'a1', bidderCode: 'pubmatic',
      cpm: 4, originalCpm: 4, currency: 'EUR', originalCurrency: 'EUR',
      width: 300, height: 250, mediaType: 'banner', ttl: 300,
      responseTimestamp: clock.value, ...extra};
  }
  function complete(id, bids = [], {bidders = ['pubmatic', 'openx'], nativeBidders = bidders, consent = 'synthetic-tc'} = {}) {
    cache.request([{code: CODE, bids: bidders.map(bidder => ({bidder}))}], id);
    handlers.auctionInit({auctionId: id, adUnitCodes: [CODE]});
    for (const bidder of nativeBidders) {
      handlers.bidRequested({auctionId: id, bidderCode: bidder,
        bids: [{adUnitCode: CODE, auctionId: id, getFloor: () => ({floor: state.floor, currency: 'EUR'})}],
        gdprConsent: {gdprApplies: true, consentString: consent}});
    }
    cache.auction([CODE], {[CODE]: {bids}}, id, state.epoch);
  }
  const filter = value => config.bidCacheFilterFunction(value);
  const targeting = value => value ? {hb_adid: value.adId, hb_bidder: value.bidderCode,
    hb_pb: value.cpm.toFixed(2), ['hb_adid_' + value.bidderCode]: value.adId} : {};
  function native(pool, fallback = {}) {
    state.native = () => {
      if (!config.useBidCache) return fallback;
      const valid = pool.filter(filter).sort((a, b) => b.cpm - a.cpm);
      return valid.length ? targeting(valid[0]) : fallback;
    };
  }
  function seed(old, current = [], options) { complete('a1', old, options); complete('a2', current, options); }
  return {clock, win, cache, pb, config, state, handlers, bid, complete, seed, filter, targeting, native,
    extend: (candidate, allowed = {}) => ({map: cache.extend(pb, CODE, candidate, allowed), allowed}),
    active: () => { assert.equal(cache.snapshot().status, 'active'); assert.equal(config.useBidCache, true); },
  };
}

