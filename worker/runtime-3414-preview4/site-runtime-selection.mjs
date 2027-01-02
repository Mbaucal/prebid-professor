import {configurationErrorMessage} from './configuration-error.mjs';
/** HTML 3.41 selection intent is separate from a verified generated artifact.
 * Authenticated callers supply saved snapshots and a code-owned catalog. This
 * module only plans configuration changes; the existing CAS writer owns saves.
 */
import {validateRuntimeDescriptor,pinRuntime,assertPinnedRuntime} from '../runtime/version-pin.mjs';
import {digest} from '../runtime/preview-snapshot.mjs';
import {inspectPrebidArtifact,prebidFailureMessage} from '../runtime/prebid-artifact-check-v2.mjs';
import {inspectViewabilityBuild} from '../../shared/bid-viewability/build-proof.mjs';
import {normalizePlacementSignals} from '../../shared/placement-signals/settings-v1.mjs';
import {RuntimeSelectionError} from '../runtime/site-runtime-selection.mjs';
export {RuntimeSelectionError};

const HASH=/^[a-f0-9]{64}$/;
const SITE=/^[a-z0-9][a-z0-9-]{0,97}$/;
const BUILD=/^[A-Za-z0-9_-]{1,120}$/;
const MAX_JSON_BYTES=1024*1024;
const MAX_PREBID_BYTES=8*1024*1024;
const PIN_KEYS=['schemaVersion','runtimeId','runtimeVersion','runtimeSha256','configSchemaVersion','capabilities'];
const PREBID_KEYS=['id','version','sha256','byteSize','modules'];
const SELECTION_KEYS=['schemaVersion','runtime','prebid','requestedPrebidBuildId'];
const BLOCKED=new Set(['__proto__','prototype','constructor']);
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const fail=(code,message,status)=>{throw new RuntimeSelectionError(code,message,status);};
function exact(value,keys){
  if(!record(value)||Object.keys(value).length!==keys.length||keys.some(key=>!Object.hasOwn(value,key)))
    fail('invalid_selection','Use the exact runtime and Prebid selection fields. Source, templates and URLs are not accepted.');
}
function copyJson(value,placementCodes=null){
  let count=0;
  function visit(item,depth,path){
    if(++count>20000||depth>32)fail('invalid_input','Selection input exceeds the supported structure.');
    if(item===null||typeof item==='boolean')return item;
    if(typeof item==='string'&&item.length<=MAX_JSON_BYTES)return item;
    if(typeof item==='number'&&Number.isFinite(item))return item;
    if(!item||typeof item!=='object')fail('invalid_input','Selection input must contain JSON data only.');
    const array=Array.isArray(item),prototype=Object.getPrototypeOf(item);
    if(prototype!==(array?Array.prototype:Object.prototype)&&!(prototype===null&&!array))fail('invalid_input','Selection input must contain plain JSON data.');
    if(Object.getOwnPropertySymbols(item).length)fail('invalid_input','Symbol fields are not accepted.');
    const result=array?[]:{};
    for(const key of Object.getOwnPropertyNames(item)){
      if(array&&key==='length')continue;
      const property=Object.getOwnPropertyDescriptor(item,key);
      const placementCode=path.length===3&&path[0]==='runtimeControls'&&path[1]==='placementSignals'&&path[2]==='units'&&placementCodes?.has(key);
      if((BLOCKED.has(key)&&!placementCode)||!property.enumerable||!Object.hasOwn(property,'value')||(array&&!/^(0|[1-9][0-9]*)$/.test(key)))fail('invalid_input','Selection input contains an unsupported property.');
      Object.defineProperty(result,key,{value:visit(property.value,depth+1,[...path,key]),enumerable:true,writable:true,configurable:true});
    }
    if(array&&Object.keys(item).length!==item.length)fail('invalid_input','Sparse arrays are not accepted.');
    return result;
  }
  const result=visit(value,0,[]);
  if(new TextEncoder().encode(JSON.stringify(result)).byteLength>MAX_JSON_BYTES)fail('invalid_input','Selection input is too large.');
  return result;
}
function savedInputs(siteId,snapshot,catalog){
  if(typeof siteId!=='string'||!SITE.test(siteId))fail('invalid_site','Invalid site identity.');
  const saved=copyJson(snapshot);
  if(saved?.site?.id!==siteId||typeof saved?.config?.config_json!=='string'||!Array.isArray(saved.prebidBuilds))fail('site_snapshot_required','A saved snapshot including this site and its Prebid build records is required.');
  let config;
  try{
    const parsed=JSON.parse(saved.config.config_json);
    let codes=null;
    if(record(parsed?.runtimeControls)&&Object.hasOwn(parsed.runtimeControls,'placementSignals')){
      normalizePlacementSignals(parsed.runtimeControls.placementSignals,saved.units);
      codes=new Set(Object.keys(parsed.runtimeControls.placementSignals.units));
    }
    config=copyJson(parsed,codes);
  }catch{fail('invalid_configuration','The saved site configuration is not valid JSON data.');}
  if(!record(config))fail('invalid_configuration','The saved site configuration must be an object.');
  const entries=copyJson(catalog);
  if(!Array.isArray(entries)||!entries.length||entries.length>64)fail('invalid_catalog','The built-in runtime catalog is unavailable.');
  const ids=new Set(),runtimes=[];
  for(const entry of entries){
    let runtime;try{runtime=validateRuntimeDescriptor(entry);}catch{fail('invalid_catalog','The built-in runtime catalog needs review.');}
    const key=JSON.stringify([runtime.id,runtime.version]);
    if(ids.has(key))fail('invalid_catalog','The built-in runtime catalog is ambiguous.');
    ids.add(key);runtimes.push(runtime);
  }
  return {saved,config,runtimes};
}
function resolveRuntime(pin,runtimes){
  exact(pin,PIN_KEYS);
  if(pin.runtimeId!=='ad-runtime-3.41.4-preview.4'||pin.runtimeVersion!=='3.41.4-preview.4')fail('runtime_unavailable','This selection path requires the exact HTML 3.41.4-preview.4 runtime.',409);
  const runtime=runtimes.find(entry=>entry.id===pin.runtimeId&&entry.version===pin.runtimeVersion);
  if(!runtime)fail('runtime_unavailable','The selected exact runtime is unavailable. Choose an explicit upgrade.',409);
  try{assertPinnedRuntime(pin,runtime,{configSchemaVersion:1,capabilities:['config-preview']});}
  catch{fail('runtime_changed','The selected runtime bytes or capabilities changed. Choose an explicit upgrade.',409);}
  return runtime;
}
function buildId(value){
  if(value!==null&&(typeof value!=='string'||!BUILD.test(value)))fail('invalid_selection','Choose an exact saved Prebid build or leave setup pending.');
  return value;
}
function ownedCurrentBuild(siteId,builds,id){
  if(id===null)fail('prebid_selection_required','Choose and activate a Prebid build for this site before generating.',409);
  if(builds.length!==1||builds[0]?.id!==id)fail('prebid_selection_required','The selected Prebid build is no longer the only current build. Review it explicitly.',409);
  const build=builds[0],prefix=`publishers/${siteId}/prebid-builds/${id}/`;
  if(build.publisher_id!==siteId||build.status!=='current'||typeof build.file_key!=='string'||!build.file_key.startsWith(prefix)||!build.file_key.slice(prefix.length)||build.file_key.slice(prefix.length).includes('/'))fail('prebid_verification_failed','The selected Prebid build must belong to this site.');
}
function settingsFor(saved,config){
  const snapshot={...saved};
  snapshot.config={...snapshot.config,config_json:JSON.stringify(config)};
  return snapshot;
}
// Build metadata is used only for normalizer requirements; checkedPrebid below
// still verifies the owned SDK bytes. Generated snapshots keep their old shape.
function packageSettings(settings){const {prebidBuilds,...snapshot}=settings;return snapshot;}
function requirementsFor(snapshot,config,runtime,inputAdapter,requirementsAdapter,nativeVersion){
  if(typeof inputAdapter!=='function'||typeof requirementsAdapter!=='function')fail('runtime_unavailable','The selected runtime compiler is unavailable.',409);
  const requestedVersion=config.testPrebidDraft?.requestedBuildVersion??config.testPrebidPlan?.version;
  if(config.enablePrebid&&requestedVersion!==undefined&&requestedVersion!==nativeVersion)
    fail('prebid_version_mismatch','The selected SDK does not match the saved requested build version. Review the version or select its matching file before generating.',409);
  let requirements;
  try{requirements=requirementsAdapter(inputAdapter(snapshot,runtime,'20000101_000000'),config,nativeVersion);}
  catch(error){fail('unsupported_configuration',configurationErrorMessage(error));}
  if(!record(requirements)||requirements.required!==config.enablePrebid||!Array.isArray(requirements.modules)||!Array.isArray(requirements.issues))fail('unsupported_configuration','The selected runtime requirements are inconsistent with the requested mode.');
  if(requirements.issues.length)fail('unsupported_prebid_modules','The configured bidder or User ID modules need review before generating.');
  return requirements;
}
async function checkedPrebid(siteId,builds,id,requirements,bucket){
  ownedCurrentBuild(siteId,builds,id);
  let bytes=null,oversized=false;
  const readOnlyBucket={async get(key){
    if(!bucket||typeof bucket.get!=='function')throw Error('Unavailable');
    const object=await bucket.get(key);if(!object)return null;
    if(Number.isSafeInteger(object.size)&&object.size>MAX_PREBID_BYTES)oversized=true;
    if(!Number.isSafeInteger(object.size)||object.size<1||object.size>MAX_PREBID_BYTES)throw Error('Size');
    return {size:object.size,customMetadata:{sha256:object.customMetadata?.sha256,version:object.customMetadata?.version},async arrayBuffer(){
      const original=await object.arrayBuffer();
      if(original instanceof ArrayBuffer&&original.byteLength>MAX_PREBID_BYTES)oversized=true;
      if(!(original instanceof ArrayBuffer)||original.byteLength!==object.size||original.byteLength>MAX_PREBID_BYTES)throw Error('Size');
      bytes=original.slice(0);return bytes;
    }};
  }};
  let report;
  try{report=await inspectPrebidArtifact({siteId,builds,requirements},readOnlyBucket);}
  catch{fail('prebid_verification_failed','The selected Prebid artifact could not be verified.');}
  if(oversized)fail('prebid_size_unsupported','HTML 3.41 packages require a Prebid file of 8 MB or less. The uploaded file and requested selection were kept.');
  if(report.status!=='checked'||!bytes)fail('prebid_verification_failed',prebidFailureMessage(report));
  if(requirements.viewabilityRequired){
    const proof=await inspectViewabilityBuild(new Uint8Array(bytes),{version:report.build.version,modules:report.declaredModules,sha256:report.build.sha256});
    if(!proof.supported)fail('bid_viewability_build_required',proof.reason||'Select a verified bid viewability build.');
  }
  return {pin:{...report.build,modules:[...report.declaredModules]},report,bytes};
}
function readiness(enabled,checked,error){
  return {schemaVersion:1,mode:enabled?'gam-prebid':'gam-adx-only',status:enabled?(checked?'checked':'setup-required'):'off',
    issues:error?[{code:error instanceof RuntimeSelectionError?error.code:'prebid_verification_failed',message:error instanceof RuntimeSelectionError?error.message:'The selected Prebid artifact could not be verified.'}]:[],
    artifactReady:false};
}

/** Save explicit intent even when the chosen ON setup is incomplete. A checked
 * pin records this inspection only; Generate still rechecks the original file.
 */
export async function prepareSiteRuntimeSelection({siteId,snapshot,catalog,expectedRevision,selection,inputAdapter,requirementsAdapter},bucket){
  const {saved,config,runtimes}=savedInputs(siteId,snapshot,catalog),requested=copyJson(selection);
  exact(requested,['runtime','allowPreview','enablePrebid','prebidBuildId']);
  if(typeof requested.allowPreview!=='boolean'||typeof requested.enablePrebid!=='boolean')fail('invalid_selection','Prebid mode and preview opt-in must be explicit booleans.');
  buildId(requested.prebidBuildId);
  if(typeof expectedRevision!=='string'||!HASH.test(expectedRevision)||await digest(saved)!==expectedRevision)fail('configuration_changed','Site settings changed after review. Reload settings before changing the selection.',409);
  const runtime=resolveRuntime(requested.runtime,runtimes);
  let pin;try{pin=pinRuntime(runtime,{allowPreview:requested.allowPreview});}catch{fail('preview_opt_in_required','Selecting a preview runtime requires explicit opt-in.');}
  const previous=config.builtinRuntimeSelection;
  const previous3414Preview4=previous?.schemaVersion===2&&['3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4'].includes(previous.runtime?.runtimeVersion)&&previous.runtime?.runtimeId==='ad-runtime-'+previous.runtime.runtimeVersion;
  const previousId=previous3414Preview4?previous.requestedPrebidBuildId:previous?.schemaVersion===1?previous.prebid?.id??null:null;
  let requestedId=requested.prebidBuildId;
  if(!requested.enablePrebid&&requestedId===null){
    requestedId=buildId(previousId);
  }
  // A saved exact ID may have become unavailable while this mode was off.
  // Retain that intent as pending; only an explicit build action may replace
  // it. A newly supplied unrelated ID still fails before any storage read.
  const retainedId=previousId!==null&&previousId===requested.prebidBuildId;
  if(requested.prebidBuildId!==null&&!retainedId)ownedCurrentBuild(siteId,saved.prebidBuilds,requested.prebidBuildId);
  const next={...config,enablePrebid:requested.enablePrebid};
  // Validate the actual GAM settings before a save. An incomplete SDK choice
  // may remain pending, but must not hide incompatible inventory or layout.
  const gam={...next,enablePrebid:false};
  requirementsFor(settingsFor(saved,gam),gam,runtime,inputAdapter,requirementsAdapter,undefined);
  let checked=null,issue=null;
  if(requested.enablePrebid){
    try{ownedCurrentBuild(siteId,saved.prebidBuilds,requestedId);}catch(error){issue=error;}
    if(!issue){
      // Configuration errors refuse the save. Only a missing or unverified
      // artifact is setup-pending; it never turns an invalid configuration valid.
      const requirements=requirementsFor(settingsFor(saved,next),next,runtime,inputAdapter,requirementsAdapter,saved.prebidBuilds[0].version);
      try{checked=await checkedPrebid(siteId,saved.prebidBuilds,requestedId,requirements,bucket);}catch(error){issue=error;}
    }
  }
  const chosen={schemaVersion:2,runtime:pin,prebid:checked?.pin??null,requestedPrebidBuildId:requestedId};
  next.builtinRuntimeSelection=chosen;
  return {siteId,basedOnRevision:expectedRevision,configJson:JSON.stringify(next),selection:chosen,
    readiness:readiness(requested.enablePrebid,checked,issue),changed:await digest(config)!==await digest(next),persisted:false,publishable:false};
}

/** Resolve only the saved exact build identity. Pending intent never chooses a
 * new current row, writes D1, or inherits a previous verification as readiness.
 */
export async function readPinnedSiteRuntime({siteId,snapshot,catalog,inputAdapter,requirementsAdapter},bucket){
  const {saved,config,runtimes}=savedInputs(siteId,snapshot,catalog),chosen=config.builtinRuntimeSelection;
  if(!chosen)fail('runtime_selection_required','Choose and save an exact built-in runtime first.',409);
  exact(chosen,SELECTION_KEYS);
  if(chosen.schemaVersion!==2||typeof config.enablePrebid!=='boolean')fail('invalid_selection','The saved HTML 3.41 selection schema or Prebid mode is invalid.');
  const id=buildId(chosen.requestedPrebidBuildId),runtime=resolveRuntime(chosen.runtime,runtimes),settings=settingsFor(saved,config);
  if(!config.enablePrebid){
    if(chosen.prebid!==null)fail('prebid_mode_mismatch','GAM / AdX only settings must not retain an active Prebid pin.');
    requirementsFor(settings,config,runtime,inputAdapter,requirementsAdapter,undefined);
    return {siteId,snapshot:packageSettings(settings),descriptor:runtime,pin:chosen.runtime,prebid:null,revision:await digest(saved),publishable:false};
  }
  if(chosen.prebid!==null)exact(chosen.prebid,PREBID_KEYS);
  ownedCurrentBuild(siteId,saved.prebidBuilds,id);
  const requirements=requirementsFor(settings,config,runtime,inputAdapter,requirementsAdapter,saved.prebidBuilds[0].version);
  const checked=await checkedPrebid(siteId,saved.prebidBuilds,id,requirements,bucket);
  if(chosen.prebid!==null&&await digest(checked.pin)!==await digest(chosen.prebid))fail('prebid_pin_changed','The saved Prebid version, checksum or modules changed. Select and review an explicit replacement.',409);
  return {siteId,snapshot:packageSettings(settings),descriptor:runtime,pin:chosen.runtime,prebid:{report:checked.report,bytes:checked.bytes},revision:await digest(saved),publishable:false};
}
