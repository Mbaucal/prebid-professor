import test from 'node:test';

import assert from 'node:assert/strict';

import vm from 'node:vm';

import { inspectPositionDelivery, capturePositionDelivery, positionDeliveryInspectCommand, positionDeliveryCaptureCommand } from '../../src/debug/position-delivery-inspect.mjs';

function fixture(events = []) {
  const listeners = new Map, timers = new Map;
  let timer = 0, slots;
  const slot = {
    getSlotElementId: () => 'P1',
    getAdUnitPath: () => '/999/site/P1?secret=HIDDEN',
    getResponseInformation: () => ({
      isBackfill: false,
      lineItemId: 123,
      creativeId: 456,
      advertiserId: 789,
      secret: 'HIDDEN'
    })
  };
  slots = [ slot ];
  const service = {
    getSlots: () => slots,
    addEventListener(type, fn) {
      const values = listeners.get(type) || [];
      values.push(fn);
      listeners.set(type, values);
    },
    removeEventListener(type, fn) {
      listeners.set(type, (listeners.get(type) || []).filter(value => value !== fn));
    },
    refresh() {
      throw Error('mutation');
    }
  };
  const root = {
    pbjs: {
      getEvents: () => events,
      getConfig() {
        throw Error('identity config forbidden');
      },
      getUserIds() {
        throw Error('identity forbidden');
      },
      getHighestCpmBids() {
        throw Error('selection mutation');
      }
    },
    googletag: {
      apiReady: true,
      pubads: () => service
    },
    setTimeout(fn, ms) {
      timers.set(++timer, {
        fn,
        ms
      });
      return timer;
    },
    clearTimeout(id) {
      timers.delete(id);
    }
  };
  root.top = root;
  return {
    root,
    slot,
    service,
    listeners,
    timers,
    replace(value) {
      slots = value;
    },
    emit(type, extra = {}, target = slot) {
      for (const fn of [ ...listeners.get(type) || [] ]) fn({
        slot: target,
        ...extra
      });
    },
    active() {
      return [ ...listeners.values() ].reduce((n, v) => n + v.length, 0);
    }
  };
}

function request(auctionId = 'a1', code = 'P1', bidder = 'openx', bidId = 'b1') {
  return {
    eventType: 'bidRequested',
    args: {
      auctionId,
      bidderCode: bidder,
      auctionStart: 1e3,
      bids: [ {
        adUnitCode: code,
        bidder,
        bidId,
        auctionId,
        ortb2Imp: {
          ext: {
            gpid: '/999/site/P1'
          }
        }
      } ]
    }
  };
}

function response(auctionId = 'a1', bidId = 'b1') {
  return {
    eventType: 'bidResponse',
    args: {
      adUnitCode: 'P1',
      auctionId,
      adapterCode: 'openx',
      bidderCode: 'openx',
      requestId: bidId,
      cpm: 1,
      currency: 'EUR'
    }
  };
}

test('missing position and wrong frame inspect no advertising APIs', () => {
  let calls = 0;
  const root = {
    get pbjs() {
      calls++;
      throw Error('no');
    }
  };
  root.top = root;
  assert.equal(inspectPositionDelivery({
    root
  }).status, 'select-position');
  root.top = {};
  assert.equal(inspectPositionDelivery({
    root,
    adUnit: 'P1'
  }).status, 'wrong-console-context');
  assert.equal(calls, 0);
});

test('one exact position and alias links native responses; unrelated and substring positions stay absent', () => {
  const events = [ request('other', 'P10', 'other', 'other'), request(), response() ], f = fixture(events), before = structuredClone(events);
  const report = inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1',
    bidder: 'openx',
    now: 2e3
  });
  assert.equal(report.auction.id, 'a1');
  assert.equal(report.auction.ageMs, 1e3);
  assert.equal(report.bids.responses.length, 1);
  assert(!JSON.stringify(report).includes('P10'));
  assert(!JSON.stringify(report).includes('HIDDEN'));
  assert.equal(report.gam.slots[0].adUnitPath, '/999/site/P1');
  assert.equal(report.gam.outcome, 'unknown');
  assert.deepEqual(events, before);
  assert.equal(f.active(), 0);
  assert.equal(f.timers.size, 0);
});

test('native timeout array, noBid and exact floor rejection remain separate observed events', () => {
  const args = {
    adUnitCode: 'P1',
    auctionId: 'a1',
    bidId: 'b1',
    bidder: 'openx'
  }, f = fixture([ request(), {
    eventType: 'bidTimeout',
    args: [ args ]
  }, {
    eventType: 'noBid',
    args
  }, {
    eventType: 'bidRejected',
    args: {
      ...args,
      rejectionReason: 'Bid does not meet price floor'
    }
  } ]);
  const r = inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  assert.equal(r.bids.timeouts.length, 1);
  assert.equal(r.bids.noBids.length, 1);
  assert.equal(r.bids.rejections[0].reason, 'floor-not-met');
  assert.equal(r.gam.noFillReason, 'unknown');
});

test('reused bid ID without auction ID stays ambiguous and latest auction cannot claim an older cached response', () => {
  const old = response(), unknown = response();
  delete unknown.args.auctionId;
  const f = fixture([ request(), old, request('a2'), unknown ]);
  const r = inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  assert.equal(r.auction.id, 'a2');
  assert.equal(r.bids.responses.length, 0);
  assert.equal(r.bids.unmatched, 1);
  assert.equal(r.gam.correlation.status, 'unknown');
});

test('data getters, toJSON and identity fields are neither invoked nor logged', () => {
  let touched = 0;
  const req = request();
  Object.defineProperty(req.args.bids[0], 'schain', {
    get() {
      touched++;
      throw Error('getter');
    }
  });
  req.args.userId = {
    toJSON() {
      touched++;
      return 'PRIVATE';
    }
  };
  const f = fixture([ req, response() ]);
  f.root.__AD_BIDDER_RULES = {
    snapshot: () => ({
      events: [ {
        auctionId: 'a1',
        code: 'P1',
        bidder: 'openx',
        allowed: false,
        reason: 'country-excluded',
        ruleId: 'r1',
        secret: 'PRIVATE'
      } ]
    })
  };
  const r = inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  assert.equal(touched, 0);
  assert(!JSON.stringify(r).includes('PRIVATE'));
  assert.equal(r.rules.events[0].correlation, 'selected-auction');
});

test('historical GPT data is allowlisted and cannot identify current render generation', () => {
  const f = fixture([ request() ]);
  f.root.adopsDebug = {
    state: () => ({
      events: [ {
        ts: 100,
        type: 'gpt:slotRenderEnded',
        data: {
          slotId: 'P1',
          isEmpty: false,
          creativeId: 5,
          userId: 'PRIVATE'
        }
      }, {
        ts: 200,
        type: 'prebid:bidResponse',
        data: {
          slotId: 'P1',
          secret: 'PRIVATE'
        }
      } ]
    }),
    slot() {
      throw Error('raw logger forbidden');
    }
  };
  const r = inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  assert.equal(r.gam.latest.render.isEmpty, false);
  assert.equal(r.gam.outcome, 'unknown');
  assert(!JSON.stringify(r).includes('PRIVATE'));
});

test('explicit observation adds only four bounded listeners; matched natural cycle produces sanitized evidence', () => {
  const f = fixture([ request() ]), r = capturePositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  assert.equal(r.status, 'observing');
  assert.equal(f.active(), 4);
  assert.equal([ ...f.timers.values() ][0].ms, 6e4);
  f.emit('slotRequested');
  f.emit('slotResponseReceived');
  f.emit('slotRenderEnded', {
    isEmpty: true,
    creativeId: 3,
    userId: 'PRIVATE',
    creative: 'PRIVATE'
  });
  const state = f.root.__AD_POSITION_DEBUG.snapshot();
  assert.equal(state.events.length, 3);
  assert.equal(state.events[2].cycle, 1);
  assert(!JSON.stringify(state).includes('PRIVATE'));
  const report = inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  assert.equal(report.gam.outcome, 'empty');
  assert.equal(report.gam.correlation.status, 'unknown');
  f.root.__AD_POSITION_DEBUG.stop();
  assert.equal(f.active(), 0);
  assert.equal(f.timers.size, 0);
});

test('duplicate own capture cleans previous listeners and timer; unrelated namespace and accessor are untouched', () => {
  const f = fixture();
  capturePositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  capturePositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  assert.equal(f.active(), 4);
  assert.equal(f.timers.size, 1);
  f.root.__AD_POSITION_DEBUG.stop();
  const g = fixture();
  let touches = 0;
  Object.defineProperty(g.root, '__AD_POSITION_DEBUG', {
    get() {
      touches++;
      return {};
    },
    configurable: true
  });
  assert.equal(capturePositionDelivery({
    root: g.root,
    adUnit: 'P1'
  }).status, 'namespace-conflict');
  assert.equal(touches, 0);
  assert.equal(g.active(), 0);
});

test('overlapping requests and a replacement GPT slot never receive a certified cycle', () => {
  const f = fixture();
  capturePositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  f.emit('slotRequested');
  f.emit('slotRequested');
  f.emit('slotResponseReceived');
  f.emit('slotRenderEnded', {
    isEmpty: false
  });
  assert.equal(f.root.__AD_POSITION_DEBUG.snapshot().events.at(-1).cycle, null);
  const replacement = {
    getSlotElementId: () => 'P1'
  };
  f.replace([ replacement ]);
  assert.equal(inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  }).availability.capture, 'unavailable');
  f.emit('slotRequested');
  assert.equal(f.root.__AD_POSITION_DEBUG.snapshot().status, 'slot-changed');
  assert.equal(f.active(), 0);
});

test('event budget and expiry remove all observation hooks', () => {
  for (const expiry of [ true, false ]) {
    const f = fixture();
    capturePositionDelivery({
      root: f.root,
      adUnit: 'P1'
    });
    if (expiry) [ ...f.timers.values() ][0].fn(); else for (let i = 0; i < 110; i++) f.emit('slotRequested');
    const r = f.root.__AD_POSITION_DEBUG.snapshot();
    assert.equal(r.status, expiry ? 'expired' : 'limit');
    assert(r.events.length <= 100);
    assert.equal(f.active(), 0);
    assert.equal(f.timers.size, 0);
  }
});

test('both generated commands are standalone, escaped, neutral and print only safe reports', () => {
  const f = fixture([ request(), response() ]), logs = [];
  const context = {
    window: f.root,
    console: {
      log(...args) {
        logs.push(args);
      }
    },
    Date,
    Object,
    Array,
    JSON,
    isFinite
  };
  const source = positionDeliveryInspectCommand({
    adUnit: 'P1',
    bidder: 'openx'
  });
  assert(!/tessera/i.test(source));
  const report = vm.runInNewContext(source, context);
  assert.equal(report.bids.responses.length, 1);
  assert.equal(logs.length, 1);
  assert.equal(f.active(), 0);
  const captured = vm.runInNewContext(positionDeliveryCaptureCommand({
    adUnit: 'P1'
  }), context);
  assert.equal(captured.status, 'observing');
  assert.equal(f.active(), 4);
  f.root.__AD_POSITION_DEBUG.stop();
  assert(!positionDeliveryInspectCommand({
    adUnit: '<\/script>\u2028'
  }).includes('<\/script>'));
});

test('latest selected position auction is independent of chosen bidder and observes exact empty native auctions', () => {
  for (const empty of [ false, true ]) {
    const history = [ request(), response(), ...empty ? [ {
      eventType: 'auctionInit',
      args: {
        auctionId: 'a2',
        adUnitCodes: [ 'P1' ]
      }
    } ] : [ request('a2', 'P1', 'pubmatic', 'b2') ], {
      eventType: 'auctionEnd',
      args: {
        auctionId: 'a2',
        adUnitCodes: [ 'P1' ]
      }
    } ], f = fixture(history);
    f.root.__AD_BIDDER_RULES = {
      snapshot: () => ({
        events: [ {
          auctionId: 'a2',
          code: 'P1',
          bidder: 'openx',
          allowed: false,
          reason: 'country-excluded'
        } ]
      })
    };
    const r = inspectPositionDelivery({
      root: f.root,
      adUnit: 'P1',
      bidder: 'openx'
    });
    assert.equal(r.auction.id, 'a2');
    assert.equal(r.auction.completed, true);
    assert.equal(r.bids.responses.length, 0);
    assert.equal(r.rules.events[0].correlation, 'selected-auction');
  }
});

test('late completion from an older known auction does not replace the newer selected position auction', () => {
  const f = fixture([ request(), request('a2', 'P1', 'pubmatic', 'b2'), {
    eventType: 'auctionEnd',
    args: {
      auctionId: 'a1',
      adUnitCodes: [ 'P1' ]
    }
  } ]);
  assert.equal(inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  }).auction.id, 'a2');
});

test('invalid bidder refuses rather than widening scope; loaded Prebid without history is distinguished', () => {
  const f = fixture([ request() ]);
  assert.equal(inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1',
    bidder: 'bad@private.invalid'
  }).status, 'invalid-bidder');
  assert.equal(capturePositionDelivery({
    root: f.root,
    adUnit: 'P1',
    bidder: 'bad@private.invalid'
  }).status, 'invalid-bidder');
  assert.equal(f.active(), 0);
  delete f.root.pbjs.getEvents;
  assert.equal(inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  }).availability.prebid, 'loaded-history-unavailable');
});

test('HTTP endpoint credentials/query/fragment are removed and a reused unmapped capture remains unknown', () => {
  const f = fixture([ request() ]);
  f.root.__AD_REQUEST_DEBUG = {
    snapshot: () => ({
      status: 'matched',
      evidence: 'captured-http-call',
      request: {
        adUnitCode: 'P1',
        auctionId: 'a1',
        bidder: 'openx',
        bidId: 'b1',
        endpoint: 'https://user:PRIVATE@rtb.openx.net/path?email=PRIVATE#PRIVATE',
        schain: {
          nodes: []
        },
        impression: {
          gpid: '/gpid'
        }
      }
    })
  };
  const r = inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  assert.equal(r.http.endpoint, 'https://rtb.openx.net/path');
  assert(!JSON.stringify(r).includes('PRIVATE'));
  assert.equal(r.signals.schain.http, 'present');
  assert.equal(r.signals.pps.http, 'unknown');
  assert.equal(r.signals.schain.ssp, 'unknown');
  f.root.pbjs.getEvents = () => [ request('a2') ];
  assert.equal(inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  }).signals.schain.http, 'unknown');
});

test('hostile proxy array length cannot cause a tail scan or invoke coercion', () => {
  const f = fixture();
  let indexReads = 0;
  const hostile = new Proxy([], {
    getOwnPropertyDescriptor(target, key) {
      if (key === 'length') return {
        value: 2 ** 53 + 256,
        writable: true,
        enumerable: false,
        configurable: false
      };
      indexReads++;
      return Reflect.getOwnPropertyDescriptor(target, key);
    }
  });
  f.root.pbjs.getEvents = () => hostile;
  const r = inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  assert.equal(r.bids.requests.length, 0);
  assert.equal(indexReads, 0);
});

test('foreign same-protocol frozen API and inherited namespace have no callbacks or observation effects', () => {
  for (const inherited of [ false, true ]) {
    const f = fixture();
    let called = 0;
    const foreign = Object.freeze({
      protocol: 'ad-position-capture-v1',
      ownerTag: 'wrong-owner',
      start() {
        called++;
      },
      stop() {
        called++;
      },
      snapshot() {
        called++;
      },
      matchesSlot() {
        called++;
      }
    });
    if (inherited) Object.setPrototypeOf(f.root, {
      __AD_POSITION_DEBUG: foreign
    }); else Object.defineProperty(f.root, '__AD_POSITION_DEBUG', {
      value: foreign,
      configurable: true
    });
    assert.equal(capturePositionDelivery({
      root: f.root,
      adUnit: 'P1'
    }).status, 'namespace-conflict');
    assert.equal(inspectPositionDelivery({
      root: f.root,
      adUnit: 'P1'
    }).availability.capture, 'unavailable');
    assert.equal(called, 0);
    assert.equal(f.active(), 0);
  }
});

test('obsolete capture cannot restart after replacement; current capture refuses a replaced slot on restart', () => {
  const f = fixture();
  capturePositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  const prior = f.root.__AD_POSITION_DEBUG;
  capturePositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  assert.equal(prior.start().status, 'superseded');
  assert.equal(f.active(), 4);
  f.replace([ {
    getSlotElementId: () => 'P1'
  } ]);
  assert.equal(f.root.__AD_POSITION_DEBUG.start().status, 'slot-changed');
  assert.equal(f.active(), 0);
});

test('actual minified browser bundle generates interoperable inspect and capture commands without function-name checks', async () => {
  const {build} = await import('esbuild');
  const result = await build({
    stdin: {
      contents: 'import {positionDeliveryInspectCommand,positionDeliveryCaptureCommand} from \'./src/debug/position-delivery-inspect.mjs\';globalThis.factories={inspect:positionDeliveryInspectCommand,capture:positionDeliveryCaptureCommand};',
      resolveDir: process.cwd()
    },
    bundle: true,
    minify: true,
    write: false,
    platform: 'browser',
    format: 'iife',
    target: 'es2022'
  });
  const f = fixture([ request() ]), context = vm.createContext({
    window: f.root,
    console: {
      log() {}
    }
  });
  vm.runInContext(result.outputFiles[0].text, context);
  const captureSource = context.factories.capture({
    adUnit: 'P1'
  });
  assert.equal(vm.runInContext(captureSource, context).status, 'observing');
  f.emit('slotRequested');
  f.emit('slotResponseReceived');
  f.emit('slotRenderEnded', {
    isEmpty: false,
    creativeId: 2
  });
  const report = vm.runInContext(context.factories.inspect({
    adUnit: 'P1'
  }), context);
  assert.equal(report.availability.capture, 'available');
  assert.equal(report.gam.outcome, 'rendered');
  vm.runInContext(captureSource, context);
  assert.equal(f.active(), 4);
  f.root.__AD_POSITION_DEBUG.stop();
  assert.equal(f.active(), 0);
});

test('conflicting or uncheckable captured SChain is never reported as missing', () => {
  const f = fixture([ request() ]);
  for (const conflicting of [ true, false ]) {
    f.root.__AD_REQUEST_DEBUG = {
      snapshot: () => ({
        status: 'matched',
        evidence: 'captured-http-call',
        schainCheck: {
          status: 'check-failed'
        },
        request: {
          adUnitCode: 'P1',
          auctionId: 'a1',
          bidder: 'openx',
          bidId: 'b1',
          schain: null,
          ...conflicting ? {
            conflictingSchain: [ {
              value: {
                nodes: [ {
                  sid: 'PRIVATE'
                } ]
              }
            }, {
              value: {
                nodes: []
              }
            } ]
          } : {}
        }
      })
    };
    const r = inspectPositionDelivery({
      root: f.root,
      adUnit: 'P1'
    });
    assert.equal(r.signals.schain.http, conflicting ? 'conflicting' : 'unknown');
    assert.equal(r.signals.schain.httpValidation, 'check-failed');
    assert(!JSON.stringify(r).includes('PRIVATE'));
  }
});

test('a delayed browser timer cannot retain or return observing state after the deadline', () => {
  for (const action of [ 'event', 'snapshot' ]) {
    const f = fixture();
    let clock = 1e3;
    const context = vm.createContext({
      window: f.root,
      console: {
        log() {}
      },
      Date: {
        now: () => clock
      }
    });
    vm.runInContext(positionDeliveryCaptureCommand({
      adUnit: 'P1'
    }), context);
    f.emit('slotRequested');
    clock = 62e3;
    if (action === 'event') f.emit('slotRenderEnded', {
      isEmpty: false
    });
    const report = f.root.__AD_POSITION_DEBUG.snapshot();
    assert.equal(report.status, 'expired');
    assert.equal(report.events.length, 1);
    assert.equal(f.active(), 0);
    assert.equal(f.timers.size, 0);
    assert.equal(f.root.__AD_POSITION_DEBUG.start().status, 'observing');
    assert.equal(f.timers.size, 1);
    f.root.__AD_POSITION_DEBUG.stop();
  }
});

test('request retention cannot make a reused bid ID falsely unique when the response lacks auction identity', () => {
  const events = [ request('old', 'P1', 'openx', 'reused'), ...Array.from({
    length: 101
  }, (_, i) => request('middle' + i, 'P1', 'openx', 'bid' + i)), request('latest', 'P1', 'openx', 'reused') ], late = response('latest', 'reused');
  delete late.args.auctionId;
  events.push(late);
  const f = fixture(events), r = inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  assert(r.truncated.requests > 0);
  assert.equal(r.auction.id, 'latest');
  assert.equal(r.bids.responses.length, 0);
  assert.equal(r.bids.unmatched, 1);
  late.args.auctionId = 'latest';
  assert.equal(inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  }).bids.responses.length, 1);
});

test('truncated top-level event history cannot prove an identity-less reused bid ID unique', () => {
  const late = response('latest', 'reused');
  delete late.args.auctionId;
  const events = [ request('old', 'P1', 'openx', 'reused'), ...Array.from({
    length: 600
  }, () => ({
    eventType: 'unrelated',
    args: {
      adUnitCode: 'P10'
    }
  })), request('latest', 'P1', 'openx', 'reused'), late ], f = fixture(events), r = inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  });
  assert(r.truncated.events > 0);
  assert.equal(r.truncated.requests, 0);
  assert.equal(r.auction.id, 'latest');
  assert.equal(r.bids.responses.length, 0);
  assert.equal(r.bids.unmatched, 1);
  late.args.auctionId = 'latest';
  assert.equal(inspectPositionDelivery({
    root: f.root,
    adUnit: 'P1'
  }).bids.responses.length, 1);
});
