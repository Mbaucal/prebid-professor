export type IntegrationKitFormat = 'html' | 'react' | 'both';
export const INTEGRATION_KIT_FORMATS: readonly IntegrationKitFormat[];
export function normalizeIntegrationKitFormat(value?: unknown): IntegrationKitFormat;
export function isManagedIntegrationRuntime(pin: unknown): boolean;
export function expectedIntegrationKitFiles(value?: unknown): string[];
export const adRuntimeLoaderSource: string;
export function buildIntegrationKit(input: {format?: IntegrationKitFormat; units: readonly {id: string}[]; siteName: string}): Record<string, Uint8Array>;
