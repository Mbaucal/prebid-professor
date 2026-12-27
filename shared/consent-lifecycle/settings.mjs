/** Explicit settings for the opt-in CMP lifecycle profile. No serving fallback is inferred. */
const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
export function defaultConsentLifecycleSettings(){return {mode:'recover',stallAfterMs:30000};}
export function normalizeConsentLifecycleSettings(value){
  if(value===undefined)return defaultConsentLifecycleSettings();
  if(!record(value))throw Error('CMP recovery settings must be an object.');
  for(const key of Object.keys(value))if(!['mode','stallAfterMs'].includes(key))throw Error('CMP recovery settings contain an unknown field: '+key+'.');
  const result={...defaultConsentLifecycleSettings(),...value};
  if(!['recover','observe'].includes(result.mode))throw Error('CMP recovery mode must be recover or observe.');
  if(!Number.isInteger(result.stallAfterMs)||result.stallAfterMs<1000||result.stallAfterMs>120000)throw Error('CMP diagnostic wait must be a whole number between 1000 and 120000 ms.');
  return result;
}
export function hasConsentLifecycleSettings(config){return record(config?.runtimeControls)&&Object.hasOwn(config.runtimeControls,'consentLifecycle');}
export function requireConsentLifecycleRuntime(config,descriptor){
  if(!hasConsentLifecycleSettings(config))return;
  normalizeConsentLifecycleSettings(config.runtimeControls.consentLifecycle);
  if(!descriptor?.capabilities?.includes('consent-lifecycle'))throw Object.assign(Error('Saved CMP recovery settings require script 3.38.0, 3.38.1 or 3.38.2. Select a compatible script explicitly before generating, or use the selected script default in Supply chain & consent.'),{status:422});
}
export function readSavedConsentLifecycleSettings(config){
  if(!hasConsentLifecycleSettings(config))return {settings:null,validationIssue:null};
  try{return {settings:normalizeConsentLifecycleSettings(config.runtimeControls.consentLifecycle),validationIssue:null};}
  catch(error){return {settings:null,validationIssue:error instanceof Error?error.message:'Saved CMP recovery settings need review.'};}
}
