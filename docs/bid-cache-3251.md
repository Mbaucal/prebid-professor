# Bid cache recovery in 3.25.1 (MBA-422)

3.25.1 retains the combined 3.24 serving program and all 3.25 GAM request
labels. With Prebid enabled, every allowed refresh still starts a new Prebid
auction; where caching is enabled, valid unused earlier bids compete with fresh
bids. GAM-only packages do not create Prebid auctions. This release does not
implement the separate cache-first strategy in MBA-60.

## Recovery behavior

The old cache kept native filter decisions in a diagnostic map that resets
after 4096 distinct IDs. A targeting selection could then lose its positive
filter evidence and disable caching for the rest of the document.

The new helper keeps that evidence on the already tracked bid, together with
the current completed auction context. Resetting diagnostics cannot erase it.
A later rejection overwrites it, and a new completed auction requires fresh
filter evidence. The existing 64-auction eviction and consent reset remove
the tracked bid and its evidence together. No unbounded collection is added.

If a previously accepted cached bid expires or becomes ineligible between
native filtering and final validation, the helper reads native targeting
again. It makes at most three validation passes and two cache-enabled rereads
before the retained fresh-only fallback. Every retry, error and fallback
removes earlier cached readiness permissions. A bid never accepted by the
native filter, an explicit rejection or an ignored/replaced filter still
activates the existing protective fallback.

Consent, exact alias/account admission, current rules, sizes, native floors,
used-bid protection and fresh-deal precedence remain enforced. A cached bid
never moves to another position and a bid previously sent to GAM is not reused.

## Package and reporting

README.txt states whether this actual package enables caching, the positions
where it applies and the maximum age. It only documents the cache diagnostic
object when that object is emitted. The implementation example also states
whether caching is active. Cache-off generated JavaScript retains the 3.25
reporting program unchanged for the same normalized input.

The frozen 3.25.1 README also contains generic cache-on wording after that
package-specific state. In cache-off packages this does not enable cached bids;
in GAM-only packages it does not create Prebid auctions. Check the saved
configuration and generated program rather than treating that generic paragraph
as the package's effective policy. Corrected generated wording requires a new
explicitly selected runtime; existing ZIP text is not rewritten.

The existing `refresh_policy=fresh_auction` describes the request path; that
request may contain a valid cached bid. `aq_bid_origin` identifies the primary
bid offered to GAM. A cached secondary bidder does not label a fresh primary
as cached, and local `cachedWins` counts targeting selections. Neither value
proves which demand GAM rendered or what revenue the cached bid earned.

There is no authoritative live SSP/GAM deal-end feed in this runtime. A
returned deal may remain eligible until the earlier of its original bid TTL
and configured maximum age, subject to the other checks. TTL does not prove
that a commercial deal remains active. Positions requiring authoritative live
deal expiry can explicitly disable bid caching. This limitation is documented
instead of inventing an expiry timestamp or changing partner deal semantics.
The saved Deals `endsAt` participates in date filtering when preparing managed
deal input for an auction. It does not revoke a previously returned deal bid
from Prebid's pool: that bid can remain eligible under the checks above.

## Known diagnostic limits in the frozen version

The reporting history keeps at most 64 auctions and 4096 bid identities, while
the cache's tracked history has no separate fixed bid-count cap. A still-valid
cached primary can therefore outlive its reporting evidence and be sent without
`aq_bid_origin`. A single auction with more than 4096 identities can evict its
own reporting entry, so a fresh primary can also lose the label. Missing evidence
is omitted, not relabelled as `none` or guessed as `cached`.

The separate 4096-entry diagnostic decision map can also reset during repeated
targeting reads and count an already refused bid again. Thus 3.25.1
`filterRejections` is not a reliable count of distinct rejected bids on large
histories. These reporting and diagnostic limitations are tracked in MBA-439;
they do not make a previously rejected bid eligible. Fixes need a new runtime
and new packages, rather than edits to the frozen 3.25.1 artifacts.

## Selection and validation

Select 3.25.1 explicitly in Script setup, accept Preview and generate a new
package. Existing selections, recommendations, saved ZIPs, runtime records and
publisher URLs retain their bytes and identities. Selecting or downloading a
package does not activate it or configure GAM reporting.

Targeted helper regressions cover long histories, expiry during targeting,
bounded retries, cleanup, filter violations, consent, account/alias admission,
floor/size changes and used bids. The frozen 3.24 helper reproduces 12 failures
in the 21-case independent suite; the new helper passes all 21.

The native browser verifier accepts `--runtime tessera-3.25.1` when generating
fixtures. Its additional long-history and expiry-race cases exercise complete
readable/minified packages with pinned Prebid 11.11.0 and 11.34.0 at desktop
and narrow widths. Every HTTP request is intercepted and demand, GPT and CMP
are synthetic. Native auction/targeting results do not establish live SSP/GAM
acceptance, publisher activation, report availability or revenue uplift.

For the revenue comparison in MBA-58, use the same new runtime and reporting
instrumentation in both arms, changing only cache OFF/ON. Keep the inventory,
refresh, demand, timeout, consent and reporting scope identical. Compare total
cohort revenue with valid matching denominators; cached-label impressions
alone do not measure incremental revenue. The accepted A/A delivery check
does not need to be repeated.

## Official guidance and additional long-page checks — 19 November 2026

The official [Prebid caching FAQ](https://docs.prebid.org/dev-docs/faq.html#does-prebidjs-cache-bids)
says that bidders are called again even when their ad unit already has cached
bids. New responses and still-eligible older bids then compete. The fresh
auction plus cache strategy follows that guidance. Same ad unit/page/user,
original TTL and unused-bid checks remain necessary. Tessera's rule that a bid
already submitted to GAM is never reused is deliberately stricter than native
Prebid's render-status filtering; it is a local reuse policy, not a universal
Prebid requirement.

An additional local synthetic run exercised both pinned Prebid 11.11.0 and
11.34.0 for sixty virtual minutes: 240 GAM requests and 960 bidder requests per
core, caching active at all thirteen samples, no exceptions, duplicate requests
or reuse of previously submitted ad IDs. The wrapper stayed within its existing
64-auction history bound. There is no 512-bid cap: the wrapper separately limits
request bookkeeping to 128 requests and the diagnostic map to 4096 decisions.
Tracked bid count depends on bids in the retained auctions; these limits are
not a fixed heap budget. A generated test configuration raised the refresh cap;
the normal fixture's cap correctly stopped and plateaued. No frozen source or
publisher configuration was modified.

Six additional TTL/late-render probes passed. Native TTL buffer enforcement
removed an expired cached candidate and selected fresh demand. A separate
default native `renderAd` call after TTL emitted `expiredRender` but still
rendered once; an explicit synthetic `suppressExpiredRender` option prevented
that. This is inherited native behavior, not a newly enabled production option.
See [TTL buffer](https://docs.prebid.org/dev-docs/publisher-api-reference/setConfig.html#set-ttl-buffer)
and [publisher choices with bid-cache TTL](https://docs.prebid.org/dev-docs/publisher-api-reference/setConfig.html#publisher-choices-when-using-bid-cache-ttl).

Native Prebid bid retention and event history continued growing during the
long-page test. This predates 3.25.1 and is separate from the bounded wrapper.
The lab heap observations include browser/fixture warmup and are not a production
memory budget or isolated Prebid footprint. MBA-430 tracks a measured retention
and late-render policy for a future explicitly selected runtime. Prebid's
[`minBidCacheTTL`](https://docs.prebid.org/dev-docs/publisher-api-reference/setConfig.html#minimum-bid-cache-ttl)
controls memory retention; it must not be treated as an extension of an SSP bid's
auction eligibility. This evidence supports the chosen strategy, but actual
publisher latency, SSP acceptance and revenue still require the controlled
cache OFF/ON comparison described above.
