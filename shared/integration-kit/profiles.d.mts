export type IntegrationKitFormat = 'html' | 'react' | 'both';
export type IntegrationRuntimeProfile = Readonly<{id: string; version: string; kitVersion: 1 | 2 | 3; demand: 'gam' | 'full'}>;
export const INTEGRATION_KIT_FORMATS: readonly IntegrationKitFormat[];
export function normalizeIntegrationKitFormat(value?: unknown): IntegrationKitFormat;
export function integrationRuntimeProfile(pin: unknown): IntegrationRuntimeProfile | null;
export function isManagedIntegrationRuntime(pin: unknown): boolean;
export function hasManagedDocumentOnlyInventory(config: unknown, profile: IntegrationRuntimeProfile | null): boolean;
export function expectedIntegrationKitFiles(value?: unknown): string[];
export function managedPackageInventory(runtime: unknown, format: IntegrationKitFormat, options?: {prebidEnabled?: boolean; includeManifest?: boolean}): string[] | null;
