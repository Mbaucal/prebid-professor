export type BidViewabilitySettings = {enabled: boolean; firePixels: boolean};
export const DEFAULT_BID_VIEWABILITY: Readonly<BidViewabilitySettings>;
export function normalizeBidViewability(value?: unknown): BidViewabilitySettings;
export function readSavedBidViewability(value?: unknown): {
  settings: BidViewabilitySettings;
  validationIssue: string | null;
};
