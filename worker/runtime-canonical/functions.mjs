/** Executable Worker functions whose source text is embedded in generated code.
 *
 * Compilers write these functions into ads.js (or another served script) with
 * Function#toString or a template, and the generated code calls them by their
 * source names. A Worker bundler may rename a declaration or its locals
 * (esbuild: tesseraOverlayDevice2, key4; Rolldown: tesseraOverlayAllowed$1), so
 * the bundled function's own text is not the reviewed source.
 *
 * scripts/prepare-browser-canonical.mjs slices every listed declaration from
 * its source file into .generated/browser-canonical-source.mjs and checks the
 * slice against unbundled Function#toString. The installers give each listed
 * function an own toString that returns that text. Keys are repository paths;
 * every name must be an exported function declaration of that module.
 * tests/runtime/canonical-browser-text.test.mjs fails when a serialized
 * function is missing here.
 */

/** Installed by ./install.mjs, which every Worker entry imports. */
export const runtimeFunctions = {
  'worker/runtime-3414-preview2/browser-container.mjs': ['createContainerRecovery3414Preview2'],
  'worker/runtime-3414-preview2/browser-publisher-legacy.mjs': ['createPublisherIntegration3414Preview2'],
  'worker/runtime-3414-preview2/browser-publisher.mjs': ['createPublisher3414Preview2'],
  'worker/runtime-3414-preview2/browser-gam-lazy.mjs': ['createGamAutomaticLazy3414Preview2'],
  'worker/runtime-3414/browser-consent-lifecycle.mjs': ['createConsentLifecycle3414'],
  'worker/runtime-3413/browser-gam-lazy.mjs': ['createGamAutomaticLazy3413'],
  'worker/runtime-3412/browser-sdk-lease.mjs': ['createSdkLease3412'],
  'worker/runtime-3412/browser-identity.mjs': ['createNativeIdentity3412'],
  'worker/runtime-3412/browser-publisher.mjs': ['createPublisher3412'],
  'worker/runtime-3412/browser-operations.mjs': ['createAuctionOperations3412'],
  'worker/runtime-3412/browser-readiness.mjs': ['createReadiness3412'],
  'worker/runtime-3412/browser-bid-cache.mjs': ['createAdBidCache3412'],
  'worker/runtime-3412/native-adapters.mjs': ['createPlacement3412'],
  'worker/runtime-3412/browser-legacy-lazy.mjs': ['createAutomaticLazy3412'],
  'worker/runtime-3411/browser-sdk-lease.mjs': ['createSdkLease3411'],
  'worker/runtime-3411/browser-identity.mjs': ['createNativeIdentity3411'],
  'worker/runtime-3411/browser-publisher.mjs': ['createPublisher3411'],
  'worker/runtime-3411/browser-operations.mjs': ['createAuctionOperations3411'],
  'worker/runtime-3411/browser-readiness.mjs': ['createReadiness3411'],
  'worker/runtime-3411/browser-bid-cache.mjs': ['createAdBidCache3411'],
  'worker/runtime-3411/native-adapters.mjs': ['createPlacement3411'],
  'worker/runtime-341/browser-sdk-lease.mjs': ['createSdkLease341'],
  'worker/runtime-341/browser-identity.mjs': ['createNativeIdentity341'],
  'worker/runtime-341/browser-publisher.mjs': ['createPublisher341'],
  'worker/runtime-341/browser-operations.mjs': ['createAuctionOperations341'],
  'worker/runtime-341/browser-readiness.mjs': ['createReadiness341'],
  'worker/runtime-341/browser-bid-cache.mjs': ['createAdBidCache341'],
  'worker/runtime-341/native-adapters.mjs': ['createPlacement341'],
  'worker/runtime-339/browser-container.mjs': ['createContainerRecovery'],
  'worker/runtime-339/browser-layout.mjs': ['createLayoutReadiness'],
  'worker/runtime-339/browser-publisher.mjs': ['readPublisherKeywords'],
  'worker/runtime-338/browser-readiness.mjs': ['createConsentLifecycle'],
  'worker/runtime-3374/browser-container.mjs': ['createContainerRecovery'],
  'worker/runtime-3374/browser-layout.mjs': ['createLayoutReadiness'],
  'worker/runtime-3373/browser-layout.mjs': ['createNovostiReadiness'],
  'worker/runtime-337/browser-publisher.mjs': ['createPublisherIntegration'],
  'worker/runtime-3371/snapshot.mjs': ['escapePublisherDomId'],
  'worker/runtime-335/browser-lifecycle.mjs': ['createAdLifecycle'],
  'worker/runtime-next/browser-functions.mjs': ['tesseraOverlayDevice', 'tesseraOverlayAllowed', 'tesseraRecordOverlayView',
    'tesseraStopOverlayAuction', 'tesseraRequestOverlay', 'tesseraConfirmOverlayRender', 'tesseraLazyRule', 'tesseraWireConfiguredLazy'],
  'worker/runtime-3211/browser-storage.mjs': ['createConsentStorage', 'resolveTakeOverCap', 'init', 'initTakeOver',
    'tesseraOverlayAllowed', 'tesseraRecordOverlayView'],
  'shared/geo-country.mjs': ['normalizeCountry', 'createCountrySignal'],
};

/** Installed by ./install-app.mjs for the production Worker (wrangler.jsonc) only:
 * named-script experiments that worker/site-runtime/script-library.mjs saves.
 * They import node:assert, which the TEST workspace Worker does not provide. */
export const appFunctions = {
  'worker/experiments/static-aa-v1.mjs': ['bootStaticAA'],
  'worker/experiments/cmp-aa-v1.mjs': ['waitForCmpEntry'],
  'worker/experiments/configurable-cache-v1.mjs': ['configuredCacheLoader'],
  'worker/runtime-cache/full-lifecycle-v1.mjs': ['createFullCacheLifecycle'],
  'worker/runtime-cache/full-policy-v1.mjs': ['createFullBidCachePolicy'],
  'worker/runtime-cache/consent-epoch.mjs': ['createConsentEpoch'],
  'worker/runtime-cache/position-policy-v2.mjs': ['createPositionBidCachePolicy'],
};

/** Installed by ./install-test-workspace.mjs for the TEST workspace Worker only:
 * the Prebid settings page script. */
export const testWorkspaceFunctions = {
  'worker/test-workspace/prebid-versions.mjs': ['fetchPrebidVersions'],
};
