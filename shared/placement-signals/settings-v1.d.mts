export type PlacementPosition = 0 | 1 | 3 | 4 | 5 | 6 | 7;
export type PlacementDevice = 'desktop' | 'tablet' | 'mobile';
export type PlacementSignal = {pos: PlacementPosition; devices: Partial<Record<PlacementDevice, PlacementPosition>>; gpid?: string};
export type PlacementSignals = {schemaVersion: 1; units: Record<string, PlacementSignal>};
export type PlacementSignalEntry = PlacementSignal & {code: string};
export const PLACEMENT_POSITION_VALUES: readonly PlacementPosition[];
export function normalizePlacementSignal(value?: unknown): PlacementSignal;
export function normalizePlacementSignals(value?: unknown, units?: ReadonlyArray<string | {code: string}>): PlacementSignals;
export function placementSignalsEntries(value?: unknown, units?: ReadonlyArray<string | {code: string}>): PlacementSignalEntry[];
