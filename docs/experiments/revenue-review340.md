# AdX revenue comparison in 3.40.0 Preview

In **Measurement**, open a saved A/B test with two built-in HTML 3.40.0 packages.
Under **Detailed report** save or select **Overall A/B result**, total revenue,
all inventory in the package, with a known gross or net basis and completed days.
Open **AdX revenue comparison** under the selected plan. The review is local and
separate from earlier GAM previews. No test or production setting changes.

## Before traffic

Decide on minimum days, minimum assigned pages per arm, acceptable loss of
requests or monetized impressions per 1,000 assigned pages, minimum meaningful
RPM difference and a stop condition. Edit the example thresholds and download
the criteria JSON. It can be restored only for that same saved reporting plan.
For a page comparison, the new package must explicitly include optional page
counting and the publisher must also have an independent assignment census.
Plan the collection so the entire reporting period falls inside the window.

## Two separate normalized CSV files

Download the templates in the panel. Copy the fixed scope, date and original
assignment columns to each required detail row. Preserve the exact header.
Use whole counts, decimal revenue (maximum six places) and identical currency,
basis and reporting day boundaries. Keep each file under 20 MiB and 50,000
rows. Missing metrics stay blank. Enter zero only for actual zero observations.

1. **GAM delivery** contains nonoverlapping joint VersionId × Variant ×
   refresh_bucket rows. Include initial plus either the grouped or publisher
   scheme. Use only dimensions that are available together. Device, page type,
   ad unit and delivered size may each be omitted across the whole file.
   Supply display requests, responses and unfilled counts together or leave
   all three blank. Never attribute unfilled traffic to a delivered size.
   Report AdX and direct impressions and revenue separately. Measurable and
   viewable refer to the same display inventory. Raw Key-values families,
   overlapping exports and subtotal rows cannot be stacked.
2. **Independent page census** has one row for every day, originally assigned
   arm and device (same split as delivery). Include all assigned documents,
   including those without ads, failed loads and later fallback. Document
   the actual source and reconciliation method without visitor data.
   Report pages with and without requests, observed errors, terminal failures,
   fallback and exclusions. Reconcile midnight boundaries and lost assignment
   labels before supplying zero unresolved counts. Compare against independent
   daily GAM controls without bucket or ad-unit cuts in checkRequests,
   checkAdxImpressions and checkAdxRevenue. The separate census supplies
   pages, never the GAM request count or the receiver by itself.
   Use session starts counted once for the period. Mixed-arm sessions suspend
   per-arm session rates. Optional siteSessionStarts contains deduplicated
   sessions from both arms, supplied on A rows only.

The review reads the saved package's aggregate page-count receipts only when
the census is present and counting was enabled. A mismatch, incomplete day,
saturated intake, missing label or receipt error keeps page-based results
unavailable. Independent control and receipt matches support a descriptive
comparison of the supplied data. CSV provenance and true population coverage
cannot be authenticated from the files. No winner is selected.

The device view uses the matching device population. Each other breakdown
shows its contribution across all assigned pages in that arm. A 10% loss
of paid impressions per page needs roughly 11.1% more eCPM just to break even.
Download the JSON review for the exact scope, guardrails, gaps and results.
Switching plans clears the view. Re-run a review to refresh the receipt snapshot.
