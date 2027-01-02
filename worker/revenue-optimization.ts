import {normalizeRevenue,emptyRevenue} from '../shared/revenue-optimization/settings.mjs';
import type {RevenueSettings} from '../shared/revenue-optimization/settings.mjs';
import {apiError,getActor,json} from './http';
import type {DatabaseEnv} from './publishers';

type Unit={code:string;type:string;enabled:number};
type Saved={site:{id:string;gam_path:string};configJson:string;units:Unit[];rules:{rule_key:string;rule_json:string}[]};
type JsonObject=Record<string,unknown>;
class SettingsError extends Error{
  status:number;
  constructor(message:string,status=422){super(message);this.status=status;}
}
const plain=(value:unknown):value is JsonObject=>!!value&&typeof value==='object'&&!Array.isArray(value)&&[Object.prototype,null].includes(Object.getPrototypeOf(value));
const changed=()=>new SettingsError('Site settings or ad units changed. Review the latest saved values before saving again.',409);
async function revision(saved:Saved){
  const bytes=new TextEncoder().encode(JSON.stringify(saved));
  return Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),byte=>byte.toString(16).padStart(2,'0')).join('');
}
function configFrom(saved:Saved){
  let value:unknown;
  try{value=JSON.parse(saved.configJson);}catch{throw new SettingsError('Saved site configuration is invalid. Review it before saving.');}
  if(!plain(value)||value.runtimeControls!==undefined&&!plain(value.runtimeControls))throw new SettingsError('Saved site configuration needs review before saving.');
  return value;
}
async function read(db:D1Database,siteId:string):Promise<Saved>{
  const site=await db.prepare('SELECT id, gam_path FROM publishers WHERE id=?').bind(siteId).first<Saved['site']>();
  if(!site)throw new SettingsError('Site not found.',404);
  const row=await db.prepare('SELECT config_json FROM publisher_configs WHERE publisher_id=? LIMIT 1').bind(siteId).first<{config_json:string}>();
  if(!row)throw new SettingsError('Site configuration not found.',404);
  const units=await db.prepare('SELECT code, type, enabled FROM ad_units WHERE publisher_id=? ORDER BY code').bind(siteId).all<Unit>();
  const rules=await db.prepare('SELECT rule_key, rule_json FROM unit_rules WHERE publisher_id=? ORDER BY rule_key').bind(siteId).all<Saved['rules'][number]>();
  return {site,configJson:row.config_json,units:units.results??[],rules:rules.results??[]};
}
async function payload(saved:Saved,changedValue=false){
  const config=configFrom(saved),runtime=(config.runtimeControls??{}) as JsonObject;
  let settings=emptyRevenue(),validationIssue:string|null=null;
  try{settings=normalizeRevenue(runtime.revenueOptimization,saved.units);}
  catch(error){validationIssue=error instanceof Error?error.message:'Review the saved optimization settings.';}
  const rules=new Map(saved.rules.map(r=>[r.rule_key,JSON.parse(r.rule_json) as JsonObject]));
  const advanced=plain(config.advancedUnitRules)?config.advancedUnitRules:{};
  const sticky=plain(runtime.sticky)&&Object.hasOwn(runtime.sticky,'bottomAdUnitId')
    ?runtime.sticky.bottomAdUnitId:saved.units.find(u=>u.code==='Sticky'&&u.enabled===1)?.code;
  const adUnits=saved.units.map(unit=>{
    const lazy:JsonObject={};
    for(const key of ['__DEFAULT__',unit.type==='ATF'?'__ATF__':'__BTF__',unit.code]){
      // Match the compiler's same-scope overlay before resolving site, group and unit.
      // A saved null clears only this scope and leaves parent rules in effect.
      const basic=rules.get(key)?.lazy,overlay=Object.hasOwn(advanced,key)?advanced[key]:null;
      const override=plain(overlay)?overlay.lazy:undefined;
      if(override===null||(!plain(basic)&&!plain(override)))continue;
      const effective={...(plain(basic)?basic:{}),...(plain(override)?override:{})};
      Object.assign(lazy,{renderMarginPx:200},effective);
    }
    return {...unit,enabled:unit.enabled===1,sticky:unit.code===sticky,
      baseLazy:typeof lazy.enabled==='boolean'?lazy.enabled:null,
      baseDistance:typeof lazy.renderMarginPx==='number'?lazy.renderMarginPx:null};
  });
  return {ok:true,settings,validationIssue,adUnits,revision:await revision(saved),changed:changedValue,requiredScriptVersion:'3.40.0',requiredScriptVersions:['3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4']};
}
export async function getRevenueOptimization(env:DatabaseEnv,siteId:string){
  if(!env.DB)return apiError('D1 database binding is not configured yet.',503);
  try{return json(await payload(await read(env.DB,siteId)));}
  catch(error){return failure(error);}
}
function failure(error:unknown){return apiError(error instanceof SettingsError?error.message:'Revenue optimization settings could not be processed.',error instanceof SettingsError?error.status:500);}
export function updateRevenueOptimization(request:Request,env:DatabaseEnv,siteId:string){return changeRevenueOptimization(request,env,siteId,false);}
export function deleteRevenueOptimization(request:Request,env:DatabaseEnv,siteId:string){return changeRevenueOptimization(request,env,siteId,true);}
async function changeRevenueOptimization(request:Request,env:DatabaseEnv,siteId:string,remove:boolean){
  if(!env.DB)return apiError('D1 database binding is not configured yet.',503);
  try{
    if(Number(request.headers.get('content-length')??0)>1048576)return apiError('Revenue optimization settings request is too large.',413);
    let input:unknown;
    try{
      if(!request.headers.get('content-type')?.toLowerCase().includes('application/json'))return apiError('Content-Type must be application/json.',415);
      const body=await request.text();if(new TextEncoder().encode(body).byteLength>1048576)return apiError('Revenue optimization settings request is too large.',413);
      input=JSON.parse(body) as unknown;
    }catch{return apiError('Revenue optimization settings must contain valid JSON.',400);}
    if(!plain(input)||Object.keys(input).some(key=>!(remove?['expectedRevision']:['expectedRevision','settings']).includes(key))||typeof input.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(input.expectedRevision))return apiError('Use settings and the current expectedRevision.',422);
    if(!remove&&!plain(input.settings))return apiError('Supply revenue settings or reset to inherit.',422);
    const saved=await read(env.DB,siteId);
    if(await revision(saved)!==input.expectedRevision)throw changed();
    const config=configFrom(saved),runtime=(config.runtimeControls??{}) as JsonObject,previous=runtime.revenueOptimization;
    let settings:RevenueSettings|undefined;
    if(!remove){
      try{settings=normalizeRevenue(input.settings,saved.units);}
      catch(error){return apiError(error instanceof Error?error.message:'Review revenue settings.',422);}
      if(!Object.keys(settings.scopes).length)settings=undefined;
    }
    if(JSON.stringify(previous)===JSON.stringify(settings))return json(await payload(saved));
    const nextRuntime={...runtime};
    if(settings)nextRuntime.revenueOptimization=settings;
    else delete nextRuntime.revenueOptimization;
    config.runtimeControls=nextRuntime;
    const nextJson=JSON.stringify(config),at=new Date().toISOString(),unitsJson=JSON.stringify(saved.units.map(unit=>[unit.code,unit.type,unit.enabled]));
    const results=await env.DB.batch([
      env.DB.prepare(`UPDATE publisher_configs SET config_json=?, config_hash=NULL, updated_at=?
        WHERE publisher_id=? AND config_json=?
        AND (SELECT gam_path FROM publishers WHERE id=?)=?
        AND (SELECT json_group_array(json_array(code,type,enabled)) FROM
          (SELECT code,type,enabled FROM ad_units WHERE publisher_id=? ORDER BY code))=?
        AND (SELECT json_group_array(json_array(rule_key,rule_json)) FROM
          (SELECT rule_key,rule_json FROM unit_rules WHERE publisher_id=? ORDER BY rule_key))=?`)
        .bind(nextJson,at,siteId,saved.configJson,siteId,saved.site.gam_path,siteId,unitsJson,siteId,JSON.stringify(saved.rules.map(row=>[row.rule_key,row.rule_json]))),
      env.DB.prepare(`INSERT INTO audit_log(id,actor,action,publisher_id,entity_type,entity_id,details_json,created_at)
        SELECT ?,?,?,?,'revenue_optimization',?,?,? WHERE changes()=1`)
        .bind(crypto.randomUUID(),getActor(request),!settings?'revenue_optimization.removed':'revenue_optimization.updated',siteId,siteId,JSON.stringify({previous,next:settings??null}),at),
    ]);
    if(results[0].meta.changes!==1)throw changed();
    return json(await payload({...saved,configJson:nextJson},true));
  }catch(error){return failure(error);}
}
