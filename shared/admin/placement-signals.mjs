/** Admin diagnostics only; the versioned runtime contract remains unchanged. */
const labels=['Placement signals','Device position overrides','Placement signal settings','Placement signal units'];
const positionSuffix=' must be 0 (Unknown), 1 (Above the fold), 3 (Below the fold), 4 (Header), 5 (Footer), 6 (Sidebar) or 7 (Full screen).';
const messages=new Set([
 ...['Ad position','desktop ad position','tablet ad position','mobile ad position'].map(label=>label+positionSuffix),
 ...labels.flatMap(label=>[`${label} must be an object.`,`${label} fields must be saved values.`]),
 'Placement signal settings require schemaVersion 1 and units.',
 'Use at most 1000 placement signal positions.',
 'GPID override must be a non-empty value of at most 512 characters without control characters. Leave it empty to use the automatic GPID.',
]);
export function placementSignalsValidationMessage(error){
 const message=error instanceof Error?error.message:'';
 if(messages.has(message))return message;
 for(const label of labels)if(message.startsWith(label+' contains an unsupported field: '))return label+' contains an unsupported field. Use the displayed placement fields only.';
 if(message.startsWith('Placement signals refer to a missing ad unit: '))return 'Placement signals refer to a missing ad unit. Reload the ad positions before saving.';
 return null;
}
