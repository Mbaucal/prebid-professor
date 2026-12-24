import {compilationInput3413} from './snapshot.mjs';
import {mintVerifiedBootstrap3412,verifiedBootstrapMetadata3412,restoreSdkLeaseSource3412} from '../runtime-3412/native-bootstrap.mjs';
/** The opaque proof stays bound to this selection's unchanged inherited input. */
export function mintVerifiedBootstrap3413(input,prebid,requirements) {
  return mintVerifiedBootstrap3412(compilationInput3413(input).inherited,prebid,requirements);
}
export function verifiedBootstrapMetadata3413(input,token) {
  return verifiedBootstrapMetadata3412(compilationInput3413(input).inherited,token);
}
export const restoreSdkLeaseSource3413 = restoreSdkLeaseSource3412;
