export * from '../runtime-3354/readme.mjs';
import {managedFullReadme as parentReadme} from '../runtime-3354/readme.mjs';

export function managedFullReadme(input, prebid, pin) {
  return parentReadme(input, prebid, pin).replace('Ad runtime 3.35.4', 'Ad runtime 3.36.0') + `
3.36.0 HTML and React
For regular banners, the viewport map determines the possible sizes. The wrapper then checks which widths fit inside the position. If none fit, the position waits. Give each host its available layout width independently of any creative and reserve height in the page layout. A resize alone does not reload an existing ad. Special formats keep their own rules.
Initial requests follow the configured immediate or lazy loading rule. For 30 continuous seconds at half visibility before refresh, set both visibility thresholds to 50%, disable accumulation and set the interval and minimum gap to at least 30 seconds. Other eligibility rules may delay or prevent a refresh.
The supplied loader can preload same-origin scripts. It keeps execution in order and respects the existing consent checks. See the integration instructions for the preloadScripts option.
`;
}
