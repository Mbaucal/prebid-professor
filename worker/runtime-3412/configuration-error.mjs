/** Frozen 3.41.2 copy of exact public adaptive-timeout diagnostics. */
export const ADAPTIVE_TIMEOUT_FIELDS = Object.freeze([
  ['minMs','Minimum local timeout',100,10000],
  ['maxMs','Maximum local timeout',100,10000],
  ['mobileAdjustmentMs','Mobile adjustment',0,5000],
  ['slowConnectionAdjustmentMs','Slow connection adjustment',0,5000],
  ['videoAdjustmentMs','Video adjustment',0,5000],
  ['additionalPositionMs','Each additional position',0,5000],
  ['maxPositionAdjustmentMs','Maximum position adjustment',0,5000],
].map(row=>Object.freeze(row)));
const messages = new Map([
  ['Adaptive auction timeout enabled must be a boolean.','Enable adaptive auction timeout must be on or off.'],
  ['Adaptive auction timeout minimum must not exceed maximum.','Minimum local timeout must not exceed Maximum local timeout.'],
  ...ADAPTIVE_TIMEOUT_FIELDS.map(([key,label,min,max])=>[
    `Adaptive auction timeout ${key} must be an integer between ${min} and ${max}.`,
    `${label} must be a whole number between ${min} and ${max} ms.`,
  ]),
]);
const publicMessages = new Set(messages.values());
/** Exact known diagnostics only: unknown compiler/storage errors must keep the caller's generic fallback. */
export function adaptiveTimeoutValidationMessage(error) {
  const message=error instanceof Error?error.message:'';
  return messages.get(message)??(publicMessages.has(message)?message:null);
}

/** Only known configuration diagnostics may cross the HTTP boundary. Compiler,
 * database and storage failures retain the generic public message. Historical
 * input adapters throw plain Errors, so keep their allowlist here in admin code. */
const FORMAT_DIAGNOSTICS=new Set([
  'TakeOver needs demand, closing and frequency settings.',
  'Choose GAM only or the site Prebid bidders for TakeOver.',
  'Saved ad position settings need review.',
  'Ad position settings refer to a missing or reserved unit.',
  'Use one TakeOver position per site.',
  'This pilot requires the checked Prebid 11.34.0 build with PubMatic.',
  'Enable Prebid before enabling outstream.',
]);
const GENERIC = 'The saved settings are not supported by this built-in runtime. Resolve configuration validation first.';
const COMBINED_PREVIEW_DIAGNOSTICS = new Set([
  'Saved revenue settings require GAM / AdX 3.40.0. Select that script or reset the revenue settings before generating.',
  'GAM / AdX 3.40.0 does not support Prebid.',
  'GAM / AdX 3.40.1 does not support Prebid.',
  'Saved centering, fixed parent measurement or articleTags options require GAM / AdX layout and tags 3.39.0. Select a compatible script explicitly or disable those options before generating; existing packages stay unchanged.',
  'GAM / AdX layout and tags 3.39.0 does not support Prebid.',
]);
const CMP_LIFECYCLE_DIAGNOSTICS = new Set([
  'Saved CMP recovery settings require script 3.38.0, 3.38.1 or 3.38.2. Select a compatible script explicitly before generating, or use the selected script default in Supply chain & consent.',
  'CMP recovery settings must be an object.',
  'CMP recovery mode must be recover or observe.',
  'CMP diagnostic wait must be a whole number between 1000 and 120000 ms.',
]);
const MANAGED_DISPLAY_DIAGNOSTICS = new Set([
  'Managed display 3.34.0 supports GAM/AdX only. Turn Prebid off explicitly before generating.',
  'Managed display 3.34.0 does not support TakeOver or special ad positions.',
  'Managed display 3.34.0 supports ordinary in-page display positions, not Sticky.',
  'Managed display 3.34.0 does not support saved Outstream or video positions.',
  'Managed display 3.34.0 does not support active conditional or country size-map rules.',
  'Managed display 3.34.0 does not support adaptive Prebid auction timeouts.',
  'Managed display 3.34.0 does not support active Prebid Deals.',
  'Managed display 3.34.0 does not support active OpenRTB placement signals.',
  'Managed display preserves CMP authority; another consent mode is unsupported.',
  'Choose HTML, React or Both for the integration kit.',
  ...['bidCache','bidViewability','dynamicFloors','bidderRules','contextualSignals','interstitialRules'].map(key=>`Managed display 3.34.0 does not support active ${key} settings.`),
]);
// The corrected GAM pilot retains these exact diagnostics; no future version
// or arbitrary message prefix gains permission to cross the HTTP boundary.
for(const message of [...MANAGED_DISPLAY_DIAGNOSTICS])if(message.startsWith('Managed display 3.34.0 ')){
  MANAGED_DISPLAY_DIAGNOSTICS.add(message.replace('Managed display 3.34.0 ','Managed display 3.34.1 '));
}
const DYNAMIC_FLOOR_DIAGNOSTICS = new Set([
  'Dynamic floors require the explicitly selected 3.32.0 runtime.',
  'Dynamic floors require Prebid to be enabled.',
  'Enable and save manual floors before enabling the dynamic model. They provide its fallback.',
  'Dynamic floors require manual floor currency EUR or USD.',
]);
const KEYWORD_GATE_DIAGNOSTICS = new Set([
  'Key-value Prebid control requires the explicitly selected 3.33.0 runtime.',
  'Enable Prebid before enabling key-value Prebid control.',
  'Key-value Prebid settings must contain plain JSON data.',
  'Key-value Prebid settings contain an unsupported field.',
  'Key-value Prebid enabled must be true or false.',
  'Key-value Prebid pauseRefresh must be true or false.',
  'Key-value name must be a string.',
  'Use a publisher key of 1–20 letters, digits, underscores or hyphens. Wrapper-owned keys cannot be used.',
  'Matching values must be a plain array of at most 32 strings.',
  'Matching values must contain strings only.',
  'Each matching value must contain 1–40 characters without control characters.',
  'Matching values must be unique. Values are case-sensitive.',
  'Enter a key-value name and at least one matching value before enabling the rule.',
]);
// Script version guidance for bidder accounts, bidder rules and bid caching (site-runtime/script-version-guidance.mjs).
// It names one or two versions (the smallest step and the newest), never more.
const RELEASE = String.raw`\d{1,3}\.\d{1,3}\.\d{1,3}`, CHOICE = String.raw`${RELEASE}(?: \(Preview\))?`;
const ACCOUNT = '[a-z][a-z0-9_-]{0,63}', OPTION = '(?:bidder accounts|bidder rules|bid caching|adaptive timeout)';
// Two to four options, joined as the guidance joins them: "a and b", "a, b and c".
const OPTIONS = `${OPTION}(?:, ${OPTION}){0,2} and ${OPTION}`;
// No version named (noScriptVersionText in site-runtime/script-versions.mjs): either no corrected version is offered
// while a version with a runtime notice still applies the options, or no version applies them.
const NOTICED = 'Versions with a runtime notice in Script setup still apply';
const NO_VERSION = `No corrected script version is offered that applies (?:${OPTION}\\. ${NOTICED} it|${OPTIONS} together\\. ${NOTICED} them)`
  + `|No available script version applies (?:${OPTION}|${OPTIONS} together)`;
const SCRIPT_GUIDANCE = new RegExp(`^(?:Script ${RELEASE}|This script) cannot apply (?:bidder accounts \\(${ACCOUNT}(?:, ${ACCOUNT}){0,2}(?: and [1-9]\\d{0,3} more)?\\)(?: or enabled bidder rules)?|enabled bidder rules)\\. `
  + `(?:(?:To keep them with your saved ${OPTION}(?:(?:, ${OPTION}){0,2} and ${OPTION})?, select|Select) ${CHOICE}(?: or ${CHOICE})? in Script setup and save(?:, or turn off bidder rules)?`
  + `|${NO_VERSION})\\. Your saved settings and previous packages are unchanged\\.$`, 'u');
const diagnostics = [
  SCRIPT_GUIDANCE,
  /^Adaptive auction timeout (?:requires script 3\.26\.0\. Select it in Script setup and save, or turn off adaptive timeout\. Your saved rules are kept\.|must be an object\.|contains an unsupported field\.)$/u,
  /^.{1,128}, mapping [1-9]\d*: (?:Enabled must be on or off|priority must be 0–10000|choose ALL or ANY conditions|invalid slot action|selected size map does not exist|choose a size map or a slot action|use 1–12 conditions|invalid key or operator|enter a condition value)\.$/u,
  /^.{1,128}: (?:use up to 100 key-value mappings|country conditions use equals, does not equal, exists or does not exist|enter a two-letter country code such as RS or DE)\.$/u,
  /^.{1,128} (?:needs a saved size map|has no enabled sizes)\.$/u,
  /^Invalid unit rule .{1,128}\.$/u,
  /^.{1,128}: key-value (?:rules currently support in-page Banner and Sticky positions\. Keep TakeOver on its saved responsive map|map rules currently support Banner\. Keep Outstream on its reviewed video size maps)\.$/u,
  /^.{1,128}: conditional rules on this (?:TakeOver|Outstream) position are not supported\. Keep its saved responsive map; use Banner or Sticky rules, or the separate Interstitial fallback rule\.$/u,
  /^Interstitial fallback (?:supports conditional slot actions only|uses Google responsive sizes\. Choose a slot action without a size map)\.$/u,
  /^Country and Interstitial fallback rules require script 3\.19\.0\. Select 3\.19\.0 in Script setup and save\. Your saved rules are kept\.$/u,
  /^Contextual signals require script 3\.21\.0\. Select it in Script setup and save, or turn off contextual signals\. Your mappings are kept\.$/u,
  /^Conditional mapping in .{1,128} requires the release overlay; this preview will not silently discard it\.$/u,
  /^Unit rule .{1,128}\.timeout must be an integer between 100 and 30000\. Review the saved rule before generating\.$/u,
  /^ID5 params\.partner must be a positive integer\. Open User ID modules and save the corrected Partner Number before generating\.$/u,
  /^SChain node [1-9]\d*\.(?:sid|rid|name) contains a replacement token unsupported by this script version\. Use a literal-safe script version or correct the value before generating\.$/u,
  /^.{1,200} contains a Unicode line separator(?: \(U\+2028\/U\+2029\)| in a field name)\. Replace it with a normal space before generating\.$/u,
  /^Script [\w.-]+ cannot use these viewport-height conditions: .+\. Browser viewport height is not reserved ad height\. Reserved CSS height is derived from Sizes\. For Banner or Sticky, select script 3\.20\.0 or later with viewport-height support\. If a height condition was unintended, explicitly set it to 0 in Size maps\. Responsive Outstream still requires width-only maps\. Your saved values are kept\.$/u,
];
export function configurationErrorMessage(error) {
  const message = error instanceof Error ? error.message : '';
  if(FORMAT_DIAGNOSTICS.has(message))return message;
  if(/^(?:Desktop width|Desktop closing time|Mobile closing time|TakeOver interval) must be a whole number between \d+ and \d+\.$/.test(message))return message;
  if (message.length > 4000 || /[\r\n\u0000-\u001f\u007f]/u.test(message)) return GENERIC;
  if (/^.{1,100}: add \d{1,4}×\d{1,4} to this position’s size map at each enabled breakpoint or choose a matching player size\.$/u.test(message)) return message;
  if (message === 'Publisher integration 3.37.0 requires GAM / AdX only. Disable Prebid explicitly.') return message;
  if (message === 'Publisher integration 3.37.0 requires GAM / AdX only.') return message;
  if (message === 'Publisher integration 3.37.0 supports Banner, Branding and Sticky. Disable TakeOver and Outstream for this profile.') return message;
  if (message === 'Publisher integration 3.37.1 requires GAM / AdX only. Disable Prebid explicitly.') return message;
  if (message === 'Publisher integration 3.37.1 requires GAM / AdX only.') return message;
  if (message === 'Publisher integration 3.37.1 supports Banner, Branding and Sticky. Disable TakeOver and Outstream for this profile.') return message;
  if (message === 'Saved publisher integration settings require script 3.37.0. Select it explicitly before generating; existing packages stay unchanged.') return message;
  if (message === 'Saved publisher integration settings require script 3.37.1. Select it explicitly before generating; existing packages stay unchanged.') return message;
  if (message === 'Publisher integration requires script 3.37.0 in GAM / AdX only mode. Select it explicitly in Script setup, or turn off publisher compatibility. Your saved settings and previous packages are unchanged.') return message;
  if (message === 'Publisher integration requires script 3.37.1 in GAM / AdX only mode. Select it explicitly in Script setup, or turn off publisher compatibility. Your saved settings and previous packages are unchanged.') return message;
  if (message === 'Publisher integration 3.37.2 requires GAM / AdX only. Disable Prebid explicitly.') return message;
  if (message === 'Publisher integration 3.37.2 requires GAM / AdX only.') return message;
  if (message === 'Publisher integration 3.37.2 supports Banner, Branding and Sticky. Disable TakeOver and Outstream for this profile.') return message;
  if (message === 'Saved publisher integration settings require script 3.37.2. Select it explicitly before generating; existing packages stay unchanged.') return message;
  if (message === 'Publisher integration requires script 3.37.2 in GAM / AdX only mode. Select it explicitly in Script setup, or turn off publisher compatibility. Your saved settings and previous packages are unchanged.') return message;
  if (message === 'Container recovery 3.37.4 requires GAM / AdX only. Disable Prebid explicitly.') return message;
  if (message === 'Container recovery 3.37.4 requires GAM / AdX only.') return message;
  if (message === 'Container recovery 3.37.4 supports Banner, Branding and Sticky. Disable TakeOver and Outstream for this profile.') return message;
  if (message === 'Saved container layout settings require script 3.37.4. Select it explicitly before generating; existing packages stay unchanged.'
    || message === 'Saved container layout settings require script 3.37.4 or 3.38.0. Select it explicitly before generating; existing packages stay unchanged.')
    return 'Saved container layout settings require script 3.37.4 or 3.38.0. Select it explicitly before generating; existing packages stay unchanged.';
  if (message === 'Publisher integration 3.37.3 requires GAM / AdX only. Disable Prebid explicitly.') return message;
  if (message === 'Publisher integration 3.37.3 requires GAM / AdX only.') return message;
  if (message === 'Publisher integration 3.37.3 supports Banner, Branding and Sticky. Disable TakeOver and Outstream for this profile.') return message;
  if (message === 'Saved publisher integration settings require script 3.37.3. Select it explicitly before generating; existing packages stay unchanged.') return message;
  if (message === 'Publisher integration requires script 3.37.3 in GAM / AdX only mode. Select it explicitly in Script setup, or turn off publisher compatibility. Your saved settings and previous packages are unchanged.') return message;
  if (message === 'React 3.30.4 supports standard GAM display slots only. Disable Prebid and special formats or choose another version.') return message;
  if (message === 'React 3.30.4 has no GEO lookup. Remove active geo_country conditions or choose another version.') return message;
  if (message === 'HTML 3.30.2 has no GEO lookup. Remove active geo_country conditions and bidder country filters or select a script with country support.') return message;
  if (message === 'HTML 3.30.3 has no GEO lookup. Remove active geo_country conditions and bidder country filters or select a script with country support.') return message;
  if (message === 'HTML 3.30.1 has no GEO lookup. Remove active geo_country conditions and bidder country filters or select a script with country support.') return message;
  if (/^Revenue settings for [A-Za-z0-9_.-]{1,128}: (?:refresh step [0-9]+ must be at least 30 seconds|Sticky refresh must be at least 30 seconds|Exit at must be below Enter at|adaptive maximum must cover the base distance)\.$/.test(message)) return message;
  const adaptive=adaptiveTimeoutValidationMessage(error);
  if(adaptive)return adaptive;
  return COMBINED_PREVIEW_DIAGNOSTICS.has(message) || CMP_LIFECYCLE_DIAGNOSTICS.has(message) || MANAGED_DISPLAY_DIAGNOSTICS.has(message) || DYNAMIC_FLOOR_DIAGNOSTICS.has(message) || KEYWORD_GATE_DIAGNOSTICS.has(message) || diagnostics.some(pattern => pattern.test(message)) ? message : GENERIC;
}
/** Whether the error is one of the known configuration diagnostics, shown as is, rather than the generic message. */
export function knownConfigurationError(error) {
  return configurationErrorMessage(error) !== GENERIC;
}
