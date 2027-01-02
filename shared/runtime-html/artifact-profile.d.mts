export function isHtml341Runtime(runtime: unknown): boolean;
export function html341PackageInventory(runtime: unknown, options?: {prebidEnabled?: boolean; includeManifest?: boolean}): readonly string[] | null;
export function assertHtml341PackageMetadata(options: {runtime: unknown; manifest: unknown; config: unknown; prebidBuild: unknown; sourceKind: 'candidate' | 'release'; inventory: readonly {name: string; byteSize: number; sha256: string}[]}): Readonly<{sourceKind: 'candidate' | 'release'; requestedSnapshotSha256: string; effectiveConfigSha256: string; prebidEnabled: boolean}> | null;
export function assertHtml341NativeIntegrity(manifest: unknown, bytes: Uint8Array | undefined): Promise<void>;

export function isHtml3411Runtime(runtime: unknown): boolean;

export function isHtml3412Runtime(runtime: unknown): boolean;

export function isHtml3413Runtime(runtime: unknown): boolean;

export function isHtml3414Runtime(runtime: unknown): boolean;

export function isHtml3414Preview2Runtime(runtime: unknown): boolean;

export function isHtml3414Preview4Runtime(runtime: unknown): boolean;
export function isHtml3414Preview3Runtime(runtime: unknown): boolean;
