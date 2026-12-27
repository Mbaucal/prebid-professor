# Managed display integration: HTML and React

This is the shared lifecycle contract for managed HTML and React integrations.
Use an explicitly supported script version and the integration kit saved in its
ZIP. This contract is not an API provided by earlier unmanaged scripts.

## Scope

HTML and React use the same runtime and lifecycle contract. React owns the DOM
and application state; the runtime owns GPT slot creation, requests and refresh.
GPT and ads.js load once per document. A route change never reloads the wrapper.

The 3.34.x pilot supports ordinary GAM/AdX display positions. The full 3.35.x
engine also supports configured Prebid/cache and existing special formats. For
the current full-engine corrections and staging checks, see
[the 3.35.4 integration update](react-3354-integration-update.md). An enabled
unsupported setting must stop generation with a useful message; it must not
be silently discarded. Existing runtime versions and saved packages stay intact.

The integration is reusable for any supported React site. The publisher supplies
its router context and business signals; the saved site configuration supplies
GAM paths, sizes, bidder/account IDs and SChain. No client domain, membership
model or CMS endpoint is hardcoded into the integration.

## Public lifecycle contract

The generated script exposes `window.adRuntime` with protocol
`managed-display-v1`. Its methods are:

- `beginPage({key, keywords, signalsReady})`: establishes a new local page
  generation and returns an opaque page handle. Signals default to not ready.
- `setSignals(pageHandle, {keywords, signalsReady})`: replaces the complete
  managed keyword snapshot for that page. An obsolete page handle cannot update
  the current page. Updating signals does not create a new page generation.
- `registerSlot(pageHandle, {id, element})`: registers a configured position and
  that specific DOM element, returning an opaque slot handle.
- `disposeSlot(slotHandle)`: removes only the instance represented by the
  handle. An old React cleanup cannot destroy a newer instance with the same ID.
- `disposePage(pageHandle)`: removes that page generation's owned resources.
- `inspect()`: returns bounded diagnostic state without retaining arbitrary
  historical page, DOM or request objects.

Page keys identify local application transitions. They are not automatically
sent as GAM targeting or collected by a separate service. Do not put user
identifiers, emails or private URL parameters in example keys or diagnostics.

Registration is idempotent for the same live element. A different element may
reuse an ID only after the old instance is disposed. Duplicate DOM IDs and
unknown configured positions are rejected explicitly. Every deferred callback
and the final native request boundary checks the current page, slot generation
and actual DOM element. A response to an already sent HTTP request may arrive;
it must not mutate a replacement instance.

## React application signals

Applications can expose their own policy as three states: pending, promo and
normal. These are example application values, not a required membership model.
The wrapper does not determine account age or identify new users.

The generated React provider accepts `runtimeUrl`, `pageKey`, `keywords` and
`signalsReady`; the slot component registers and disposes its own DOM element.
For a Prebid-enabled package, also pass its generated `prebidUrl` and
`prebidVersion` pair to that same provider. Use the matching values and loading
example from the saved ZIP, never a build or partner IDs from another site.
GAM/AdX-only packages omit both Prebid props. The following example is GAM-only:

```tsx
const [adPolicy, setAdPolicy] = useState<'pending' | 'promo' | 'normal'>('pending');

// The host application sets this from its existing account/business state.
// There is no assumed production endpoint or automatic new-user detector.

return (
  <AdRuntimeProvider
    runtimeUrl={approvedAdsUrl}
    pageKey={routeKey}
    signalsReady={adPolicy !== 'pending'}
    keywords={{ category: 'Home', pageType: 'home', ad_mode: adPolicy === 'promo' ? 'promo' : 'normal' }}
    onError={(error) => console.error('Ad runtime', error)}
  >
    <AdSlot id={configuredPositionId} />
  </AdRuntimeProvider>
);
```

While `signalsReady` is false, there is no initial or automatic GAM request.
Readiness is independent of CMP permission: both required conditions must hold.
A timeout grants neither. The publisher can choose any permitted key/value
pair, such as `ad_mode=promo`; there is no fixed `Member` field.

The GAM network still needs the matching inventory exclusions and self-promo
campaign targeting before a live rollout. Sending a keyword does not create
these GAM settings. Promo requests remain GAM requests; this is not a global
advertising-off mode. Signal changes apply to subsequent eligible requests and
do not forcibly replace a creative that is already visible.

## Package choices

The existing Generate flow offers HTML, React, or both integration examples for
this version. The chosen format is saved with the package; generating it does
not overwrite the publisher's configuration. The canonical runtime is identical
across formats. The guides explain which one installation method to use, the
approved script order, and how to provide ready application signals.

The React example must be safe for server rendering and StrictMode. It must not
read `window` during server rendering, re-load scripts on navigation, register
before a page handle exists, or leave an obsolete async load callback active.
Router-specific recipes pass a page key into the same provider; they do not
change the runtime API. HTML performs the equivalent explicit registration
after its elements and initial signals are ready.

## Reporting and verification

`aq_page_request=first` retains its current at-most-once-per-document semantics.
A virtual React navigation is not automatically a new document or a counted
page view. The lifecycle does not reset an A/B assignment or existing
`Variant`/`VersionId` values. No paid page counter is introduced.

Acceptance includes real pinned GPT with intercepted GAM responses; readable
and minified programs; pending consent and signals; route A to B to A; same-ID
remount and obsolete cleanup; actual target-setting reentry; queued GPT;
responsive sizes; lazy and refresh disposal; and 100 navigation cycles with
bounded ownership. A development StrictMode probe must not produce two initial
wire requests, while a legitimate later remount remains a new eligible
instance. The final source pin needs its own native verification; a helper-only
test or a passing compilation does not establish React integration readiness.
