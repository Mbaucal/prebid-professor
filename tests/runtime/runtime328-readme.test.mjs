import test from 'node:test';
import assert from 'node:assert/strict';
import {bidCacheReadme,bidCacheHtmlNote} from '../../worker/runtime-328/readme.mjs';
const input=(enablePrebid,cache)=>({options:{enablePrebid},core:{explicitUnits:[{id:'Billboard',type:'ATF',formats:['banner']},{id:'P1',type:'BTF',formats:['banner']}]},outstream:{units:{},disabledRefreshCodes:[]},bidCache:cache,bidCacheExclusions:[]});
const on={defaultEnabled:true,maxAgeSeconds:60,positions:{Billboard:true,P1:false}};

test('GAM-only README describes actual behavior without claiming a Prebid auction or bid-origin label',()=>{
  const text=bidCacheReadme(input(false,null));
  assert.match(text,/Off\. This package is GAM-only/);assert.match(text,/No Prebid auction or bid is sent/);
  assert.match(text,/aq_bid_origin is omitted/);assert.doesNotMatch(text,/Every refresh still runs a new Prebid/);
  assert.doesNotMatch(text,/Eligible valid bids/);assert.doesNotMatch(text,/Cached deals/);
});

test('Prebid cache-off README does not claim older bids compete or a cache diagnostic API exists',()=>{
  const text=bidCacheReadme(input(true,null));
  assert.match(text,/uses fresh bids only/);assert.match(text,/no earlier bid is admitted/);
  assert.doesNotMatch(text,/Eligible valid bids/);assert.doesNotMatch(text,/__tesseraBidCache/);
  assert.doesNotMatch(text,/Cached deals/);assert.match(bidCacheHtmlNote(input(true,null)),/off/);
  assert.match(text,/32768 weak object proofs\/handles/);assert.match(text,/not limits on the native bid pool/);
  assert.match(text,/missing WeakMap\/WeakRef support/);assert.match(text,/__AD_BID_ORIGIN/);
});

test('cache-on README states actual position scope, unique-reason lifetime, bounds and deal endsAt limitation',()=>{
  const value=input(true,on),text=bidCacheReadme(value);
  assert.match(text,/On for Billboard/);assert.match(text,/Off for P1/);
  assert.match(text,/Every refresh still runs a new Prebid auction/);
  assert.match(text,/A -> B -> A counts A once and B once/);
  assert.match(text,/64 auctions and 128 request contexts/);assert.match(text,/no 512-bid limit/);
  assert.match(text,/4096-entry untracked diagnostic limit/);assert.match(text,/suppressed counts omitted filter observations/);
  assert.match(text,/saturated means/);assert.match(text,/endsAt does not itself invalidate/);
  assert.match(text,/no authoritative live SSP\/GAM deal-end feed/);assert.match(text,/not the winner, rendered impression or paid revenue/);
  assert.match(text,/4096-entry strong identity ring/);assert.match(text,/32768 weak object proofs\/handles/);
  assert.match(text,/one coalesced bounded owned-handle scan/);assert.match(text,/sends no collector/);
  assert.match(bidCacheHtmlNote(value),/compete with a new auction/);
});
