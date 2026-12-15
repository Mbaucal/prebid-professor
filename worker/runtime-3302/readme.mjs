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
  return 'Origin evidence in 3.30.2\nReporting retains at most 64 owned completed-auction tokens, a 4096-entry strong identity ring, and 32768 weak object proofs/handles in total. These are reporting-memory limits, not limits on the native bid pool or eligible cache bids. Incomplete/ambiguous/mutated evidence, missing WeakMap/WeakRef support or pressure above that proof budget omits aq_bid_origin instead of guessing. Confirmed empty targeting may still report none. Expired proof values retire even when a longer-lived bid remains in the auction; retired token maps do not retain metadata for the native page-lifetime pool. Pressure uses one coalesced bounded owned-handle scan per dispatch, not one scan per slot or a scan of native page history. This extra local work is bounded but has a CPU/memory cost; no live revenue improvement is implied. Local window.__AD_BID_ORIGIN.snapshot() exposes counts, limits and status only, never raw bid IDs, response objects or handles. It sends no collector or diagnostic request and cannot change serving/consent decisions.\n';
}

export function bidCacheReadme(input) {
  const prebid=input.options.enablePrebid===true,cache=prebid?activeBidCache(input):null;
  const skipped=input.bidCacheExclusions.map(({code,enabled})=>`${code} (${enabled?'on':'off'})`);
  let text='\nBid caching in 3.30.2\nThis package: '+packageState(input,cache)+'\n'+
    (skipped.length?'Saved settings not applied in this package: '+skipped.join(', ')+'.\n':'');
  if(!prebid)return text+'No Prebid auction or bid is sent by this GAM-only package. aq_bid_origin is omitted; the existing refresh and page timing labels still apply.\nPackage generation never changes GAM settings or a publisher deployment.\n';
  if(!cache)return text+originProofReadme()+'Every Prebid refresh starts a fresh auction; no earlier bid is admitted from this package\'s cache policy. aq_bid_origin reports a proved fresh primary or confirmed none; unknown evidence omits the label. This describes the bid offered to GAM, not a winner, rendered impression or paid revenue.\nPackage generation never changes GAM settings or a publisher deployment.\n';
  return text+originProofReadme()+
    'Every refresh still runs a new Prebid auction. Eligible valid bids never previously sent to GAM may compete with fresh bids for the same Banner position. TakeOver, Outstream and unsupported formats use fresh bids only. Current consent, exact bidder-account admission, account rules, sizes, native floors, TTL and used-bid checks remain enforced.\n'+
    'Diagnostics: window.__AD_BID_CACHE.snapshot(). Native filter decisions remain separate from diagnostic deduplication and survive the bounded decision-map reset. Filter rejection counts describe each distinct reason once per retained owned bid instance: A -> B -> A counts A once and B once, not three transitions. A new owned bid instance has a new lifetime; evidence retires with the owned auction, consent change or policy reset. The cache tracks at most 64 auctions and 128 request contexts; there is no 512-bid limit.\n'+
    'rejectionDiagnostics reports the separate 4096-entry untracked diagnostic limit, per-field length caps and a combined 524288 UTF-16-code-unit key budget (at most 1 MiB of UTF-16 key character data, excluding bounded object overhead). truncated means some rejection observations could not be assigned a unique identity or were omitted after that limit; suppressed counts omitted filter observations and can include repeated reads, not distinct bids. unidentifiable is the subset without sufficient identity. These diagnostic omissions never admit a bid or disable valid cache reuse. saturated means a numeric rejection/omission counter reached the safe integer boundary and stopped increasing. Once truncated or saturated, cumulative rejection totals are incomplete.\n'+
    'Cached deals: this page has no authoritative live SSP/GAM deal-end feed. Saved deal startsAt/endsAt control the fresh-auction deal input; endsAt does not itself invalidate an already returned cached deal bid. A returned deal can remain a cache candidate until its original bid TTL or configured maximum age, whichever is shorter, subject to all current eligibility checks. TTL does not prove that the commercial deal remains active; a newly returned deal from that bidder suppresses its older bids. Use Bid cache Off for positions whose deal terms require authoritative live expiry.\n'+
    'Reporting: fresh_auction describes the request path; it can include an admitted cached primary. aq_bid_origin identifies the proved primary bid offered to GAM, not the winner, rendered impression or paid revenue. Other cached bidder-specific bids can also be present. Unknown or ambiguous evidence omits the label. Package generation never changes GAM settings or a publisher deployment.\n';
}

export function bidCacheHtmlNote(input) {
  const cache=input.options.enablePrebid===true?activeBidCache(input):null;
  return cache?'<!-- Valid unused bids compete with a new auction; see README.txt for this package\'s enabled positions. -->':
    '<!-- Bid caching is off in this package. -->';
}

// Document the selected package, without the historical release notes for
// every module ever supported by the HTML runtime.
export function packageReadme(input, pin, prebid) {
  const sticky = input.options.sticky.bottomAdUnitId;
  const takeover = input.options.takeOver?.enabled;
  const notes = [
    'HTML ad runtime ' + pin.runtimeVersion + ' — modular, no GEO lookup',
    'Source SHA-256 ' + pin.runtimeSha256,
    prebid ? 'Prebid ' + prebid.version + ' / ' + prebid.sha256 : 'GAM / AdX only',
    '',
    'Integration',
    'See implementation.html for the saved ad containers and script order. It can send real ad requests.',
    'Load the approved publisher CMP before ad libraries. Include Google Publisher Tag once.',
    prebid ? 'Load the supplied prebid.js before the wrapper. Currency conversion requires the external exchange-rate feed. Enabled demand and identity partners can also use network services.' :
      'The wrapper loads no additional external scripts or currency feed.',
    'Set window.adsKeywords before the wrapper. Use either ads.min.js or ads.js. Load only one.',
    'Include min-height.css for responsive placeholders. Empty and fluid-only breakpoints reset the reserved height to zero.',
    'This package does not look up a country or set geo_country. Check campaign targeting before rollout.',
    '',
    'Consent and delivery',
    'Ad requests wait for a completed CMP decision with explicit GDPR scope. A pending decision or timeout never authorizes delivery. A later decision can resume delivery. Check window.__AD_READINESS.snapshot() for local timing and phase.',
    'Check your saved settings for lazy display, visibility and refresh. Regenerate the package after changing features. Downloading a package does not publish it or change GAM.'
  ];
  if (sticky) notes.push('The wrapper injects the bottom Sticky stylesheet. The matching sticky.css file is optional.');
  if (takeover) notes.push('Verify TakeOver frequency, close behavior and any configured Interstitial fallback on the intended devices.');
  if (input.contextualSignals.enabled) notes.push('Check configured contextual signals with window.__AD_CONTEXT.snapshot(). Set the category keyword before loading the wrapper.');
  if (prebid) {
    notes.push('Check the selected bidder accounts, SChain and bidder parameters for each position. Test the CMP and an empty auction before release.');
    if (input.bidderRules.enabled) notes.push('Device and placement filters apply to exact bidder or alias codes. Check window.__AD_BIDDER_RULES.snapshot().');
    if (input.adaptiveAuctionTimeout.enabled) notes.push('Adaptive auction timeouts are enabled. Check window.__AD_AUCTION_TIMEOUT.snapshot().');
    if (input.deals?.entries.length) notes.push('A deal requires matching returned bid targeting and a compatible GAM line item. Check deals-plan.json before delivery.');
    if (input.outstream.disabledRefreshCodes.length) notes.push('Outstream requires the approved PubMatic renderer, VAST cache and compatible GAM creative. Test viewport changes while a bid is pending. Automatic refresh is off for video-enabled positions.');
    notes.push(bidCacheReadme(input).trim());
  }
  notes.push('', 'GAM reporting',
    'See gam-reporting.json for key definitions and limitations. Enable the relevant values in GAM before measuring.',
    'aq_page_request=first marks one eligible initial display attempt per document. Other requests, including refreshes, use other. This is an estimate of initial requests. Some page views never send an eligible request.',
    prebid ? 'Bid counts, timeouts and bid origin describe auction and targeting evidence. They do not prove the rendered winner or revenue.' :
      'GAM-only omits the Prebid auction and bid-origin keys. Page timing and eligible request labels remain available.');
  return notes.join('\n') + '\n';
}
