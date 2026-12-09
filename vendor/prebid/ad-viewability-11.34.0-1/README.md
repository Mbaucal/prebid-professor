# Explicit native display feedback build

This is a separate Prebid 11.34.0 candidate for the optional runtime 3.31 display-viewability feature. It does not select a publisher build or enable feedback on a site. Existing releases and saved packages keep their bytes.

The complete 30-module profile includes the existing identity, TCF, contextual, floors, currency, GPID, supply-chain and video modules plus the checked display bidder adapters. It is a bounded profile, not a universal build. Enabling feedback also requires that the selected site's entire required module set fits the actual selected artifact. Older Prebid pins are never upgraded implicitly. The actual 11.34 Adform module is `adfBidAdapter`.

`manifest.json` records the exact upstream commit and lock, committed integration inputs, full module list, composed observer-lifecycle and native-feedback patches, compiled renderer hashes and executable checksum. The synthetic audit module is absent from this production file; the separately flagged audit sibling is test-only and never eligible for approval.

The module installs a frozen `pbjs.adViewability` ownership protocol. It adds no viewability listeners, callbacks, pixels or billing while there is no runtime owner. The source patch adds an undefined optional utility property on that OFF path; existing rendering and the observer-lifecycle repair continue normally. The owner starts tracking before the first owned GAM request. Unknown or conflicting slot history, identity, consent, native render instance or document lifetime skips feedback while ad delivery continues.

The initial supported signal scope is client-side banner bids using the pinned modern display renderer in a same-origin GAM wrapper. SafeFrame/null documents, custom/legacy renderers, native/video formats, S2S and unproven alternate bidder recipients skip feedback. Their normal ad delivery remains available. A reused bid object cannot be admitted to a later request. Delayed native render callbacks therefore cannot acquire a new request identity. A previously rendered but unviewed slot also remains ambiguous across refresh and is skipped conservatively.

The exact native renderer creates a private child-frame receipt before native render success. Structural replacement, wrapper navigation, child `src`/`srcdoc` changes and owner/ancestor moves invalidate proof, including same-task mutations drained synchronously before feedback. This identifies the native render instance; it does not authenticate semantic pixels, arbitrary canvas/shadow/CSSOM changes or hostile code in the same origin.

A read-only guard in the pinned native TCF module requires enforcement to remain installed, including after native uninstall. Optional feedback requires known current native GDPR scope matching the runtime's canonical CMP epoch. GDPR applies: exact registered bidder/alias or explicit publisher GVL mapping, native TCF purpose 7 and the global native activity policy must all allow. GDPR does not apply: the exact bidder must still be registered and native policy must allow. Unknown scope skips feedback. The direct TCF check intentionally remains stricter than a higher-priority global activity allow override; it affects optional feedback only.

Viewability tracker pixels default OFF at the sender path. Adapter callback delegation and native deferred billing remain separate native operations, guarded again after synchronous callbacks. Native billing keeps its own bid-object deduplication; the module never changes billing flags. Diagnostics distinguish the local event, available callback delegation, tracker enablement and deferred billing delegation. They do not establish SSP acceptance or revenue impact.

Reproduce in an isolated checkout with the checked repository lock installed:

```sh
npm_config_cache=/workspace/.cache/npm node scripts/build-prebid-viewability401.mjs \
  --modules shared/bid-viewability/display-profile.json \
  --out .generated/viewability401-rebuild \
  --build-date 2026-12-09
```

The builder refuses an overwritten artifact, uncommitted canonical input, unexpected upstream source, conflicting stock viewability module, synthetic production module or mismatched installation receipt. The reviewed build date changes only the upstream comment banner; executable-body identity is recorded separately. New profiles can be built explicitly, but their bytes remain unsupported until separately reviewed and registered in the exact-hash checker.
