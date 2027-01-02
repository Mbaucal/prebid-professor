import {normalizeContainerLayoutSettings,defaultContainerLayoutSettings,hasAdvancedContainerLayoutSettings} from '../shared/container-layout/settings-v2.mjs';
import type {ContainerLayoutSettings} from '../shared/container-layout/settings-v2.mjs';
import {apiError,getActor,json} from './http';
import type {DatabaseEnv} from './publishers';

type Unit={code:string;type:string;enabled:number};
type Saved={site:{id:string;gam_path:string};configJson:string;units:Unit[]};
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
  return {site,configJson:row.config_json,units:units.results??[]};
}
function savedFields(runtime:JsonObject){
  return { ...(Object.hasOwn(runtime,'containerRecovery')?{containerRecovery:runtime.containerRecovery}:{}),
    ...(Object.hasOwn(runtime,'layoutPolicies')?{layoutPolicies:runtime.layoutPolicies}:{}) };
}
async function payload(saved:Saved,changedValue=false){
  const config=configFrom(saved),runtime=(config.runtimeControls??{}) as JsonObject,stored=savedFields(runtime);
  let settings:ContainerLayoutSettings=defaultContainerLayoutSettings(),validationIssue:string|null=null;
  try{settings=normalizeContainerLayoutSettings(runtime,saved.units);}catch(error){validationIssue=error instanceof Error?error.message:'Saved container layout settings need review.';}
  return {ok:true,settings,saved:Object.keys(stored).length?stored:null,validationIssue,
    adUnits:saved.units.map(unit=>({...unit,enabled:unit.enabled===1})),revision:await revision(saved),changed:changedValue,
    requiredScriptVersion:hasAdvancedContainerLayoutSettings(config)?'3.39.0':'3.37.4',
    requiredScriptVersions:hasAdvancedContainerLayoutSettings(config)?['3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4']:['3.37.4','3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4']};
}
export async function getContainerLayout(env:DatabaseEnv,siteId:string){
  if(!env.DB)return apiError('D1 database binding is not configured yet.',503);
  try{return json(await payload(await read(env.DB,siteId)));}
  catch(error){return failure(error);}
}
function failure(error:unknown){return apiError(error instanceof SettingsError?error.message:'Container layout settings could not be processed.',error instanceof SettingsError?error.status:500);}
export function updateContainerLayout(request:Request,env:DatabaseEnv,siteId:string){return changeContainerLayout(request,env,siteId,false);}
export function deleteContainerLayout(request:Request,env:DatabaseEnv,siteId:string){return changeContainerLayout(request,env,siteId,true);}
async function changeContainerLayout(request:Request,env:DatabaseEnv,siteId:string,remove:boolean){
  if(!env.DB)return apiError('D1 database binding is not configured yet.',503);
  try{
    if(Number(request.headers.get('content-length')??0)>1048576)return apiError('Container layout settings request is too large.',413);
    let input:unknown;
    try{
      if(!request.headers.get('content-type')?.toLowerCase().includes('application/json'))return apiError('Content-Type must be application/json.',415);
      const body=await request.text();if(new TextEncoder().encode(body).byteLength>1048576)return apiError('Container layout settings request is too large.',413);
      input=JSON.parse(body) as unknown;
    }catch{return apiError('Container layout settings must contain valid JSON.',400);}
    if(!plain(input)||Object.keys(input).some(key=>!(remove?['expectedRevision']:['expectedRevision','settings']).includes(key))||typeof input.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(input.expectedRevision))return apiError('Use settings and the current expectedRevision.',422);
    if(!remove&&(!plain(input.settings)||Object.keys(input.settings).some(key=>!['containerRecovery','layoutPolicies'].includes(key))||!Object.hasOwn(input.settings,'containerRecovery')||!Object.hasOwn(input.settings,'layoutPolicies')))return apiError('Settings must contain containerRecovery and layoutPolicies.',422);
    const saved=await read(env.DB,siteId);
    if(await revision(saved)!==input.expectedRevision)throw changed();
    const config=configFrom(saved),runtime=(config.runtimeControls??{}) as JsonObject,previous=savedFields(runtime);
    let settings:ContainerLayoutSettings|undefined;
    if(!remove){try{
      // Older clients omit the new fields. Explicit defaults still reset them.
      const value=input.settings as JsonObject,policies=plain(value.layoutPolicies)?value.layoutPolicies:null,existing=plain(runtime.layoutPolicies)?runtime.layoutPolicies:{};
      const incoming=policies?{...value,layoutPolicies:Object.fromEntries(Object.entries(policies).map(([code,policy])=>{
        if(!plain(policy))return [code,policy];
        const old=plain(existing[code])?existing[code]:{};
        return [code,{...(Object.hasOwn(old,'centering')?{centering:old.centering}:{}),...(Object.hasOwn(old,'recoverEmptyFixedParent')?{recoverEmptyFixedParent:old.recoverEmptyFixedParent}:{}),...policy}];
      }))}:value;
      settings=normalizeContainerLayoutSettings(incoming,saved.units);
    }catch(error){return apiError(error instanceof Error?error.message:'Invalid container layout settings.',422);}}
    if(remove?Object.keys(previous).length===0:JSON.stringify(previous)===JSON.stringify(settings))return json(await payload(saved));
    const nextRuntime={...runtime};
    if(remove){delete nextRuntime.containerRecovery;delete nextRuntime.layoutPolicies;}else if(settings)Object.assign(nextRuntime,settings);
    config.runtimeControls=nextRuntime;
    const nextJson=JSON.stringify(config),at=new Date().toISOString(),unitsJson=JSON.stringify(saved.units.map(unit=>[unit.code,unit.type,unit.enabled]));
    const results=await env.DB.batch([
      env.DB.prepare(`UPDATE publisher_configs SET config_json=?, config_hash=NULL, updated_at=?
        WHERE publisher_id=? AND config_json=?
        AND (SELECT gam_path FROM publishers WHERE id=?)=?
        AND (SELECT json_group_array(json_array(code,type,enabled)) FROM
          (SELECT code,type,enabled FROM ad_units WHERE publisher_id=? ORDER BY code))=?`)
        .bind(nextJson,at,siteId,saved.configJson,siteId,saved.site.gam_path,siteId,unitsJson),
      env.DB.prepare(`INSERT INTO audit_log(id,actor,action,publisher_id,entity_type,entity_id,details_json,created_at)
        SELECT ?,?,?,?,'container_layout',?,?,? WHERE changes()=1`)
        .bind(crypto.randomUUID(),getActor(request),remove?'container_layout.removed':'container_layout.updated',siteId,siteId,JSON.stringify({previous,next:settings??null}),at),
    ]);
    if(results[0].meta.changes!==1)throw changed();
    return json(await payload({...saved,configJson:nextJson},true));
  }catch(error){return failure(error);}
}
