import {isHtml341Runtime,assertHtml341PackageMetadata,assertHtml341NativeIntegrity} from '../../shared/runtime-html/artifact-profile.mjs';
import {sha256} from '../runtime/prebid-artifact-check.mjs';
/** Re-prove saved bytes with the caller's source kind; the two config hashes have
 * different meanings. This never uses a candidate snapshot hash as file SHA. */
export async function html341SourceLineage(files,manifest,config,sourceKind){
 if(!isHtml341Runtime(manifest?.runtime))return null;
 const inventory=await Promise.all(Object.entries(files).map(async([name,bytes])=>{
  if(!(bytes instanceof Uint8Array))throw Error('HTML 3.41 saved file bytes differ.');
  return {name,byteSize:bytes.byteLength,sha256:await sha256(bytes)};
 }));
 const lineage=assertHtml341PackageMetadata({runtime:manifest.runtime,manifest,config,prebidBuild:manifest.prebidBuild,sourceKind,inventory});
 await assertHtml341NativeIntegrity(manifest,files['prebid.js']);
 return lineage;
}

/** Only the all-inactive native-video OFF projection has no GAM inventory.
 * The caller first verifies the full saved package and its explicit mode.
 */
export function isInactiveHtml341Source(manifest,config){
 if(!isHtml341Runtime(manifest?.runtime))return false;
 const units=config?.core?.explicitUnits;
 if(!Array.isArray(units))throw Error('HTML 3.41 explicit inventory is missing.');
 if(units.length)return false;
 const mode=manifest.mode,bindings=config.publisherBindings;
 if(!mode||mode.requestedPrebid!==false||mode.effectivePrebid!==false||mode.projection!=='extended-gam'||config.options?.enablePrebid!==false||
   config.nativeBootstrap!==null||manifest.nativeBootstrap!==null||!Array.isArray(mode.inactiveFormats)||!mode.inactiveFormats.length||
   !bindings||typeof bindings!=='object'||Array.isArray(bindings))throw Error('HTML 3.41 empty inventory must be an explicit inactive OFF projection.');
 const entries=Object.entries(bindings),codes=entries.map(([,binding])=>binding?.code).sort(),inactive=[...mode.inactiveFormats].sort();
 if(JSON.stringify(codes)!==JSON.stringify(inactive)||entries.some(([id,binding])=>binding?.domId!==id||typeof binding.code!=='string'))throw Error('HTML 3.41 inactive formats differ from publisher bindings.');
 return true;
}
