export type KeywordGateAvailability = {eligible: boolean; reason: string | null; mode?: 'managed-gam';
  editable?: boolean; requestedEnabled?: boolean; effectiveEnabled?: boolean;
  status?: 'inactive'|'off'|'setup-required'|'checked'|'invalid'; validationIssue?: string | null};
export function keywordGateAvailability(
  env: unknown,
  siteId: string,
  config: Record<string, unknown>,
): Promise<KeywordGateAvailability>;
