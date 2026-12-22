export function checkedBuildIntentId(value: unknown): string | null;
export function savedPrebidBuildIntent(config: Record<string, unknown>): {present: boolean; id: string | null};
export function storedPrebidBuildIntent(config: Record<string, unknown>): {present: boolean; id: string | null; legacyId?: string | null};
export function runtimeVersionPrebidBuildIntent(config: Record<string, unknown>, target: unknown): {present: boolean; id: string | null};
export function rememberPrebidBuildIntent(config: Record<string, unknown>, id: string | null): Record<string, unknown>;
export function rememberLegacyPrebidBuildIntent(config: Record<string, unknown>, id: string | null): Record<string, unknown>;
export function ownedCurrentBuildIntent(snapshot: {prebidBuilds: unknown[]}, siteId: string, id: string | null): boolean;
export function captureSelectionData<T>(value: T): T;
