import type {DatabaseEnv} from '../publishers';
export type BidViewabilityAvailability = {eligible: boolean; reason: string | null};
export function bidViewabilityAvailability(
  env: DatabaseEnv,
  siteId: string,
  config: Record<string, unknown>,
  options?: {savedConfig?: Record<string, unknown>},
): Promise<BidViewabilityAvailability>;
