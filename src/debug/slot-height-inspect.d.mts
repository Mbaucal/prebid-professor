export type SlotHeightScope = {
  adUnit?: string;
  adUnitCodes?: readonly string[];
  siteId?: string;
  siteName?: string;
  domain?: string;
};
export function inspectSlotHeights(options?: SlotHeightScope): unknown;
export function slotHeightInspectCommand(scope?: SlotHeightScope): string;
