import type {AdaptiveTimeoutPolicy} from '../auction-timeout/settings.mjs';
export const ADAPTIVE_TIMEOUT_FIELDS: ReadonlyArray<readonly [keyof Omit<AdaptiveTimeoutPolicy,'enabled'>,string,number,number]>;
export function adaptiveTimeoutValidationMessage(error:unknown):string|null;
