import test from 'node:test';
import assert from 'node:assert/strict';
import {parse} from 'acorn';
import {createAdAuctionId} from '../../worker/runtime-330/browser-auction-id.mjs';

const shape=/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const fixed={Date:{now:()=>0},Math:{random:()=>0}};
const unique=(next,count=1000)=>{
  const values=Array.from({length:count},()=>next());
  assert(values.every(value=>shape.test(value)));
  assert.equal(new Set(values).size,count);
  return values;
};

test('self-contained browser helper is ES5 syntax and initialization has no random/storage/timer effects',()=>{
  parse('('+createAdAuctionId.toString()+')',{ecmaVersion:5});
  let reads=0;
  const win={get crypto(){reads++;return null;},get Date(){reads++;return fixed.Date;},get Math(){reads++;return fixed.Math;}};
  const next=createAdAuctionId(win);
  assert.equal(reads,0);
  assert(shape.test(next()));
  assert(reads>0);
});

test('native randomUUID is preferred, validated and called once per accepted auction ID',()=>{
  let calls=0;
  const values=['12345678-1234-4ABC-8DEF-123456789012','12345678-1234-4abc-9def-123456789013'];
  const next=createAdAuctionId({...fixed,crypto:{randomUUID(){return values[calls++];},getRandomValues(){assert.fail('secondary RNG must not run');}}});
  assert.equal(next(),values[0].toLowerCase());
  assert.equal(next(),values[1]);
  assert.equal(calls,2);
});

test('getRandomValues supplies bytes and fixes version/variant without using fallback entropy',()=>{
  let calls=0;
  const next=createAdAuctionId({Date:{now(){assert.fail('no fallback clock');}},Math:{random(){assert.fail('no fallback random');}},crypto:{getRandomValues(bytes){bytes.fill(255);bytes[15]=calls++;return bytes;}}});
  assert.equal(next(),'ffffffff-ffff-4fff-bfff-ffffffffff00');
  assert.equal(next(),'ffffffff-ffff-4fff-bfff-ffffffffff01');
  assert.equal(calls,2);
});

test('throwing randomUUID falls through to getRandomValues',()=>{
  let calls=0;
  const next=createAdAuctionId({...fixed,crypto:{randomUUID(){throw Error('denied');},getRandomValues(bytes){bytes.fill(0);bytes[15]=++calls;}}});
  assert.equal(next(),'00000000-0000-4000-8000-000000000001');
  assert.equal(next(),'00000000-0000-4000-8000-000000000002');
});

test('missing crypto remains unique with a frozen clock and constant random, through byte carry',()=>{
  const values=unique(createAdAuctionId(fixed),2000);
  assert.equal(values[0],'00000000-0000-4000-8000-000000000000');
  assert.equal(values[256],'00000000-0000-4000-8000-000000000100');
});

test('crypto access and methods can throw without breaking no-crypto request IDs',()=>{
  const getter={...fixed,get crypto(){throw Error('blocked getter');}};
  unique(createAdAuctionId(getter));
  unique(createAdAuctionId({...fixed,crypto:{randomUUID(){throw Error('blocked');},getRandomValues(){throw Error('blocked');}}}));
});

test('malformed native UUIDs and invalid fallback entropy do not escape as IDs',()=>{
  unique(createAdAuctionId({Date:{now:()=>NaN},Math:{random:()=>Infinity},crypto:{randomUUID:()=> 'not-an-auction-uuid'}}));
});

test('constant mocked crypto values fall back rather than repeating adjacent or subsequent IDs',()=>{
  unique(createAdAuctionId({...fixed,crypto:{randomUUID:()=> '00000000-0000-4000-8000-000000000000'}}));
  unique(createAdAuctionId({...fixed,crypto:{getRandomValues(bytes){bytes.fill(0);}}}));
});

test('fallback carries preserve version and variant payload reservations',()=>{
  for(const [first,second] of [
    ['00000000-0000-4000-bfff-ffffffffffff','00000000-0000-4001-8000-000000000000'],
    ['00000000-0000-4fff-bfff-ffffffffffff','00000000-0001-4000-8000-000000000000'],
  ]){
    let calls=0;
    const next=createAdAuctionId({...fixed,crypto:{randomUUID(){if(calls++)throw Error('unavailable');return first;}}});
    assert.equal(next(),first);
    assert.equal(next(),second);
    assert(shape.test(second));
  }
});
