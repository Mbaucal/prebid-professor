# Managed display feedback native profile

This separate Prebid 11.34.0 build provides the `ad-viewability-2` contract for the explicitly selected managed wrapper. Its owner retires exact GPT slot objects through `retireSlots(slots)`, preserves unrelated slots, and supports suspension and resumption of retained documents. A retired object cannot be re-admitted as a new position.

The complete 30-module production profile, upstream commit, lockfile, observer patch and native TCF/activity enforcement match the earlier reviewed display-feedback build. The new engine and executable bytes have their own recorded hashes. Existing native artifacts remain unchanged. Optional tracking pixels retain the existing separate opt-in. Suspension, timeout and resume never grant consent.

The stock modern banner renderer is supported. Unknown legacy/custom/video/native/SafeFrame feedback is skipped. The build does not enable feedback on a publisher by itself; the selected wrapper and checked native artifact must agree.

Rebuild into a fresh generated directory:

`node scripts/build-prebid-viewability-managed.mjs --modules vendor/prebid/ad-viewability-managed-11.34.0-2/prebid-config.json --build-date 2026-12-11`

The build script verifies pinned upstream and dependency receipts, canonical committed inputs, native patch hashes and exact module selection. `manifest.json` records the resulting executable and renderer hashes. `verification.json` covers build/static checks only; independent browser results are separate. No publisher activation, SSP acceptance or revenue result is claimed.
