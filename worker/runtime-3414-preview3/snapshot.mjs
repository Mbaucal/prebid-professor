import {descriptor as parentDescriptor} from '../../.generated/runtime-3414-preview2-manifest.mjs';
import {previewInput as parentInput,compilationInput3414Preview2 as parentCompilationInput,bindNativeVersion3414Preview2 as parentBindNativeVersion} from '../runtime-3414-preview2/snapshot.mjs';

const prepared = new WeakMap();
/** A new explicit selection keeps the complete frozen Preview2 validation. */
export function previewInput(snapshot,descriptor,timestamp,takeOver,countryTarget) {
  if (descriptor?.id !== 'ad-runtime-3.41.4-preview.3' || descriptor.version !== '3.41.4-preview.3')
    throw Error('Select the explicit universal HTML runtime 3.41.4-preview.3.');
  const inherited = parentInput(snapshot,parentDescriptor,timestamp,takeOver,countryTarget);
  const input = {...inherited,core:{...inherited.core,generatorProfileId:descriptor.id}};
  prepared.set(input,{...parentCompilationInput(inherited),inherited,descriptor,fingerprint:JSON.stringify(input)});
  return input;
}
export function compilationInput3414Preview3(input) {
  const value = prepared.get(input);
  if (!value || JSON.stringify(input) !== value.fingerprint)
    throw Error('Universal HTML 3.41.4-preview.3 requires its unchanged validated snapshot.');
  parentCompilationInput(value.inherited);
  return value;
}
export function bindNativeVersion3414Preview3(input,version) {
  const value = compilationInput3414Preview3(input);
  parentBindNativeVersion(value.inherited,version);
  value.fingerprint = JSON.stringify(input);
  return input;
}
