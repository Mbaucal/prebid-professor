import type {PublisherUnitIntegration} from './settings.mjs';
export type {PublisherUnitIntegration};
export type PublisherCompatibility={schemaVersion:1;enabled:boolean;keywordSource:'window'|'global-binding';duplicateDomIds:'first'|'visible-only';sendPosition:boolean;legacyRefreshBucket:boolean;units:Record<string,PublisherUnitIntegration>;articleTagsMode:'legacy'|'multiple';fallbackToTags:boolean};
export function defaultPublisherCompatibility():PublisherCompatibility;
export function normalizePublisherCompatibility(value:unknown,units?:Array<string|{code:string}>):PublisherCompatibility;
export function legacyPublisherCompatibility(value:unknown):unknown;
export function hasPublisherCompatibility(config:unknown):boolean;
export function hasAdvancedPublisherCompatibility(config:unknown):boolean;
