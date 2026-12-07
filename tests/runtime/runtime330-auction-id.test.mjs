import test from 'node:test';
import assert from 'node:assert/strict';
import { parse } from 'acorn';
import { createAdAuctionId } from '../../worker/runtime-330/browser-auction-id.mjs';

const shape = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const A = '00000000-0000-4000-8000-000000000002';
const B = '00000000-0000-4000-8000-000000000001';
const C = '00000000-0000-4000-8000-000000000003';

test('self-contained browser helper is ES5 syntax and initialization has no entropy effects', () => {
  parse('(' + createAdAuctionId.toString() + ')', { ecmaVersion: 5 });
  let reads = 0;
  const next = createAdAuctionId({ get crypto() { reads++; return { randomUUID: () => A }; } });
  assert.equal(reads, 0);
  assert.equal(next(), A);
  assert.equal(reads, 1);
});

test('fresh native randomUUID is preferred on every successful opportunity', () => {
  let calls = 0, secondary = 0;
  const source = { randomUUID() { assert.equal(this, source); return [A, B][calls++]; }, getRandomValues() { secondary++; } };
  const next = createAdAuctionId({ crypto: source });
  assert.equal(next(), A);
  assert.equal(next(), B);
  assert.equal(calls, 2);
  assert.equal(secondary, 0);
});

test('getRandomValues supplies fresh bytes and fixes version and variant bits', () => {
  let calls = 0;
  const crypto = { getRandomValues(bytes) {
    assert.equal(this, crypto);
    bytes.fill(255); bytes[15] = calls++;
    return bytes;
  } };
  const next = createAdAuctionId({ crypto });
  assert.equal(next(), 'ffffffff-ffff-4fff-bfff-ffffffffff00');
  assert.equal(next(), 'ffffffff-ffff-4fff-bfff-ffffffffff01');
  assert.equal(calls, 2);
});

test('throwing or malformed native values fall through to the byte source', () => {
  for (const native of [() => { throw new Error('blocked'); }, () => 'not-a-uuid']) {
    let calls = 0;
    const next = createAdAuctionId({ crypto: { randomUUID: native, getRandomValues(bytes) { bytes[15] = ++calls; } } });
    assert.equal(next(), B);
    assert.equal(next(), A);
    assert.equal(calls, 2);
  }
});

test('missing crypto declines only the current opportunity without clock or random fallback effects', () => {
  let effects = 0;
  const win = { get Date() { effects++; throw new Error('clock'); }, get Math() { effects++; throw new Error('random'); } };
  const next = createAdAuctionId(win);
  assert.equal(next(), null);
  assert.equal(next(), null);
  assert.equal(effects, 0);
  win.crypto = { randomUUID: () => A };
  assert.equal(next(), A);
});

test('both entropy methods may throw with bounded retries and recover later', () => {
  let native = 0, bytes = 0;
  const win = { crypto: { randomUUID() { native++; throw new Error('denied'); }, getRandomValues() { bytes++; throw new Error('denied'); } } };
  const next = createAdAuctionId(win);
  assert.equal(next(), null);
  assert.equal(native, 4);
  assert.equal(bytes, 4);
  win.crypto = { randomUUID: () => C };
  assert.equal(next(), C);
});

test('nonadjacent repeated native UUIDs are rejected before a fresh sample is returned', () => {
  let calls = 0;
  const next = createAdAuctionId({ crypto: { randomUUID: () => [A, B, A, C][calls++] } });
  assert.deepEqual([next(), next(), next()], [A, B, C]);
  assert.equal(calls, 4);
});

test('constant native and lower secondary UUID cannot collide across sources', () => {
  let native = 0, bytes = 0;
  const win = { crypto: { randomUUID() { native++; return A; }, getRandomValues(buffer) { bytes++; buffer[15] = 1; } } };
  const next = createAdAuctionId(win);
  assert.deepEqual([next(), next(), next()], [A, B, null]);
  assert.equal(native, 6);
  assert.equal(bytes, 5);
  win.crypto = { randomUUID: () => C };
  assert.equal(next(), C);
});

test('healthy entropy continues beyond the recent window without a lifetime auction cutoff', () => {
  let calls = 0;
  const win = { crypto: { randomUUID: () => '00000000-0000-4000-8000-' + (++calls).toString(16).padStart(12, '0') } };
  const next = createAdAuctionId(win);
  const values = Array.from({ length: 2000 }, () => next());
  assert.equal(new Set(values).size, 2000);
  assert.ok(values.every(value => shape.test(value)));
  // This is a bounded recent check, not a claim of retaining infinite history.
  win.crypto.randomUUID = () => values[0];
  assert.equal(next(), values[0]);
  assert.equal(next(), null);
});

test('rejected duplicate attempts do not evict accepted IDs from the recent window', () => {
  const next = createAdAuctionId({ crypto: { randomUUID: () => A } });
  assert.equal(next(), A);
  for (let i = 0; i < 300; i++) assert.equal(next(), null);
});

test('UUID shape, case normalization, version and variant are validated', () => {
  let value = 'ABCDEFAB-ABCD-4ABC-ABCD-ABCDEFABCDEF';
  const next = createAdAuctionId({ crypto: { randomUUID: () => value } });
  assert.equal(next(), value.toLowerCase());
  value = value.toLowerCase(); assert.equal(next(), null);
  value = '00000000-0000-1000-8000-000000000002'; assert.equal(next(), null);
  value = '00000000-0000-4000-7000-000000000002'; assert.equal(next(), null);
  value = C; assert.equal(next(), C);
});

test('throwing crypto getter declines this opportunity and does not prevent recovery', () => {
  const win = {};
  Object.defineProperty(win, 'crypto', { configurable: true, get() { throw new Error('denied'); } });
  const next = createAdAuctionId(win);
  assert.equal(next(), null);
  Object.defineProperty(win, 'crypto', { value: { randomUUID: () => A } });
  assert.equal(next(), A);
});

for (const phase of ['crypto getter', 'randomUUID getter', 'randomUUID call', 'getRandomValues call']) {
  test('reentrant ' + phase + ' declines nested allocation and releases the guard', () => {
    let next, nested, attempted = false;
    const reenter = () => { if (!attempted) { attempted = true; nested = next(); } };
    const crypto = phase === 'getRandomValues call'
      ? { getRandomValues(bytes) { reenter(); bytes[15] = 2; } }
      : { get randomUUID() { if (phase === 'randomUUID getter') reenter(); return () => { if (phase === 'randomUUID call') reenter(); return A; }; } };
    const win = { get crypto() { if (phase === 'crypto getter') reenter(); return crypto; } };
    next = createAdAuctionId(win);
    assert.equal(next(), A);
    assert.equal(nested, null);
    assert.equal(next(), null);
  });
}
