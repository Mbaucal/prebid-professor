import {savedBidderAccounts} from '../../shared/bidder-accounts/snapshot.mjs';
import {normalizeDeals as accountNormalizeDeals, assertManagedDealParams as accountAssertManagedDealParams, accountDealPlan} from '../../shared/bidder-accounts/deals.mjs';
/** Authenticated, site-scoped configuration; caller owns auth and Origin checks. */
import {readPreviewSnapshot} from '../runtime/builtin-preview-service.mjs';
import {digest} from '../runtime/preview-snapshot.mjs';
import {commitSiteConfiguration} from './service.mjs';
import {normalizeDeals as legacyNormalizeDeals,assertManagedDealParams as legacyAssertManagedDealParams,DEAL_NOTICE} from '../../shared/deals/contract.mjs';
import {dealPlan} from '../../shared/deals/gam-plan.mjs';
function dealContract(config) { return config.builtinRuntimeSelection?.runtime?.capabilities?.includes('bidder-accounts') ? {normalizeDeals:accountNormalizeDeals,assertManagedDealParams:accountAssertManagedDealParams,plan:accountDealPlan} : {normalizeDeals:legacyNormalizeDeals,assertManagedDealParams:legacyAssertManagedDealParams,plan:dealPlan}; }
const fail=(message,status=422)=>{throw Object.assign(Error(message),{status});};
async function snapshot(env,siteId){
 if(!/^[a-z0-9][a-z0-9-]{0,97}$/.test(siteId))fail('Invalid site.',400);
 const db=env.DB?.withSession('first-primary');if(!db)fail('Site storage is unavailable.',503);
 if(!await db.prepare('SELECT id FROM publishers WHERE id=? LIMIT 1').bind(siteId).first())fail('Site not found.',404);
 const value=await readPreviewSnapshot(db,siteId,{includePrebid:true});if(!value.site)fail('Site not found.',404);return value;
}
export async function getDealSettings(env,siteId){
 const saved=await snapshot(env,siteId),config=JSON.parse(saved.config.config_json);
 const {normalizeDeals,assertManagedDealParams,plan}=dealContract(config);
 const settings=config.runtimeControls?.deals??{schemaVersion:1,entries:[]};let validationIssue=null;
 try{normalizeDeals(settings,{bidders:saved.bidders,units:saved.units});assertManagedDealParams(settings,saved);}catch(error){validationIssue=error.message;}
 return {revision:await digest(saved),settings,bidders:savedBidderAccounts(saved).map(b=>({bidder:b.bidder,baseAdapter:b.baseAdapter,enabled:saved.bidders.find(row=>row.bidder===b.bidder)?.enabled===1})),units:saved.units.map(u=>({code:u.code,enabled:u.enabled===1})),plan:plan(saved,settings),notice:DEAL_NOTICE,
  validationIssue,servingAvailable:(config.builtinRuntimeSelection?.runtime?.runtimeId==='ad-runtime-3.41.0'&&config.builtinRuntimeSelection?.runtime?.runtimeVersion==='3.41.0')||['ad-runtime-3.38.2','ad-runtime-3.38.1','ad-runtime-3.35.4','ad-runtime-3.35.3','ad-runtime-3.35.2','ad-runtime-3.35.1','ad-runtime-3.35.0','ad-runtime-3.33.0','ad-runtime-3.32.0','ad-runtime-3.31.0','ad-runtime-3.30.3','ad-runtime-3.30.2','ad-runtime-3.30.1','ad-runtime-3.30.0','tessera-3.29.0','tessera-3.28.0','tessera-3.27.0','tessera-3.26.0','tessera-3.25.1','tessera-3.25.0','tessera-3.24.0','tessera-3.22.2','tessera-3.23.0','tessera-3.22.1','tessera-3.22.0','tessera-3.21.2','tessera-3.21.1','tessera-3.21.0','tessera-3.20.1','tessera-3.20.0','tessera-3.19.1','tessera-3.19.0','tessera-3.18.0','tessera-3.17.0','tessera-3.16.2','tessera-3.16.1','tessera-3.16.0','tessera-revenue-preview-1','tessera-revenue-preview-2','tessera-revenue-preview-3'].includes(config.builtinRuntimeSelection?.runtime?.runtimeId),publishable:false};
}
export async function saveDealSettings(env,siteId,actor,body){
 if(!body||Object.keys(body).sort().join(',')!=='revision,settings')fail('Use the displayed deal settings.');
 const saved=await snapshot(env,siteId);if(body.revision!==await digest(saved))fail('Site settings changed. Reload before saving deals.',409);
 const config=JSON.parse(saved.config.config_json),{normalizeDeals,assertManagedDealParams,plan}=dealContract(config),settings=normalizeDeals(body.settings,{bidders:saved.bidders,units:saved.units});
 // One source of outgoing PubMatic filtering. Do not silently erase manual values.
 assertManagedDealParams(settings,saved);
 config.runtimeControls={...config.runtimeControls,deals:settings};
 const result=await commitSiteConfiguration(env,saved,JSON.stringify(config),actor,{audit:{action:'deals.saved',entityType:'publisher',entityId:siteId,details:{count:settings.entries.length}}});
 return {...result,revision:await digest({...saved,config:{...saved.config,config_json:JSON.stringify(config)}}),settings,plan:plan(saved,settings)};
}
export async function dealSettingsResponse(request,env,siteId,actor){
 const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json','cache-control':'private, no-store','x-content-type-options':'nosniff'}});
 try{
  if(request.method==='GET')return json(await getDealSettings(env,siteId));
  if(request.method!=='POST')return json({error:'Method not allowed.'},405);
  if(request.headers.get('content-type')?.split(';')[0]!=='application/json')return json({error:'JSON required.'},415);
  const reader=request.body?.getReader();if(!reader)fail('JSON required.',400);
  let size=0;const chunks=[];try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>24000){await reader.cancel();fail('Deal settings exceed 24 KB.',413);}chunks.push(value);}}finally{reader.releaseLock();}
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}
  let body;try{body=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));}catch{fail('Invalid JSON.',400);}
  return json(await saveDealSettings(env,siteId,actor,body));
 }catch(error){return json({error:error.status?error.message:'Deal settings could not be loaded or saved. Retry without leaving this site.'},error.status??503);}
}
