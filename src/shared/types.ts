export type PublisherStatus = 'live' | 'staging' | 'draft' | 'archived';
export type PublisherAccountStatus = 'active' | 'draft' | 'archived';

export type Site = {
  id: string;
  publisherAccountId: string | null;
  name: string;
  domain: string;
  gamPath: string;
  status: PublisherStatus;
  currentReleaseId: string | null;
  currentVersion: string;
  lastPublishedAt: string | null;
  adsTxtUrl: string | null;
  createdAt: string;
  updatedAt: string;
  adUnitsCount: number;
  biddersCount: number;
  releasesCount: number;
};

// Backwards-compatible alias while older config modules still use publisherId
// for the site/domain identifier.
export type Publisher = Site;

export type PublisherAccount = {
  id: string;
  name: string;
  status: PublisherAccountStatus;
  notes: string | null;
  sites: Site[];
  sitesCount: number;
  createdAt: string;
  updatedAt: string;
};

export type CreatePublisherAccountInput = {
  id: string;
  name: string;
  status?: PublisherAccountStatus;
  notes?: string | null;
};

export type UpdatePublisherAccountInput = Partial<Omit<CreatePublisherAccountInput, 'id'>>;

export type CreateSiteInput = {
  id: string;
  publisherAccountId?: string | null;
  name: string;
  domain: string;
  gamPath: string;
  status?: PublisherStatus;
  adsTxtUrl?: string | null;
};

export type UpdateSiteInput = Partial<Omit<CreateSiteInput, 'id'>>;

export type DuplicateSiteInput = {
  id: string;
  publisherAccountId?: string | null;
  name: string;
  domain: string;
  gamPath: string;
  status?: PublisherStatus;
  adsTxtUrl?: string | null;
  copyPrebidBuild?: boolean;
  copyAdsTxtRequirements?: boolean;
};

// Backwards-compatible input aliases for the existing /api/publishers routes.
export type CreatePublisherInput = CreateSiteInput;
export type DuplicatePublisherInput = DuplicateSiteInput;

export type AdUnitType = 'ATF' | 'BTF' | 'DRAFT';

export type AdUnit = {
  id: string;
  publisherId: string;
  code: string;
  type: AdUnitType;
  mediaType: string;
  sizeMapKey: string | null;
  enabled: boolean;
  sortOrder: number;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
};

export type CreateAdUnitInput = {
  code: string;
  type?: AdUnitType;
  mediaType?: string;
  sizeMapKey?: string | null;
  enabled?: boolean;
  sortOrder?: number;
  notes?: string | null;
};

export type UpdateAdUnitInput = Partial<CreateAdUnitInput>;

export type DuplicateAdUnitInput = {
  code: string;
  type?: AdUnitType;
  mediaType?: string;
  enabled?: boolean;
  sortOrder?: number;
  notes?: string | null;
  copySizeMapReference?: boolean;
  copyUnitRule?: boolean;
  copyBidderAdUnitOverrides?: boolean;
};

export type SizeMapSize = [number, number];

export type SizeMapBreakpoint = {
  minViewPort: [number, number];
  sizes: SizeMapSize[];
};

export type SizeMapReference = {
  /** page-type: the generator selects this map by name (<page type>_<base map>) for these units.
   * outstream: saved responsive Outstream video size choices that are keyed by this map name. */
  source: 'ad-unit' | 'rule' | 'advanced-rule' | 'page-type' | 'outstream';
  scope: string;
  label: string;
  pageType?: string;
  baseMap?: string;
  units?: string[];
};

/** A page-type selection that a rename or delete would change; requires explicit confirmation. */
export type SizeMapPageTypeChange = {
  pageType: string;
  base: string;
  codes: string[];
  from: string | null;
  to: string | null;
  message: string;
};

export type SizeMapPageTypeConfirmation = {
  token: string;
  changes: SizeMapPageTypeChange[];
  /** Positions whose saved Outstream video sizes for this map are removed. */
  videoUnits: string[];
  /** Outstream positions (map-based player sizing) that would newly use a page-type map whose
   * video size is not chosen or not available; Generate stops until that is fixed. */
  videoSizes?: Array<{ code: string; map: string; message: string }>;
};

export type SizeMap = {
  id: string;
  publisherId: string;
  name: string;
  map: SizeMapBreakpoint[];
  references?: SizeMapReference[];
  createdAt: string;
  updatedAt: string;
};

export type CreateSizeMapInput = {
  name: string;
  map: SizeMapBreakpoint[];
};

export type UpdateSizeMapInput = Partial<CreateSizeMapInput> & {
  /** Token from a 409 page-type confirmation; only valid while the same changes apply. */
  confirmPageTypeChanges?: string;
};

export type DuplicateSizeMapInput = {
  name: string;
};

export type UnitRuleConditionOperator =
  | 'equals'
  | 'notEquals'
  | 'contains'
  | 'notContains'
  | 'exists'
  | 'notExists';
export type UnitRuleMatchMode = 'all' | 'any';
export type UnitRuleSlotAction = 'inherit' | 'enable' | 'disable';

export type UnitRuleCondition = {
  id: string;
  key: string;
  operator: UnitRuleConditionOperator;
  value: string;
};

export type UnitRuleConditionalMapping = {
  id: string;
  name: string;
  enabled: boolean;
  priority: number;
  match: UnitRuleMatchMode;
  conditions: UnitRuleCondition[];
  sizeMapKey: string | null;
  slotAction: UnitRuleSlotAction;
};

export type UnitRuleLazyConfig = {
  enabled: boolean;
  fetchMarginPx: number;
  renderMarginPx: number;
};

export type UnitRuleRefreshConfig = {
  enabled: boolean;
  minSeconds: number;
  minViewPct: number;
  requirePreviousViewable: boolean;
  checkEveryMs: number;
};

export type UnitRuleConfig = {
  timeout?: number;
  lazy?: UnitRuleLazyConfig;
  refresh?: UnitRuleRefreshConfig;
  conditionalMappings?: UnitRuleConditionalMapping[];
};

export type UnitRule = {
  id: string;
  publisherId: string;
  ruleKey: string;
  rule: UnitRuleConfig;
  createdAt: string;
  updatedAt: string;
};

export type CreateUnitRuleInput = {
  ruleKey: string;
  rule: UnitRuleConfig;
  /** Leave an inherited Refresh schedule in charge of this rule's interval (base-rule presets). */
  followInheritedSchedule?: boolean;
};

export type UpdateUnitRuleInput = {
  rule: UnitRuleConfig;
  /** updatedAt of the rule the editor loaded; a rule saved since then is refused with 409. */
  expectedUpdatedAt?: string;
};

export type DuplicateUnitRuleInput = {
  ruleKey: string;
};

export type JsonObject = Record<string, unknown>;
export type BidderOverrideScope = 'slot' | 'device' | 'adunit';

export type BidderOverride = {
  id: string;
  publisherId: string;
  bidder: string;
  scopeType: BidderOverrideScope;
  scopeKey: string;
  params: JsonObject;
  enabled: boolean;
  createdAt: string;
  updatedAt: string;
  /** Non-blocking: what the params a unit receives with this override lack for the partner's Prebid adapter. */
  paramWarnings?: string[];
};

export type BidderSchain = import('../../shared/bidder-accounts/settings.mjs').BidderAccountSchain;

export type BidderAccountFields = {
  baseAdapter?: string;
  displayName?: string;
  schain?: BidderSchain;
};

export type Bidder = BidderAccountFields & {
  id: string;
  publisherId: string;
  bidder: string;
  params: JsonObject;
  enabled: boolean;
  overrides: BidderOverride[];
  createdAt: string;
  updatedAt: string;
  /** Non-blocking: base params the partner's Prebid adapter rejects, or an adapter the active Prebid build lacks. */
  paramWarnings?: string[];
};

export type CreateBidderInput = BidderAccountFields & {
  bidder: string;
  params?: JsonObject;
  enabled?: boolean;
};

export type UpdateBidderInput = Partial<CreateBidderInput> & { expectedUpdatedAt?: string };

export type DuplicateBidderInput = BidderAccountFields & {
  bidder: string;
  enabled?: boolean;
  copyOverrides?: boolean;
};

export type CreateBidderOverrideInput = {
  scopeType: BidderOverrideScope;
  scopeKey: string;
  params?: JsonObject;
  enabled?: boolean;
};

export type UpdateBidderOverrideInput = Partial<CreateBidderOverrideInput>;

export type DuplicateBidderOverrideInput = {
  scopeType?: BidderOverrideScope;
  scopeKey: string;
  enabled?: boolean;
};

export type CsvImportKind = 'ad-units' | 'bidders' | 'bidder-overrides' | 'size-maps';
export type CsvImportRowStatus = 'create' | 'update' | 'error';

export type CsvImportInput = {
  kind: CsvImportKind;
  csv: string;
};

export type CsvImportPreviewRow = {
  rowNumber: number;
  key: string;
  status: CsvImportRowStatus;
  summary: string;
  errors: string[];
  data: JsonObject;
};

export type CsvImportPreview = {
  kind: CsvImportKind;
  totalRows: number;
  createCount: number;
  updateCount: number;
  errorCount: number;
  rows: CsvImportPreviewRow[];
};

export type ApiErrorResponse = {
  ok: false;
  error: string;
  details?: unknown;
};

export type PublishersResponse = {
  ok: true;
  publishers: Site[];
};

export type PublisherResponse = {
  ok: true;
  publisher: Site;
};

export type PublisherAccountsResponse = {
  ok: true;
  publishers: PublisherAccount[];
};

export type PublisherAccountResponse = {
  ok: true;
  publisher: PublisherAccount;
};

export type SiteResponse = {
  ok: true;
  site: Site;
};

export type DeleteSiteResponse = {
  ok: true;
  deletedId: string;
};

export type AdUnitsResponse = {
  ok: true;
  adUnits: AdUnit[];
};

export type AdUnitResponse = {
  ok: true;
  adUnit: AdUnit;
};

export type DeleteAdUnitResponse = {
  ok: true;
  deletedId: string;
};

export type SizeMapsResponse = {
  ok: true;
  sizeMaps: SizeMap[];
};

export type SizeMapResponse = {
  ok: true;
  sizeMap: SizeMap;
};

export type DeleteSizeMapResponse = {
  ok: true;
  deletedId: string;
};

export type UnitRulesResponse = {
  ok: true;
  unitRules: UnitRule[];
};

export type UnitRuleResponse = {
  ok: true;
  unitRule: UnitRule;
  /** Rules whose Unit rules interval was given its own fixed schedule by this save. */
  keptUnitRuleIntervals?: string[];
};

export type DeleteUnitRuleResponse = {
  ok: true;
  deletedId: string;
  keptUnitRuleIntervals?: string[];
};

export type UnitRuleSaveResult = {
  unitRule: UnitRule;
  keptUnitRuleIntervals: string[];
};

export type BiddersResponse = {
  ok: true;
  bidders: Bidder[];
  /** Adapter codes of the site's active Prebid build, such as "magnite"; empty without an active build. */
  buildAdapterCodes?: string[];
  /** Script versions that apply bidder accounts with the site's other saved options, such as "3.22.2 (Preview)". */
  accountScriptVersions: string[];
  /** Whether a version with a runtime notice applies them. Such a version is never named. */
  accountNoticedScriptApplies?: boolean;
  /** Whether the saved script applies them. */
  selectedScriptAppliesAccounts?: boolean;
};

/** What the Bidders account notes say about script versions, from BiddersResponse. Null while it is unknown: while
 * loading, after a load failure, or when the server sends no list. */
export type AccountScripts = { versions: string[]; noticedApplies: boolean; selectedApplies: boolean };

export type BidderResponse = {
  ok: true;
  bidder: Bidder;
};

export type BidderOverrideResponse = {
  ok: true;
  override: BidderOverride;
};

export type DeleteBidderResponse = {
  ok: true;
  deletedId: string;
};

export type DeleteBidderOverrideResponse = {
  ok: true;
  deletedId: string;
};

export type CsvImportPreviewResponse = {
  ok: true;
  preview: CsvImportPreview;
};

export type CsvImportApplyResponse = {
  ok: true;
  kind: CsvImportKind;
  imported: number;
  created: number;
  updated: number;
};

export type HealthResponse = {
  ok: boolean;
  service: string;
  environment: string;
  database: 'connected' | 'not-bound' | 'error';
  timestamp: string;
};
