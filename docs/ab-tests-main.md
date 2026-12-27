# A/B tests for saved site versions (MBA-416)

The site's MAIN **Measurement** workspace offers **A/B tests** using built-in
saved packages. Source versions are kept in **Releases**. Give each generated
version a name, choose A and B, check compatibility and save an immutable
experiment. A defaults to the
current built-in production release recorded in Tessera. If that release is
missing or from another release format, choose a control explicitly;
Tessera does not infer what a separately hosted publisher page currently runs.
Ambiguous production records block preparation until the site releases are checked.

Compatibility checks verify complete saved package bytes, site identity, the
same Prebid file, GAM path, page layout and consent-related settings. The
summary reports other changes, including cache, bidders, refresh and script
versions. To measure cache alone, generate both versions with the same reviewed
runtime that supports bid caching, the same Prebid bytes and the same settings,
changing only cache OFF/ON. Check each site's effective bidder/account IDs,
device and position overrides, SChain, floors, refresh, timeout, consent, sizes
and CSS; a successful compatibility check alone does not certify a cache-only
comparison. Cache OFF must also disable positive position overrides. A new
auction still runs when a valid cached bid exists; the experiment does not
change that rule. Frozen 3.25.1 packages retain their
[diagnostic limits](bid-cache-3251.md#known-diagnostic-limits-in-the-frozen-version);
choose a reviewed runtime with the fixes required for the expected history.

For an isolated adaptive auction timeout comparison, generate **both arms with
script 3.26.0**, keep their other settings and Prebid build identical, and change
only the adaptive timeout policy. Check compatibility and each newly saved
test show the effective OFF/ON state and, when enabled, all local bounds and
adjustments in milliseconds. A script's adaptive-timeout capability does not
mean that its policy is enabled. Missing policies in older scripts mean OFF;
changed dormant values while OFF do not count as an effective policy difference.
Comparing 3.25.1 with 3.26.0 measures all changes between the script versions.
These admin summaries do not rewrite an earlier saved record, ZIP or identity.

## Manual delivery

Download **A/B ZIP** and upload every file unchanged as one Pages deployment.
The root `/ads.js` is the experiment loader; it serves the exact saved compact
scripts from `r/<release>/ads.js` with SRI. Both arms share the verified root
`prebid.js` when Prebid is enabled. The experiment keeps its own copies, so
deleting an original saved release does not remove its scripts.

Keep the approved CMP and GPT installation. A Prebid-enabled built-in package
requires its shared `prebid.js` before `/ads.js`; the experiment loader does not
load Prebid for the publisher. GAM-only packages do not need that file. Follow
the saved package's installation instructions. In particular, an older pilot
that loaded Prebid automatically needs an installation check before replacing
its loader. The existing URL can remain for an already compliant installation.

Set up reportable GAM keys `Variant` (`A`, `B`) and the exact identity key shown
by the saved package before collecting data. New built-in packages using the
**Version ID** flow use `VersionId`; earlier loaders can use `TestId`. Existing
saved packages are not relabelled. In **API integrations → Key-values**, select
the matching key and enter the exact saved Version ID values. Preview the
add-only plan: it reuses existing keys and values and creates only missing ones.
Identity values must be explicit; there are no invented sample values. Saving
or downloading an experiment itself does not write to GAM. The A/B panel supplies
the checklist and exact identity.

GAM report review does not require an additional page-count collector. Leave
**Count assigned page views** unchecked for an uncounted built-in Version ID
package, which uses loader **1.2.0** and has no collection endpoint or date window.
Counted loaders 1.4.0/1.4.1 are a separate explicit opt-in; choosing their higher
version number is not necessary for GAM key-value reporting. A loader version is
separate from the runtime version used by both ad scripts.

**Mark live** and **Mark stopped** record operator events only. They do not
publish, stop, switch channels or modify files on a publisher site. To stop a
manually deployed test, upload the exact approved control package at the same
URL, or restore its Pages deployment, and then record the stopped event.
Deleting a test hides it from the active list; its bytes and Version ID stay reserved.

The prior Tanjug library and its saved ZIPs remain available during this
transition. This change does not rewrite or retire them automatically.

## MAIN API boundary

`/api/publishers/<site>/ab-tests` mounts the shared experiment API after MAIN
administrator authentication and same-origin mutation checks. All package SQL,
manifest identities and R2 prefixes are scoped to that site. MAIN accepts saved
`builtin-release-*` versions; TEST draft IDs do not become MAIN sources.

- `GET /` lists experiments and verified saved-version metadata.
- `POST /check` verifies compatibility without writes.
- `POST /` saves once; repeating identical inputs returns the existing test.
- `GET /<abx>`, `/download` and `/record` read verified stored artifacts.
- `POST /<abx>/events` records live/stopped events.
- `DELETE /<abx>` and `PUT /<abx>` hide/restore with exact ID and ZIP confirmation.

Experiment files use create-only R2 writes with read-back checks. The record is
the final commit point. No operation here changes publisher settings, release
channels or active GAM entities. A storage error remains visible and can be
retried; it does not authorize replacement of uncertain existing bytes.

## Measurement and verification limits

Uncounted assignment is per document, without cookies or persistent storage.
`Variant` and the saved package's `VersionId` or legacy `TestId` describe the
assigned group. A B-to-A load fallback retains assigned B, so these
keys do not prove which script executed, which ad won or what revenue it earned.
The loader diagnostic exposes the actual script identity and fallback status.
QA overrides are unlabelled and do not count as measured assignment.

The uncounted built-in Version ID flow uses the separately registered loader
**1.2.0** (`reportingKey: "VersionId"` for API callers). Its eight-second slow-arm
deadline can request control A without retiring an otherwise eligible slow
candidate. The native startup guard lets only one candidate start and rejects
failed, excluded or superseded attempts. There are at most two script attempts;
if every eligible candidate fails, the loader does not request scripts forever.
Original-script packages use their separate 1.3.0 loader and cannot be made into
a clean cache-only built-in pair by changing a label. Earlier loader sources,
saved experiment bytes and identities remain unchanged.

Before startup, missing label prerequisites or conflicting reserved keys choose
control A without experiment attribution. Later conflicts exclude the page from
measurement while preserving the running script and unrelated publisher data.
Checks at GPT display/refresh cover page and slot targeting, including the
modern configuration API. Only labels owned by this experiment are removed;
publisher-owned reserved values are preserved. Inspect the loader diagnostic's
exclusion reason instead of interpreting these pages as measured B delivery.

Revenue comparison, all-assigned-pageview denominators, executed-versus-assigned
coverage, distribution checks and GAM report imports belong to MBA-58. A passing
compatibility check or `aq_bid_origin=cached` is not revenue evidence.

Automated verification uses local SQLite/R2, the MAIN Worker and panel, genuine
saved 3.25.1 packages, native Prebid, pinned browser/GPT assets and intercepted
synthetic demand. It covers desktop/mobile actions and loading/error recovery,
exact downloaded ZIPs, first/refresh/lazy labels, CMP waiting, SRI/CORS/CSP,
duplicate tags and load failures. It performs no live publisher activation,
paid ad traffic or GAM writes. The existing legacy A/B CI job remains separate;
new MAIN coverage runs in the parallel `generic-ab` job of the same workflow.
