export type Device = {mode?:'lazy'|'immediate';distancePx?:number;adaptive?:boolean;maxPx?:number;estimateMs?:number};
export type Scope = {refreshBatchWindowMs?:number;advertiserIds?:number[];lineItemIds?:number[];all?:Device;desktop?:Device;mobile?:Device};
export type RevenueSettings = {schemaVersion:1;scopes:Record<string,Scope>};
export const batchWindows: number[];
export function emptyRevenue():RevenueSettings;
export function normalizeRevenue(value:unknown,units:{code:string}[]):RevenueSettings;
export function resolveRevenue(settings:RevenueSettings,code:string,type:string): Omit<Required<Scope>,'all'> & {sources:{desktop:Record<string,string>;mobile:Record<string,string>;refreshBatchWindowMs?:string}};
export function requireRevenue(config:unknown,descriptor:unknown):void;
