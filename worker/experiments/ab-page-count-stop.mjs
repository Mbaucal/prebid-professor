import {sha256} from '../runtime/prebid-artifact-check.mjs';
import {pageCountFail as fail,PAGE_COUNT_COLLECTION_ID} from './ab-page-count-contracts.mjs';
const KIND='ab-page-count-stop-v1',encode=new TextEncoder(),decode=new TextDecoder('utf-8',{fatal:true});
const key=({site,record})=>`site-experiments/page-count-v1/${site}/${record.pageCounting.id}/stop.json`;
function valid(marker,scope){
  return marker&&Object.keys(marker).sort().join(',')==='collectionId,kind,recordId,recordSha256,requestedAt,schemaVersion,site,zipSha256'&&marker.schemaVersion===1&&marker.kind==='tessera-ab-page-count-stop'&&marker.site===scope.site&&marker.collectionId===scope.record.pageCounting.id&&PAGE_COUNT_COLLECTION_ID.test(marker.collectionId)&&marker.recordId===scope.record.id&&marker.recordSha256===scope.recordSha256&&marker.zipSha256===scope.record.bundle.zipSha256&&typeof marker.requestedAt==='string'&&Number.isFinite(Date.parse(marker.requestedAt))&&new Date(marker.requestedAt).toISOString()===marker.requestedAt;
}
export async function readPageCountStop(bucket,scope){
  const object=await bucket.get(key(scope));if(!object)return null;
  if(!(object.size>0&&object.size<=4096)||object.customMetadata?.kind!==KIND||!/^[a-f0-9]{64}$/.test(object.customMetadata?.sha256??''))fail(409,'The saved Stop request is invalid. Page counting cannot be reactivated.');
  const bytes=new Uint8Array(await object.arrayBuffer());let marker;
  if(bytes.length!==object.size||await sha256(bytes)!==object.customMetadata.sha256)fail(409,'The saved Stop request checksum differs.');
  try{marker=JSON.parse(decode.decode(bytes));}catch{fail(409,'The saved Stop request cannot be read.');}
  if(!valid(marker,scope))fail(409,'The saved Stop request belongs to a different immutable test.');
  return marker;
}
export async function savePageCountStop(bucket,scope,now=Date.now()){
  const existing=await readPageCountStop(bucket,scope);if(existing)return existing;
  const marker={schemaVersion:1,kind:'tessera-ab-page-count-stop',site:scope.site,collectionId:scope.record.pageCounting.id,recordId:scope.record.id,recordSha256:scope.recordSha256,zipSha256:scope.record.bundle.zipSha256,requestedAt:new Date(now).toISOString()};
  if(!valid(marker,scope))fail(422,'Use the exact saved collection before stopping.');
  const bytes=encode.encode(JSON.stringify(marker)),digest=await sha256(bytes);
  await bucket.put(key(scope),bytes,{onlyIf:new Headers({'If-None-Match':'*'}),sha256:digest,httpMetadata:{contentType:'application/json; charset=utf-8',cacheControl:'private, no-store'},customMetadata:{kind:KIND,sha256:digest}});
  const saved=await readPageCountStop(bucket,scope);if(!saved)fail(503,'The Stop request could not be confirmed. Retry Stop.');
  return saved;
}
