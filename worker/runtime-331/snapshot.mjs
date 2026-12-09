import {descriptor as parentDescriptor} from '../../.generated/runtime-330-manifest.mjs';
import {previewInput as parentInput} from '../runtime-330/snapshot.mjs';
import {normalizeBidViewability} from '../../shared/bid-viewability/settings.mjs';

export function previewInput(snapshot, descriptor, timestamp, takeOver = {enabled: false}, countryTarget = 'main') {
  if (descriptor?.id !== 'ad-runtime-3.31.0' || descriptor.version !== '3.31.0') {
    throw Error('Select the explicit bid viewability script 3.31.0.');
  }
  const config = JSON.parse(snapshot.config.config_json);
  const bidViewability = normalizeBidViewability(config.runtimeControls?.bidViewability);
  if (bidViewability.enabled && config.enablePrebid !== true) throw Error('Bid viewability requires Prebid to be enabled.');
  const inherited = structuredClone(snapshot), clean = JSON.parse(inherited.config.config_json);
  if (clean.runtimeControls) delete clean.runtimeControls.bidViewability;
  inherited.config.config_json = JSON.stringify(clean);
  const input = parentInput(inherited, parentDescriptor, timestamp, takeOver, countryTarget);
  input.core.generatorProfileId = descriptor.id;
  input.bidViewability = bidViewability;
  return input;
}
