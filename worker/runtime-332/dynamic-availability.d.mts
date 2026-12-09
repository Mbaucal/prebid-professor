import type {DatabaseEnv} from '../publishers';
export type DynamicFloorsAvailability = {eligible: boolean; reason: string | null};
export function dynamicFloorsAvailability(
  env: DatabaseEnv,
  siteId: string,
  config: Record<string, unknown>,
  options?: {savedConfig?: Record<string, unknown>},
): Promise<DynamicFloorsAvailability>;
