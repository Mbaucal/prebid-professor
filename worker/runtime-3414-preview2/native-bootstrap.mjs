import {compilationInput3414Preview2} from './snapshot.mjs';
import {mintVerifiedBootstrap3414,verifiedBootstrapMetadata3414,restoreSdkLeaseSource3414} from '../runtime-3414/native-bootstrap.mjs';
/** The opaque proof stays bound to this selection's unchanged inherited input. */
export function mintVerifiedBootstrap3414Preview2(input,prebid,requirements) {
  return mintVerifiedBootstrap3414(compilationInput3414Preview2(input).inherited,prebid,requirements);
}
export function verifiedBootstrapMetadata3414Preview2(input,token) {
  return verifiedBootstrapMetadata3414(compilationInput3414Preview2(input).inherited,token);
}
export const restoreSdkLeaseSource3414Preview2 = restoreSdkLeaseSource3414;
