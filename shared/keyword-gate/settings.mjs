export const DEFAULT_KEYWORD_GATE = Object.freeze({enabled: false, key: '', values: Object.freeze([]), pauseRefresh: true});

const RESERVED = /^(?:geo_country|variant|versionid|refresh_count|refresh_bucket|refresh_interval|refresh_policy|__proto__|constructor|prototype)$/i;
const KEY = /^[A-Za-z0-9_-]{1,20}$/;
const CONTROL = /[\u0000-\u001f\u007f]/;

/** A saved exact-match rule, never executable code or an inferred audience. */
export function normalizeKeywordGate(value) {
  if (value === undefined) return {enabled: false, key: '', values: [], pauseRefresh: true};
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || ![Object.prototype, null].includes(Object.getPrototypeOf(value))) {
    throw new Error('Key-value Prebid settings must contain plain JSON data.');
  }
  const result = {enabled: false, key: '', values: [], pauseRefresh: true};
  const keys = Reflect.ownKeys(value);
  if (keys.length > 4 || keys.some(key => typeof key !== 'string' || !Object.hasOwn(result, key))) {
    throw new Error('Key-value Prebid settings contain an unsupported field.');
  }
  for (const key of keys) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field?.enumerable || !Object.hasOwn(field, 'value')) throw new Error('Key-value Prebid settings must contain plain JSON data.');
    if (key === 'enabled' || key === 'pauseRefresh') {
      if (typeof field.value !== 'boolean') throw new Error(`Key-value Prebid ${key} must be true or false.`);
      result[key] = field.value;
    } else if (key === 'key') {
      if (typeof field.value !== 'string') throw new Error('Key-value name must be a string.');
      result.key = field.value.trim();
      if (result.key && (!KEY.test(result.key) || RESERVED.test(result.key) || /^(?:hb_|aq_)/i.test(result.key))) {
        throw new Error('Use a publisher key of 1–20 letters, digits, underscores or hyphens. Wrapper-owned keys cannot be used.');
      }
    } else {
      const input = field.value;
      if (!Array.isArray(input) || Object.getPrototypeOf(input) !== Array.prototype || input.length > 32
          || Reflect.ownKeys(input).length !== input.length + 1) {
        throw new Error('Matching values must be a plain array of at most 32 strings.');
      }
      const values = [];
      for (let index = 0; index < input.length; index++) {
        const item = Object.getOwnPropertyDescriptor(input, String(index));
        if (!item?.enumerable || !Object.hasOwn(item, 'value') || typeof item.value !== 'string') {
          throw new Error('Matching values must contain strings only.');
        }
        const normalized = item.value.trim();
        if (!normalized || normalized.length > 40 || CONTROL.test(normalized)) {
          throw new Error('Each matching value must contain 1–40 characters without control characters.');
        }
        if (values.includes(normalized)) throw new Error('Matching values must be unique. Values are case-sensitive.');
        values.push(normalized);
      }
      result.values = values;
    }
  }
  if (result.enabled && (!result.key || !result.values.length)) throw new Error('Enter a key-value name and at least one matching value before enabling the rule.');
  return result;
}

/** Display an invalid saved rule without changing it on GET or unrelated saves. */
export function readSavedKeywordGate(value) {
  try { return {settings: normalizeKeywordGate(value), validationIssue: null}; }
  catch (error) {
    const saved = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const key = Object.getOwnPropertyDescriptor(saved, 'key')?.value;
    const values = Object.getOwnPropertyDescriptor(saved, 'values')?.value;
    return {settings: {
      enabled: Object.getOwnPropertyDescriptor(saved, 'enabled')?.value === true,
      key: typeof key === 'string' ? key : '',
      values: Array.isArray(values) ? Array.from({length: Math.min(values.length, 32)}, (_, index) => Object.getOwnPropertyDescriptor(values, String(index))?.value).filter(item => typeof item === 'string') : [],
      pauseRefresh: Object.getOwnPropertyDescriptor(saved, 'pauseRefresh')?.value !== false,
    }, validationIssue: error instanceof Error ? error.message : 'Saved key-value Prebid settings need review.'};
  }
}
