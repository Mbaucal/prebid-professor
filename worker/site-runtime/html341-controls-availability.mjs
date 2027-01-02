import {isHtml341Runtime} from '../../shared/runtime-html/artifact-profile.mjs';
// Mutable operator readiness for the explicit dual-mode HTML profile.
// Saved intent is editable; only fresh owned bytes can establish readiness.
import * as runtimeService from '../test-workspace/runtime-catalog.mjs';
import {assertPinnedRuntime} from '../runtime/version-pin.mjs';
import {readPreviewSnapshot} from '../runtime/builtin-preview-service.mjs';
import {digest} from '../runtime/preview-snapshot.mjs';
import {inspectPrebidArtifact, prebidFailureMessage} from '../runtime/prebid-artifact-check-v2.mjs';
import {inspectViewabilityBuild} from '../../shared/bid-viewability/build-proof.mjs';
import {readSavedBidViewability} from '../../shared/bid-viewability/settings.mjs';
import {readSavedDynamicFloors} from '../../shared/dynamic-floors/settings.mjs';
import {readSavedKeywordGate} from '../../shared/keyword-gate/settings.mjs';

const MAX_BUILD_BYTES = 8 * 1024 * 1024;
const record = value => value !== null && typeof value === 'object' && !Array.isArray(value);
const features = Object.freeze({
  bidViewability: {read:readSavedBidViewability, capability:'bid-viewability', label:'Bid viewability feedback'},
  dynamicFloors: {read:readSavedDynamicFloors, capability:'dynamic-price-floors', label:'Dynamic floor models'},
  keywordGate: {read:readSavedKeywordGate, capability:'keyword-prebid-gate', label:'Key-value Prebid controls'},
});

/** Classification only. It never proves registered sources or native readiness. */
export function isHtml341Intent(config) {
  const selection=config?.builtinRuntimeSelection, pin=selection?.runtime;
  return selection?.schemaVersion===2 && isHtml341Runtime(pin);
}

function copyJson(value, ancestors=new Set(), budget={count:0}) {
  if (++budget.count>50000) throw Error('Settings are too large.');
  if (value===null || typeof value==='string' || typeof value==='boolean') return value;
  if (typeof value==='number' && Number.isFinite(value)) return value;
  if (!value || typeof value!=='object' || ancestors.has(value)) throw Error('Settings must be JSON data.');
  const array=Array.isArray(value), prototype=Object.getPrototypeOf(value);
  if (!array && prototype!==Object.prototype && prototype!==null) throw Error('Settings must be plain JSON data.');
  ancestors.add(value);
  const output=array?[]:{};
  for (const key of Object.keys(value)) {
    if (['__proto__','prototype','constructor'].includes(key)) throw Error('Unsafe settings property.');
    const descriptor=Object.getOwnPropertyDescriptor(value,key);
    if (!descriptor || !Object.hasOwn(descriptor,'value')) throw Error('Settings accessors are not supported.');
    output[key]=copyJson(descriptor.value,ancestors,budget);
  }
  ancestors.delete(value);
  return output;
}

function outcome(requestedEnabled, values={}) {
  return {eligible:false, editable:true, requestedEnabled, effectiveEnabled:false,
    status:requestedEnabled?'setup-required':'off', validationIssue:null, reason:null, ...values};
}
const notReady=(enabled,reason)=>outcome(enabled,{reason});
function moduleList(value) {
  if (!Array.isArray(value) || value.length>1000 || value.some(item=>typeof item!=='string' || !/^[A-Za-z0-9][A-Za-z0-9_]{0,119}$/.test(item))) return null;
  const sorted=[...new Set(value)].sort();
  return sorted.length===value.length?sorted:null;
}

/** Dependency injection is for isolated checks; production uses real catalog,
 * snapshot reads and immutable artifact inspectors, not a supplied ready flag. */
export function createHtml341ControlAvailability(dependencies={}) {
  const catalog=dependencies.catalog??runtimeService.runtimeCatalog;
  const readSnapshot=dependencies.readSnapshot??readPreviewSnapshot;
  // Namespace access also keeps historical isolated catalog fixtures usable;
  // an absent compiler is never interpreted as native readiness.
  const service=name=>runtimeService[name];
  const preview=dependencies.previewInput??service('previewInput');
  const requirementsFor=dependencies.prebidRequirements??service('prebidRequirementsForRuntime');
  return async function html341ControlAvailability(feature,env,siteId,config,{savedConfig=config}={}) {
    const definition=features[feature];
    if (!definition) throw Error('Unknown HTML 3.41 control.');
    let candidate, baseline, saved;
    try {
      candidate=copyJson(config);baseline=copyJson(savedConfig);
      saved=definition.read(candidate.runtimeControls?.[feature]);
    } catch {
      return outcome(false,{status:'invalid',validationIssue:'The saved settings are not plain JSON data.',reason:'Review the saved settings before generating.'});
    }
    const requested=saved.settings.enabled===true;
    if (saved.validationIssue) return outcome(requested,{status:'invalid',validationIssue:saved.validationIssue,
      reason:`Saved ${definition.label.toLowerCase()} settings need review. ${saved.validationIssue}`});
    const selection=candidate.builtinRuntimeSelection, pin=selection?.runtime;
    let runtime;
    try {
      if (!isHtml341Intent(candidate)) throw Error('unsupported');
      runtime=catalog.find(row=>row.id===pin.runtimeId && row.version===pin.runtimeVersion);
      if (!isHtml341Runtime({runtimeId:runtime?.id,runtimeVersion:runtime?.version})) throw Error('unavailable');
      assertPinnedRuntime(pin,runtime,{configSchemaVersion:1,capabilities:['config-preview',definition.capability]});
    } catch {
      return notReady(requested,'Choose and save the exact HTML 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4, 3.41.4 Preview2, 3.41.4 Preview3 or 3.41.4 Preview4 script in Script setup before generating with this option.');
    }
    if (candidate.enablePrebid===false) return outcome(requested,{status:requested?'inactive':'off',
      reason:requested?'Saved for Prebid. Inactive while Prebid is off.':'Prebid is off. This option can be configured now and stays inactive.'});
    if (candidate.enablePrebid!==true) return notReady(requested,'Save the requested demand mode in Script setup before generating.');
    if (typeof siteId!=='string' || !/^[a-z0-9][a-z0-9-]{0,97}$/.test(siteId)) return notReady(requested,'The selected site could not be verified.');
    const id=selection.requestedPrebidBuildId;
    if (typeof id!=='string' || !/^[A-Za-z0-9_-]{1,120}$/.test(id)) return notReady(requested,'Choose a Prebid build for this script. The setting can be saved while setup is pending.');
    if (!env?.DB || !env.BUILDS) return notReady(requested,'The selected Prebid build cannot be verified because build storage is unavailable.');
    if (feature==='dynamicFloors') {
      if (candidate.runtimeControls?.floors?.enabled!==true) return notReady(requested,'Enable and save manual floors before generating with a dynamic floor model.');
      if (!['EUR','USD'].includes(candidate.runtimeControls?.floors?.currency)) return notReady(requested,'Dynamic floor models require manual floors in EUR or USD.');
    }
    try {
      const db=env.DB.withSession?env.DB.withSession('first-primary'):env.DB;
      const snapshot=copyJson(await readSnapshot(db,siteId,{includePrebid:true}));
      const persisted=JSON.parse(snapshot.config.config_json);
      if (await digest(persisted)!==await digest(baseline)) return notReady(requested,'Site settings changed. Reload before generating.');
      const rows=snapshot.prebidBuilds;
      if (!Array.isArray(rows) || rows.length!==1 || rows[0].id!==id) return notReady(requested,'The requested Prebid build is no longer the only current build. Choose it explicitly for this script.');
      const row=rows[0], prefix=`publishers/${siteId}/prebid-builds/${id}/`;
      if (row.publisher_id!==siteId || row.status!=='current' || typeof row.file_key!=='string' || !row.file_key.startsWith(prefix)
        || !row.file_key.slice(prefix.length) || row.file_key.slice(prefix.length).includes('/')) return notReady(requested,'The requested Prebid file must belong to this site. No unrelated file was read.');
      let declared;
      try { declared=moduleList(JSON.parse(row.modules_json)); } catch { declared=null; }
      if (!declared) return notReady(requested,'The selected Prebid module declarations need review.');
      const projected=copyJson(candidate);
      projected.runtimeControls={...projected.runtimeControls};
      if (feature==='bidViewability') projected.runtimeControls.bidViewability={...saved.settings,enabled:true};
      if (feature==='dynamicFloors') {
        // This endpoint is only a syntax placeholder for a readiness preview.
        // It is never requested, saved, packaged or used as permission to serve.
        projected.runtimeControls.dynamicFloors={...saved.settings,enabled:true,endpoint:saved.settings.endpoint||'https://floor-model.example.invalid/model.json'};
      }
      const proofSnapshot={...snapshot,config:{...snapshot.config,config_json:JSON.stringify(projected)}};
      if (typeof preview!=='function' || typeof requirementsFor!=='function') return notReady(requested,'The selected script compiler is unavailable. Reload Script setup before generating.');
      const input=preview(proofSnapshot,runtime,'20000101_000000');
      const requirements=requirementsFor(input,projected,row.version);
      if (!record(requirements) || requirements.required!==true || !Array.isArray(requirements.modules) || !Array.isArray(requirements.issues)
        || requirements.issues.length) return notReady(requested,'Review the saved bidder and runtime settings before generating.');
      const snapshotHash=await digest(snapshot);
      let bytes=null, sizeIssue=false;
      const boundedBucket={async get(key) {
        if (key!==row.file_key) throw Error('Unexpected build read.');
        const object=await env.BUILDS.get(key);
        if (!object) return null;
        if (!Number.isSafeInteger(object.size) || object.size<1 || object.size>MAX_BUILD_BYTES) {sizeIssue=true;return null;}
        return {size:object.size,customMetadata:object.customMetadata,async arrayBuffer() {
          const content=await object.arrayBuffer();
          if (!(content instanceof ArrayBuffer) || content.byteLength!==object.size || content.byteLength>MAX_BUILD_BYTES) throw Error('Build length changed.');
          bytes=content.slice(0);return content;
        }};
      }};
      const report=await inspectPrebidArtifact({siteId,builds:[row],requirements},boundedBucket);
      if (sizeIssue) return notReady(requested,'The selected Prebid file exceeds the 8 MB package limit. Choose a compatible build for this script.');
      if (report.status!=='checked' || !(bytes instanceof ArrayBuffer)) return notReady(requested,prebidFailureMessage(report));
      const checked={...report.build,modules:report.declaredModules};
      if (selection.prebid!==null) {
        const selected=selection.prebid, selectedModules=moduleList(selected?.modules);
        if (!record(selected) || ['id','version','sha256','byteSize'].some(key=>selected[key]!==checked[key])
          || !selectedModules || JSON.stringify(selectedModules)!==JSON.stringify(checked.modules)) return notReady(requested,'The saved Prebid proof changed. Choose the requested build explicitly before generating.');
      }
      if (feature==='dynamicFloors' && (!['11.11.0','11.34.0'].includes(checked.version) || !['priceFloors','currency'].every(name=>checked.modules.includes(name)))) {
        return notReady(requested,'Select a checked Prebid 11.11.0 or 11.34.0 build with priceFloors and currency.');
      }
      if (feature==='bidViewability' || projected.runtimeControls.bidViewability?.enabled===true) {
        const feedback=await inspectViewabilityBuild(new Uint8Array(bytes),checked);
        if (!feedback.supported) return notReady(requested,feedback.reason||'Select the reviewed standard HTML display feedback build.');
      }
      const latest=copyJson(await readSnapshot(db,siteId,{includePrebid:true}));
      if (await digest(latest)!==snapshotHash) return notReady(requested,'Site settings or the requested Prebid build changed. Reload before generating.');
      return outcome(requested,{eligible:true,effectiveEnabled:requested,status:requested?'checked':'off'});
    } catch {
      return notReady(requested,'The requested Prebid build or saved runtime settings could not be verified. Retry or choose a compatible build.');
    }
  };
}

export const html341ControlAvailability=createHtml341ControlAvailability();
