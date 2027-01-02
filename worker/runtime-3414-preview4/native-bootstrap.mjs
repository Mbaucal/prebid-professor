import {compilationInput3414Preview4} from './snapshot.mjs';
import {mintVerifiedBootstrap3414Preview3,verifiedBootstrapMetadata3414Preview3,restoreSdkLeaseSource3414Preview3} from '../runtime-3414-preview3/native-bootstrap.mjs';
/** The opaque proof stays bound to this selection's unchanged inherited input. */
export function mintVerifiedBootstrap3414Preview4(input,prebid,requirements) {
  return mintVerifiedBootstrap3414Preview3(compilationInput3414Preview4(input).inherited,prebid,requirements);
}
export function verifiedBootstrapMetadata3414Preview4(input,token) {
  return verifiedBootstrapMetadata3414Preview3(compilationInput3414Preview4(input).inherited,token);
}
export const restoreSdkLeaseSource3414Preview4 = restoreSdkLeaseSource3414Preview3;
