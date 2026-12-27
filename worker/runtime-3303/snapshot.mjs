import {descriptor as parent} from '../../.generated/runtime-330-manifest.mjs';
import {previewInput as parentInput} from '../runtime-330/snapshot.mjs';
import {countryRuleError, requireCountryRules} from './settings-guard.mjs';

export function previewInput(snapshot,descriptor,timestamp,takeOver={enabled:false},countryTarget='main') {
  if (descriptor?.id !== 'ad-runtime-3.30.3' || descriptor.version !== '3.30.3') throw Error('Select HTML 3.30.3.');
  requireCountryRules(snapshot,descriptor);
  // Before the historical adapter creates separate public and compiler inputs,
  // enforce conversion for every Prebid build without editing the saved site.
  const config = JSON.parse(snapshot.config.config_json);
  config.runtimeControls ??= {};
  config.runtimeControls.currencyConversion = {enabled:config.enablePrebid !== false};
  const copy = {...snapshot, config:{...snapshot.config, config_json:JSON.stringify(config)}};
  const input = parentInput(copy,parent,timestamp,takeOver,countryTarget);
  if (input.interstitialRules.usesGeo || Object.values(input.conditionalUnits).some(unit => unit.usesGeo) ||
      (input.bidderRules.enabled && input.bidderRules.rules.some(rule => rule.enabled && rule.countries.mode !== 'all'))) {
    throw countryRuleError();
  }
  input.core.generatorProfileId = descriptor.id;
  delete input.countrySignal;
  if (!input.options.enablePrebid) input.options.currencyConversion = {enabled:false,url:''};
  return input;
}
