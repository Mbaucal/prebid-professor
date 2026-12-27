import {readFile} from 'node:fs/promises';
import {descriptor as previous} from '../../.generated/runtime-333-manifest.mjs';
import {descriptor as gamDescriptor} from '../../.generated/runtime-3401-manifest.mjs';
import {previewInput} from '../../worker/runtime-341/snapshot.mjs';
import {prebidRequirements} from '../../worker/runtime-341/prebid-requirements.mjs';
import {inspectPrebidArtifact,parsePrebidHeader,sha256} from '../../worker/runtime/prebid-artifact-check-v2.mjs';
export const descriptor341={...previous,id:'ad-runtime-3.41.0',version:'3.41.0',codeSha256:'a'.repeat(64),capabilities:[...new Set([...previous.capabilities,...gamDescriptor.capabilities,'dual-mode-html'])]};
export const STAMP341='20261221_120000';
/** Exact vendored SDK through the ordinary inspector, never a JSON serving proof. */
export async function checkedPrebid341(snapshot,{sdkPath='vendor/prebid/tanjug-11.34.0/prebid.js'}={}){
 const input=previewInput(snapshot,descriptor341,STAMP341),raw=await readFile(new URL('../../'+sdkPath,import.meta.url));
 const bytes=Uint8Array.from(raw).buffer,header=parsePrebidHeader(raw.toString()),requirements=prebidRequirements(input,undefined,header.version),hash=await sha256(bytes);
 const build={id:'native-fixture',publisher_id:snapshot.site.id,status:'current',version:header.version,file_key:'publishers/'+snapshot.site.id+'/prebid-builds/native-fixture/prebid.js',modules_json:JSON.stringify(header.modules)};
 const report=await inspectPrebidArtifact({siteId:snapshot.site.id,builds:[build],requirements},{async get(key){if(key!==build.file_key)throw Error('Unexpected SDK key.');return {size:bytes.byteLength,customMetadata:{version:header.version,sha256:hash},async arrayBuffer(){return bytes.slice(0);}};}});
 if(report.status!=='checked')throw Error(JSON.stringify(report.issues));return {input,prebid:{bytes,report},requirements};
}
