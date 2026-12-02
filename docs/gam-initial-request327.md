# Marked initial display GAM requests in 3.27 (MBA-473)

The 3.27 Preview candidate adds the slot-level `aq_page_request` key, with
predefined values `first` and `other`. It describes **marked initial display GAM
requests**, not complete site pageviews, unique visitors or impressions.

The document spends its one initial-attempt reservation before calling native
GPT. One owned regular display slot gets `first`; other slots and every later
managed request get `other`. TakeOver, Interstitial and control slots do not
consume this reservation. The live first slot is reset after the native call, including the
error path. No timer, listener, additional ad request, collection endpoint or
change to auction/refresh scheduling is introduced. Native returns and errors
retain their behavior. A duplicate tag and BFCache return do not create a new
reservation in the same document; a new document does.

This policy prevents an ordinary publisher request callback from asking for a
second `first`. It deliberately never re-arms a canceled or destroyed initial
attempt. GPT can cancel the marked slot when a second refresh arrives rapidly:
the page may then have other GAM requests but **zero marked initial requests**.
The diagnostic snapshot reports `coverage: unknown` and `serverReceipt: false`;
a successful native return or later event does not certify receipt of the
marked request. Failure of every targeting mutation API is also unreliable:
`first` can remain stuck, and `taggingFailed`/`resetFailed` expose that condition.

## Package and key preparation

Select the new runtime explicitly and generate new packages. Existing saved
versions, ZIPs and publisher deployments are not updated by this work. For
count-normalized A/B comparisons, both arms must emit the marker, for example
two 3.27 packages differing only in an intended setting. A 3.26/3.27 comparison
can still compare supported ad metrics, but the older arm's marker count is
**unavailable, not zero**. Older pilot packages cannot be retrofitted in place.

In API integrations → Key-values, the current catalog includes the optional
`aq_page_request` key and its `first`/`other` values. It is unchecked initially.
Select it explicitly, review existing GAM entities, and confirm addition of
missing keys/values. Ordinary ad plans and default API calls keep their legacy
14-key reporting profile; the new key does not become a prerequisite for old
ad-plan creation. Saved jobs retain their materialized selections.

Preparation is add-only. Existing IDs, names, types, status and reporting modes
are preserved. New keys use `reportableType: ON`; **ON does not mean an
independent Custom dimension**. For a joined report, verify/configure
`aq_page_request`, `VersionId` and `Variant` as separate Custom dimensions in
GAM. This is an explicit operator reporting setup, not an automatic migration
performed by the API. Define the actual Version ID values in advance; reporting
does not backfill earlier requests. Respect the network's dimension/value limits.

## Conditional reports and Excel join

The target network must first accept the requested dimension/metric combination.
Google's current metric table marks `Total ad requests` and `Total code served
count` as GAM 360 metrics, while SOAP field descriptions omit that distinction.
Neither a successful build nor a prepared ON key proves report availability.
No Premium/Enhanced reporting option is enabled automatically.

Once the network's combination is verified:

1. Use a count report by **site, date, VersionId and Variant**, filtered to
   `aq_page_request=first`. Count requests including unfilled requests with
   supported fields; for traditional display the documented relationship is
   requests = code served + unfilled. Do not substitute filled impressions.
2. Use a separate performance report at the same shared grain with **all slots,
   refreshes and demand channels**. Keep this report free of the `first` filter.
   Match dates, timezone, currency and revenue basis. A Prebid-line-item-only
   report is a separate demand analysis, not the denominator or all revenue.
3. Join the two reports once at that shared grain in Excel. Do not duplicate a
   site/day count across ad-unit rows and sum it again. Extra slot, bidder,
   refresh or cache-origin dimensions do not turn the initial marker into a
   page counter for those populations.

`all revenue / marked initial requests × 1,000` is only revenue per 1,000 marked
initial requests. It is **not PageRPM or a reliable A/B winner**: cancellation
and missing-marker coverage may differ by arm. The existing measurement flow
does not infer a complete assigned-page denominator or unlock winner decisions
from this key. No GA4 access or separate per-page intake is required to emit
the label; GAM server reporting still needs its own verification.

Google references:

- https://developers.google.com/publisher-tag/guides/key-value-targeting
- https://support.google.com/admanager/answer/14528835?hl=en
- https://support.google.com/admanager/answer/16865393?hl=en#combinations
- https://support.google.com/admanager/table/16431202?hl=en
