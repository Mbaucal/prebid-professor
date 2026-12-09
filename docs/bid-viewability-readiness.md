# MBA-401 read-only readiness review

Reviewed repository MAIN `8d93a05c6e70d1f98a149f5ed8ad419275bb324c`. This change preserves only readiness documentation and a standalone offline engineering probe; no application/runtime source, publisher settings, native build, release or saved artifact is changed.

## Actual source, not the configuration example

Pinned native versions in `scripts/build-runtime324-prebid.mjs`:

- 11.11.0 commit `0f6ba177203d5f63e0a11453ed0c887fcf5efe33`.
- 11.34.0 commit `195e0c6069928ed906bde550cb4e4183d1dc8474`.

Both stock `modules/bidViewability.js` implementations use `getAllWinningBids().find(({adUnitCode}) => match(adUnitCode))`. The first retained matching winner is not necessarily the currently rendered winner; no current render/generation or native adId is checked. A later direct/AdX rendering can still encounter an old matching Prebid winner.

Each configuration callback also allocates a fresh impressionViewable handler. Reconfiguring twice installs two different listeners; disabling removes a new third function rather than either installed function.

Both checked 11.x shared tracker libraries call `fireViewabilityPixels(bid)` unconditionally. The currently published module documentation still documents `firePixels:false` default and vurls, while the PB11 migration notes describe eventtrackers. The actual pin's function sends IMG and JS viewability trackers, calls adapter `onBidViewable`, triggers deferred billing when bid.deferBilling is true, then emits bidViewable. The config field is not consulted by that path. A default-off UI switch alone cannot enforce the promised pixels policy.

Actual 11.11/11.34 source VM probes reproduce all four findings for each pin using their exact module/library/eventTrackers source with synthetic import/public API stubs. The script embeds the small exact source fixtures, checks their SHA-256 before evaluation and optionally verifies them against the immutable upstream commit. This is not a compiled native browser, GPT, SSP or revenue proof. No URLs in the synthetic tracker fixtures are contacted.

Switching to stock `bidViewabilityIO` is not a drop-in correction. It observes the ad unit element for each render, retains timer/observer callbacks across refresh/disable, does not implement a page-visibility check in this source, and calls the same unconditional shared tracker function.

## Bidder support limits

Read the 11.34 `openxBidAdapter.js`, `pubmaticBidAdapter.js`, `connectadBidAdapter.js`, `criteoBidAdapter.js`, `rubiconBidAdapter.js`, and `ixBidAdapter.js` sources. None contains an `onBidViewable` callback. This does not show that no response can have generic ORTB viewability trackers, but it does rule out assuming those six adapters each receive a dedicated handler callback. Response capabilities and SSP acceptance need separate per-partner evidence. No revenue conclusion follows from module inclusion or an emitted event.

## Minimal safe implementation direction

1. New explicitly selected runtime after 3.30, with default disabled, preserving all frozen sources/releases/packages. New config contract normalizes an opt-in signal flag and a separate default-off viewability-trackers option. Do not use metadata or arbitrary generic JSON as proof of a corrected native build.
2. New explicit native module/build or a narrowly pinned source correction with manifest/source/lock/module/body hashes. The stock module cannot meet exact attribution by configuring customGptSlotMatching: that predicate receives only adUnitCode, not the candidate bid identity. Do not monkey-patch getAllWinningBids, emit bidWon, or mutate native bid selection/status to obtain a signal.
3. Capture an immutable current-request admission set of exact adId/original-auction/account tuples at the owned GAM dispatch before readiness records are consumed. Correlate exact native AD_RENDER_SUCCEEDED `(doc,bid,adId)` with that set, a unique live frame under the exact GPT Slot object and the owned request/render generation. Assigning a generation at callback arrival is insufficient; late old native callbacks must be rejected even if their old frame remains connected. Keep the original auction/adId for cached bids and the exact bidder account/alias. Targeting, request hb_adid, slot name, top CPM and old winning-bid arrays alone are not render proof.
4. GPT impressionViewable contains a Slot, not a bid adId or per-render response ID. Reject unknown/null-doc/SafeFrame evidence in the first strict scope; do not claim generic support until a separate trusted correlation path exists. Reject ambiguous overlapping cycles and late old unviewed generations. Clean up on request/slot replacement/destroy/disable; once per proven bid rendering; stable listener identities; bounded retained data/WeakMap ownership.
5. Recheck the current consent epoch and supported native activity policy immediately before any adapter callback/trackers. A completed CMP decision is not universally granted consent. Current shared tracker helper and adapter callback call path do not themselves provide a general reporting-activity gate; demonstrate integration with actual native consent controls, rather than assuming earlier bid-request permission covers a later signal.
6. Enforce default-off viewability trackers in the actual sender call path, without temporary mutation of the bid or global native configuration. Treat adapter-specific onBidViewable side effects and native deferred-billing trackers separately: `firePixels:false` must not be advertised as a guarantee of zero adapter/billing network requests. Do not fabricate, set or strip native deferBilling. Verify legitimate deferred billing happens at most once only after exact proven viewability.
7. Readable technical debug may include reason/status, position, alias, auction/adId, generation and whether a signal was emitted. No raw bid/config, EIDs/user IDs/consent strings/HEM/creative/tracker URLs should be projected into our diagnostics.

## Relevant repository paths

- `src/components/RuntimeControlsPanel.tsx`, `worker/runtime-controls.ts`: existing saved runtime settings flow. A new field must not be silently accepted by older runtimes.
- `worker/runtime-330/{compiler,snapshot,artifact-candidate,settings-guard}.mjs`: extension boundaries for a new version, not files to rewrite. 3.30 final compiler neutralizes owned identifiers.
- `worker/runtime/prebid-artifact-check-v2.mjs`: current requirements/byte/header checks; this file is part of frozen 3.30 closure. New version requirements need a new compatible implementation, not a frozen input edit.
- `worker/prebid-builds.ts`, `worker/prebid-builds-identity.ts`: upload/current-build/module preflight; preserve exact per-site byte/hash/declared-module checks.
- `scripts/build-runtime324-prebid.mjs`: existing exact upstream pins/native fixture builder.
- `scripts/build-prebid-observer435.mjs`, `scripts/observer435-patch.mjs`: existing pattern for explicit patched native build provenance and full module-profile selection. Do not substitute the bundled Tanjug profile for another publisher's adapters.
- `src/debug/position-delivery-inspect.mjs`: safe allowlisted report conventions and explicit ambiguous/unknown distinctions; it intentionally does not establish winners from targeting.

## Required acceptance matrix

- OFF: identical normal auctions/requests/targeting/CMP/GEO/account/SChain behavior, zero new listeners/signals/trackers.
- ON positive: two consecutive genuine Prebid renders A then B on one slot report current A then current B exactly once; aliases/deals/cache retain exact original identity.
- ON negative: direct and AdX between Prebid renders; empty; render failure; targeting-only; stale winner; no native bid event; null doc; detached/reparented frame; duplicate DOM ID/GAM path; slot-object replacement; same-name positions; ambiguous overlapping old/new requests; delayed old viewability events; duplicate events; stale source callbacks.
- Lifecycle: repeated enabled configs; enabled->disabled->enabled; callback pending during disable; pagehide/BFCache; current consent rejection/revocation/epoch changes; complete teardown and no old document retention.
- Pixels: explicit OFF with returned IMG+JS+native trackers creates no viewability tracker requests/insertion; separate ON uses only native-supported types and valid URLs under current activity policy. Native deferred billing and bidder callback effects verified separately, at most once.
- Version/build: supported exact native pins, missing/wrong module, forged/changed manifest/body/hash, complete publisher module profile, missing adapter, GAM-only, unsupported old runtime. Maintain frozen 3.30 closure/old registry and saved bytes.
- Full generated readable/minified/Worker package parity; desktop/narrow UI action/error/recovery checks; controlled native browser traffic fully intercepted, no real paid ads.

## Official sources read

- https://docs.prebid.org/dev-docs/modules/bidViewable.html
- https://docs.prebid.org/dev-docs/pb11-notes.html#viewability-overhaul
- https://raw.githubusercontent.com/prebid/Prebid.js/195e0c6069928ed906bde550cb4e4183d1dc8474/modules/bidViewability.js
- https://raw.githubusercontent.com/prebid/Prebid.js/195e0c6069928ed906bde550cb4e4183d1dc8474/libraries/bidViewabilityPixels/index.js
- https://raw.githubusercontent.com/prebid/Prebid.js/195e0c6069928ed906bde550cb4e4183d1dc8474/src/adRendering.ts
- https://raw.githubusercontent.com/prebid/Prebid.js/195e0c6069928ed906bde550cb4e4183d1dc8474/modules/bidViewabilityIO.js

Master module currently has the same 2622-byte mapping/listener implementation; master library still unconditionally calls fireViewabilityPixels. This is a bounded source observation, not proof that no upstream PR or alternate supported release exists.

## Reproduce the bounded engineering proof

```sh
mkdir -p .generated
node scripts/probe-bid-viewability-source.mjs > .generated/bid-viewability-readiness.json
node --test tests/runtime/bid-viewability-source.test.mjs
```

The first command is offline by default and re-executes Node with the VM-module flag when required. Output records eight reproduced stock-source cases across the two pins and fourteen synthetic feasibility cases. `--verify-upstream` additionally fetches only the six exact raw GitHub source files and refuses changed bytes; it never contacts SSP, GAM or publisher hosts. The embedded upstream source remains Apache-2.0 licensed; see [Prebid license](https://github.com/prebid/Prebid.js/blob/195e0c6069928ed906bde550cb4e4183d1dc8474/LICENSE).

The prototype demonstrates a conservative generic path without a GAM line-item allowlist: a unique same-origin native render document under the exact current Slot, together with an immutable owned request-specific adId/auction/account admission snapshot, can provide identity; normal refresh is eligible only after the preceding impression's natural viewability event was consumed or the preceding render was empty. A refresh before an unviewed/unfinished earlier impression is marked ambiguous for that Slot lifetime. Direct/AdX natural viewability can close an earlier cycle without emitting a Prebid signal. Null-document/cross-origin render cases remain unknown. Enabling starts before the owned first GPT request; already existing slots are deliberately rejected as unknown history. Repeated enabled configuration is idempotent. Disabling is terminal until document reload, avoiding reconstruction of events missed while disabled.

This is a feasibility state machine, **not production implementation or completion of MBA-401**. It uses synthetic frame/Slot/admission/activity/sender objects. The next phase must prove real compiled native integration and real friendly-frame lifetime. `frame.contentDocument === doc` can detect a changed document identity, but does not by itself detect a same-Document `document.open()`/content replacement; that path needs an independently proven invalidation or must be excluded. No supported same-origin scope should be advertised before that proof. The prototype's injected request-identity/admission callback also does not prove that the actual runtime captured the dispatch context correctly or that real CMP behavior is correct. Native integration must prove both.

For actual activity integration, the pin exposes `isActivityAllowed`, `activityParams` and `MODULE_TYPE_BIDDER`; the TCF-control reporting rule uses current Purpose 7 rules and bidder GVL lookup before an analytics fallback. This provides a plausible native policy boundary for bidder reporting, but must be tested using the real pinned native modules and the current runtime consent epoch. Never pass a hard-coded granted value. Adapter callbacks may themselves perform networking; default-off viewability trackers do not promise zero callback/deferred-billing network side effects.

The source-fixture lines are readable in the probe script and reconstructed verbatim, including the trailing newline, before hash verification. In this Cloud environment, an optional direct Node fetch initially encountered ECONNREFUSED because the inherited proxy was not enabled for Node; that is not an upstream hash mismatch. For a configured HTTP(S) proxy and a supported Node runtime, run the optional source recheck with `NODE_USE_ENV_PROXY=1 node scripts/probe-bid-viewability-source.mjs --verify-upstream`. Offline verification does not depend on network access.

### Narrow native DOM evidence

An independent all-network-blocked probe on installed Chromium 156.0.8078.79 passed 22 assertions across 12 observations. It confirms that `document.open/write/close` can preserve the same Document, WindowProxy, frame, `defaultView/frameElement` and top-level connection while removing the old creative nodes. Replacing `body.innerHTML` can preserve even documentElement/body identity. Conversely, an old detached Document and its child nodes can still report `isConnected:true`; the iframe's actual connection, current contentDocument and containment matter. Srcdoc navigation replaces Document while retaining WindowProxy/frame identity. These observations prove why the prototype's document-identity test alone is insufficient; they do not prove a native Prebid/GPT correlation. Evidence in the current workspace: `/workspace/artifacts/mba401-native-dom/result.json` and `probe.py`. Production must prove actual creative lifetime invalidation (or reject unsupported paths), in addition to the owned dispatch admission set.
