export type PublisherUnitIntegration = {domId?:string;gamCode?:string;gamPath?:string;position?:string};
export type PublisherCompatibility = {
  schemaVersion:1;
  enabled:boolean;
  keywordSource:'window'|'global-binding';
  duplicateDomIds:'first'|'visible-only';
  sendPosition:boolean;
  legacyRefreshBucket:boolean;
  units:Record<string,PublisherUnitIntegration>;
};
export function defaultPublisherCompatibility():PublisherCompatibility;
export function normalizePublisherCompatibility(value:unknown,units?:Array<string|{code:string}>):PublisherCompatibility;
export function hasPublisherCompatibility(config:unknown):boolean;
