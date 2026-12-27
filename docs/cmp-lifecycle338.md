# CMP lifecycle and safe recovery (MBA-190)

3.38.0 (GAM / AdX only), 3.38.1 (managed HTML/React) and 3.38.2 (standard
HTML with optional Prebid) are internal CMP dependency profiles. MAIN offers
the combined **3.39.0 Preview for GAM / AdX display and Sticky**, including
Branding layout and articleTags controls. It does not offer the three 3.38.x
profiles for new packages; immutable archive readers retain them. Prebid and
managed React are outside the public 3.39.0 profile. Standard HTML retains
automatic container discovery. CMP behavior is shared across
publishers and site identities. The site selects its behavior in **Supply chain
& consent**; saving settings does not select a script or change an active release.
Historical runtime sources, release entries and saved package bytes stay frozen.

## Operator choices

- **Use selected script default** keeps earlier scripts' behavior. All three new
  dependency profiles and the combined 3.39.0 profile default to safe recovery.
- **Recover when safe** discovers a late CMP and follows an API replacement while
  no native consumer has been released. It never reloads or reinjects a CMP.
- **Monitor and wait** observes the original API and continues accepting its late
  genuine decisions. An API replacement requires a page reload.

The 30-second threshold is diagnostic. Repeated loading callbacks do not restart
it. A visible consent dialog means the visitor is still choosing; it is not a
loading failure. Missing API, no response, unknown scope, loading, error,
decision-ready and reload-required remain distinct conditions.

## Dispatch contract

Only actual successful CMP decisions enter the existing readiness flow. Accept
and Reject are both completed decisions; native Prebid and GPT still enforce the
real permissions. A successful `gdprApplies:false` remains the existing non-GDPR
path. Missing scope, elapsed time and country guesses never create that signal.

API identity is checked synchronously at queued work, bid-return, targeting and
dispatch boundaries as well as by polling. Old callbacks cannot restore readiness
after an identity change. Epoch invalidation discards old bids and targeting.
Registration retries and retained diagnostics are bounded. Listener removal uses
the API that created its listener, when its ID is known.

The standard TCF startup replaces its stub API and replays queued calls. A safe
startup handoff therefore needs an initial stub observed before native libraries
start, matching genuine decisions from the transferred and current listeners,
and a deferred final identity check. It does not infer consent from a ping.
An already initialized native library has unknown prior consent state; a later
stub cannot establish that this library discarded an earlier decision.

Load the approved CMP stub first, then this wrapper synchronously, then GPT and
Prebid. Putting a deferred wrapper tag before an asynchronous GPT tag does not
guarantee that order. The managed integration loader must enforce the same
sequence. This is an integration prerequisite for initial stub replacement,
not an automatic publisher-site change.

Saved-package HTML and React previews use the same wrapper-first order for these
exact source pins. The React preview recognizes a separate code-owned CMP helper
profile; it does not substitute a newer helper for an old saved package.

The existing A/B loader initializes GPT before loading its chosen wrapper. New
CMP profiles therefore refuse A/B bundle generation with a compatibility error.
Use the direct HTML or managed integration package for this Preview. A/B support
needs a separately versioned loader with the required startup order.

Once a completed decision or native consumer has been released, an API identity change holds subsequent
wrapper work and reports `reload-required`. Prebid and GPT can retain their own
listeners and cached decisions. Calling `setConfig` again does not establish that
both libraries discarded those decisions. The wrapper does not patch global
`__tcfapi`, manufacture consent, delete the visitor's choices or claim to control
requests from third-party scripts outside its owned path.

The Debug consent command includes the bounded lifecycle snapshot without raw TC
strings. A snapshot is an observation, not a request to the CMP or an ad auction.

## Serving fallback decision

The implemented fallback is to continue waiting for an authoritative decision.
A universal automatic Limited Ads or regional fallback has not been established.
Such a mode needs a supported publisher/CMP startup contract and proof through the
actual native request. It must not be represented by a timer, NPA setting or
synthetic `gdprApplies:false`.

Official documentation checked 19 December 2026:

- [Prebid CMP guidance](https://docs.prebid.org/dev-docs/cmp-best-practices.html)
  recommends loading the CMP stub before Prebid and identifies integration-specific
  behavior rather than one universal CMP integration.
- [Prebid TCF module](https://docs.prebid.org/dev-docs/modules/consentManagementTcf.html)
  describes native consent management. Features in current documentation must be
  checked against the actual pinned Prebid build.
- [GPT limited ads](https://developers.google.com/publisher-tag/samples/display-limited-ad)
  requires its dedicated GPT URL for manual limited-ad control; the standard URL
  ignores that manual setting. This is not proof that an already stalled CMP can
  be recovered.
- [IAB TCF CMP API](https://github.com/InteractiveAdvertisingBureau/GDPR-Transparency-and-Consent-Framework/blob/master/TCFv2/IAB%20Tech%20Lab%20-%20CMP%20API%20v2.md)
  defines the stub replacement and FIFO queue replay contract. Function identity
  replacement alone is not proof of a fault.

Marko confirmed Alo.rs uses consentmanager as the first concrete example. The
runtime has no Alo/domain/provider condition. consentmanager exposes the same
public [TCF API](https://www.consentmanager.net/en/help/developer-reference/javascript-api/)
and [startup events](https://www.consentmanager.net/en/help/developer-reference/cmp-events/).
Its public documentation distinguishes initialization, settings and actual
consent. No universal restart command was established from that documentation.

## Verification boundaries

Deterministic lifecycle tests, generated-script checks and browser/native tests
must distinguish simulated CMP/demand from real Prebid/GPT library behavior.
Synthetic successful dispatch is not evidence of publisher fill, campaign
matching, buyer acceptance or revenue. TEST hosting and production promotion are
separate steps. Active publisher configurations are not changed by this work.

## Delivery status

This section preserves the original 3.38.x dependency qualification context.
The combined public 3.39.0 delivery is tracked in MBA-501 / PR #277, with TEST
carries in PR #278, #279 and #280. Its release evidence distinguishes local,
CI, authenticated hosted original-ZIP and production observations. A TEST
stored candidate is not relabeled as a complete production release.

The three source pins share the exact source commit recorded in the registry
and checksum `180aedd8bda981d8d167f2db7123e3d76877e120ae087a87459f53e7099c625a`.
Its 405-file source declaration is literal data, verified from Git without
executing recorded code. The source commit retains the original 51 release
records; registration prepends the three Preview records. Converting the new
manifest declaration to literal data left all 16 qualified readable/minified
programs byte-for-byte unchanged. Existing frozen source and release checks
continue to apply.

The existing TEST branch (`bdc0c77d`) predates the new parent runtimes. Comparing
the three parent preparation closures against that exact tree finds 168 existing
inputs unchanged and 230 missing inputs. Importing these dependencies and wiring
the consent panel/API into the separate TEST shell needs a reviewed carry;
silently replacing that branch or its isolated defaults is outside this change.
TEST acceptance remains a prerequisite for production promotion.
