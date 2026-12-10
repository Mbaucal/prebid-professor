# Skip Prebid by a publisher key-value

MBA-483 adds an optional rule in the existing site runtime controls. The rule
uses an ordinary publisher key from `window.adsKeywords`; it does not decide
whether a visitor is new or store a visitor identifier. It requires explicitly
selecting script 3.33.0. Existing saved versions and packages remain unchanged.

The operator enters a key and one or more matching values. Matching is exact
and case-sensitive. A string matches its exact value; an array matches if one
of its string entries matches. Missing or nonmatching values use normal
delivery. The default is OFF. Wrapper-owned targeting keys cannot be used,
including `refresh_count`, `refresh_bucket`, `refresh_interval`, `refresh_policy`,
`geo_country`, `Variant`, `VersionId`, and the `hb_` and `aq_` prefixes. Rejection
happens when saving and compiling the rule, before it can overwrite reporting.

For example, the publisher may supply:

```html
<script>
  window.adsKeywords = {
    category: "Naslovna",
    pageType: "home",
    ad_mode: "promo"
  };
</script>
<!-- Load the approved CMP and libraries in their agreed order. -->
<!-- Load the generated ads.js after the adsKeywords assignment. -->
```

The operator can then enter `ad_mode` and `promo`. These are examples, not
reserved names or required values. The CMS owns the business rule and changes
the signal when the introductory day or two ends. The wrapper adds no timer,
cookie, local storage or new-user detection for that period.

An executed assignment before the wrapper starts is early enough. An async
script placed earlier in the HTML is not proof that its code executes first.
An assignment arriving after an auction/request cannot retract that request.
There is no wait-for-signal protocol: supply the initial value before ads.js.

When the current value matches, owned delivery skips Prebid auction/cache
demand and uses the existing consent-gated GAM path. The configured publisher
key is synchronized with its current values for that request, and old `hb_*`
targeting is removed. Asynchronous completion must recheck the signal before
applying bidder targeting or dispatching a request. This rule neither bypasses
the CMP nor permits an ad request because a timeout has elapsed.

`Pause automatic refresh while matched` is enabled by default. Initial and
natural lazy-load requests can still show the GAM promotion; automatic content
and Sticky refresh are paused while the rule matches. Turning that option off
allows GAM-only automatic refresh under the existing schedule. A change of
signal alone does not create an auction, force refresh or replace an ad that is
already visible. The next natural eligible request uses the current signal.
An empty Sticky retains its remaining retry opportunity and budget while
paused, using the existing retry schedule. It can resume on that schedule when
the CMS supplies a nonmatching value; it does not need a forced refresh.

This is additional wrapper control. The publisher must retain the tested GAM
inventory exclusions and promo campaign targeting for the same key/value and
inventory. Skipping Prebid does not constrain which eligible campaign GAM can
select. No GAM configuration or campaign is created by saving this rule.

The setting does not promise to suppress every third-party identity or sync
request from a Prebid library loaded independently by the publisher. A stricter
no-partner-network requirement needs a separately coordinated library startup
contract. The wrapper also does not intercept another script's direct GPT or
Prebid calls; one agreed owner must manage ad delivery.

## Refresh exclusions by delivery identity

The existing generated 3.32 built-in script includes a legacy advertiser guard
with an empty advertiser list. The supported controls/snapshot do not populate
that list. It does not provide configurable advertiser, order or line-item
exclusions. Diagnostic `campaignId` is not a verified substitute for GAM Order
ID. MBA-483 implements refresh pausing directly from the current publisher
key-value, without relying on those delivery identifiers.

## Verification

Verification must exercise the generated readable and minified wrapper, not
only the settings helper. Required paths include matching/nonmatching/missing
and array values; cached demand; initial/lazy requests; content/Sticky refresh;
signal changes during auctions; exact current GAM targeting; and consent
waiting/changes. Use intercepted native GPT and Prebid with synthetic demand.
UI verification covers save, errors, recovery and retained values at desktop
and narrow widths. Publisher integration and real GAM campaign outcomes are
separate from these automated checks.
