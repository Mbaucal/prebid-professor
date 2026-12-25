import { sha256 } from '../runtime/prebid-artifact-check.mjs';
import { check, HASH, UUID, MAX_INPUTS, MAX_REQUESTS, MAX_ZIP, MAX_PROOF, revision } from './main-native-qa-contract.mjs';

export const QA_STATE = 'main-native-qa/v1/state.json';
export const PRIVATE = {cacheControl:'private, no-store'};
const encode = value=>new TextEncoder().encode(JSON.stringify(value));
const stateLimit=512*1024;
export async function readState(bucket) {
  check(bucket && typeof bucket.get==='function' && typeof bucket.put==='function','Private compatibility storage is unavailable.',503);
  const object=await bucket.get(QA_STATE);
  if(!object)return {state:{schemaVersion:1,revision:0,inputs:[],requests:[],generationSets:[]},etag:null};
  check(object.size<=stateLimit && object.httpEtag,'Compatibility state needs review.',409);
  const state=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(await object.arrayBuffer()));
  check(state.schemaVersion===1 && Number.isSafeInteger(state.revision)&&state.revision>=1
    && Array.isArray(state.inputs)&&state.inputs.length<=MAX_INPUTS
    && Array.isArray(state.requests)&&state.requests.length<=MAX_REQUESTS
    && Array.isArray(state.generationSets)&&state.generationSets.length<=MAX_REQUESTS
    && state.generationSets.every(row=>UUID.test(row.id)&&typeof row.profile==='string'&&HASH.test(row.snapshotRevision))
    && state.inputs.every(row=>UUID.test(row.id)&&HASH.test(row.zipSha256))
    && state.requests.every(row=>UUID.test(row.id)&&HASH.test(row.manifestSha256)),
    'Compatibility state needs review.',409);
  return {state,etag:object.httpEtag};
}
export async function changeState(bucket,expectedRevision,change) {
  if(expectedRevision!==undefined)revision(expectedRevision);
  for(let attempt=0;attempt<5;attempt++){
    const {state,etag}=await readState(bucket);
    check(expectedRevision===undefined||state.revision===expectedRevision,'Compatibility checks changed. Reload before continuing.',409);
    if(change(state)===false)return state;
    state.revision++;
    const bytes=encode(state);check(bytes.length<=stateLimit,'Compatibility history is full. Existing evidence is retained.',409);
    const saved=await bucket.put(QA_STATE,bytes,{httpMetadata:{contentType:'application/json',...PRIVATE},
      onlyIf:new Headers(etag?{'If-Match':etag}:{'If-None-Match':'*'})});
    if(saved)return state;
    if(expectedRevision!==undefined)break;
  }
  check(false,'Compatibility checks changed. Reload before continuing.',409);
}
export function qaRequest(state,id) {
  check(typeof id==='string'&&UUID.test(id),'Compatibility request not found.',404);
  const row=state.requests.find(item=>item.id===id);check(row,'Compatibility request not found.',404);return row;
}
export function qaInput(state,id) {
  check(typeof id==='string'&&UUID.test(id),'Compatibility input not found.',404);
  const row=state.inputs.find(item=>item.id===id);check(row,'Compatibility input not found.',404);return row;
}
function key(kind,hash){check(['inputs','manifests','proofs'].includes(kind)&&HASH.test(hash),'Invalid private compatibility object.');return `main-native-qa/v1/${kind}/${hash}`;}
export async function readPrivate(bucket,kind,pin) {
  const max=kind==='inputs'?MAX_ZIP:kind==='proofs'?MAX_PROOF:256*1024;
  check(pin&&HASH.test(pin.sha256)&&Number.isSafeInteger(pin.byteSize)&&pin.byteSize>0&&pin.byteSize<=max,'Invalid private compatibility object.');
  const object=await bucket.get(key(kind,pin.sha256));
  check(object&&object.size===pin.byteSize,'Private compatibility bytes are unavailable.',409);
  const bytes=new Uint8Array(await object.arrayBuffer());
  check(bytes.length===pin.byteSize&&await sha256(bytes)===pin.sha256,'Private compatibility bytes differ.',409);
  return bytes;
}
export async function putPrivate(bucket,kind,bytes) {
  const max=kind==='inputs'?MAX_ZIP:kind==='proofs'?MAX_PROOF:256*1024;
  check(bytes instanceof Uint8Array&&bytes.length>0&&bytes.length<=max,'Private compatibility object exceeds its limit.',413);
  const pin={sha256:await sha256(bytes),byteSize:bytes.length};
  await bucket.put(key(kind,pin.sha256),bytes,{onlyIf:new Headers({'If-None-Match':'*'}),sha256:pin.sha256,
    httpMetadata:{contentType:kind==='manifests'?'application/json':'application/zip',...PRIVATE}});
  await readPrivate(bucket,kind,pin);return pin;
}
