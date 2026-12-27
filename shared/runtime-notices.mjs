// Operator notices for exact registered releases, shared by the admin Script
// setup (src/site-workspace/runtime-notices.ts) and the TEST workspace Script
// version page (worker/test-workspace/runtime-selection-page.mjs). Display
// only: a noticed version stays selectable and savable, and release records,
// saved pins and generated packages are unchanged. Match by version and
// source checksum so a notice never moves to another build.
export const runtimeNotices = Object.freeze([Object.freeze({
  version: '3.41.4',
  runtimeSha256: '443c5fe1c87ae1931cbf14d4af25b4e59d66d38558de6fe58e7782902be1f2a8',
  optionSuffix: ' · Limited',
  warning: 'A position that becomes eligible during another position’s request check can lose its deferred discovery notification and remain unrequested. An Automatic BTF refresh that is waiting to be sent when the tab is hidden or the position collapses can stop for the rest of the page view; 3.41.4 Preview2 fixes this. Keep existing packages unchanged and explicitly choose Preview2 for a new migration package.',
  alternative: Object.freeze({version: '3.41.4-preview.2', offers: 'the same optional-Prebid HTML profile with publisher container changes kept for slot discovery across request checks'}),
  excludeFromRecommendation: true,
}),Object.freeze({
  version: '3.41.3',
  runtimeSha256: '777ffc882dfc5c96c376a650ab804105879193a6f42a4d400537beda90f35bb5',
  optionSuffix: ' · Limited',
  warning: 'A first CMP that appears after GPT or a foreign Prebid library has loaded can hold all ad requests. An Automatic BTF refresh that is waiting to be sent when the tab is hidden or the position collapses can stop for the rest of the page view; 3.41.4 Preview2 fixes this. Keep existing packages unchanged and explicitly choose the corrected HTML Preview for a new migration package.',
  alternative: Object.freeze({version: '3.41.4-preview.2', offers: 'the same optional-Prebid HTML profile with authoritative late CMP startup recovery and the inherited Automatic BTF safeguards'}),
  excludeFromRecommendation: true,
}),Object.freeze({
  version: '3.41.2',
  runtimeSha256: 'a37c7575f64472ab5ad9bc1cf8efd5b3610415ce42a0ade68b704024d78155ef',
  optionSuffix: ' · Limited',
  warning: 'In GAM / AdX-only mode, Automatic BTF positions can remain unrequested while a container has no usable width or after it is replaced. If the CMP API first appears after GPT has loaded, 3.41.2 holds every ad request; in an emulated test page it sent none in 73 seconds. Keep existing packages unchanged and explicitly choose the corrected HTML Preview for a new package.',
  alternative: Object.freeze({version: '3.41.4-preview.2', offers: 'the same optional-Prebid HTML profile with Automatic BTF recovery for ordinary GAM / AdX-only positions'}),
  excludeFromRecommendation: true,
}),Object.freeze({
  version: '3.41.1',
  runtimeSha256: '985fef623422468eedefe4fced6a322b4555b2485678a5fac6d18f85311eabfa',
  optionSuffix: ' · Limited',
  warning: 'Automatic BTF positions can stop requesting after container replacement. With Prebid enabled, a valid bid arriving after the wrapper deadline can lose its GAM targeting. Keep existing packages unchanged and explicitly choose the corrected HTML Preview for a new package.',
  alternative: Object.freeze({version: '3.41.4-preview.2', offers: 'the same optional-Prebid HTML profile with automatic BTF recovery and late-bid targeting safeguards'}),
  excludeFromRecommendation: true,
}),Object.freeze({
  version: '3.41.0',
  runtimeSha256: '4b7c8b33f0f094d30add785ab614c9a55cb56d1728ed57f6c39f3025c869dc59',
  optionSuffix: ' · Limited',
  warning: 'Without a saved lazy rule, Automatic BTF positions can remain unrequested. Later container replacement and late Prebid bids also need the corrected HTML profile. Keep existing packages unchanged and explicitly choose the corrected Preview for a new package.',
  alternative: Object.freeze({version: '3.41.4-preview.2', offers: 'the same optional-Prebid HTML profile with automatic BTF initial loading, recovery and late-bid targeting safeguards'}),
  excludeFromRecommendation: true,
}),Object.freeze({
  version: '3.35.3',
  runtimeSha256: '90c0dc17699210254fa3b779b6191263ab9361615ab5e543c6417c7d8e6754e9',
  optionSuffix: ' · Limited',
  warning: 'Positions inside CSS-hidden containers can request demand before their layout becomes visible. The CMP-wait label can under-report the wait, and status callbacks can repeat without a state change. Choose the corrected full managed version for new integrations.',
  alternative: Object.freeze({version: '3.35.4', offers: 'the same full engine with hidden-position demand blocked, CMP-wait timing retained and status change notifications deduplicated'}),
  excludeFromRecommendation: true,
}),Object.freeze({
  version: '3.35.2',
  runtimeSha256: '52f29d105a6c565b87fff341c5213734f3b67d004e0269920cd66e566bf12e6b',
  optionSuffix: ' · Limited',
  warning: 'Without an in-page display position, document-owned TakeOver and Interstitial requests can stay pending because GPT services are not enabled. Choose the corrected full managed version for document-only integrations.',
  alternative: Object.freeze({version: '3.35.4', offers: 'the same full engine with document-only GPT initialization and the earlier request-ownership fixes'}),
  excludeFromRecommendation: true,
}),Object.freeze({
  version: '3.35.1',
  runtimeSha256: 'efb2efc39a1c573c3e9b58e0026d827d758b2a1a441ca88b601689926109aa2c',
  optionSuffix: ' · Limited',
  warning: 'If GPT is still waiting for its own CMP callback after the wrapper is ready, the same slot can be submitted repeatedly before GPT acknowledges its first request. Choose the corrected full managed version for new integrations.',
  alternative: Object.freeze({version: '3.35.4', offers: 'the same full engine with queued GPT requests kept pending until acknowledgement'}),
  excludeFromRecommendation: true,
}),Object.freeze({
  version: '3.35.0',
  runtimeSha256: 'c7497e130ef9a1b527df608b40e27ad1e5b3676e5108544d021d4c28b1421d6c',
  optionSuffix: ' · Earlier full React',
  warning: 'With a matching promo rule and refresh allowed, completed Prebid bypass operations can remain in memory. Cancellation during an asynchronous readiness wait can leave the slot pending. The same slot can also be submitted repeatedly while GPT waits for its own CMP callback. Choose the corrected full managed version for new integrations.',
  alternative: Object.freeze({version: '3.35.4', offers: 'the same full engine with completed and cancelled operations retired and queued GPT requests kept pending until acknowledgement'}),
  excludeFromRecommendation: true,
}),Object.freeze({
  version: '3.34.0',
  runtimeSha256: 'e8715975f39106d2877826c6c53e3a0bd9df0364fb2a3a2157777d836f921edd',
  optionSuffix: ' · Earlier React pilot',
  warning: 'The original managed display pilot can lose early HTML business signals, stop when a configured position is absent, count hidden-tab time toward refresh, or collide with IDs retained by React Activity. Select the corrected managed display version explicitly for a new integration.',
  alternative: Object.freeze({version: '3.34.1', offers: 'the managed GAM display lifecycle fixes and waiting diagnostics'}),
  excludeFromRecommendation: true,
}),Object.freeze({
  version: '3.22.0',
  runtimeSha256: '1aa3c8ad0dcc1c94fddf6d50b0a7b3073a524dee4750563277fd5c6d22525268',
  // Keep it short: the narrowest select is Script setup inside Releases at
  // 390 px, with 244 px of text room. "3.22.0 · No 3.21.1+ fixes" measures
  // 223 px at 600 16px in DejaVu Sans, which the admin font stack falls back
  // to on Linux without Inter (stock Ubuntu and the CI runner), and 184 px in
  // Inter.
  optionSuffix: ' · No 3.21.1+ fixes',
  warning: '3.22.0 adds bidder rules but is built on 3.21.0. It does not have the 3.21.1 and 3.21.2 fixes for page and category size maps when no key-value mapping sets a size map, contextual signals with existing Prebid RTD providers, and the TakeOver frequency cap and debug storage before CMP consent.',
  // The newest patch of the 3.22 line: 3.22.2 keeps everything 3.22.1 has.
  alternative: Object.freeze({ version: '3.22.2', offers: 'bidder rules with these fixes' }),
}),Object.freeze({
  version: '3.23.0',
  runtimeSha256: 'c2b9e027f2bd263c17b3f0d81b701120b29bde23efeaa3efd81ad2163f47c224',
  optionSuffix: ' · Earlier bid cache',
  warning: '3.23.0 adds bid caching on the 3.21.2 base. It does not include bidder accounts or bidder rules, the lazy initial-auction correction, or the newer checks that prevent cached bids from bypassing a bidder activity restriction or a raised price floor.',
  alternative: Object.freeze({ version: '3.25.1', offers: 'bid caching, bidder accounts and rules with these safeguards and the cache history and expiry fixes' }),
  excludeFromRecommendation: true,
}),Object.freeze({
  version: '3.24.0',
  runtimeSha256: '6a897977487d60d69165fd574a468db5cf3a7269b87868ae3dd794b66ea0bc48',
  optionSuffix: ' · Limited',
  warning: 'With bid caching enabled, 3.24.0 can stop reusing bids for the rest of a long page visit after its decision history fills or a bid expires during targeting. Fresh auctions continue, but the intended cache benefit is reduced.',
  alternative: Object.freeze({ version: '3.25.1', offers: 'the cache history and expiry fixes' }),
  excludeFromRecommendation: true,
}),Object.freeze({
  version: '3.25.0',
  runtimeSha256: '64d6cf24556be4ed895203effaa4989c8ef44b7a182a553bc3cd252ef99dc250',
  optionSuffix: ' · Limited',
  warning: 'With bid caching enabled, 3.25.0 can stop reusing bids for the rest of a long page visit after its decision history fills or a bid expires during targeting. Fresh auctions continue, but the intended cache benefit is reduced.',
  alternative: Object.freeze({ version: '3.25.1', offers: 'the cache history and expiry fixes' }),
  excludeFromRecommendation: true,
})]);

/** Recommendation is operator metadata, separate from immutable release channels. */
export function recommendedRuntimeRelease(history) {
  return history.find(release => release.channel === 'stable' && !runtimeNotices.some(notice =>
    notice.excludeFromRecommendation === true && notice.version === release.version && notice.runtimeSha256 === release.codeSha256));
}
