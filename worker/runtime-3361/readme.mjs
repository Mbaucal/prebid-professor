export * from '../runtime-336/readme.mjs';
import {managedFullReadme as parentReadme} from '../runtime-336/readme.mjs';

export function managedFullReadme(input, prebid, pin) {
  return parentReadme(input, prebid, pin).replace('Ad runtime 3.36.0', 'Ad runtime 3.36.1')
    .replace('3.36.0 HTML and React', '3.36.1 HTML and React') + `
Each managed refresh starts a new visibility period when GPT reports the render result. Time waiting for a response does not count. If another integration owns the same GPT slot ID, remove the earlier setup and reload the document.
Give empty React slots a layout width, including inside a flex container. When a route or member offer replaces an ad, unmount the inactive position.
`;
}
