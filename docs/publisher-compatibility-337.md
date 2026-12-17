# Publisher integration 3.37.0 (MBA-495)

For new integrations, select the additive **3.37.1** preview described in
`publisher-compatibility-3371.md`. The frozen 3.37.0 sources, identity and saved
packages remain unchanged.

This explicitly selected, GAM/AdX-only HTML runtime preserves existing publisher containers, GAM destinations and campaign targeting. It extends the frozen automatic HTML engine 3.30.3; it does not use the managed React registration API or modify older runtime sources, pins or saved ZIPs.

## Saved settings

Open the site's Runtime controls → Publisher integration. Settings are stored in `runtimeControls.publisherCompatibility`, independently of the site's saved script selection. Saving does not publish a wrapper or switch versions. Enable the options needed by the publisher, save, explicitly select preview 3.37.0 and generate a new package.

```json
{
  "schemaVersion": 1,
  "enabled": true,
  "keywordSource": "global-binding",
  "duplicateDomIds": "visible-only",
  "sendPosition": true,
  "legacyRefreshBucket": true,
  "units": {
    "Sticky": {"domId": "Adhesion", "gamCode": "Sticky", "position": "Adhesion"},
    "Citulje_P1": {"gamPath": "/34670701/citulje.novosti.rs/P1", "position": "citulje"}
  }
}
```

Unit keys are saved logical codes. A mapping may override the DOM ID, a GAM leaf code **or** a complete GAM path, and the slot's `position` value. Unspecified destinations use the saved site GAM root plus the original logical code. The default settings are disabled, read `window.adsKeywords`, and add no position targeting. Active settings are rejected by older scripts rather than silently ignored.

The API is `GET/PUT /api/{publishers|sites}/:id/publisher-compatibility`. PUT requires `{expectedRevision, settings}` from a current GET. Its transaction checks the saved config, site GAM root and inventory; a conflict leaves both config and audit unchanged. No D1 schema migration is needed. Existing configuration copy/export flows retain the settings JSON. A generated package includes the normalized mappings and `publisher-integration.csv`; this is not a replacement for the size-map/ad-unit import CSV.

Draft and disabled inventory stays inactive. The Novosti source includes a special Citulje position; its full GAM path can be saved while the unit remains Draft. Enable it deliberately before generating a 28-active-unit package. Mapping keys refer to inventory codes; after a code rename/removal, update the mapping before generating rather than accepting a stale destination.

## Publisher behavior

Existing IDs, classes and styles remain on the publisher elements. With visible-only handling, the first publisher-visible copy in document order owns one native slot. A duplicate gets a unique GPT child; its outer ID remains unchanged, including CSS selectors. A responsive switch destroys the previous native slot before creating the replacement. It never moves a served creative between copies. Native slot identity checks reject stale callbacks, and retired lazy observers and Sticky retry timers are disconnected. Refresh counters describe the current native slot instance.

Only existing configured containers are used. In particular, the compatibility mode does not invent an Adhesion container on a CMS template that lacks it. Bottom Sticky uses the publisher outer element for presentation and the unique child for native GPT identity. The existing `pxAdClosed` event permanently closes that Sticky until a new page load.

The limited keyword reader can access the existing classic global lexical `let adsKeywords`, falling back to `window.adsKeywords`; it never assigns to either binding. `articleId`/`articleTags` arrays retain the original comma-separated targeting value. A bounded early poll continues after partial objects, and actual sends read current values without creating extra requests. `position` and refresh labels are slot-owned. Legacy refresh buckets are `initial`, `1`, `2`, `3`, `4_5`, `6_10`, `11_20`, `21_plus`.

The wrapper injects its placeholder and Sticky CSS. A migration therefore needs replacement of the previous wrapper bytes/tag, not additional placement markup or a CSS link. Keep the existing publisher GPT and approved CMP setup, and never run both wrappers on the same page.

## Demand and consent boundaries

3.37.0 requires explicitly disabled Prebid and supports Banner, Branding and bottom Sticky. TakeOver and Outstream require another explicitly compatible profile. It performs no bidder auction, user sync, currency fetch or GEO lookup. It preserves the approved CMP's decision: missing API, unknown scope, errors or an expired timeout never grant permission. This deliberately does not copy the source wrapper's unconditional 10-second fallback.

For Novosti, retain the original `/34670701/novosti.rs/` GAM root and eight maps, use 30-second refresh, 60% visibility and the saved cap of 20 refreshes, and disable refresh for Branding and Citulje. None of these settings changes GAM campaigns.

## Verification

The original 14 December 2026 script has SHA-256 `5c2d4b72d6fae80e9262ff00aef2354fc52615f8a8f70a2b98d367c6c05fae53`. The fixture records its 28 positions and effective GPT size maps, including the separate Branding condition at 1600 px. Both readable/minified programs are checked at 17 viewport widths (952 size comparisons), with exact paths/position values, lexical and late keywords, CMP wait/reject, responsive duplicates, stale callbacks, buckets and closed Sticky behavior. Demand and clocks are synthetic.

The existing site-editor workflow adds a bounded Novosti job with native Chromium/CSS checks and actual desktop/narrow React form save/error/conflict recovery. Reports and screenshots are CI artifacts. Local compilation, local unit tests, native CI checks and publisher acceptance are separate evidence. These tests do not establish live GAM fill, campaign matching or revenue.

Source registration covers the new compiler/settings files. Canonical browser-text installation keeps direct and bundled Worker output identical. Existing runtime source hashes are checked unchanged. Production promotion and replacing the publisher's live wrapper remain explicit release actions after review.
