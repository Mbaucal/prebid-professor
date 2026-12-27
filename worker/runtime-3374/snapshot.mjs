import { descriptor as previous } from '../../.generated/runtime-3371-manifest.mjs';
import { previewInput as previousInput } from '../runtime-3371/snapshot.mjs';
import { normalizeContainerLayoutSettings } from '../../shared/container-layout/settings.mjs';
export { escapePublisherDomId, publisherStickyStyles } from '../runtime-3371/snapshot.mjs';
const preparedInputs = new WeakMap();
export function compilationInput3374(input) {
    const value = preparedInputs.get(input);
    if (!value)
        throw Error('Container recovery compiler requires its validated 3.37.4 snapshot.');
    return value;
}
export function previewInput(snapshot, descriptor, timestamp, takeOver = { enabled: false }, countryTarget = 'main') {
    if (descriptor?.id !== 'ad-runtime-3.37.4' || descriptor.version !== '3.37.4')
        throw Error('Select Container recovery 3.37.4.');
    const config = JSON.parse(snapshot.config.config_json), settings = normalizeContainerLayoutSettings(config.runtimeControls, snapshot.units);
    // The frozen integration compiler preserves site identity; layout is added here.
    let inherited;
    try {
        inherited = previousInput(snapshot, previous, timestamp, takeOver, countryTarget);
    }
    catch (error) {
        if (error instanceof Error)
            error.message = error.message.replaceAll('Publisher integration 3.37.1', 'Container recovery 3.37.4');
        throw error;
    }
    const sticky = inherited.publisherBindings[inherited.options.sticky.bottomAdUnitId], stickyPolicy = sticky && settings.layoutPolicies[sticky.code];
    if (stickyPolicy && (stickyPolicy.availableSpace.enabled || stickyPolicy.contentAlignment.enabled))
        throw Error('Bottom sticky keeps its managed layout; remove its optional container layout policy.');
    const input = { ...inherited, core: { ...inherited.core, generatorProfileId: descriptor.id }, ...settings };
    preparedInputs.set(input, inherited);
    return input;
}
