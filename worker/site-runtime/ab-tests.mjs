import {appendCompilerGenerationReceipt} from '../../scripts/active-compiler-executor.mjs';
import {abTestsResponse} from '../experiments/ab-tests-api.mjs';
import {readPackage} from './releases.mjs';
import {abHistoryResponse} from './ab-history.mjs';
import {listOriginalSources,readOriginalSource,originalSourcesResponse} from './original-sources.mjs';
import {createPageCountingProvider} from '../experiments/ab-page-count-store.mjs';
import {pageCountPrivateResponse} from '../experiments/ab-page-count-api.mjs';
import {PAGE_COUNT_ENDPOINT} from '../experiments/ab-page-count-contracts.mjs';

const SITE=/^[a-z0-9][a-z0-9-]{0,97}$/;
const RELEASE=/^builtin-release-[a-f0-9]{64}$/;
const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff'};
const fail=(message,status)=>{throw Object.assign(new Error(message),{status});};
const json=(error,status)=>Response.json({error},{status,headers});

/** MAIN adapter for saved built-in releases. Authentication and origin checks belong to the router.
 * Reading, checking and saving an experiment never changes a release channel or site settings.
 */
export async function mainAbTestsResponse(request,env,site,actor){
  try{
    if(!SITE.test(site))return json('Site not found.',404);
    if(!env.DB||!env.BUILDS)return json('A/B storage is unavailable. Retry.',503);
    const db=env.DB.withSession('first-primary');
    const siteRow=await db.prepare('SELECT id,domain FROM publishers WHERE id=?').bind(site).first();
    if(!siteRow)return json('Site not found.',404);
    const onGeneration=context=>appendCompilerGenerationReceipt(db,{siteId:site,actor,...context});
    const originals=await originalSourcesResponse(request,env.BUILDS,site,actor,headers,{onGeneration});
    if(originals)return originals;
    const history=await abHistoryResponse(request,env,site);
    if(history)return history;
    const readVersion=async(id,options)=>{
      if(id.startsWith('original-source-'))return readOriginalSource(env.BUILDS,site,id);
      if(!RELEASE.test(id))fail('Saved built-in release not found.',404);
      return readPackage(env,site,id,options);
    };
    const countResponse=await pageCountPrivateResponse(request,env,{site,bucket:env.BUILDS,base:`/api/publishers/${site}/ab-tests`,actor,readVersion});
    if(countResponse)return countResponse;
    let listing;
    const versions=()=>listing??=(async()=>{
      const published=await db.prepare("SELECT id FROM releases WHERE publisher_id=? AND status='production' LIMIT 2").bind(site).all();
      if(published.results.length>1)fail('The production version is ambiguous. Check the site releases before choosing A.',409);
      // Match Saved versions' 50-item window while retaining the current control even after many new drafts.
      const rows=await db.prepare("SELECT id,notes,status,created_at FROM releases WHERE publisher_id=? AND version LIKE 'builtin-release-%' AND status<>'failed' ORDER BY CASE WHEN status='production' THEN 0 ELSE 1 END,created_at DESC,id DESC LIMIT 50").bind(site).all();
      const available=await listOriginalSources(env.BUILDS,site);
      for(const row of rows.results){
        try{
          const pkg=await readVersion(row.id,{requestedFile:'manifest.json'});
          available.push({id:row.id,name:row.notes?.trim()||'Generated package',createdAt:row.created_at,
            runtimeVersion:pkg.manifest.runtime.runtimeVersion,runtimeSha256:pkg.manifest.runtime.runtimeSha256,
            prebidVersion:pkg.manifest.prebidBuild?.version??null,state:'stored'});
        }catch(error){
          available.push({id:row.id,name:row.notes?.trim()||'Generated package',createdAt:row.created_at,
            runtimeVersion:null,runtimeSha256:null,prebidVersion:null,state:'unavailable',
            unavailableReason:[404,409].includes(error?.status)?error.message:'This saved version could not be read. Reload to retry.'});
        }
      }
      const selected=published.results[0]?.id;
      return {available,current:available.some(v=>v.id===selected&&v.state==='stored')?selected:null};
    })();
    const response=await abTestsResponse(request,{
      bucket:env.BUILDS,site,actor:{email:actor},onGeneration,base:`/api/publishers/${site}/ab-tests`,headers,
      // Full verified packages, never the manifest-only listing, are given to the composer.
      readVersion:id=>readVersion(id),listVersions:async()=>(await versions()).available,
      current:async()=>(await versions()).current,defaults:{trafficBPercent:50},
      pageCounting:createPageCountingProvider({env,site,actor,domain:siteRow.domain,endpoint:new URL(request.url).origin+PAGE_COUNT_ENDPOINT,dryRun:new URL(request.url).pathname.endsWith('/check')}),
    });
    return response??json('A/B test route not found.',404);
  }catch(error){
    return json([404,409,503].includes(error?.status)?error.message:'A/B tests could not be read. Retry.',[404,409,503].includes(error?.status)?error.status:503);
  }
}
