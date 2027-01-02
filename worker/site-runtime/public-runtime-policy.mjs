/** MAIN's offered versions. Internal compilers and immutable archive readers use
 * their complete catalog; adding an internal descriptor never publishes it here. */
const identities=[
  ['ad-runtime-3.41.4-preview.4','3.41.4-preview.4'],
  ['ad-runtime-3.41.4-preview.3','3.41.4-preview.3'],
  ['ad-runtime-3.41.4-preview.2','3.41.4-preview.2'],
  ['tessera-positions-preview-1','3.10.0-tessera.preview.1'],
  ['tessera-reference391-preview-2','3.9.1-tessera.preview.2'],
  ['tessera-reporting-v1','3.13.0'],['tessera-readiness-v1','3.14.0'],
  ['tessera-revenue-preview-1','3.16.0-revenue.preview.1'],
  ['tessera-revenue-preview-2','3.16.0-revenue.preview.2'],
  ['tessera-revenue-preview-3','3.16.0-revenue.preview.3'],
  ...['3.16.0','3.16.1','3.16.2','3.17.0','3.18.0','3.19.0','3.19.1','3.20.0','3.20.1','3.21.0','3.21.1','3.21.2','3.22.0','3.22.1','3.22.2','3.23.0','3.24.0','3.25.0','3.25.1','3.26.0','3.27.0','3.28.0','3.29.0'].map(version=>['tessera-'+version,version]),
  ...['3.30.0','3.30.1','3.30.2','3.30.3','3.30.4','3.31.0','3.32.0','3.33.0','3.34.0','3.34.1','3.35.0','3.35.1','3.35.2','3.35.3','3.35.4','3.37.0','3.37.1','3.37.2','3.37.3','3.37.4','3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4'].map(version=>['ad-runtime-'+version,version]),
];
const allowed=new Set(identities.map(([id,version])=>id+'|'+version));
export const MAIN_RUNTIME_UNAVAILABLE='This script version is not available for new packages. Choose HTML 3.41.4 Preview2 for GAM / AdX with optional Prebid, CMP recovery, layout and article tags. For React, choose an available script that supports your integration. Existing saved packages remain available.';
export function isPublicMainRuntime(runtime){
  return allowed.has((runtime?.runtimeId??runtime?.id)+'|'+(runtime?.runtimeVersion??runtime?.version));
}
export const publicMainRuntimeCatalog=catalog=>catalog.filter(isPublicMainRuntime);
export const publicMainRuntimeHistory=history=>history.filter(isPublicMainRuntime);
export function requirePublicMainRuntime(runtime){
  if(runtime!=null&&!isPublicMainRuntime(runtime))throw Object.assign(new Error(MAIN_RUNTIME_UNAVAILABLE),{code:'main_runtime_unavailable',status:422});
}
// Frozen validators retain their original compatibility text. MAIN guidance
// names versions it actually offers; internal/TEST diagnostics stay unchanged.
const messages=new Map([
  ['Saved CMP recovery settings require script 3.38.0, 3.38.1 or 3.38.2. Select a compatible script explicitly before generating, or use the selected script default in Supply chain & consent.',
   'Saved CMP recovery settings require script 3.39.0 for GAM / AdX only. Select it explicitly before generating, or use Script default in Supply chain & consent.'],
  ['Saved container layout settings require script 3.37.4 or 3.38.0. Select it explicitly before generating; existing packages stay unchanged.',
   'Saved container layout settings require script 3.37.4 or 3.39.0. Select it explicitly before generating; existing packages stay unchanged.'],
  ['Saved container layout settings require script 3.37.4. Select it explicitly before generating; existing packages stay unchanged.',
   'Saved container layout settings require script 3.37.4 or 3.39.0. Select it explicitly before generating; existing packages stay unchanged.'],
  ['Choose and activate a Prebid build for this site before generating.',
   'Choose and activate a Prebid build for this site before generating. A build that lists missing bidder adapters cannot be activated: on the Prebid.js page, download a new build with the current prebid-config.json, upload it and activate it.'],
]);
// Frozen artifact checks label every bidder adapter missing from their own table as a "Configured User ID".
const UNKNOWN_ADAPTER_LABEL=/\b([A-Za-z0-9][A-Za-z0-9_]*)BidAdapter \(Configured User ID\)/g;
export function publicMainRuntimeMessage(error){
  const text=messages.get(error?.message)??error?.message;
  return typeof text==='string'?text.replace(UNKNOWN_ADAPTER_LABEL,(_,code)=>`${code}BidAdapter (Bidder: ${code})`):text;
}
