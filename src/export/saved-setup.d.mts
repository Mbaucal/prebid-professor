export type SavedPrebidBuild = { version: string; modules?: string[]; sha256?: string; byteSize?: number };
export type SavedExportProfile =
  | { cmp: false; selfOwnedSdk: false; runtimeVersion: string | null; prebidEnabled: null }
  | { cmp: true; selfOwnedSdk: boolean; runtimeVersion: string; prebidEnabled: boolean };
export function savedExportProfile(config: unknown): SavedExportProfile;
export function validateSavedExportSetup(options: {
  config: unknown; manifest: unknown; siteId: string; releaseId?: string; sourceKind?: 'release' | 'candidate';
}): Extract<SavedExportProfile, {cmp: true}> & { prebidBuild: SavedPrebidBuild | null };
export function verifySavedExportMember(manifest: unknown, name: string, bytes: Uint8Array): Promise<void>;
