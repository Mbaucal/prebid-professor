export {bidCacheReadme,bidCacheHtmlNote} from '../runtime-330/readme.mjs';
import {normalizeBidViewability} from '../../shared/bid-viewability/settings.mjs';

export function bidViewabilityReadme(input){
  const settings=normalizeBidViewability(input.bidViewability);
  if(!settings.enabled)return '\nBid viewability in 3.31.0\nOff. This package installs no bid viewability feedback controller, observers or senders. Selecting 3.31.0 does not enable feedback. Existing auction, cache, refresh and consent rules remain in force.\n';
  return '\nBid viewability in 3.31.0\nOn for supported client-side Banner demand using the exact reviewed Prebid 11.34.0 display build. A natural GPT viewability event is eligible only after exact owned request, admitted bid and successful native render-instance evidence agree. Direct/AdX/backfill, empty slots, unsupported formats, ambiguous ownership, stale renders, destroyed/replaced frames and changed or unknown consent do not fabricate feedback. Unproven cases omit feedback while ordinary ad delivery continues.\n'+
    'Current completed CMP scope, matching native consent, the native TCF Purpose 7 rule and activity permission must all allow reporting. These checks do not override a CMP rejection or grant consent after a timeout. Missing proof APIs or unavailable browser observation support omit feedback. No polling service, collector or new GAM key-value is added.\n'+
    'Feedback deliberately requires both the installed native TCF Purpose 7 rule and activity permission: a higher-priority activity allow override cannot bypass a Purpose 7 denial for this feedback. Exact bidder aliases and their registered vendor identity are checked. These extra restrictions apply to feedback only.\n'+
    (settings.firePixels?'Tracking pixels: explicitly enabled for eligible native feedback, subject to the same evidence and reporting permissions.\n':'Tracking pixels: off. Feedback does not fire the native viewability tracker pixels.\n')+
    'Native bidder callbacks and deferred billing are separate native delegations; a bidder may have no callback, and enabling pixels is not the switch for those delegations. Each proved owned bid is attempted at most once. Local diagnostics distinguish event emission, callback availability/delegation, pixel delegation and deferred billing; none proves SSP receipt, acceptance, payment or higher revenue.\n'+
    'SafeFrame, native-format, video, custom renderers and slots whose earlier request history was not observed are outside this feedback proof. Reusing the same bid object in a second render is not re-admitted. Pagehide ends feedback ownership; a restored BFCache document keeps ordinary ad behavior but needs a full reload to create a new feedback owner. These conservative skips never disable bidding or cached-bid selection.\n'+
    'This package requires reviewed executable bytes as well as every module required by the saved site settings. The custom adViewability module is built with the pinned source patch and is not a stock Prebid Download module. A module name, upload label or matching version alone is not proof. Preserve the complete matched package. Hosted publisher/CMP/creative verification remains necessary before rollout.\n';
}

export function bidViewabilityHtmlNote(input){
  const settings=normalizeBidViewability(input.bidViewability);
  return settings.enabled?'<!-- Bid viewability feedback is on for the verified native display build; see README.txt for proof, consent and tracker scope. -->':
    '<!-- Bid viewability feedback is off. -->';
}
