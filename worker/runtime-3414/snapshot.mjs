import {descriptor as parentDescriptor} from '../../.generated/runtime-3413-manifest.mjs';
import {previewInput as parentInput,compilationInput3413,bindNativeVersion3413} from '../runtime-3413/snapshot.mjs';

const prepared = new WeakMap();
/** A new explicit selection keeps the complete frozen parent's validation. */
export function previewInput(snapshot,descriptor,timestamp,takeOver,countryTarget) {
  if (descriptor?.id !== 'ad-runtime-3.41.4' || descriptor.version !== '3.41.4')
    throw Error('Select the explicit universal HTML runtime 3.41.4.');
  const inherited = parentInput(snapshot,parentDescriptor,timestamp,takeOver,countryTarget);
  const input = {...inherited,core:{...inherited.core,generatorProfileId:descriptor.id}};
  prepared.set(input,{...compilationInput3413(inherited),inherited,descriptor,fingerprint:JSON.stringify(input)});
  return input;
}
export function compilationInput3414(input) {
  const value = prepared.get(input);
  if (!value || JSON.stringify(input) !== value.fingerprint)
    throw Error('Universal HTML 3.41.4 requires its unchanged validated snapshot.');
  compilationInput3413(value.inherited);
  return value;
}
export function bindNativeVersion3414(input,version) {
  const value = compilationInput3414(input);
  bindNativeVersion3413(value.inherited,version);
  value.fingerprint = JSON.stringify(input);
  return input;
}
