import {descriptor as previous} from '../../.generated/runtime-3372-manifest.mjs';
import {previewInput as previousInput} from '../runtime-3372/snapshot.mjs';
export {escapePublisherDomId,publisherStickyStyles} from '../runtime-3372/snapshot.mjs';

const preparedInputs=new WeakMap();
export function compilationInput3373(input){
  const prepared=preparedInputs.get(input);
  if(!prepared)throw Error('Publisher integration compiler requires its validated 3.37.3 snapshot.');
  return prepared;
}
export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false},countryTarget='main'){
  if(descriptor?.id!=='ad-runtime-3.37.3'||descriptor.version!=='3.37.3')throw Error('Select Publisher integration 3.37.3.');
  let inherited;
  try{inherited=previousInput(snapshot,previous,timestamp,takeOver,countryTarget);}
  catch(error){
    if(error instanceof Error&&[
      'Publisher integration 3.37.2 requires GAM / AdX only. Disable Prebid explicitly.',
      'Publisher integration 3.37.2 supports Banner, Branding and Sticky. Disable TakeOver and Outstream for this profile.',
    ].includes(error.message))error.message=error.message.replace('3.37.2','3.37.3');
    throw error;
  }
  const input={...inherited,core:{...inherited.core,generatorProfileId:descriptor.id},
    novostiReadiness:{enabled:inherited.novostiLayout.enabled,bindings:Object.values(inherited.publisherBindings)}};
  preparedInputs.set(input,inherited);
  return input;
}
