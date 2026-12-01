export const pageRequestReportingContract=Object.freeze({
  schemaVersion:1,
  keys:{aq_page_request:{scope:'slot',values:['first','other'],meaning:'One reserved owned slot per document carries first until GPT confirms its actual request; after confirmation its live targeting is reset to other for refreshes. With GPT coalescing, this need not be the chronologically earliest request.'}},
  limitations:[
    'This marker describes documents producing their marked GAM request, not complete site pageviews, unique users, impressions or a certified A/B population. Missing consent, blockers, canceled requests, native failures or a destroyed pending slot can leave a document uncounted.',
    'Failure of every targeting mutation API can leave first stuck and repeated. resetFailed/taggingFailed diagnose unreliable measurement without blocking ad delivery; do not treat that data as certified counts.',
    'GAM request/unfilled/custom-dimension report availability and attribution require verification in the target network. Create keys/values and configure reporting separately; this package never changes GAM.',
    'Use a separate all-slot/all-refresh revenue report with the same site/date/VersionId/Variant. Do not restrict total revenue to aq_page_request=first or only Prebid line items.'
  ]
});
