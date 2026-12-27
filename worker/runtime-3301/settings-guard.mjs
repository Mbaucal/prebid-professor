import {requireRevenueRuntime as previousGuard} from '../runtime-330/settings-guard.mjs';
import {requireCountryRules as previousCountryGuard} from '../runtime-319/settings-guard.mjs';
export {hasRevenueSettings} from '../runtime-330/settings-guard.mjs';

const isLocalHtml = descriptor => descriptor?.id === 'ad-runtime-3.30.1' && descriptor.version === '3.30.1';

export function requireRevenueRuntime(config, descriptor) {
  if (!isLocalHtml(descriptor)) previousGuard(config, descriptor);
}

export function countryRuleError() {
  return Object.assign(new Error('HTML 3.30.1 has no GEO lookup. Remove active geo_country conditions and bidder country filters or select a script with country support.'), {status:422});
}

// Non-geographic interstitial fallbacks remain available in this profile.
export function requireCountryRules(snapshot, descriptor) {
  if (!isLocalHtml(descriptor)) return previousCountryGuard(snapshot, descriptor);
  const config = JSON.parse(snapshot.config.config_json);
  const mappings = new Map((snapshot.rules ?? []).map(row => [row.rule_key, JSON.parse(row.rule_json)?.conditionalMappings]));
  for (const [key, rule] of Object.entries(config.advancedUnitRules ?? {})) {
    if (rule && Object.hasOwn(rule,'conditionalMappings')) mappings.set(key,rule.conditionalMappings);
  }
  for (const rules of mappings.values()) {
    if (Array.isArray(rules) && rules.some(rule => rule?.enabled !== false &&
        rule?.conditions?.some(condition => condition?.key?.trim() === 'geo_country'))) throw countryRuleError();
  }
  const policy = config.runtimeControls?.bidderRules;
  if (config.enablePrebid !== false && policy?.enabled && policy.rules?.some(rule =>
      rule.enabled && rule.countries?.mode !== 'all')) throw countryRuleError();
}
