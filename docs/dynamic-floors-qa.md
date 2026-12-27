# Dynamic price floors — 3.32.0

This is optional model delivery and native floor enforcement, not an automatic price optimizer. Existing selected versions and saved ZIP files are unchanged. A new site selection must explicitly choose `ad-runtime-3.32.0`; the model option starts OFF. No publisher or GAM pricing settings are activated by this change.

## Operator flow

1. Keep manual floors enabled and saved in EUR or USD. Global hard floor and bidder minima remain mandatory; contextual manual prices are the fallback.
2. Select an exact checked Prebid 11.11.0 or 11.34.0 artifact containing every required site module, including `priceFloors` and `currency`. Feedback additionally retains its separate exact approved 11.34.0 SDK requirement.
3. Select and save script 3.32.0. In Config → Delivery → Sticky & floors → Floor configuration, enter a public HTTPS model URL and explicitly enable the dynamic model.
4. The endpoint must support CORS, `application/json`, no credentials and the publisher's CSP `connect-src`. Saving verifies local settings and build bytes; it does not request or validate the endpoint's remote content.
5. Generate and save a new package, compare its A/B differences, and deploy only through the usual explicit publisher release flow. For an isolated price-model comparison, use the same 3.32.0 script, native bytes, IDs, SChain, layout, timeouts and other settings in both arms; change only the model option or URL.

The first natural auction uses manual rules if no accepted model exists. Fetching never delays or starts an auction. A response affects a later natural auction, never an already prepared request. Expired/invalid/unavailable models use manual prices. Fresh demand still competes with eligible earlier bids. Cache admission checks original CPM/currency and the exact retained server-currency CPM against current native floor quotes, preventing conversion-rounding undercuts.

## Model protocol

The only top-level fields are `schemaVersion`, `siteId`, `modelVersion`, `issuedAt`, `expiresAt`, `currency`, `schema` and `values`.

- `schemaVersion`: 1; `siteId`: this exact generated site ID.
- `modelVersion`: 1–64 letters/digits, underscore, period or hyphen. Give each published price revision a distinct version. Rollback serves a newly valid version containing the desired earlier prices.
- `issuedAt` and `expiresAt`: ISO UTC strings with seconds, optionally exactly three milliseconds. Lifetime is at most 24 hours; expired models and issue times more than 60 seconds in the future are refused.
- `currency`: EUR or USD, exactly equal to saved manual/ad-server currency. Unsupported currencies are not silently converted into a different model.
- `schema`: exactly `fields` and `delimiter`. Delimiter is `|`; fields are unique and drawn from `adUnitCode`, `mediaType`, `size`, `deviceType`, `country`, `dayType`, `timeOfDay`.
- `values`: 1–1000 rules. Each value is a finite number from 0 to 1000. Null is refused. An all-wildcard rule is required. Most specific rule wins; leftmost fields resolve equal-specificity ties. Context is captured once per request, including browser-local day/time. GEO comes from the existing known Cloudflare country signal; missing country matches only wildcards.

Format example only, intentionally expired and not a recommended pricing policy:

```json
{
  "schemaVersion": 1,
  "siteId": "example-site",
  "modelVersion": "example-1",
  "issuedAt": "2000-01-01T00:00:00.000Z",
  "expiresAt": "2000-01-02T00:00:00.000Z",
  "currency": "EUR",
  "schema": {"delimiter": "|", "fields": ["adUnitCode", "mediaType", "size", "deviceType", "country"]},
  "values": {"*|*|*|*|*": 0.04, "billboard|banner|970x250|desktop|rs": 0.10}
}
```

The generated README includes an expired example using the real site ID and currency. Unit IDs must be unique even after lowercasing because native floor matching is case-insensitive. ON generation is refused for colliding inventory such as `P1` and `p1`.

## Runtime boundaries

Owned transport is memory-only, current-consent-gated, one pending request, a 1000ms full-response deadline and a 128KiB body cap. Requests omit cookies and referrer, refuse redirects and add no page/user identifiers. There is no storage, paid collector, new GAM key, periodic polling or automatic optimal-price calculation. Later natural auctions can retry after the bounded 60-second backoff or refresh expired data. Pagehide cancels model work; queued/BFCache ad delivery retains manual floor data.

Native endpoint fetching is not used: its pinned implementation lacks model expiry and consent gating and can apply late responses globally. Instead each owned request carries independent ad-unit floor data through native asynchronous hooks. No model is set globally between auctions. Late external floor settings cancel this contribution without overwriting external configuration; manual per-unit fallback is retained, while native global data and disable/enforcement choices retain precedence. Unexpected preexisting per-unit floors refuse only that Prebid opportunity through the established clean GAM fallback. Use one floor provider per integration.

TakeOver/Interstitial are not given remote model prices; their inherited manual behavior remains. Native `floorDeals=false` remains unchanged, including the separate saved wrapper minima. Unknown adjustments/conversion/context are fresh-only or omitted from cache; a zero native `{}` result is not broadened into permission to reuse an old bid. Owned currency guards reject unprovable real-response conversion with CPM zero without changing inverse-quote placeholders or foreign functions.

Debug → Console → Dynamic floor model inspect reads `window.__AD_FLOORS.snapshot()` without requesting anything. It shows accepted model identity, source/fallback reasons and bounded local default-rule floor observations. Per-unit events are intended selections, not proof of native or SSP acceptance; native model metadata is auction-level, including mixed excluded/manual positions. Actual adapter floor serialization and native bid rejection are separately tested.

## Verification

Run the locked bootstrap and prepare/build first. The existing site-editor workflow includes:

- Strict app/Worker/tooling types and production Worker build.
- Settings/API tests, read-only readiness, actual-byte/build checks, old-client omission and save recovery.
- Controller and independent adversarial tests for consent, timeout/body cap, expiry, context, overlapping requests, foreign ownership and split-request case collisions.
- Actual generated/saved A/B provenance and unchanged uncounted loader 1.5.0; OFF parity with 3.31.0 apart from owned version metadata.
- Original OpenX/PubMatic HTTP, native bid rejection and complete readable/minified cache arms on exact pinned 11.11.0 and 11.34.0 builds, all traffic locally intercepted.
- A native FX cache regression: original USD 2.40 converts to EUR 1.9999 and is refused under a current EUR 2 floor, while a valid lower-floor cached bid still participates.
- Approved feedback SDK conjunction, missing-converter zero/targeting exclusion and valid-conversion control.
- Compiled production Worker versus direct generation for every selectable runtime plus dynamic ON/cache ON, followed by browser execution of generated programs.
- Actual 1440px/390px controls, A/B save/download and passive Debug copy/preview/download, with screenshots and recovery checks.

Stock matrix mode requires the existing locked native builder's full receipt. The default approved 11.34.0 path still requires exact SDK SHA-256 `ca8df82d599b00ad3e69c9a17087da2dfba037046bc80dc5c2baa0ab4e7760cc`. No previous native SDK is rewritten or newly approved from its editable label alone.

Local/CI native proof does not establish publisher CMP/CSP acceptance, SSP receipt, fill or increased revenue. Publisher activation and a real all-demand GAM comparison remain explicit operations. Compare total revenue including AdX, fill, bid rate/rejections, viewability and latency. The existing GAM document marker does not certify pageviews or a winner; no paid page counter is added.
