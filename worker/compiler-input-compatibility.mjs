import {previewInput as html3414Preview4Input} from './runtime-3414-preview4/snapshot.mjs';
import {previewInput as html3414Preview3Input} from './runtime-3414-preview3/snapshot.mjs';
import {previewInput as html3414Preview2Input} from './runtime-3414-preview2/snapshot.mjs';
import {previewInput as html3414Input} from './runtime-3414/snapshot.mjs';
import {requireRevenue} from '../shared/revenue-optimization/settings.mjs';
import {requireRuntime339Settings} from './runtime-339/settings-guard.mjs';
import {requireConsentLifecycleRuntime} from '../shared/consent-lifecycle/settings.mjs';
import { requireBidderAccounts } from './site-runtime/bidder-account-settings.mjs';
import {requireAdaptiveTimeoutRuntime} from '../shared/auction-timeout/settings.mjs';
import {requireDynamicFloorsRuntime,requireKeywordGateRuntime} from './runtime-333/settings-guard.mjs';
import {previewInput as managedDisplayInput} from './runtime-334/snapshot.mjs';
import {previewInput as correctedManagedDisplayInput} from './runtime-3341/snapshot.mjs';
import * as full335Guards from './runtime-335/settings-guard.mjs';
import * as full3351Guards from './runtime-3351/settings-guard.mjs';
import * as full3352Guards from './runtime-3352/settings-guard.mjs';
import * as full3353Guards from './runtime-3353/settings-guard.mjs';
import * as full3354Guards from './runtime-3354/settings-guard.mjs';
import {requirePublisherCompatibilityRuntime} from './runtime-3373/settings-guard.mjs';
import {requireContainerLayoutRuntime} from './runtime-3374/settings-guard.mjs';
import {previewInput as html3413Input} from './runtime-3413/snapshot.mjs';
import {previewInput as html3412Input} from './runtime-3412/snapshot.mjs';
import {previewInput as html3411Input} from './runtime-3411/snapshot.mjs';
import {previewInput as html341Input} from './runtime-341/snapshot.mjs';
/** Mutable admin preflight. Historical compiler bytes remain unchanged. */
import { assertSizeMapCompatibility } from './site-runtime/size-map-compatibility.mjs';
export function assertCompilerStrings(value, field = 'Settings', depth = 0) {
  if (depth > 32) throw new Error(`${field} is too deeply nested.`);
  if (typeof value === 'string' && /[\u2028\u2029]/.test(value)) {
    throw new Error(`${field} contains a Unicode line separator (U+2028/U+2029). Replace it with a normal space before generating.`);
  }
  if (Array.isArray(value)) value.forEach((item, index) => assertCompilerStrings(item, `${field}[${index}]`, depth + 1));
  else if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) {
    if (/[\u2028\u2029]/.test(key)) throw new Error(`${field} contains a Unicode line separator in a field name. Replace it with a normal space before generating.`);
    assertCompilerStrings(item, `${field}.${key}`, depth + 1);
  }
}

export function supportsLiteralSchain(runtime) {
  return runtime?.capabilities?.includes('literal-schain') === true
    || [['tessera-3.16.1', '3.16.1'], ['tessera-3.16.2', '3.16.2']].some(([id, version]) =>
      (runtime?.runtimeId ?? runtime?.id) === id && (runtime?.runtimeVersion ?? runtime?.version) === version);
}

export function assertSchainCompatibility(schain, runtime) {
  if (!schain || schain.enabled === false || supportsLiteralSchain(runtime)) return;
  for (const [index, node] of (schain.nodes ?? []).entries()) {
    for (const field of ['sid', 'rid', 'name']) if (typeof node?.[field] === 'string' && /\$(?:\$|&|'|`)/.test(node[field])) {
      throw new Error(`SChain node ${index + 1}.${field} contains a replacement token unsupported by this script version. Use a literal-safe script version or correct the value before generating.`);
    }
  }
}

export function assertSnapshotCompilerCompatibility(snapshot, runtime) {
  const id=runtime?.id ?? runtime?.runtimeId,version=runtime?.version ?? runtime?.runtimeVersion;
  const descriptor={...runtime,id,version};
  if(id==='ad-runtime-3.41.4-preview.4'&&version==='3.41.4-preview.4'||id==='ad-runtime-3.41.4-preview.3'&&version==='3.41.4-preview.3'||id==='ad-runtime-3.41.4-preview.2'&&version==='3.41.4-preview.2'||id==='ad-runtime-3.41.4'&&version==='3.41.4'||id==='ad-runtime-3.41.0'&&version==='3.41.0'||id==='ad-runtime-3.41.1'&&version==='3.41.1'||id==='ad-runtime-3.41.2'&&version==='3.41.2'||id==='ad-runtime-3.41.3'&&version==='3.41.3'){
    // This profile validates its own requested/effective projection. Historical
    // version guards remain unchanged and never receive a counterfeit identity.
    const input=(version==='3.41.4-preview.4'?html3414Preview4Input:version==='3.41.4-preview.3'?html3414Preview3Input:version==='3.41.4-preview.2'?html3414Preview2Input:version==='3.41.4'?html3414Input:version==='3.41.3'?html3413Input:version==='3.41.2'?html3412Input:version==='3.41.1'?html3411Input:html341Input)(snapshot,descriptor,'20000101_000000');
    assertSizeMapCompatibility(snapshot,runtime);
    const config=JSON.parse(snapshot.config.config_json);
    if(config.enablePrebid){requireBidderAccounts(snapshot,runtime);requireAdaptiveTimeoutRuntime(config,runtime);}
    assertCommonSnapshotData(snapshot,runtime,config,{nativeData:config.enablePrebid,runtimeStrings:config.enablePrebid});
    // The private raw config retains dormant SSP preferences. Only normalized
    // effective output enters GAM-only JavaScript, so absent/incomplete native
    // setup must not become an OFF generation requirement.
    if(!config.enablePrebid)assertCompilerStrings(input,'GAM settings');
    return;
  }
  // The frozen revenue guard knows only 3.40.0. The corrective child still
  // validates every saved setting through its parent snapshot compiler.
  const revenueChild=id==='ad-runtime-3.40.1'&&version==='3.40.1'&&descriptor.capabilities?.includes('revenue-optimization');
  if(!revenueChild)requireRevenue(JSON.parse(snapshot.config.config_json),descriptor);
  requireRuntime339Settings(JSON.parse(snapshot.config.config_json),descriptor);
  requireConsentLifecycleRuntime(JSON.parse(snapshot.config.config_json),descriptor);
  requireContainerLayoutRuntime(JSON.parse(snapshot.config.config_json),descriptor);
  requirePublisherCompatibilityRuntime(JSON.parse(snapshot.config.config_json),descriptor);
  const managedInput=id==='ad-runtime-3.34.0'&&version==='3.34.0'?managedDisplayInput
    :id==='ad-runtime-3.34.1'&&version==='3.34.1'?correctedManagedDisplayInput:null;
  if (managedInput && runtime?.capabilities?.includes('managed-display')) {
    managedInput(snapshot, descriptor, '20000101_000000');
    return;
  }
  // Use the selected child's exact parent policy. Static HTML requires Prebid
  // for its keyword gate; managed GAM can instead pause its owned refresh.
  const cmpStatic=id==='ad-runtime-3.38.2'&&version==='3.38.2'?{...descriptor,id:'ad-runtime-3.33.0',version:'3.33.0'}:null;
  const fullGuards=id==='ad-runtime-3.38.1'&&version==='3.38.1'?{requireDynamicFloorsRuntime:(config)=>full3354Guards.requireDynamicFloorsRuntime(config,{...descriptor,id:'ad-runtime-3.35.4',version:'3.35.4'}),requireKeywordGateRuntime:(config)=>full3354Guards.requireKeywordGateRuntime(config,{...descriptor,id:'ad-runtime-3.35.4',version:'3.35.4'})}:id==='ad-runtime-3.35.0'&&version==='3.35.0'?full335Guards
    :id==='ad-runtime-3.35.1'&&version==='3.35.1'?full3351Guards
    :id==='ad-runtime-3.35.2'&&version==='3.35.2'?full3352Guards
    :id==='ad-runtime-3.35.3'&&version==='3.35.3'?full3353Guards
    :id==='ad-runtime-3.35.4'&&version==='3.35.4'?full3354Guards:null;
  assertSizeMapCompatibility(snapshot, runtime);
  requireBidderAccounts(snapshot, runtime);
  const config = JSON.parse(snapshot.config.config_json);
  requireAdaptiveTimeoutRuntime(config,runtime);
  if(fullGuards){
    fullGuards.requireDynamicFloorsRuntime(config,descriptor);
    fullGuards.requireKeywordGateRuntime(config,descriptor);
  }else{
    requireDynamicFloorsRuntime(config,cmpStatic??runtime);
    requireKeywordGateRuntime(config,cmpStatic??runtime);
  }
  assertCommonSnapshotData(snapshot,runtime,config);
}

function assertCommonSnapshotData(snapshot,runtime,config,{nativeData=true,runtimeStrings=true}={}){
  if(nativeData){
  for (const row of snapshot.bidders ?? []) assertCompilerStrings(JSON.parse(row.params_json), `Bidder ${row.bidder}.params`);
  for (const row of snapshot.overrides ?? []) assertCompilerStrings(JSON.parse(row.params_json), `Bidder override ${row.bidder}/${row.scope_key}.params`);
  assertCompilerStrings(config.userSync, 'User IDs');
  assertSchainCompatibility(config.runtimeControls?.schain, runtime);
  }
  if(runtimeStrings)assertCompilerStrings(config.runtimeControls, 'Runtime settings');
  for (const [key, rule] of [
    ...(snapshot.rules ?? []).map(row => [row.rule_key, JSON.parse(row.rule_json)]),
    ...Object.entries(config.advancedUnitRules ?? {}),
  ]) if (rule?.timeout !== undefined && (!Number.isInteger(rule.timeout) || rule.timeout < 100 || rule.timeout > 30000)) {
    throw new Error(`Unit rule ${key}.timeout must be an integer between 100 and 30000. Review the saved rule before generating.`);
  }
  for (const id of nativeData?config.userSync?.userIds ?? []:[]) if (id.name === 'id5Id' && (!Number.isInteger(id.params?.partner) || id.params.partner <= 0)) {
    throw new Error('ID5 params.partner must be a positive integer. Open User ID modules and save the corrected Partner Number before generating.');
  }
}
