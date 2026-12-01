import type {AbSavedPackage} from './ab-tests-api.mjs';
import type {PageCountingConfig,PageCountingOptions,PageCountDetail,PageCountReceipt,PageCountCollectionListing} from './ab-page-count-contracts.mjs';
export type PageCountEnv={DB?:D1Database};
export function pageCountSchemaReady(db:D1Database|D1DatabaseSession):Promise<boolean>;
export function createPageCountingProvider(options:{env:PageCountEnv;site:string;endpoint:string;actor:string|{email:string};domain?:string|null;dryRun?:boolean;now?:number|(()=>number)}):{
 capabilities:{supported:true;population:'all-assigned-v1';retention:{pageHours:24;dailyDays:90};limits:{receivedPerDay:number;maxPeriodDays:number;maxOrigins:number};defaults:{timeZone:string;allowedOrigins:string[]};coverage:'unknown';revenueReady:false};
 prepare(input:{site?:string;testId:string;a:AbSavedPackage;b:AbSavedPackage;options:PageCountingOptions;actor?:string|{email:string}}):Promise<PageCountingConfig>;
 register(input:{record:unknown;recordSha256:string}):Promise<void>;
};
export function prunePageCounts(env:PageCountEnv,options?:{now?:number;limit?:number}):Promise<{ready:boolean;pages:number;daily:number}>;
export function receivePageCount(env:PageCountEnv,input:PageCountReceipt|unknown,options?:{origin?:string;now?:number}):Promise<{accepted:true;collectionId:string;pageId:string;sequence:number;origin:string}>;
export function readPageCounts(env:PageCountEnv,options:{site:string;record:unknown;recordSha256:string;now?:number}):Promise<PageCountDetail>;
export function readPageCountCollections(env:PageCountEnv,options:{site:string;tests:Array<{id:string;testId:string;zipSha256:string;name:string;createdAt:string}>;now?:number}):Promise<PageCountCollectionListing>;
export function stopPageCounts(env:PageCountEnv,options:{site:string;record:unknown;recordSha256:string;confirmId:string;now?:number}):Promise<PageCountDetail>;
export function pageCountOriginAllowed(env:PageCountEnv,origin:string,now?:number):Promise<boolean>;
export function pageCountCleanupBacklog(env:PageCountEnv,options?:{now?:number;collectionId?:string|null}):Promise<{pages:boolean;daily:boolean}>;
export function registerSavedPageCounts(env:PageCountEnv,options:{site:string;record:unknown;recordSha256:string;confirmId:string;actor:string|{email:string};readVersion?:(id:string)=>Promise<AbSavedPackage|null>;stoppedAt?:number|null;now?:number}):Promise<PageCountDetail>;
