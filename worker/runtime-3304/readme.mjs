import {packageReadme as htmlReadme} from '../runtime-3303/readme.mjs';

export function packageReadme(input, pin) {
  const unit = input.core.explicitUnits.find(u => u.type === 'BTF') || input.core.explicitUnits[0];
  const id = JSON.stringify(unit.id);
  return htmlReadme(input, pin, null).replace('HTML ad runtime', 'React with regular HTML divs, version') + `
React integration
The site decides which members may see ads. Only mount these divs for eligible views. Keep site offers and ad-free views separate. Remove the ad divs when eligibility changes.
Use one GPT script and one wrapper per document. Remove the former GPT setup, including any slot, display, refresh and cleanup calls. No additional React provider is needed.
Set the approved window.adsKeywords before startup. Keep page keywords stable within this document. A scan does not reset page targeting or start a new page.
Use an empty div with a unique ID from div-export.csv. In JSX an example is
<div className="wrapperAd" id=${id} />
Keep the React key stable across ordinary renders. For a user action that replaces the results, mount a new element with the same ID only where the content changed. The wrapper observes these changes automatically. Avoid hidden duplicate divs and reserve space with min-height.css.
After a committed change, window.__ADS_SCAN?.() can also request a check. If a user action changed the content but React reused the div, call window.__ADS_SCAN?.({renew:[${id}]}) once for the affected placement. Do not call renew on every render, scroll, timer or data poll.
Changes settle for 500 ms, up to 2 seconds per burst. Eligibility, CMP and layout checks can take longer. Replaced slots wait for at least 50% visibility, including above-the-fold positions. A newly discovered ID follows its ordinary first-load rule.
Each placement has up to 20 renewals per document. The first request for that ID does not count toward the limit, even if the div changed while consent was pending. Timed refreshes have their own limit. After the last renewal the current ad may still refresh. The next replacement keeps its reserved space and stays empty. Other IDs continue normally. A new document resets the counts.
Use window.__ADS_SCAN.snapshot() to check tracked IDs, removals and renewals. renewCounts lists renewals sent per ID. renewalsCapped counts replacements blocked by the limit across all IDs. Confirm the outgoing GAM targeting on staging.

Reporting
The first request for a replacement is tagged refresh_policy=user_action and refresh_count=0. This label identifies a replacement even when it carries the first request for that ID. The browser cannot determine why the application replaced the node. Keep automatic remounts out of this flow. Verify user-action and timed refresh declarations for the applicable inventory in GAM. No account settings are changed by this package.
`;
}
