import {descriptor as parentDescriptor} from '../../.generated/runtime-331-manifest.mjs';
import {previewInput as parentInput} from '../runtime-331/snapshot.mjs';
import {normalizeDynamicFloors} from '../../shared/dynamic-floors/settings.mjs';
import {requireDynamicFloorsRuntime} from './settings-guard.mjs';

export function previewInput(snapshot, descriptor, timestamp, takeOver = {enabled: false}, countryTarget = 'main') {
  if (descriptor?.id !== 'ad-runtime-3.32.0' || descriptor.version !== '3.32.0') throw Error('Select the explicit dynamic floors script 3.32.0.');
  const config = JSON.parse(snapshot.config.config_json);
  requireDynamicFloorsRuntime(config, descriptor);
  const dynamicFloors = normalizeDynamicFloors(config.runtimeControls?.dynamicFloors);
  const inherited = structuredClone(snapshot), clean = JSON.parse(inherited.config.config_json);
  if (clean.runtimeControls) delete clean.runtimeControls.dynamicFloors;
  inherited.config.config_json = JSON.stringify(clean);
  const input = parentInput(inherited, parentDescriptor, timestamp, takeOver, countryTarget);
  if(dynamicFloors.enabled){
    const names=new Set();
    for(const unit of input.core.explicitUnits){
      const name=unit.id.toLowerCase();
      if(names.has(name))throw Error('Dynamic floor models require case-insensitive unique ad unit codes.');
      names.add(name);
    }
  }
  input.core.generatorProfileId = descriptor.id;
  input.dynamicFloors = dynamicFloors;
  return input;
}
