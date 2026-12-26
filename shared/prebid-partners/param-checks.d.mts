export function bidderParamWarnings(adapter: string, params: unknown): string[];
export function bidderAccountParamWarnings(
  adapter: string,
  baseParams: unknown,
  overrides?: ReadonlyArray<{ scopeType: string; params: unknown; enabled?: boolean }>,
): { base: string[]; overrides: string[][] };
export function buildAdapterCodes(modules: unknown): string[];
export function buildAdapterWarning(adapter: string, codes: readonly string[]): string | null;
