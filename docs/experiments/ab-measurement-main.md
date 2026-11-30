# Review GAM results for a saved A/B test

Open **Publishers → publisher → site → Measurement**. This workspace shows
saved A/B tests directly, with their TestId, both source scripts, saved loader
version and download actions. Open **Review GAM report** on a test to prepare
and review its report in the same page. A saved test or a live mark does not
prove which ZIP is deployed.

**Earlier A/B tests** lists the original named tests, configurable pilot packages
and accepted A/A baseline where available. Original ZIP downloads are verified;
no files are converted. Older standalone scripts have no A/B labels, while older
tests may carry only Variant. These records cannot acquire TestId or new
instrumentation retroactively, and are not generic source packages.

To prepare a new test without leaving Measurement:

1. Open **Save a script version**. When no source versions exist this opens
   automatically. Choose the **Script version** and mode, then explicitly save
   the setup. This changes the future generator configuration; deployed files
   remain unchanged. Missing Prebid setup can be completed in the inline
   **Prebid.js setup** workspace.
2. Enter a **Version name** and use **Generate and save package** to snapshot the
   current Config. Repeat for the other source. New versions fill the first
   empty A/B choice; existing choices and entered test details are kept. A
   response failure may follow a completed save: reload source versions and
   inspect the saved choices before creating another copy.
3. Choose the saved sources in **New A/B test**, enter its name and proposed
   TestId, check compatibility and save. Runtime versions and saved source
   versions are distinct: choosing a runtime does not itself create a snapshot.
4. Download the complete A/B ZIP and follow its installation instructions.
   Saving or downloading is separate from deployment. The included loader
   selects an arm using the saved split; it has no separate manual setup.

Tessera proposes TestId in the new test form and reserves it when saved. The
exact TestId with Variant=A|B distinguishes a test in GAM. Prepare reporting for
both keys and exact values before collecting traffic. Results are imported from
a matching GAM CSV; they are not fetched automatically. Comparing different ad
logic with the same loader does not isolate the loader's own effect on revenue.

## Review a saved test's report

1. Prepare a reporting plan for the exact saved test. Confirm the reporting
   dates, currency, GAM time zone, revenue basis and revenue metric. The network
   and inventory must match both verified saved source packages.
2. Download the plan's CSV template and follow the reporting guidance. Export
   joint `TestId` and `Variant` dimensions from GAM for that exact inventory and
   period, then normalize the daily rows to the template.
3. Import or paste the CSV and review the quality messages before interpreting
   the A/B totals. Download the JSON review to retain a local copy.

The reporting plan is stored privately with the experiment. Its content identity
includes the experiment record and ZIP hashes, both release/script/runtime pins,
the loader pin, traffic split and reporting context. Repeating the same plan
request returns the existing plan. A different reporting context creates a new
plan; it does not edit an earlier one. Existing plans remain readable when an
original source release is no longer available.

Raw CSV and computed previews are processed in memory and are not stored by this
feature. They are still transmitted to the authenticated Tessera API for parsing.
The result export is an operator download. Changing the input or encountering an
error clears the previous preview in the UI.

## Compatible report data

Use one row for each date and assigned `Variant=A|B` under the plan's exact
`TestId`. Missing days or groups remain missing. Fill the required impression and
revenue fields; blank optional metrics are unknown, not zero. Duplicate rows,
another test, another period, ambiguous raw Key-values
exports and invalid numeric input are refused. Do not sum overlapping Key-values
rows, a report total and its details, or the same revenue from GAM and an SSP.

The source package proves the saved inventory/network and delivery identity. It
does not independently authenticate the uploaded GAM report or its declared
currency, time zone, gross/net basis and revenue metric. Match those settings in
the original report. A shared time zone alone does not reconcile a page assigned
before midnight with its later ad requests.

Revenue per thousand impressions is descriptive eCPM. Response rate uses
responses served and ad requests from the same imported population. Viewability
uses measurable impressions as its denominator. None of these is page RPM.

## Assignment diagnostics and readiness

New A/B bundles use a versioned, bounded, page-local
assignment/outcome ledger. It keeps the original random group separate from the
script that executes, control fallback, exclusions and load failures. It sends
no external measurement request and adds no persistent visitor identifier.
Existing loader versions and saved ZIPs retain their original bytes.

Tessera includes the loader as `/ads.js` inside the A/B ZIP; there is no separate
loader configuration step. It chooses A or B using the saved traffic split and
loads that test's saved script. Saving or downloading does not deploy the ZIP.
Upload all extracted files unchanged as one Pages deployment, preserving their
folders and the approved page installation. Prebid-enabled packages require the
verified shared `prebid.js` before `/ads.js`; keep the approved CMP and GPT setup.

On a page using the new bundle, inspect the copied ledger with
`window.__tesseraAbLoader.measurement()` or `window.AdVariant.measurement()`.

Offline inspection accepts the exact registered memory producers: loader 1.1.0
uses schema 1; 1.1.1, 1.2.0 and 1.4.0 use schema 2. Original-script loader 1.3.0
provides a snapshot, but no memory export. Its sources do not acquire a synthetic
ledger or a Config-based reporting plan.

For schema 2, allocating an arm attempt precedes DOM creation and Trusted Types
URL assignment. A setup failure can therefore precede `script-requested`; it
still consumes one of the two permitted attempts. Offline inspection preserves
the original pending arm after a soft deadline and accepts either feasible A
attempt as the winner of an A retry. It rejects an unauthorized extra attempt,
execution after a definitive failure, and terminal failure while another arm
remains eligible. These are diagnostic checks only: they do not alter serving,
the opt-in page-count intake, consent or revenue readiness.

The frozen schema-2 loaders can admit their second A attempt when a repeated
post-assignment targeting conflict follows the first A failure. They suppress
duplicate exclusion reasons and retain the earlier terminal event. Inspection
keeps that historical row, enforces the same two-attempt limit, and reports a
final terminal failure only when every feasible attempt interpretation is
exhausted. A pending or recovered second attempt is not a final failure.
Re-saving an existing test returns its original loader and ZIP. Use a new TestId
for a new bundle; reporting plans do not retrofit instrumentation into old files.

Assignment to B followed by execution of A still belongs to assigned B for an
intention-to-treat comparison. Exclusions after assignment and failed loads stay
in the assigned-page denominator. Revenue from requests that lost their test
labels is missing revenue; treating it as zero would bias the result.

This phase has no production assignment collector and cannot establish complete
assigned-page coverage. The preview therefore leaves **page RPM, uplift and the
winner unavailable**, even when every daily GAM row is present. GAM impressions
and ad requests cannot substitute for all assigned pageviews. There is no manual
override for this readiness rule.

Before an external collector can be enabled, its eligible population, handling
after CMP rejection, payload, storage and retention must be decided explicitly.
The current reporting and local diagnostic features do not change CMP authority
or permission to serve ads. The previously accepted A/A delivery check does not
need to be repeated for this offline reporting phase.

## Verification boundary

Automated checks use synthetic sites, local storage and intercepted demand. They
verify authenticated MAIN routes, site boundaries, immutable source bytes,
idempotent plan creation, strict parsing, missing-data handling and desktop/mobile
recovery. They do not prove real revenue lift, a publisher's deployed script, an
authenticated hosted UI session or actual GAM report completeness.
