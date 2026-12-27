import type {PageCountEnv} from './ab-page-count-store.mjs';
export const PAGE_COUNT_CLEANUP_CRON:'*/15 * * * *';
export function runPageCountCleanup(env:PageCountEnv,options?:{now?:number;wallNow?:()=>number}):Promise<{ready:boolean;batches:number;pages:number;daily:number;backlog:{pages:boolean;daily:boolean}}>;
export function pageCountScheduled(controller:{cron:string},env:PageCountEnv,monitoring:()=>Promise<void>,options?:{now?:number;wallNow?:()=>number}):Promise<unknown>;
