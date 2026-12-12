import * as parent from '../runtime-3354/site-runtime-selection.mjs';
import {previewInput} from './snapshot.mjs';

export {RuntimeSelectionError} from '../runtime-3354/site-runtime-selection.mjs';
export function prepareSiteRuntimeSelection(options, bucket) {
  return parent.prepareSiteRuntimeSelection({...options, inputAdapter: options.inputAdapter ?? previewInput}, bucket);
}
export function readPinnedSiteRuntime(options, bucket) {
  return parent.readPinnedSiteRuntime({...options, inputAdapter: options.inputAdapter ?? previewInput}, bucket);
}
