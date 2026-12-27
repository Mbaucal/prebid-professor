import {descriptor as parent} from '../../.generated/runtime-3303-manifest.mjs';
import {previewInput as parentInput} from '../runtime-3303/snapshot.mjs';
import {normalizePublisherCompatibility} from '../../shared/publisher-compatibility/settings.mjs';

const scopes = new Set(['__DEFAULT__','__ATF__','__BTF__','__INTERSTITIAL__']);
const dictionary = (value, rename) => value && typeof value === 'object' && !Array.isArray(value)
  ? Object.fromEntries(Object.entries(value).map(([key, child]) => [rename(key), child])) : value;

/** Adapt a private snapshot. Saved logical inventory/rule identities never change. */
export function compatibilitySnapshot(snapshot, settings) {
  const copy = structuredClone(snapshot), config = JSON.parse(copy.config.config_json);
  const ids = new Map((copy.units ?? []).map(unit => [unit.code, settings.enabled ? settings.units[unit.code]?.domId || unit.code : unit.code]));
  const id = code => ids.get(code) ?? code;
  const scope = code => scopes.has(code) ? code : id(code);
  copy.units = copy.units.map(unit => ({...unit, code:id(unit.code)}));
  copy.rules = (copy.rules ?? []).map(row => ({...row, rule_key:scope(row.rule_key)}));
  copy.overrides = (copy.overrides ?? []).map(row => ({...row, scope_key:['adunit','slot'].includes(row.scope_type) ? id(row.scope_key) : row.scope_key}));
  if (config.advancedUnitRules) config.advancedUnitRules = dictionary(config.advancedUnitRules, scope);
  if (config.unitRules) config.unitRules = dictionary(config.unitRules, scope);
  const runtime = config.runtimeControls ?? {};
  for (const key of ['adPositions']) if (runtime[key]) runtime[key] = dictionary(runtime[key], id);
  if (runtime.sticky) for (const key of ['bottomAdUnitId','topAdUnitId']) if (Object.hasOwn(runtime.sticky,key)) runtime.sticky[key] = id(runtime.sticky[key]);
  if (runtime.takeOver?.adUnitCode) runtime.takeOver.adUnitCode = id(runtime.takeOver.adUnitCode);
  if (runtime.outstream?.units) runtime.outstream.units = dictionary(runtime.outstream.units,id);
  if (runtime.bidCache?.positionOverrides) runtime.bidCache.positionOverrides = dictionary(runtime.bidCache.positionOverrides,id);
  if (runtime.placementSignals?.units) runtime.placementSignals.units = dictionary(runtime.placementSignals.units,id);
  if (runtime.floors?.rules) runtime.floors.rules = dictionary(runtime.floors.rules,id);
  if (runtime.deals?.entries) runtime.deals.entries = runtime.deals.entries.map(entry => ({...entry,positions:entry.positions?.map(id)}));
  // Preserve the conventional bottom Sticky default when its DOM name differs.
  if (!Object.hasOwn(runtime.sticky ?? {},'bottomAdUnitId') && ids.has('Sticky')) runtime.sticky = {...runtime.sticky,bottomAdUnitId:id('Sticky')};
  config.runtimeControls = runtime;
  copy.config.config_json = JSON.stringify(config);
  return copy;
}

export function previewInput(snapshot, descriptor, timestamp, takeOver={enabled:false}, countryTarget='main') {
  if (descriptor?.id !== 'ad-runtime-3.37.0' || descriptor.version !== '3.37.0') throw Error('Select Publisher integration 3.37.0.');
  const config = JSON.parse(snapshot.config.config_json);
  if (config.enablePrebid !== false) throw Error('Publisher integration 3.37.0 requires GAM / AdX only. Disable Prebid explicitly.');
  const compatibility = normalizePublisherCompatibility(config.runtimeControls?.publisherCompatibility, snapshot.units);
  const copy = compatibilitySnapshot(snapshot, compatibility);
  const physicalTakeOver = structuredClone(takeOver);
  if (physicalTakeOver.adUnitCode && compatibility.enabled) physicalTakeOver.adUnitCode = compatibility.units[physicalTakeOver.adUnitCode]?.domId || physicalTakeOver.adUnitCode;
  const input = parentInput(copy, parent, timestamp, physicalTakeOver, countryTarget);
  if (input.overlay || input.options.takeOver?.enabled || input.outstream.disabledRefreshCodes.length) throw Error('Publisher integration 3.37.0 supports Banner, Branding and Sticky. Disable TakeOver and Outstream for this profile.');
  input.core.generatorProfileId = descriptor.id;
  input.publisherCompatibility = compatibility;
  input.publisherBindings = Object.fromEntries(snapshot.units.filter(unit => unit.enabled === 1 && unit.type !== 'DRAFT').map(unit => {
    const mapping = compatibility.enabled ? compatibility.units[unit.code] ?? {} : {};
    const domId = mapping.domId || unit.code;
    return [domId, {code:unit.code, domId,
      gamPath:mapping.gamPath || snapshot.site.gam_path.replace(/\/?$/, '/') + (mapping.gamCode || unit.code),
      position:Object.hasOwn(mapping,'position') ? mapping.position : compatibility.enabled&&compatibility.sendPosition ? unit.code : null}];
  }));
  return input;
}
