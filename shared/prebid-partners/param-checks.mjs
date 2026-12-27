// Non-blocking checks of saved bidder params for common partners. Every rule follows the partner adapter's
// isBidRequestValid or request builder in the vendored Prebid 11.34.0 bundles (vendor/prebid/*/prebid.js):
// Prebid drops, or cannot build, a request that a rule here flags, so that partner never bids.
// Partners without a verified rule get no warning rather than a guess.

const present = (params, key) => Object.hasOwn(params, key) && params[key] !== undefined && params[key] !== null;
const wholeNumber = (value) => !Number.isNaN(Number.parseInt(value));
const MAGNITE = ['accountId', 'siteId', 'zoneId'];
const SMART = ['siteId', 'pageId', 'formatId'];
const REGIONS = ['prebid-eu', 'prebid-us', 'prebid-asia'];

// value(layer): a value saved in one layer (base params or one override) that the adapter cannot use.
// missing(merged): what the params a unit receives (base with overrides on top) still lack.
const RULES = {
  adf: {
    name: 'Adform (adf)',
    missing: (p) => (p.mid || (p.inv && p.mname) ? [] : ['needs mid, or inv together with mname']),
  },
  criteo: {
    name: 'Criteo',
    missing: (p) => (p.networkId || p.zoneId ? [] : ['needs networkId (or zoneId)']),
  },
  ix: {
    name: 'Index Exchange (ix)',
    value: (p) => (present(p, 'siteId') && typeof p.siteId !== 'string' && typeof p.siteId !== 'number' ? ['siteId must be a string or a number'] : []),
    missing: (p) => (present(p, 'siteId') ? [] : ['needs siteId']),
  },
  magnite: {
    name: 'Magnite',
    value: (p) => MAGNITE.filter((key) => present(p, key) && !wholeNumber(p[key])).map((key) => `${key} must be a whole number, such as 12345`),
    missing: (p) => MAGNITE.filter((key) => !present(p, key)).map((key) => `needs ${key}`),
  },
  openx: {
    name: 'OpenX',
    missing: (p) => [
      ...(p.delDomain || p.platform ? [] : ['needs delDomain (or platform)']),
      ...(p.unit ? [] : ['needs unit for video and native requests; banner requests with sizes go out without it']),
    ],
  },
  pubmatic: {
    name: 'PubMatic',
    value: (p) => [
      ...(present(p, 'publisherId') && typeof p.publisherId !== 'string' ? ['publisherId must be a string in quotes, such as "156209": Prebid drops PubMatic requests with a numeric publisherId'] : []),
      ...(present(p, 'adSlot') && typeof p.adSlot !== 'string' ? ['adSlot must be a string, such as "slot@300x250": the PubMatic adapter fails on any other type'] : []),
    ],
    missing: (p) => (present(p, 'publisherId') ? [] : ['needs publisherId as a string']),
  },
  rtbhouse: {
    name: 'RTB House',
    value: (p) => (present(p, 'region') && !REGIONS.includes(p.region) ? ['region must be prebid-eu, prebid-us or prebid-asia'] : []),
    missing: (p) => [
      ...(present(p, 'region') ? [] : ['needs region (prebid-eu, prebid-us or prebid-asia)']),
      ...(p.publisherId ? [] : ['needs publisherId']),
    ],
  },
  smartadserver: {
    name: 'Smart AdServer',
    value: (p) => (present(p, 'domain') && !(typeof p.domain === 'string' && /^https:\/\/[^/\s?#]+$/.test(p.domain))
      ? ['domain must be an https origin without a path or trailing slash, such as https://prg.smartadserver.com: the adapter adds /prebid/v1 to it'] : []),
    missing: (p) => SMART.filter((key) => !p[key]).map((key) => `needs ${key}`),
  },
};

const plain = (value) => (value && typeof value === 'object' && !Array.isArray(value) ? value : {});
const format = (rule, problems, scope = '') => problems.map((problem) => `${rule.name}${scope}: ${problem}.`);

/** Problems with one set of params as Prebid receives it for a unit. */
export function bidderParamWarnings(adapter, params) {
  const rule = RULES[adapter];
  if (!rule) return [];
  const p = plain(params);
  return format(rule, [...(rule.value?.(p) ?? []), ...rule.missing(p)]);
}

/**
 * Warnings for a saved account: base params, and every enabled override merged onto them.
 * At run time a unit receives the base params with its device, slot and ad-unit overrides on top. An override is
 * checked together with the enabled overrides of the other scopes, so the check never claims a field is missing
 * that another scope may supply.
 */
export function bidderAccountParamWarnings(adapter, baseParams, overrides = []) {
  const rule = RULES[adapter];
  const empty = { base: [], overrides: overrides.map(() => []) };
  if (!rule) return empty;
  const base = plain(baseParams);
  const enabled = overrides.map((row) => row && row.enabled !== false);
  const baseUsed = Object.keys(base).length > 0;
  const scope = overrides.some((_, index) => enabled[index]) ? ' (units without an override)' : '';
  return {
    base: [
      ...format(rule, rule.value?.(base) ?? []),
      ...(baseUsed ? format(rule, rule.missing(base), scope) : []),
    ],
    overrides: overrides.map((row, index) => {
      if (!enabled[index]) return [];
      const own = plain(row.params);
      const others = overrides.filter((other, at) => at !== index && enabled[at] && other.scopeType !== row.scopeType).map((other) => plain(other.params));
      const merged = Object.assign({}, base, ...others, own);
      return format(rule, [...(rule.value?.(own) ?? []), ...rule.missing(merged)]);
    }),
  };
}

/** The adapter codes of a Prebid build's module list, for example magniteBidAdapter -> magnite. */
export function buildAdapterCodes(modules) {
  return [...new Set((Array.isArray(modules) ? modules : [])
    .map((name) => (typeof name === 'string' ? /^([A-Za-z0-9][A-Za-z0-9_-]*)BidAdapter$/.exec(name)?.[1] : null))
    .filter(Boolean))].sort();
}

/** The warning for an enabled account whose adapter the active build lacks, or null. */
export function buildAdapterWarning(adapter, codes) {
  if (!codes.length || codes.includes(adapter)) return null;
  const magnite = adapter === 'rubicon' ? " Magnite's adapter code in the bundled Prebid 11 builds is magnite, not rubicon." : '';
  return `The active Prebid build has no ${adapter}BidAdapter. On the Prebid.js page, download a new build with the current prebid-config.json, upload it and activate it before generating.${magnite}`;
}
