import {PAGE_COUNT_LIMITS as L} from './ab-page-count-contracts.mjs';
import {prunePageCounts,pageCountCleanupBacklog} from './ab-page-count-store.mjs';
export const PAGE_COUNT_CLEANUP_CRON='*/15 * * * *';
export async function runPageCountCleanup(env,{now=Date.now(),wallNow=()=>Date.now()}={}){
  const started=wallNow();let batches=0,pages=0,daily=0,ready=false;
  for(;batches<L.cronMaxBatches&&wallNow()-started<L.cronBudgetMs;){
    const result=await prunePageCounts(env,{now,limit:L.cronBatchRows});batches++;ready=result.ready;pages+=result.pages;daily+=result.daily;
    if(!ready||result.pages<L.cronBatchRows&&result.daily<L.cronBatchRows)break;
  }
  return {ready,batches,pages,daily,backlog:await pageCountCleanupBacklog(env,{now})};
}
/** The new collector-only cron cannot invoke daily monitoring or notifications. */
export async function pageCountScheduled(controller,env,monitoring,options={}){
  if(controller.cron===PAGE_COUNT_CLEANUP_CRON)return runPageCountCleanup(env,options);
  try{await prunePageCounts(env,{now:options.now??Date.now()});}catch{ /* Counting cleanup is independent of the pre-existing daily job. */ }
  return monitoring();
}
