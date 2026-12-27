export const pageRequestReportingContract=Object.freeze({
  schemaVersion:1,
  keys:{aq_page_request:{scope:'slot',values:['first','other'],meaning:'One eligible regular display slot in the initial display request attempt per document is marked first; all later attempts use other. TakeOver, Interstitial and the codeless guard are always other and do not consume the display attempt. The live first is cleared immediately after the native call. If GPT cancels that initial attempt, no marker may reach GAM; the marker is never retried.'}},
  limitations:[
    'Counts of first describe only documents whose marked initial DISPLAY request reached GAM. Pages containing only special/control formats are uncounted. They are not all pages with any GAM request, complete site pageviews, unique users, impressions or a certified A/B population. Missing consent, blockers, cancellation/coalescing, native failures or a destroyed initial slot can leave a document uncounted. Coverage stays unknown; no PageRPM or winner may be certified from this marker.',
    'Failure of every targeting mutation API can leave first stuck and repeated. resetFailed/taggingFailed diagnose unreliable measurement without blocking ad delivery; do not treat that data as certified counts.',
    'GAM request/unfilled/custom-dimension report availability and attribution require verification in the target network. Create keys/values and configure reporting separately; this package never changes GAM.',
    'Both A/B arms must actually carry this instrumentation for a comparison of marked attempts; old arms without the key have unavailable counts, never zero pageviews.',
    'Use a separate all-slot/all-refresh revenue report with the same site/date/VersionId/Variant. Do not restrict total revenue to aq_page_request=first or only Prebid line items.'
  ]
});
