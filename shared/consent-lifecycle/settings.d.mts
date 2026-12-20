export type ConsentLifecycleSettings={mode:'recover'|'observe';stallAfterMs:number};
export function defaultConsentLifecycleSettings():ConsentLifecycleSettings;
export function normalizeConsentLifecycleSettings(value:unknown):ConsentLifecycleSettings;
export function hasConsentLifecycleSettings(config:unknown):boolean;
export function requireConsentLifecycleRuntime(config:unknown,descriptor:unknown):void;
export function readSavedConsentLifecycleSettings(config:unknown):{settings:ConsentLifecycleSettings|null;validationIssue:string|null};
