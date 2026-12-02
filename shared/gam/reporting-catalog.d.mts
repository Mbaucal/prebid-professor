export type ReportingKey = {
  key: string;
  type: 'FREEFORM' | 'PREDEFINED';
  reportableType: 'ON';
  values: string[];
  openDomain: boolean;
  valueInput?: 'test-id' | 'version-id';
  defaultSelected?: boolean;
  runtimeVersion?: '3.27.0';
};
export type ReportingSetup = {
  schemaVersion: 1;
  profile: 'ads-js-3.25' | 'ads-js-3.27';
  keys: ReportingKey[];
  writePolicy?: 'add_only';
};
export const REPORTING_PROFILE: 'ads-js-3.25';
export const STANDALONE_REPORTING_PROFILE: 'ads-js-3.27';
export const OPEN_REPORTING_KEYS: readonly string[];
export type ReportingSelection = {key:string;values?:(string|number)[]}[];
export function reportingSetup(extra?: unknown, selection?: unknown): ReportingSetup;
export function reportingCatalog(extra?: unknown, selection?: unknown): ReportingSetup;
export function reportingOnlyPlan(networkCode: string, extra?: unknown, selection?: unknown, writePolicy?: unknown): {
  schemaVersion: 2; mode: 'reporting'; networkCode: string; allowOverbook: false;
  advertiser: {mode: 'none'; name: string}; orders: never[]; inventory: {kind:'none';ids:never[]};
  currency: string; sizes: string; creative: {mode:'none'}; rules: never[]; ranges: never[]; rows: never[];
  namePrefix: string; type: 'REPORTING'; costType: string;
  goal: {goalType:'NONE';unitType:'IMPRESSIONS';units:0}; start: null; end: null;
  counts: {lineItems:0;orders:0;creatives:0;associations:0}; reporting: ReportingSetup;
};
