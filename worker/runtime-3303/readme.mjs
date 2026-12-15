import {packageReadme as baseReadme} from '../runtime-3302/readme.mjs';
export {bidCacheHtmlNote} from '../runtime-3302/readme.mjs';

export function packageReadme(input, pin, prebid) {
  return baseReadme(input, pin, prebid)
    .replace('\nBid caching in 3.30.2\n', '\nBid caching in 3.30.3\n')
    .replace('\nOrigin evidence in 3.30.2\n', '\nOrigin evidence in 3.30.3\n');
}
