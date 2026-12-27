# Universal HTML 3.41.1 Preview

3.41.1 is the explicit successor to 3.41.0 for HTML publishers using GAM/AdX with optional Prebid. It corrects automatic BTF loading, mixed valid/invalid bid selection, late SDK recovery and saved SDK/outstream transitions. React integration remains outside this release.

## Selection and migration

Use **Config → Script setup → Script version** to choose 3.41.1 explicitly. Keep the saved GAM paths, publisher DIVs, ad units, size maps, layout, Branding, tags, CMP, lazy-loading and refresh policies. Saving a version or downloading a package does not install it on the publisher site. Existing releases, package bytes and active scripts remain unchanged.

In **GAM / AdX only**, the package requests Google ads after the CMP decision and does not load Prebid or wait for an auction. Saved bidder, floor, currency, User ID and related preferences remain available for later use. Disabled values may remain in exported config.json with `enabled:false`; their presence does not activate them.

To add Prebid later, select **GAM + Prebid**, explicitly choose a checked site SDK in Prebid.js, and review SSP parameters and required modules before generating. Toggling OFF and ON preserves the chosen build and saved partner preferences. A missing or no-longer-available chosen SDK requires explicit review; Tessera must not silently replace it with another current SDK. Outstream needs its required PubMatic build/modules even when the saved outstream setup predates the version selection. A pure outstream position has no independent GAM video delivery in OFF mode; mixed banner/outstream keeps its saved GAM banner inventory.

## Install one generated wrapper

Keep the approved CMP stub before the wrapper and native GPT after it, as shown in implementation.html. Use one of ads.js or ads.min.js. For production, the compact ads.min.js may be hosted under the site's existing public ads.js URL. Do not include both wrappers or add a separate Prebid script tag. When ON, host the generated prebid.js next to the wrapper, preserving its filename and verified bytes. The wrapper loads it only behind the CMP gate.

Retain the publisher containers and GAM paths from publisher-integration.csv. Sticky creates its own host; do not add an extra Sticky DIV. Use the package's container and style instructions. Test responsive duplicated IDs and initially empty containers on the actual publisher layout before deployment.

## BTF, refresh and consent

**Automatic · BTF lazy load** works without adding a saved lazy rule. Explicit group and per-unit choices remain available. Ordinary OFF and extended GAM configurations both need verification; extended configurations include TakeOver, adPositions and country-dependent rules.

Refresh checks each position before its auction and again before the GAM request. A hidden position, background document, changed consent or closed Sticky cancels the affected request without consuming its refresh counter. Healthy eligible peer positions continue. Sticky foreground timing remains independent when refresh for other positions is disabled. The refresh batch window groups eligible requests; it does not replace lazy-loading distances or waive per-position eligibility.

CMP waiting, unknown scope, errors and timeout never grant permission. Authoritative late CMP decisions may resume the existing flow. Do not remove CMP data or simulate `gdprApplies:false` to recover serving. Review `window.__AD_CMP.snapshot()` for the current decision/recovery state and `window.__AD_REVENUE.snapshot()` for loading and refresh diagnostics.

The SDK load deadline permits consent-gated GAM fallback when the checked Prebid SDK is slow. A subsequently loaded, still-owned and verified SDK may participate in a later naturally eligible auction. Late SDK completion must not itself cause another GAM request or auction, retry a failed identity check, or override the CMP. A changed namespace, incompatible SDK or lost ownership requires reload rather than adopting a foreign object.

Valid native deals at zero CPM keep their SDK-generated targeting. With the SDK's default zero-price winner policy, those values may appear only in bidder-specific `hb_*_<bidder>` keys. The wrapper does not invent generic winner keys or change SDK pricing policy. Plain zero-price responses and malformed or no-longer-current deals cannot suppress an eligible cached bid. Zero-price deals are not admitted as reusable cached bids.

## SSP reporting identifiers

The wrapper keeps three separate identifiers: the saved logical placement, its existing publisher DOM container and a unique native slot child. OpenX `imp.ext.divid`, PubMatic `pbcode` and other adapter fields derived from Prebid adUnitCode can therefore contain a generated `ad-slot-3411-N` identifier. Its number depends on slot creation and responsive replacement. It is not a stable publisher reporting name. GAM paths, configured GPID/adserver placement signals and logical policy/targeting use their separately saved values. Review SSP reporting mappings if they previously grouped by divid/adUnitCode.

## Revenue controls and acceptance

Keep additional viewability thresholds, lazy distances, refresh schedules, floors, exclusions and revenue controls configurable and compare them through the existing A/B workflow. A higher viewability percentage alone does not establish better revenue or Page RPM. Synthetic QA proves behavior for its inputs, not SSP acceptance, Google fill or revenue uplift.

Release acceptance requires new 3.41.1 evidence: both modes, original generated ZIPs, save/reopen and SDK transitions, Automatic BTF with no explicit lazy rule, a valid bid beside a rejected bid, SDK arriving after the load deadline, consent and refresh cancellation, Sticky, physical early tab changes and Chromium/Firefox/WebKit. The current-source persistence qualifier must reject a receipt from a different platform commit even if its runtime hash matches. Old 3.41.0 results are retained as historical evidence and do not qualify 3.41.1.

Preview publication follows TEST → MAIN. Publishing the selectable Preview must not select it on any publisher, change an active script, activate Prebid or regenerate existing packages automatically.
