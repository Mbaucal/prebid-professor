import {previewInput as previousInput} from '../runtime-329/snapshot.mjs';
export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false},countryTarget='main'){
 if(descriptor?.id!=='ad-runtime-3.30.0'||descriptor.version!=='3.30.0')throw Error('Select the explicit neutral 3.30 runtime.');
 return previousInput(snapshot,descriptor,timestamp,takeOver,countryTarget);
}
