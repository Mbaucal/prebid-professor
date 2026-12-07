/** Versioned placement metadata contract. Existing frozen runtimes do not read it. */
import {validateAdUnitCode} from '../gam/ad-unit-code.mjs';

export const PLACEMENT_POSITION_VALUES = Object.freeze([0, 1, 3, 4, 5, 6, 7]);
const devices = ['desktop', 'tablet', 'mobile'];
const own = (object, key) => Object.hasOwn(object, key);
function object(value, allowed, label) {
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value))
      || Object.getOwnPropertySymbols(value).length) throw Error(`${label} must be an object.`);
  for (const key of Object.getOwnPropertyNames(value)) {
    if (allowed && !allowed.includes(key)) throw Error(`${label} contains an unsupported field: ${key}.`);
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    if (!descriptor.enumerable || !own(descriptor, 'value')) throw Error(`${label} fields must be saved values.`);
  }
}
function position(value, label) {
  if (!Number.isInteger(value) || !PLACEMENT_POSITION_VALUES.includes(value)) {
    throw Error(`${label} must be 0 (Unknown), 1 (Above the fold), 3 (Below the fold), 4 (Header), 5 (Footer), 6 (Sidebar) or 7 (Full screen).`);
  }
  return value;
}
export function normalizePlacementSignal(value) {
  if (value === undefined) return {pos: 0, devices: {}};
  object(value, ['pos', 'devices', 'gpid'], 'Placement signals');
  const result = {pos: own(value, 'pos') ? position(value.pos, 'Ad position') : 0, devices: {}};
  if (own(value, 'devices')) {
    object(value.devices, devices, 'Device position overrides');
    for (const device of devices) if (own(value.devices, device)) {
      result.devices[device] = position(value.devices[device], `${device} ad position`);
    }
  }
  if (own(value, 'gpid')) {
    if (typeof value.gpid !== 'string' || !value.gpid.trim() || value.gpid.length > 512 || /[\u0000-\u001f\u007f]/.test(value.gpid)) {
      throw Error('GPID override must be a non-empty value of at most 512 characters without control characters. Leave it empty to use the automatic GPID.');
    }
    result.gpid = value.gpid;
  }
  return result;
}
export function normalizePlacementSignals(value, units) {
  const result = {schemaVersion: 1, units: Object.create(null)};
  if (value === undefined) return result;
  object(value, ['schemaVersion', 'units'], 'Placement signal settings');
  if (!own(value, 'schemaVersion') || value.schemaVersion !== 1 || !own(value, 'units')) throw Error('Placement signal settings require schemaVersion 1 and units.');
  object(value.units, null, 'Placement signal units');
  const codes = Object.keys(value.units);
  if (codes.length > 1000) throw Error('Use at most 1000 placement signal positions.');
  const known = units === undefined ? null : new Set(units.map(unit => typeof unit === 'string' ? unit : unit.code));
  for (const code of codes.sort()) {
    const errors = validateAdUnitCode(code);
    if (errors.length) throw Error(`Placement signal position ${code}: ${errors.join(' ')}`);
    if (known && !known.has(code)) throw Error(`Placement signals refer to a missing ad unit: ${code}.`);
    const signal = normalizePlacementSignal(value.units[code]);
    // Unknown with no overrides is the absent/default policy. Own-key storage
    // also supports GAM codes such as __proto__, constructor and toString.
    if (signal.pos !== 0 || Object.keys(signal.devices).length || own(signal, 'gpid')) {
      Object.defineProperty(result.units, code, {value: signal, enumerable: true, writable: true, configurable: true});
    }
  }
  return result;
}
export function placementSignalsEntries(value, units) {
  const normalized = normalizePlacementSignals(value, units);
  return Object.entries(normalized.units).map(([code, signal]) => ({code, ...signal}));
}
