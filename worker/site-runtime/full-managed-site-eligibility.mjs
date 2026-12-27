// Mutable readiness proof uses the exact selected full runtime input and requirements.
import {normalizeDynamicFloors} from '../../shared/dynamic-floors/settings.mjs';
import {sha256} from '../runtime/prebid-artifact-check-v2.mjs';
import {previewInput as input335} from '../runtime-335/snapshot.mjs';
import {prebidRequirements as requirements335} from '../runtime-335/prebid-requirements.mjs';
import {previewInput as input3351} from '../runtime-3351/snapshot.mjs';
import {prebidRequirements as requirements3351} from '../runtime-3351/prebid-requirements.mjs';
import {previewInput as input3352} from '../runtime-3352/snapshot.mjs';
import {prebidRequirements as requirements3352} from '../runtime-3352/prebid-requirements.mjs';
import {previewInput as input3353} from '../runtime-3353/snapshot.mjs';
import {prebidRequirements as requirements3353} from '../runtime-3353/prebid-requirements.mjs';
import {previewInput as input3354} from '../runtime-3354/snapshot.mjs';
import {prebidRequirements as requirements3354} from '../runtime-3354/prebid-requirements.mjs';
import {previewInput as input338} from '../runtime-338/snapshot.mjs';
import {prebidRequirements as requirements338} from '../runtime-338/prebid-requirements.mjs';
import {normalizeBidViewability} from '../../shared/bid-viewability/settings.mjs';
import {inspectManagedViewabilityBuild as inspectViewabilityBuild} from '../../shared/bid-viewability/managed-build-proof.mjs';
import {inspectViewabilityBuild as inspectStaticViewabilityBuild} from '../../shared/bid-viewability/build-proof.mjs';

function profile(runtime){
  if(runtime?.id==='ad-runtime-3.35.0'&&runtime.version==='3.35.0')return{previewInput:input335,prebidRequirements:requirements335};
  if(runtime?.id==='ad-runtime-3.35.1'&&runtime.version==='3.35.1')return{previewInput:input3351,prebidRequirements:requirements3351};
  if(runtime?.id==='ad-runtime-3.35.2'&&runtime.version==='3.35.2')return{previewInput:input3352,prebidRequirements:requirements3352};
  if(runtime?.id==='ad-runtime-3.35.3'&&runtime.version==='3.35.3')return{previewInput:input3353,prebidRequirements:requirements3353};
  if(runtime?.id==='ad-runtime-3.35.4'&&runtime.version==='3.35.4')return{previewInput:input3354,prebidRequirements:requirements3354};
  if(runtime?.id==='ad-runtime-3.38.1'&&runtime.version==='3.38.1')return{previewInput:input338,prebidRequirements:requirements338};
  if(runtime?.id==='ad-runtime-3.38.2'&&runtime.version==='3.38.2')return{previewInput:input338,prebidRequirements:requirements338,inspectViewabilityBuild:inspectStaticViewabilityBuild};
  return null;
}

/** Server-owned fresh snapshot and checked pin only; never writes settings or stored artifacts. */
export async function inspectViewabilitySite(snapshot, bytes, {runtime, prebidPin}) {
  const selected=profile(runtime);
  if (!selected || !runtime.capabilities?.includes('bid-viewability')) {
    return {compatible: false, reason: 'Choose and save script 3.35.0–3.35.4, 3.38.1 or 3.38.2 before enabling feedback.'};
  }
  const proof = await (selected.inspectViewabilityBuild ?? inspectViewabilityBuild)(bytes, prebidPin);
  if (!proof.supported) return {compatible: false, reason: proof.reason};
  try {
    const copy = structuredClone(snapshot), config = JSON.parse(copy.config.config_json);
    if (config.enablePrebid !== true) return {compatible: false, reason: 'Enable Prebid before enabling feedback.'};
    const settings = normalizeBidViewability(config.runtimeControls?.bidViewability);
    config.runtimeControls = {...config.runtimeControls, bidViewability: {...settings, enabled: true}};
    copy.config.config_json = JSON.stringify(config);
    const input = selected.previewInput(copy, runtime, '20000101_000000');
    const requirements = selected.prebidRequirements(input, config, prebidPin?.version);
    if (requirements.issues.length) return {compatible: false, reason: 'Review the site Prebid settings before enabling feedback.'};
    const installed = Array.isArray(prebidPin?.modules) ? prebidPin.modules : [];
    const missing = requirements.modules.filter(name => !installed.includes(name));
    if (missing.length) return {compatible: false, reason: 'The selected build is missing required site modules: ' + missing.join(', ') + '.'};
    return {compatible: true, reason: null};
  } catch {
    return {compatible: false, reason: 'Review the saved site settings before enabling bid viewability feedback.'};
  }
}

/** Checked artifact and fresh saved requirements; never fetches a model or writes a site. */
export async function inspectDynamicFloorsSite(snapshot, bytes, {runtime, prebidPin}) {
  const selected=profile(runtime);
  if(!selected||!runtime.capabilities?.includes('dynamic-price-floors'))return {compatible:false,reason:'Choose and save script 3.35.0–3.35.4, 3.38.1 or 3.38.2 before enabling a dynamic floor model.'};
  if(!['11.11.0','11.34.0'].includes(prebidPin?.version))return {compatible:false,reason:'Select a checked Prebid 11.11.0 or 11.34.0 build.'};
  try {
    const content=bytes instanceof Uint8Array?bytes:new Uint8Array(bytes);
    if(content.byteLength!==prebidPin.byteSize||await sha256(content)!==prebidPin.sha256)return {compatible:false,reason:'The selected Prebid bytes changed. Select a checked build.'};
    const copy=structuredClone(snapshot),config=JSON.parse(copy.config.config_json);
    const saved=normalizeDynamicFloors(config.runtimeControls?.dynamicFloors);
    // Readiness checks build/prerequisites, not endpoint availability. Actual
    // activation validates the operator's real URL before any settings write.
    config.runtimeControls={...config.runtimeControls,dynamicFloors:{...saved,endpoint:saved.endpoint||'https://floor-model.example.invalid/model.json',enabled:true}};
    copy.config.config_json=JSON.stringify(config);
    const input=selected.previewInput(copy,runtime,'20000101_000000');
    const requirements=selected.prebidRequirements(input,config,prebidPin.version);
    if(requirements.issues.length)return {compatible:false,reason:requirements.issues.map(row=>row.message).join(' ')};
    const installed=Array.isArray(prebidPin.modules)?prebidPin.modules:[];
    const missing=requirements.modules.filter(name=>!installed.includes(name));
    if(missing.length)return {compatible:false,reason:'The selected build is missing required site modules: '+missing.join(', ')+'.'};
    if(input.bidViewability.enabled){const proof=await (selected.inspectViewabilityBuild ?? inspectViewabilityBuild)(content,prebidPin);if(!proof.supported)return {compatible:false,reason:proof.reason};}
    return {compatible:true,reason:null};
  }catch{return {compatible:false,reason:'Review the saved model endpoint, manual floor fallback and site Prebid settings before enabling dynamic floors.'};}
}
