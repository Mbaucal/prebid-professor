import {descriptor as parentDescriptor} from '../../.generated/runtime-3352-manifest.mjs';
import {previewInput as parentInput} from '../runtime-3352/snapshot.mjs';
import {compilationInput,rememberInput} from '../runtime-3191/identity.mjs';
export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false},countryTarget='main'){
  if(descriptor?.id!=='ad-runtime-3.35.3'||descriptor.version!=='3.35.3')throw Error('Select the explicit full managed patch 3.35.3.');
  const input=parentInput(snapshot,parentDescriptor,timestamp,takeOver,countryTarget),identity=compilationInput(input);
  input.core.generatorProfileId=descriptor.id;input.managedDisplay.runtimeVersion='3.35.3';
  rememberInput(input,identity.safeInput,identity.identity);return input;
}
