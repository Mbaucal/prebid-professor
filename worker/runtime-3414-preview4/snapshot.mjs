import {descriptor as parentDescriptor} from '../../.generated/runtime-3414-preview3-manifest.mjs';
import {previewInput as parentInput,compilationInput3414Preview3 as parentCompilationInput,bindNativeVersion3414Preview3 as parentBindNativeVersion} from '../runtime-3414-preview3/snapshot.mjs';

const prepared = new WeakMap();
/** A new explicit selection keeps the complete frozen Preview3 validation. */
export function previewInput(snapshot,descriptor,timestamp,takeOver,countryTarget) {
  if (descriptor?.id !== 'ad-runtime-3.41.4-preview.4' || descriptor.version !== '3.41.4-preview.4')
    throw Error('Select the explicit universal HTML runtime 3.41.4-preview.4.');
  const inherited = parentInput(snapshot,parentDescriptor,timestamp,takeOver,countryTarget);
  const input = {...inherited,core:{...inherited.core,generatorProfileId:descriptor.id}};
  prepared.set(input,{...parentCompilationInput(inherited),inherited,descriptor,fingerprint:JSON.stringify(input)});
  return input;
}
export function compilationInput3414Preview4(input) {
  const value = prepared.get(input);
  if (!value || JSON.stringify(input) !== value.fingerprint)
    throw Error('Universal HTML 3.41.4-preview.4 requires its unchanged validated snapshot.');
  parentCompilationInput(value.inherited);
  return value;
}
export function bindNativeVersion3414Preview4(input,version) {
  const value = compilationInput3414Preview4(input);
  parentBindNativeVersion(value.inherited,version);
  value.fingerprint = JSON.stringify(input);
  return input;
}
