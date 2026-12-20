export const DEFAULT_DYNAMIC_FLOORS = Object.freeze({enabled: false, endpoint: ''});

/** Public publisher-hosted model URL; no admin-side request is made here. */
export function validateDynamicFloorEndpoint(endpoint) {
  if (typeof endpoint !== 'string' || !endpoint || endpoint.length > 2048) {
    throw new Error('Dynamic floor model endpoint must be a HTTPS URL of at most 2048 characters.');
  }
  let url;
  try { url = new URL(endpoint); } catch { throw new Error('Dynamic floor model endpoint must be an absolute HTTPS URL.'); }
  if (!/^https:\/\//i.test(endpoint) || url.protocol !== 'https:' || !url.hostname || /[\s\\]/.test(endpoint)) {
    throw new Error('Dynamic floor model endpoint must be an absolute HTTPS URL.');
  }
  if (url.username || url.password || endpoint.includes('#')) {
    throw new Error('Dynamic floor model endpoint cannot contain credentials or a fragment.');
  }
  return endpoint;
}

export function normalizeDynamicFloors(value) {
  if (value === undefined) return {...DEFAULT_DYNAMIC_FLOORS};
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('Dynamic floor settings must be an object.');
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== Object.prototype && prototype !== null) throw new Error('Dynamic floor settings must contain plain JSON data.');
  const keys = Reflect.ownKeys(value);
  if (keys.length > 2 || keys.some(key => typeof key !== 'string' || !Object.hasOwn(DEFAULT_DYNAMIC_FLOORS, key))) {
    throw new Error('Dynamic floor settings contain an unsupported field.');
  }
  const result = {...DEFAULT_DYNAMIC_FLOORS};
  for (const key of keys) {
    const field = Object.getOwnPropertyDescriptor(value, key);
    if (!field?.enumerable || !Object.hasOwn(field, 'value')) throw new Error('Dynamic floor settings must contain plain JSON data.');
    if (key === 'enabled') {
      if (typeof field.value !== 'boolean') throw new Error('Dynamic floors enabled must be true or false.');
      result.enabled = field.value;
    } else {
      if (typeof field.value !== 'string' || field.value.length > 2048) throw new Error('Dynamic floor model endpoint must be a string of at most 2048 characters.');
      result.endpoint = field.value.trim();
    }
  }
  if (result.enabled) validateDynamicFloorEndpoint(result.endpoint);
  return result;
}

/** Keep malformed saved choices visible and recoverable without writing on GET. */
export function readSavedDynamicFloors(value) {
  try { return {settings: normalizeDynamicFloors(value), validationIssue: null}; }
  catch (error) {
    const saved = value && typeof value === 'object' && !Array.isArray(value) ? value : {};
    const endpoint = Object.getOwnPropertyDescriptor(saved, 'endpoint')?.value;
    return {
      settings: {enabled: Object.getOwnPropertyDescriptor(saved, 'enabled')?.value === true,
        endpoint: typeof endpoint === 'string' ? endpoint : ''},
      validationIssue: error instanceof Error ? error.message : 'Dynamic floor settings need review.',
    };
  }
}
