import {descriptor as parentDescriptor} from '../../.generated/runtime-3354-manifest.mjs';
import {previewInput as parentInput} from '../runtime-3354/snapshot.mjs';
import {compilationInput,rememberInput} from '../runtime-3191/identity.mjs';
export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false},countryTarget='main'){
  if(descriptor?.id!=='ad-runtime-3.36.0'||descriptor.version!=='3.36.0')throw Error('Select the explicit managed runtime 3.36.0.');
  const input=parentInput(snapshot,parentDescriptor,timestamp,takeOver,countryTarget),identity=compilationInput(input);
  input.core.generatorProfileId=descriptor.id;input.managedDisplay.runtimeVersion='3.36.0';
  rememberInput(input,identity.safeInput,identity.identity);return input;
}
