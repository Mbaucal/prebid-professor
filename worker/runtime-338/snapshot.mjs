import {descriptor as staticDescriptor} from '../../.generated/runtime-333-manifest.mjs';
import {previewInput as staticInput} from '../runtime-333/snapshot.mjs';
import {descriptor as publisherDescriptor} from '../../.generated/runtime-3374-manifest.mjs';
import {descriptor as fullDescriptor} from '../../.generated/runtime-3354-manifest.mjs';
import {previewInput as publisherInput} from '../runtime-3374/snapshot.mjs';
import {previewInput as fullInput} from '../runtime-3354/snapshot.mjs';
import {normalizeConsentLifecycleSettings} from '../../shared/consent-lifecycle/settings.mjs';
const inputs=new WeakMap();
export function parentProfile(snapshot,descriptor){
  return descriptor?.version==='3.38.2'?staticDescriptor:descriptor?.version==='3.38.1'?fullDescriptor:publisherDescriptor;
}
export function parentSnapshot(snapshot){
  const config=JSON.parse(snapshot.config.config_json);
  if(config.runtimeControls)delete config.runtimeControls.consentLifecycle;
  return {...snapshot,config:{...snapshot.config,config_json:JSON.stringify(config)}};
}
export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false},countryTarget='main'){
  if(!['3.38.0','3.38.1','3.38.2'].includes(descriptor?.version)||descriptor.id!=='ad-runtime-'+descriptor.version)throw Error('Select an explicit CMP lifecycle profile.');
  const parent=parentProfile(snapshot,descriptor),config=JSON.parse(snapshot.config.config_json),clean=parentSnapshot(snapshot);
  const original=(parent===staticDescriptor?staticInput:parent===publisherDescriptor?publisherInput:fullInput)(clean,parent,timestamp,takeOver,countryTarget);
  const input={...original,core:{...original.core,generatorProfileId:descriptor.id},consentLifecycle:normalizeConsentLifecycleSettings(config.runtimeControls?.consentLifecycle)};
  inputs.set(input,{parent,input:original,descriptor});return input;
}
export function compilationInput338(input){const prepared=inputs.get(input);if(!prepared)throw Error('CMP lifecycle requires its validated snapshot.');return prepared;}
