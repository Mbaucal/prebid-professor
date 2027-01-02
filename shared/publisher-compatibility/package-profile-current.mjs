/** Platform admission extends the frozen historical package family. */
import {hasPublisherIntegration as historical} from './package-profile.mjs';
import {isHtml3411Runtime,isHtml3412Runtime,isHtml3413Runtime,isHtml3414Runtime,isHtml3414Preview2Runtime,isHtml3414Preview3Runtime,isHtml3414Preview4Runtime} from '../runtime-html/artifact-profile.mjs';
export {publisherIntegrationCsv} from './package-profile.mjs';
export const hasPublisherIntegration = runtime => historical(runtime) ||
  (isHtml3411Runtime(runtime)||isHtml3412Runtime(runtime)||isHtml3413Runtime(runtime)||isHtml3414Runtime(runtime)||isHtml3414Preview2Runtime(runtime)||isHtml3414Preview3Runtime(runtime)||isHtml3414Preview4Runtime(runtime)) && Array.isArray(runtime?.capabilities) && runtime.capabilities.includes('publisher-compatibility');
