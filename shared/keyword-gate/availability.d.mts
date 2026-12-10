export type KeywordGateAvailability = {eligible: boolean; reason: string | null};
export function keywordGateAvailability(
  env: unknown,
  siteId: string,
  config: Record<string, unknown>,
): Promise<KeywordGateAvailability>;
