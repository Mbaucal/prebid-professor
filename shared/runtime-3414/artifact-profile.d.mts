export function isHtml3414Runtime(runtime: unknown): boolean;
export function html3414PackageInventory(runtime: unknown, options?: {prebidEnabled?: boolean; includeManifest?: boolean}): readonly string[] | null;
export function assertHtml3414PackageMetadata(options: {runtime: unknown; manifest: unknown; config: unknown; prebidBuild: unknown; sourceKind: 'candidate' | 'release'; inventory: readonly {name: string; byteSize: number; sha256: string}[]}): Readonly<{sourceKind: 'candidate' | 'release'; requestedSnapshotSha256: string; effectiveConfigSha256: string; prebidEnabled: boolean}> | null;
export function assertHtml3414NativeIntegrity(manifest: unknown, bytes: Uint8Array | undefined): Promise<void>;
