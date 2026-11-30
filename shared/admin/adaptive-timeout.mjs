/** Mutable admin presentation only. The runtime normalizer and its release closure stay frozen. */
export const ADAPTIVE_TIMEOUT_FIELDS = Object.freeze([
  ['minMs','Minimum local timeout',100,10000],
  ['maxMs','Maximum local timeout',100,10000],
  ['mobileAdjustmentMs','Mobile adjustment',0,5000],
  ['slowConnectionAdjustmentMs','Slow connection adjustment',0,5000],
  ['videoAdjustmentMs','Video adjustment',0,5000],
  ['additionalPositionMs','Each additional position',0,5000],
  ['maxPositionAdjustmentMs','Maximum position adjustment',0,5000],
].map(row=>Object.freeze(row)));
const messages = new Map([
  ['Adaptive auction timeout enabled must be a boolean.','Enable adaptive auction timeout must be on or off.'],
  ['Adaptive auction timeout minimum must not exceed maximum.','Minimum local timeout must not exceed Maximum local timeout.'],
  ...ADAPTIVE_TIMEOUT_FIELDS.map(([key,label,min,max])=>[
    `Adaptive auction timeout ${key} must be an integer between ${min} and ${max}.`,
    `${label} must be a whole number between ${min} and ${max} ms.`,
  ]),
]);
const publicMessages = new Set(messages.values());
/** Exact known diagnostics only: unknown compiler/storage errors must keep the caller's generic fallback. */
export function adaptiveTimeoutValidationMessage(error) {
  const message=error instanceof Error?error.message:'';
  return messages.get(message)??(publicMessages.has(message)?message:null);
}
