import {descriptor as parent} from '../../.generated/runtime-3303-manifest.mjs';
import {previewInput as htmlInput} from '../runtime-3303/snapshot.mjs';
import {countryRuleError} from '../runtime-3303/settings-guard.mjs';
import {requireDisplay, displayError} from './settings-guard.mjs';

export function previewInput(snapshot, descriptor, timestamp, takeOver = {enabled:false}, countryTarget = 'main') {
  if (descriptor?.id !== 'ad-runtime-3.30.4' || descriptor.version !== '3.30.4') throw Error('Select React 3.30.4.');
  const config = JSON.parse(snapshot.config.config_json);
  if (config.enablePrebid !== false || takeOver.enabled || config.runtimeControls?.placementSignals?.enabled) throw displayError();
  let input;
  try {
    input = htmlInput(snapshot, parent, timestamp, takeOver, countryTarget);
  } catch (error) {
    if (error.message !== countryRuleError().message) throw error;
    throw Object.assign(new Error('React 3.30.4 has no GEO lookup. Remove active geo_country conditions or choose another version.'), {status:422});
  }
  requireDisplay(input);
  input.core.generatorProfileId = descriptor.id;
  return input;
}
