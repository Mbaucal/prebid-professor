# ID5 hashed email readiness

Audit date: 5 December 2026. Audited MAIN: `f7644a2fa8b9293c373cabb4248ee3e77dae8435`.
Related work: [MBA-108](https://linear.app/mbaucal/issue/MBA-108) and [MBA-478](https://linear.app/mbaucal/issue/MBA-478).

**The existing ID5 integration is present. A mutable publisher handoff for hashed email is not implemented or approved by this audit.** This documentation changes no runtime, settings, generated package or publisher deployment.

## Existing integration and vendor confirmation

The user supplied an ID5 email confirming that ID5 is live through Prebid and appears correctly implemented. The vendor recommends hashed email signals where available for registered visitors. This is user-provided vendor confirmation, not a live verification performed in this audit and not proof of higher revenue. The account activation message concerns the administrative account; its contact address must never be supplied as every visitor's identity.

MAIN has an ID5 preset, partner configuration and native `userSync` generation. Its generic `params JSON` editor can accept a static `pd` string. Such a value is copied into the saved configuration and generated scripts; it is not a per-visitor integration. Do not enter visitor emails, hashes or partner-data strings in that editor. Existing records and frozen packages were not changed.

The remaining identity-flow and demand-contribution acceptance in MBA-108 is separate from the vendor's confirmation. This audit does not establish publisher-specific live SSP acceptance, match-rate lift or revenue lift.

## Supported signal format

[ID5's partner-data instructions](https://wiki.id5.io/docs/passing-partner-data-to-id5) specify normalized SHA256 email represented by key `1`, with the complete query-string-style partner data encoded as URL-safe base64 and supplied through `params.pd`. Unavailable signals are omitted. Signals require the applicable permission; possession of a hash is not permission.

[The Prebid ID5 module contract](https://docs.prebid.org/dev-docs/modules/userid-submodules/id5.html) accepts a string `params.pd`. [The selective refresh API](https://docs.prebid.org/dev-docs/publisher-api-reference/refreshUserIds.html) can refresh only `id5Id`. Neither contract offers cancellation of an already running ID5 flow. Changing `params.pd` alone does not guarantee a new identity request because the existing ID5 cache can be used.

A proposed handoff should accept an already normalized and hashed visitor value from the publisher. It should not accept raw email, an executable admin field or a configurable collection endpoint. Hashes remain identity data; base64 is transport encoding, not encryption.

## Isolated reproduction

The checked-in [sanitized evidence](id5-hem-proof-20261205.json) records observations and assertions without any email, HEM, encoded partner-data value, visitor ID or integration ID.

The browser checks used native Prebid **11.34.0**, source commit `195e0c6069928ed906bde550cb4e4183d1dc8474`, build SHA256 `5fe83e3e306040e4f33c7f6ce43f95a0d243772af7b60be6383043c6489a20d6`. The current CDN module fetched for the audit was **ID5 1.0.104**, SHA256 `78c814feffc4de97ff92a993c2f5d4ba0892f803ca507c58f75d5732e8a0fd60`. Its bytes were served locally; identity, telemetry and demand traffic were intercepted. The CDN URL is mutable: these results describe those exact bytes, not every future version. No CDN code is included in this change.

The regular native ID5 flow passed eight checks: initial delivery, configuration-only update behavior, selective refresh delivery, preservation of the other User ID module, expected request counts, omission of `pd` after logout refresh, no unexpected outgoing requests, and correct encoding of the updated synthetic signal. That result alone is insufficient for the recommended external-module integration.

The concrete external reproduction was:

1. Configure ID5 with a synthetic partner-data signal and the recommended `externalModuleUrl`. Complete initialization. The first identity batch has one entry with `pd`.
2. Clone the current `userSync` configuration, remove only ID5's `params.pd`, preserve the other modules and save it through `pbjs.setConfig`. Confirm the current configuration no longer has `pd`.
3. Await `pbjs.refreshUserIds({submoduleNames:['id5Id']})` and observe the next identity batch.
4. The **new** batch has two entries: the earlier integration with `pd` and the new integration without `pd`. The other User ID module remains available.

An independent reviewer reran this reproduction and passed five explicit assertions, including the repeated prior-signal entry in a new post-clear batch. This was not just an outstanding request finishing after logout. Serializing our own refresh calls did not remove the earlier external integration.

The inspected [external adapter source](https://github.com/id5io/id5-api.js/blob/f1b5c9d36d8d25e92ac8ebc3d52d50239b209eb7/src/id5PrebidModule.js) creates a multiplexing instance for each invocation and resolves on ID availability, which can come from cache. The [multiplexing leader](https://github.com/id5io/id5-api.js/blob/f1b5c9d36d8d25e92ac8ebc3d52d50239b209eb7/packages/multiplexing/src/leader.js) retains follower data when building subsequent batches. A completed public Prebid refresh promise is therefore not evidence that the earlier external signal has been removed or that every underlying network operation has finished.

## Late responses and consent limits

Three additional controlled native scenarios established that:

- Clearing the current configuration while the ID5 configuration request is pending does not cancel the flow's captured partner data; that flow can send its fetch afterward.
- Overlapping selective refreshes can allow an older response arriving last to overwrite native ID5 storage.
- Revoking CMP consent while the configuration request is pending prevents the native accessor from exposing the ID5 EID, but does not cancel the earlier flow's captured-data fetch.

Do not equate clearing our input with canceling an in-flight operation or deleting ID5's server-side graph. Native Prebid consent and activity enforcement must remain authoritative. Unknown CMP scope and a timeout are not permission.

An epoch can prevent our own stale callback from scheduling another update. It cannot stop an opaque vendor callback from updating its storage or remove the external adapter's retained integrations. A timeout must not be used to start an overlapping retry while the earlier flow may still run. Do not silently replace the recommended external integration with native-only behavior or undocumented multiplexing flags to claim completion.

## Bounded alternative and completion criteria

A possible first implementation is **initial-only, document-scoped HEM**, disabled by default per site and available only in a newly selected runtime. It is a proposal, not an implemented capability:

- Before initial ID5 configuration, the publisher supplies that visitor's SHA256 email hash and the applicable permission. The existing CMP decision and native enforcement are still required. Missing, invalid or late data does not delay ads; ordinary ID5 continues without HEM where permitted.
- The publisher contract requires a full navigation to a new document for login, logout, account switch and relevant consent transitions, with the previous signal cleared before the new document initializes ads. Same-document update/clear must not be presented as supported. Navigation does not undo a request already sent or erase the vendor graph.
- If the publisher cannot provide that navigation contract, keep HEM disabled until a supported and verified vendor lifecycle mechanism can update or remove the earlier integration.
- Admin state stores only the enable setting and integration contract, never a visitor value. Identity values must not enter saved snapshots, ZIPs, GAM targeting, app logs or debug exports. Existing generic debug configuration snapshots need redaction before HEM is enabled; third-party debug output is a separate vendor behavior.
- A new version must preserve other User ID modules, existing consent policy, auction delay and normal ad delivery. It must not trigger extra ad auctions or wait for a late HEM.

Completion requires generated-output checks with the actual pinned native and external modules, independent consent/identity-transition and delayed-response checks, verification that artifacts/debug output contain no identity values, and an authorized publisher integration test. Full mutable handoff additionally requires proof that a clear/current-generation change cannot cause prior HEM reuse in future flows. That criterion currently fails with the audited external adapter. MBA-478 remains unfinished; no new runtime or production capability is delivered by these notes.

## Question for ID5 — unsent draft

> We use Prebid 11.34.0 with the recommended external ID5 module (audited version 1.0.104). After removing `params.pd` and awaiting a selective `id5Id` refresh, a new batch still includes the earlier multiplexing follower with its previous `pd`, alongside the new follower without it. What supported Prebid external-module API replaces or removes per-visitor partner data, including retained followers, for logout, account switching and consent changes without reloading? How can we confirm that future batches will no longer reuse the prior signal? If no such lifecycle API is supported, please confirm whether HEM must currently remain document-scoped, requiring full navigation on these transitions. Please specify the supported version and integration contract.

This is a draft question only. No message was sent to ID5.
