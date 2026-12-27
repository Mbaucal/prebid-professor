import {compilationInput3414Preview3} from './snapshot.mjs';
import {mintVerifiedBootstrap3414Preview2,verifiedBootstrapMetadata3414Preview2,restoreSdkLeaseSource3414Preview2} from '../runtime-3414-preview2/native-bootstrap.mjs';
/** The opaque proof stays bound to this selection's unchanged inherited input. */
export function mintVerifiedBootstrap3414Preview3(input,prebid,requirements) {
  return mintVerifiedBootstrap3414Preview2(compilationInput3414Preview3(input).inherited,prebid,requirements);
}
export function verifiedBootstrapMetadata3414Preview3(input,token) {
  return verifiedBootstrapMetadata3414Preview2(compilationInput3414Preview3(input).inherited,token);
}
export const restoreSdkLeaseSource3414Preview3 = restoreSdkLeaseSource3414Preview2;
