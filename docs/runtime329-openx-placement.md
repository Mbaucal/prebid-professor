# 3.29 placement signals — MBA-479 / MBA-107

This candidate adds placement and auction metadata to the combined 3.28 runtime.
It requires an explicit new script selection. Existing site pins, saved packages,
partner account IDs, SChain and old runtime source closures remain unchanged.

## Operator settings

Use the existing **Display and loading** position editor. Ad position describes
the physical placement, not measured viewability or eligibility for refresh.
The default is **Unknown (0)**, which omits a generated banner position. Optional desktop, tablet and mobile overrides
inherit the base value when absent; an explicit Unknown override remains valid.
Existing ATF/BTF loading labels do not establish physical fold position.

Supported position values are 0 (unknown), 1 (above the fold), 3 (below the fold),
4 (header), 5 (footer), 6 (sidebar) and 7 (full screen). Banner metadata applies
to a banner impression; it does not turn a video format into a banner.

GPID is automatic unless an optional explicit override is supplied. Use a stable
placement identifier. A GPID must not contain a user identifier, article URL,
auction ID or random value. Existing native publisher GPID takes precedence.
Clearing the saved override restores the automatic policy.

Older selected script versions can retain these settings with an inactive
notice. Saving the settings does not upgrade a script or deploy a package.
Existing position-save clients that omit the optional metadata preserve it.

## Runtime boundaries to verify

Automatic GPID uses the actual final GAM slot path and stable physical placement
identity. Known duplicate-path positions must remain distinct even when a lazy
slot appears later. TakeOver keeps its logical code for rules while resolving
the physical GPT container for placement metadata. An explicit GPID does not
by itself establish correct GAM adserver metadata.

Existing custom `gptPreAuction` behavior and explicit disablement retain their
authority. Builds without that optional module can use the new runtime's
automatic metadata. Unknown or unavailable physical identity is not fabricated.

A checked Prebid build at version **10.14.0 or later** is required.
`enableTIDs: true` already existed. The new setting is `consistentTIDs: true`:
native Prebid supplies a permitted shared transaction ID within an auction and
a new one for the next auction, subject to explicit publisher first-party
overrides. Privacy/activity restrictions remain effective.
These IDs are not user IDs or the package Version ID.

Placement context is independent of transaction IDs. A cached bid must retain
the context in which it was requested. Changing position, GPID or GAM adserver
identity must reject the affected stale-context cached bid, including a change
after the fresh auction but before targeting. Other valid cached bids and the
new auction remain eligible. A new transaction ID alone must not disable cache
reuse, and an old cached response's transaction identity must not be rewritten.

No additional GAM key-value, collector, page counting service or paid
infrastructure is required for these SSP request fields.

## Acceptance evidence

Canonical source: `744b2580f9dceecf0010e492247d722af6e4bd61`; 216 recorded
inputs, SHA-256 `cd628c8afe971dc922e3b4424c5a34975f7c5639769a8953cc3cda57a29e0778`.
The source commit remains an ancestor of the registration and integration. All
30 prior release rows and old frozen inputs retain their contents.

Local checks on this source pass: 67 focused contract/API/compiler/cache/readiness
tests, strict app/Worker/tooling typechecks, production build, all 31 historical
provenance records, and 14 compiled TEST settings/persistence checks with zero
outbound requests. The actual position editor passes 20 desktop/narrow-screen
checks, including revision conflicts, uncertain saves and site-context recovery.

Ten native executions use pinned Prebid 11.11.0 and 11.34.0: eight full lifecycles
cover readable/minified scripts, cache on/off, initial and refresh auctions,
desktop-to-mobile changes and the shipped uncounted A/B loader. Two additional
mobile-start executions cover physical TakeOver, Sticky and regular slots.
Independent review rehashed package files and examined 272 actual OpenX/PubMatic
serialized POSTs and 146 native GPT GAM requests, all intercepted locally. These
counts describe test observations, not production traffic.

Wire controls verify raw comma-MCM paths and explicit native MCM normalization,
publisher GPID/FPD, GAM adserver metadata, shared/new TIDs, activity denial, custom
and disabled/default-disabled GPID behavior, placement-safe cache and A/B GAM
labels. The new compiler admits well-formed MCM paths through its own narrow
copy/AST adaptation; the frozen older validator is unchanged.

Two owned slots sharing a path are not expressible in the existing generator.
Native evidence therefore covers a late foreign duplicate and stable owned GPID;
pure helper tests cover two compiled duplicate plans. Publisher FPD is introduced
through a native request event in wire tests; separate helper tests verify
precedence when it exists before decoration.

Two additional native controls verify a completed GDPR-true refusal with a
valid synthetic TCF string. A new ready consent epoch clears the prior cache;
native TCF enforcement blocks both bidders and stale bid targeting. Contextual
GAM serving follows native policy rather than a blanket no-ad assumption.

A separate initial mobile/minified control uses the actual checked-in 15-module
Tanjug 11.34.0 build without `gptPreAuction`: eight serialized SSP POSTs and five
GAM requests prove the fallback placement fields, including physical TakeOver.
Its vendor byte hash is verified; no upstream git attestation is invented.

Independent QA approved the exact runtime source above. Final integration CI and
promotion receipts are recorded in the pull request.

An intercepted request does not establish SSP server acceptance or revenue
improvement. Publisher rollout and a real GAM report remain separate operations.
