export type DynamicFloorSettings = {enabled: boolean; endpoint: string};
export const DEFAULT_DYNAMIC_FLOORS: Readonly<DynamicFloorSettings>;
export function validateDynamicFloorEndpoint(endpoint: unknown): string;
export function normalizeDynamicFloors(value?: unknown): DynamicFloorSettings;
export function readSavedDynamicFloors(value?: unknown): {
  settings: DynamicFloorSettings;
  validationIssue: string | null;
};
