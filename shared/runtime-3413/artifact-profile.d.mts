export function isHtml3413Runtime(runtime: unknown): boolean;
export function html3413PackageInventory(runtime: unknown, options?: {prebidEnabled?: boolean; includeManifest?: boolean}): readonly string[] | null;
export function assertHtml3413PackageMetadata(options: {runtime: unknown; manifest: unknown; config: unknown; prebidBuild: unknown; sourceKind: 'candidate' | 'release'; inventory: readonly {name: string; byteSize: number; sha256: string}[]}): Readonly<{sourceKind: 'candidate' | 'release'; requestedSnapshotSha256: string; effectiveConfigSha256: string; prebidEnabled: boolean}> | null;
export function assertHtml3413NativeIntegrity(manifest: unknown, bytes: Uint8Array | undefined): Promise<void>;
