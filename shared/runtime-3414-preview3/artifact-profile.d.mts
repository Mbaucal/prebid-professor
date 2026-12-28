export function isHtml3414Preview3Runtime(runtime: unknown): boolean;
export function html3414Preview3PackageInventory(runtime: unknown, options?: {prebidEnabled?: boolean; includeManifest?: boolean}): readonly string[] | null;
export function assertHtml3414Preview3PackageMetadata(options: {runtime: unknown; manifest: unknown; config: unknown; prebidBuild: unknown; sourceKind: 'candidate' | 'release'; inventory: readonly {name: string; byteSize: number; sha256: string}[]}): Readonly<{sourceKind: 'candidate' | 'release'; requestedSnapshotSha256: string; effectiveConfigSha256: string; prebidEnabled: boolean}> | null;
export function assertHtml3414Preview3NativeIntegrity(manifest: unknown, bytes: Uint8Array | undefined): Promise<void>;
