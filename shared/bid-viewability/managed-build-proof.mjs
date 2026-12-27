import {approvedManagedViewabilityBuilds} from './managed-approved-builds.mjs';
import {inspectViewabilityBuild} from './build-proof.mjs';

const refusal=reason=>({supported:false,reason});
const validModule=value=>typeof value==='string'&&/^[A-Za-z0-9][A-Za-z0-9_]{0,119}$/.test(value);

/** Full managed feedback requires exact executable lifecycle-v2 bytes. Merely
 * declaring retireSlots, a module name or a manifest capability is not proof. */
export async function inspectManagedViewabilityBuild(bytes,options={}){
  if(!(bytes instanceof Uint8Array)||bytes.byteLength<1||bytes.byteLength>8*1024*1024)return refusal('The selected Prebid file cannot be checked for managed bid viewability.');
  if(options.version!=='11.34.0')return refusal('Managed bid viewability requires the checked Prebid 11.34.0 lifecycle build.');
  if(!Array.isArray(options.modules)||options.modules.length<1||options.modules.length>1000||!options.modules.every(validModule)||new Set(options.modules).size!==options.modules.length)return refusal('The selected Prebid module list is incomplete or invalid.');
  let digest;
  try{
    const copy=new Uint8Array(bytes.byteLength);copy.set(bytes);
    digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',copy)),value=>value.toString(16).padStart(2,'0')).join('');
  }catch{return refusal('The selected Prebid file could not be verified.');}
  if(options.sha256!==undefined&&options.sha256!==digest)return refusal('The selected Prebid file does not match its saved checksum.');
  const approved=approvedManagedViewabilityBuilds.find(build=>build.sha256===digest&&build.version===options.version&&build.protocol==='ad-viewability-2'
    &&build.capabilities.includes('retire-slots')&&build.capabilities.includes('bfcache-resume'));
  if(!approved)return refusal('Select the reviewed managed Prebid display feedback build with per-slot retirement and page restoration support.');
  if(JSON.stringify([...options.modules].sort())!==JSON.stringify(approved.modules))return refusal('The selected Prebid module list does not match the reviewed lifecycle file.');
  return {supported:true,reason:null,proof:{protocol:approved.protocol,version:approved.version,sha256:digest,modules:[...approved.modules],
    capabilities:[...approved.capabilities],sourceCommit:approved.sourceCommit,integrationSourceCommit:approved.integrationSourceCommit,variant:approved.variant}};
}

/** Legacy profiles retain their historical native proof. A new/future runtime
 * cannot silently inherit either allowlist by claiming a compatible version. */
export function inspectRuntimeViewabilityBuild(bytes,options,runtime){
  const id=runtime?.id??runtime?.runtimeId,version=runtime?.version??runtime?.runtimeVersion;
  if(id==='ad-runtime-3.35.0'&&version==='3.35.0')return inspectManagedViewabilityBuild(bytes,options);
  if(['3.31.0','3.32.0','3.33.0'].some(value=>id==='ad-runtime-'+value&&version===value))return inspectViewabilityBuild(bytes,options);
  return Promise.resolve(refusal('The selected runtime does not support this native bid viewability profile.'));
}
