import test from 'node:test';
import assert from 'node:assert/strict';
import {harness} from '../support/bid-cache328-harness.mjs';
const plain=value=>JSON.parse(JSON.stringify(value));

test('4100 retained expired bids count once across native decision-map resets and repeated reads',()=>{
  const h=harness(),pool=Array.from({length:4100},(_,i)=>h.bid('expired-'+i));
  h.seed(pool);h.clock.value+=61000;
  for(let read=0;read<5;read++){
    for(const bid of pool)assert.equal(h.filter(bid),false);
    const snapshot=h.cache.snapshot();h.active();
    assert.equal(snapshot.counters.filterRejections.expired,pool.length);
    assert.equal(snapshot.rejectionDiagnostics.truncated,false);
  }
});

test('A -> B -> A and allowed -> A -> allowed -> A count each reason once per retained instance',()=>{
  const h=harness(),pool=Array.from({length:32},(_,i)=>h.bid('toggle-'+i));h.seed(pool);
  for(const bid of pool)assert.equal(h.filter(bid),true);
  h.state.sizes=[[728,90]];for(const bid of pool)assert.equal(h.filter(bid),false);
  h.state.sizes=[[300,250]];for(const bid of pool)assert.equal(h.filter(bid),true);
  h.state.sizes=[[728,90]];for(const bid of pool)assert.equal(h.filter(bid),false);
  assert.equal(h.cache.snapshot().counters.filterRejections.size,32);
  h.state.sizes=[[300,250]];h.clock.value+=61000;
  for(const used of [false,true,false,true,false])for(const bid of pool){bid.status=used?'rendered':'available';assert.equal(h.filter(bid),false);}
  assert.deepEqual(plain(h.cache.snapshot().counters.filterRejections),{size:32,expired:32,used:32});
  assert.equal(h.cache.snapshot().rejectionDiagnostics.contract,'unique-reason-per-retained-owned-bid');
});

test('untracked identities stop at4096 without resetting or inflating counted reasons',()=>{
  const h=harness();h.seed([]);const pool=Array.from({length:6500},(_,i)=>h.bid('unknown-'+i));
  for(let read=1;read<=3;read++){
    for(const bid of pool)assert.equal(h.filter(bid),false);
    const snapshot=h.cache.snapshot(),diagnostics=snapshot.rejectionDiagnostics;
    assert.equal(snapshot.counters.filterRejections.untracked,4096);
    assert.equal(diagnostics.untrackedLimit,4096);assert.equal(diagnostics.untrackedEntries,4096);
    assert.equal(diagnostics.truncated,true);assert.equal(diagnostics.suppressed,(6500-4096)*read);
    assert.equal(diagnostics.saturated,false);h.active();
  }
});

test('unidentifiable observations and hostile diagnostic getters do not invent unique counts or change filter decisions',()=>{
  const h=harness();h.seed([]);
  for(const adId of [undefined,null,''])assert.equal(h.filter(h.bid(adId)),false);
  const hostile=h.bid('hostile');Object.defineProperty(hostile,'bidderCode',{get(){throw Error('diagnostic getter');}});
  assert.equal(h.filter(hostile),false);
  const snapshot=h.cache.snapshot();assert.deepEqual(plain(snapshot.counters.filterRejections),{});
  assert.equal(snapshot.rejectionDiagnostics.unidentifiable,4);assert.equal(snapshot.rejectionDiagnostics.suppressed,4);
  assert.equal(snapshot.rejectionDiagnostics.truncated,true);h.active();
});

test('prototype-shaped untracked identities use safe keys and snapshots cannot mutate diagnostic evidence',()=>{
  const h=harness();h.seed([]);
  for(const id of ['__proto__','constructor','prototype','toString'])for(let n=0;n<3;n++)assert.equal(h.filter(h.bid(id)),false);
  const snapshot=h.cache.snapshot();assert.equal(snapshot.counters.filterRejections.untracked,4);
  snapshot.counters.filterRejections.untracked=100;snapshot.rejectionDiagnostics.untrackedEntries=100;
  const actual=h.cache.snapshot();assert.equal(actual.counters.filterRejections.untracked,4);assert.equal(actual.rejectionDiagnostics.untrackedEntries,4);
});

test('consent epochs retire seen evidence; an actual new owned bid row has its own reason lifetime',()=>{
  const h=harness(),old=h.bid('reuse');h.seed([old]);h.clock.value+=61000;
  assert.equal(h.filter(old),false);assert.equal(h.filter(old),false);
  h.cache.consent(true,++h.state.epoch);
  const next=h.bid('reuse');h.complete('a1',[next]);h.complete('a2',[]);h.clock.value+=61000;
  assert.equal(h.filter(next),false);assert.equal(h.filter(next),false);
  assert.equal(h.cache.snapshot().counters.filterRejections.expired,2);h.active();
});

test('auction eviction does not keep retired owned reason maps or change cache retention',()=>{
  const h=harness(),old=h.bid('old');h.seed([old]);h.clock.value+=61000;assert.equal(h.filter(old),false);
  for(let i=0;i<65;i++)h.complete('next-'+i,[h.bid('fresh-'+i,{auctionId:'next-'+i})]);
  for(let i=0;i<3;i++)assert.equal(h.filter(old),false);
  const snapshot=h.cache.snapshot();assert.equal(snapshot.trackedAuctions,64);assert.equal(snapshot.trackedBids,64);
  assert.equal(snapshot.counters.filterRejections.expired,1);assert.equal(snapshot.counters.filterRejections.untracked,1);h.active();
});


test('oversized untracked diagnostic fields are suppressed without retaining large keys or changing filtering',()=>{
  const h=harness();h.seed([]);
  for(const change of [{adId:'x'.repeat(257)},{adUnitCode:'x'.repeat(257)},{bidderCode:'x'.repeat(129)},{auctionId:'x'.repeat(257)}]){
    assert.equal(h.filter(h.bid('oversized',change)),false);
  }
  const snapshot=h.cache.snapshot();assert.equal(snapshot.rejectionDiagnostics.untrackedEntries,0);
  assert.equal(snapshot.rejectionDiagnostics.unidentifiable,4);assert.equal(snapshot.rejectionDiagnostics.suppressed,4);
  assert.equal(snapshot.rejectionDiagnostics.truncated,true);assert.deepEqual(plain(snapshot.counters.filterRejections),{});
  snapshot.rejectionDiagnostics.identityMaxLengths.adId=100000;
  assert.equal(h.cache.snapshot().rejectionDiagnostics.identityMaxLengths.adId,256);h.active();
});


test('worst-case JSON escapes still fit a global key-character budget rather than4096 large strings',()=>{
  const h=harness();h.seed([]);
  for(let i=0;i<4096;i++)assert.equal(h.filter(h.bid('\n'.repeat(250)+i,{adUnitCode:'\n'.repeat(256),bidderCode:'\n'.repeat(128),auctionId:'\n'.repeat(256)})),false);
  const diagnostics=h.cache.snapshot().rejectionDiagnostics;
  assert.equal(diagnostics.untrackedKeyUnitsLimit,524288);assert(diagnostics.untrackedKeyUnits<=524288);
  assert(diagnostics.untrackedEntries<4096);assert.equal(diagnostics.truncated,true);assert(diagnostics.suppressed>0);h.active();
});
