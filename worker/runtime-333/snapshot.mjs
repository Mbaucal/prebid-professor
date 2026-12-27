import {descriptor as parentDescriptor} from '../../.generated/runtime-332-manifest.mjs';
import {previewInput as parentInput} from '../runtime-332/snapshot.mjs';
import {normalizeKeywordGate} from '../../shared/keyword-gate/settings.mjs';
import {requireKeywordGateRuntime,requireBidViewabilityRuntime,requireDynamicFloorsRuntime} from './settings-guard.mjs';

export function previewInput(snapshot, descriptor, timestamp, takeOver = {enabled:false}, countryTarget = 'main') {
  if(descriptor?.id!=='ad-runtime-3.33.0'||descriptor.version!=='3.33.0')throw Error('Select the explicit key-value Prebid script 3.33.0.');
  const config=JSON.parse(snapshot.config.config_json);
  requireKeywordGateRuntime(config,descriptor);
  requireBidViewabilityRuntime(config,descriptor);
  requireDynamicFloorsRuntime(config,descriptor);
  const keywordGate=normalizeKeywordGate(config.runtimeControls?.keywordGate);
  const inherited=structuredClone(snapshot),clean=JSON.parse(inherited.config.config_json);
  if(clean.runtimeControls)delete clean.runtimeControls.keywordGate;
  inherited.config.config_json=JSON.stringify(clean);
  const input=parentInput(inherited,parentDescriptor,timestamp,takeOver,countryTarget);
  input.core.generatorProfileId=descriptor.id;
  input.keywordGate=keywordGate;
  return input;
}
