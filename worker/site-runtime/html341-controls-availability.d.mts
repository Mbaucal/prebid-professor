import type {DatabaseEnv} from '../publishers';
export type Html341ControlAvailability = {eligible:boolean; editable:true; requestedEnabled:boolean;
  effectiveEnabled:boolean; status:'inactive'|'off'|'setup-required'|'checked'|'invalid';
  validationIssue:string|null; reason:string|null};
export type Html341Feature = 'bidViewability'|'dynamicFloors'|'keywordGate';
export function isHtml341Intent(config:unknown):boolean;
export function createHtml341ControlAvailability(dependencies?:Record<string,unknown>):(
  feature:Html341Feature,env:DatabaseEnv,siteId:string,config:Record<string,unknown>,
  options?:{savedConfig?:Record<string,unknown>},
)=>Promise<Html341ControlAvailability>;
export const html341ControlAvailability:ReturnType<typeof createHtml341ControlAvailability>;
