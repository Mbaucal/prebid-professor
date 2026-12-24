import {descriptor as parentDescriptor} from '../../.generated/runtime-3412-manifest.mjs';
import {previewInput as parentInput,compilationInput3412,bindNativeVersion3412} from '../runtime-3412/snapshot.mjs';

const prepared = new WeakMap();
/** A new explicit selection keeps the complete frozen parent's validation. */
export function previewInput(snapshot,descriptor,timestamp,takeOver,countryTarget) {
  if (descriptor?.id !== 'ad-runtime-3.41.3' || descriptor.version !== '3.41.3')
    throw Error('Select the explicit universal HTML runtime 3.41.3.');
  const inherited = parentInput(snapshot,parentDescriptor,timestamp,takeOver,countryTarget);
  const input = {...inherited,core:{...inherited.core,generatorProfileId:descriptor.id}};
  prepared.set(input,{...compilationInput3412(inherited),inherited,descriptor,fingerprint:JSON.stringify(input)});
  return input;
}
export function compilationInput3413(input) {
  const value = prepared.get(input);
  if (!value || JSON.stringify(input) !== value.fingerprint)
    throw Error('Universal HTML 3.41.3 requires its unchanged validated snapshot.');
  compilationInput3412(value.inherited);
  return value;
}
export function bindNativeVersion3413(input,version) {
  const value = compilationInput3413(input);
  bindNativeVersion3412(value.inherited,version);
  value.fingerprint = JSON.stringify(input);
  return input;
}
