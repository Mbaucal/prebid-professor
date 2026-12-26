/** Prebid bidder codes are case-sensitive and may start with a digit (yahooAds, 33across). Saved bidder
 * accounts, the Prebid build check and released generators accept only lower-case codes that start with a
 * letter (shared/bidder-accounts/settings.mjs and modules.mjs, part of released runtime closures). A code
 * outside that set is refused with its reason here instead of being lower-cased into an adapter name that
 * Prebid does not have. Saved lower-case codes are unaffected. */
const SAVED = /^[a-z][a-z0-9_-]{0,63}$/;
const PREBID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** Returns why `value` cannot be saved as a bidder or base adapter code, or null when it can. */
export function bidderCodeProblem(value, label = 'Bidder code') {
  const code = String(value ?? '').trim();
  if (!code) return `${label} is required.`;
  if (SAVED.test(code)) return null;
  if (!PREBID.test(code)) return `${label} must start with a lower-case letter and use only lower-case letters, numbers, underscore or dash.`;
  const supported = 'saved bidder accounts, the Prebid build check and generated scripts accept only lower-case codes that start with a letter, so this partner cannot be added in this version';
  if (/[A-Z]/.test(code)) {
    const digit = /^[0-9]/.test(code) ? ' and starts with a digit' : '';
    return `${label} "${code}" has upper-case letters${digit}. Prebid bidder codes are case-sensitive (adapter ${code}BidAdapter), but ${supported}: saving "${code.toLowerCase()}" would never call that adapter. If the partner's Prebid code is lower-case, enter it exactly in lower case.`;
  }
  return `${label} "${code}" starts with a digit. Prebid allows that (adapter ${code}BidAdapter), but ${supported}.`;
}
