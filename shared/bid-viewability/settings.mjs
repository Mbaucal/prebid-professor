export const DEFAULT_BID_VIEWABILITY = Object.freeze({enabled: false, firePixels: false});

export function normalizeBidViewability(value) {
  if (value === undefined) return {...DEFAULT_BID_VIEWABILITY};
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new Error('Bid viewability settings must be an object.');
  }
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new Error('Bid viewability settings must contain plain JSON data.');
  const keys = Reflect.ownKeys(value);
  if (keys.length > 2 || keys.some(key => typeof key !== 'string' || !Object.hasOwn(DEFAULT_BID_VIEWABILITY, key))) {
    throw new Error('Bid viewability settings contain an unsupported field.');
  }
  const result = {...DEFAULT_BID_VIEWABILITY};
  for (const key of keys) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field?.enumerable || !Object.hasOwn(field, 'value')) throw new Error('Bid viewability settings must contain plain JSON data.');
    if (typeof field.value !== 'boolean') throw new Error(`Bid viewability ${key} must be true or false.`);
    result[key] = field.value;
  }
  if (result.firePixels && !result.enabled) {
    throw new Error('Enable bid viewability feedback before allowing its tracking pixels.');
  }
  return result;
}

/** Invalid saved choices stay visible for explicit recovery; never write on read. */
export function readSavedBidViewability(value) {
  try { return {settings: normalizeBidViewability(value), validationIssue: null}; }
  catch (error) {
    const saved = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    return {
      settings: {enabled: Object.getOwnPropertyDescriptor(saved, 'enabled')?.value === true,
        firePixels: Object.getOwnPropertyDescriptor(saved, 'firePixels')?.value === true},
      validationIssue: error instanceof Error ? error.message : 'Bid viewability settings need review.',
    };
  }
}
