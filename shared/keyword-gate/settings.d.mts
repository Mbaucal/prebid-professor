export type KeywordGateSettings = {enabled: boolean; key: string; values: string[]; pauseRefresh: boolean};
export const DEFAULT_KEYWORD_GATE: Readonly<{enabled: boolean; key: string; values: readonly string[]; pauseRefresh: boolean}>;
export function normalizeKeywordGate(value?: unknown): KeywordGateSettings;
export function readSavedKeywordGate(value?: unknown): {
  settings: KeywordGateSettings;
  validationIssue: string | null;
};
