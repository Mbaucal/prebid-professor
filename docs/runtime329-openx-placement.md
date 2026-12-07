# 3.29 placement signals — MBA-479 / MBA-107

This candidate adds placement and auction metadata to the combined 3.28 runtime.
It requires an explicit new script selection. Existing site pins, saved packages,
partner account IDs, SChain and old runtime source closures remain unchanged.

## Operator settings

Use the existing **Display and loading** position editor. Ad position describes
the physical placement, not measured viewability or eligibility for refresh.
The default is **Unknown (0)**. Optional desktop, tablet and mobile overrides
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

`enableTIDs: true` already existed. The new setting is `consistentTIDs: true`:
native Prebid supplies a permitted shared transaction ID within an auction and
a new one for the next auction. Privacy/activity restrictions remain effective.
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

The candidate is under verification. Record exact source and integration
commits, generated package hashes, native wire results and independent QA before
promotion. Configuration presence alone is not serialized-request proof.

The planned native checks use pinned Prebid 11.11.0 and 11.34.0, complete readable
and minified scripts, cache on/off, initial and refresh auctions, device changes,
special placements and the existing uncounted A/B flow. OpenX and another real
adapter serialize requests that are intercepted before external transmission.
Focused controls cover explicit/custom/disabled GPID behavior, consent and
`transmitTid` restrictions. UI checks cover desktop/narrow screens and save,
conflict, uncertain-save and recovery behavior.

An intercepted request does not establish SSP server acceptance or revenue
improvement. Publisher rollout and a real GAM report remain separate operations.
