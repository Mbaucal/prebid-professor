import {compilationInput3414} from './snapshot.mjs';
import {mintVerifiedBootstrap3413,verifiedBootstrapMetadata3413,restoreSdkLeaseSource3413} from '../runtime-3413/native-bootstrap.mjs';
/** The opaque proof stays bound to this selection's unchanged inherited input. */
export function mintVerifiedBootstrap3414(input,prebid,requirements) {
  return mintVerifiedBootstrap3413(compilationInput3414(input).inherited,prebid,requirements);
}
export function verifiedBootstrapMetadata3414(input,token) {
  return verifiedBootstrapMetadata3413(compilationInput3414(input).inherited,token);
}
export const restoreSdkLeaseSource3414 = restoreSdkLeaseSource3413;
