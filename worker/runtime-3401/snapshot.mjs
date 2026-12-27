import {descriptor as parent} from '../../.generated/runtime-340-manifest.mjs';
import {previewInput as preview340} from '../runtime-340/snapshot.mjs';

const prepared = new WeakMap();
export function previewInput(snapshot,descriptor,timestamp,takeOver,countryTarget) {
  if (descriptor?.version!=='3.40.1' || descriptor.id!=='ad-runtime-3.40.1')
    throw Error('Select GAM / AdX revenue optimization 3.40.1.');
  if (JSON.parse(snapshot.config.config_json).enablePrebid!==false)
    throw Error('GAM / AdX 3.40.1 does not support Prebid.');
  const original=preview340(snapshot,parent,timestamp,takeOver,countryTarget);
  const input={...original,core:{...original.core,generatorProfileId:descriptor.id}};
  prepared.set(input,original);
  return input;
}
export function compilationInput3401(input) {
  const original=prepared.get(input);
  if (!original) throw Error('Revenue optimization 3.40.1 requires its validated snapshot.');
  return original;
}
