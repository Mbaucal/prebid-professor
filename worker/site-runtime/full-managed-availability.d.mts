import type {DatabaseEnv} from '../publishers';
export type FullManagedAvailability = {eligible: boolean; reason: string | null; editable?: boolean;
  requestedEnabled?: boolean; effectiveEnabled?: boolean;
  status?: 'inactive'|'off'|'setup-required'|'checked'|'invalid'; validationIssue?: string | null};
export function bidViewabilityAvailability(
  env: DatabaseEnv,
  siteId: string,
  config: Record<string, unknown>,
  options?: {savedConfig?: Record<string, unknown>},
): Promise<FullManagedAvailability>;
export function dynamicFloorsAvailability(
  env: DatabaseEnv,
  siteId: string,
  config: Record<string, unknown>,
  options?: {savedConfig?: Record<string, unknown>},
): Promise<FullManagedAvailability>;
