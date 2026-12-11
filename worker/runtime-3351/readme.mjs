export * from '../runtime-335/readme.mjs';
import {managedFullReadme as parentReadme} from '../runtime-335/readme.mjs';
export function managedFullReadme(input,prebid,pin){return parentReadme(input,prebid,pin).replace('Ad runtime 3.35.0','Ad runtime 3.35.1')+'\n3.35.1 cleanup correction\nCompleted promo/GAM bypasses release their readiness records. A deferred operation invalidated before native entry releases its caller lock, so a later visible/ready opportunity can recover. Ad selection, refresh timing, consent and native SDK bytes are retained.\n';}
