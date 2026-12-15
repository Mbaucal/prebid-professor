import {packageReadme as baseReadme} from '../runtime-3302/readme.mjs';
export {bidCacheHtmlNote} from '../runtime-3302/readme.mjs';

export function packageReadme(input, pin, prebid) {
  const base = baseReadme(input,pin,prebid)
    .replace('\nBid caching in 3.30.2\n', '\nBid caching in 3.30.3\n')
    .replace('\nOrigin evidence in 3.30.2\n', '\nOrigin evidence in 3.30.3\n');
  return base + [
    '',
    'Optional local text during initial CMP loading',
    'This is off by default. Page authors can supply a first-party text message selected only by page content. Use it only on an eligible display placement. Keep member, promo-only and ad-free policies in your CMS.',
    'To opt in before the wrapper starts, add data-ad-cmp-promo="local" to the html element. Give the existing parent of a single display slot a data-ad-message attribute with the HTML-escaped sponsor or publisher text. Keep the existing slot and responsive height rules.',
    '',
    'Example markup (replace ExampleSlot with the existing position, and do not duplicate the slot)',
    '<div data-ad-message="Sponsored by Example"><div class="wrapperAd" id="ExampleSlot"></div></div>',
    '',
    'Example publisher CSS',
    '[data-ad-message] { position: relative; }',
    'html[data-ad-cmp-promo="local"][data-ad-cmp-waiting="true"] [data-ad-message]::after {',
    '  content: attr(data-ad-message); position: absolute; inset: 0; display: grid;',
    '  place-items: center; overflow: hidden; text-align: center; pointer-events: none;',
    '}',
    '',
    'After three seconds of unresolved initial CMP loading the wrapper marks the html element with data-ad-cmp-waiting="true". Reserve that attribute for the wrapper. The first user-decision phase or completed CMP decision ends the message before normal delivery. There is no message on subsequent consent changes.',
    'Use plain text only. Do not add trackers, third-party tags, storage or personal data. This message produces no GAM impression and starts no bid or ad request. Pending consent never switches GPT to limited ads by itself. The wrapper does not change the normal refresh schedule.',
    ''
  ].join('\n');
}
