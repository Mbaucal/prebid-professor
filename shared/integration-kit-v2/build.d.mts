export type IntegrationKitFormat = 'html' | 'react' | 'both';
export const INTEGRATION_KIT_FORMATS: readonly IntegrationKitFormat[];
export function normalizeIntegrationKitFormat(value?: unknown): IntegrationKitFormat;
export function isManagedIntegrationRuntime(pin: unknown): boolean;
export function expectedIntegrationKitFiles(value?: unknown): string[];
export const adRuntimeLoaderSource: string;
export const htmlSignalBridgeSource: string;
export function buildIntegrationKit(input: {format?: IntegrationKitFormat; units: readonly {id: string}[]; siteName: string; prebidUrl?: string; prebidVersion?: string}): Record<string, Uint8Array>;
export function buildHtmlIntegration(input: {units: readonly {id: string}[]; siteName: string; loaderImport?: string; runtimeUrl?: string; stylesheetUrl?: string; prebidUrl?: string; prebidVersion?: string}): string;
