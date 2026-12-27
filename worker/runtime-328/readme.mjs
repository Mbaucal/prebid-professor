import {activeBidCache} from '../runtime-324/bid-cache-compiler.mjs';

function packageState(input,cache) {
  if(input.options.enablePrebid!==true)return 'Off. This package is GAM-only.';
  if(!cache)return 'Off. Every Prebid auction in this package uses fresh bids only.';
  const on=cache.positions.filter(([,enabled])=>enabled).map(([code])=>code);
  const off=cache.positions.filter(([,enabled])=>!enabled).map(([code])=>code);
  return `On for ${on.join(', ')}, with a maximum bid age of ${cache.maxAgeSeconds} seconds.`+
    (off.length?` Off for ${off.join(', ')}.`:'')+' Every other position uses fresh bids only.';
}

function originProofReadme() {
  return 'Origin evidence in 3.28.0\nReporting retains at most 64 owned completed-auction tokens, a 4096-entry strong identity ring, and 32768 weak object proofs/handles in total. These are reporting-memory limits, not limits on the native bid pool or eligible cache bids. Incomplete/ambiguous/mutated evidence, missing WeakMap/WeakRef support or pressure above that proof budget omits aq_bid_origin instead of guessing. Confirmed empty targeting may still report none. Expired proof values retire even when a longer-lived bid remains in the auction; retired token maps do not retain metadata for the native page-lifetime pool. Pressure uses one coalesced bounded owned-handle scan per dispatch, not one scan per slot or a scan of native page history. This extra local work is bounded but has a CPU/memory cost; no live revenue improvement is implied. Local window.__AD_BID_ORIGIN.snapshot() exposes counts, limits and status only, never raw bid IDs, response objects or handles. It sends no collector or diagnostic request and cannot change serving/consent decisions.\n';
}

export function bidCacheReadme(input) {
  const prebid=input.options.enablePrebid===true,cache=prebid?activeBidCache(input):null;
  const skipped=input.bidCacheExclusions.map(({code,enabled})=>`${code} (${enabled?'on':'off'})`);
  let text='\nBid caching in 3.28.0\nThis package: '+packageState(input,cache)+'\n'+
    (skipped.length?'Saved settings not applied in this package: '+skipped.join(', ')+'.\n':'');
  if(!prebid)return text+'No Prebid auction or bid is sent by this GAM-only package. aq_bid_origin is omitted; the existing refresh and page timing labels still apply.\nPackage generation never changes GAM settings or a publisher deployment.\n';
  if(!cache)return text+originProofReadme()+'Every Prebid refresh starts a fresh auction; no earlier bid is admitted from this package\'s cache policy. aq_bid_origin reports a proved fresh primary or confirmed none; unknown evidence omits the label. This describes the bid offered to GAM, not a winner, rendered impression or paid revenue.\nPackage generation never changes GAM settings or a publisher deployment.\n';
  return text+originProofReadme()+
    'Every refresh still runs a new Prebid auction. Eligible valid bids never previously sent to GAM may compete with fresh bids for the same Banner position. TakeOver, Outstream and unsupported formats use fresh bids only. Current consent, exact bidder-account admission, account rules, sizes, native floors, TTL and used-bid checks remain enforced.\n'+
    'Diagnostics: window.__tesseraBidCache.snapshot(). Native filter decisions remain separate from diagnostic deduplication and survive the bounded decision-map reset. Filter rejection counts describe each distinct reason once per retained owned bid instance: A -> B -> A counts A once and B once, not three transitions. A new owned bid instance has a new lifetime; evidence retires with the owned auction, consent change or policy reset. The cache tracks at most 64 auctions and 128 request contexts; there is no 512-bid limit.\n'+
    'rejectionDiagnostics reports the separate 4096-entry untracked diagnostic limit, per-field length caps and a combined 524288 UTF-16-code-unit key budget (at most 1 MiB of UTF-16 key character data, excluding bounded object overhead). truncated means some rejection observations could not be assigned a unique identity or were omitted after that limit; suppressed counts omitted filter observations and can include repeated reads, not distinct bids. unidentifiable is the subset without sufficient identity. These diagnostic omissions never admit a bid or disable valid cache reuse. saturated means a numeric rejection/omission counter reached the safe integer boundary and stopped increasing. Once truncated or saturated, cumulative rejection totals are incomplete.\n'+
    'Cached deals: this page has no authoritative live SSP/GAM deal-end feed. Saved deal startsAt/endsAt control the fresh-auction deal input; endsAt does not itself invalidate an already returned cached deal bid. A returned deal can remain a cache candidate until its original bid TTL or configured maximum age, whichever is shorter, subject to all current eligibility checks. TTL does not prove that the commercial deal remains active; a newly returned deal from that bidder suppresses its older bids. Use Bid cache Off for positions whose deal terms require authoritative live expiry.\n'+
    'Reporting: fresh_auction describes the request path; it can include an admitted cached primary. aq_bid_origin identifies the proved primary bid offered to GAM, not the winner, rendered impression or paid revenue. Other cached bidder-specific bids can also be present. Unknown or ambiguous evidence omits the label. Package generation never changes GAM settings or a publisher deployment.\n';
}

export function bidCacheHtmlNote(input) {
  const cache=input.options.enablePrebid===true?activeBidCache(input):null;
  return cache?'<!-- Valid unused bids compete with a new auction; see README.txt for this package\'s enabled positions. -->':
    '<!-- Bid caching is off in this package. -->';
}
