/** Platform admission extends the frozen historical package family. */
import {hasPublisherIntegration as historical} from './package-profile.mjs';
import {isHtml3411Runtime} from '../runtime-html/artifact-profile.mjs';
export {publisherIntegrationCsv} from './package-profile.mjs';
export const hasPublisherIntegration = runtime => historical(runtime) ||
  isHtml3411Runtime(runtime) && Array.isArray(runtime?.capabilities) && runtime.capabilities.includes('publisher-compatibility');
