import {defaultPublisherCompatibility,normalizePublisherCompatibility,hasAdvancedPublisherCompatibility} from '../shared/publisher-compatibility/settings-v2.mjs';
import type {PublisherCompatibility} from '../shared/publisher-compatibility/settings-v2.mjs';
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
async function payload(saved:Saved,changedValue=false){
  const config=configFrom(saved),runtime=config.runtimeControls as JsonObject|undefined;
  const stored=runtime?.publisherCompatibility;
  let settings:PublisherCompatibility=defaultPublisherCompatibility(),validationIssue:string|null=null;
  try{settings=normalizePublisherCompatibility(stored,saved.units);}catch(error){validationIssue=error instanceof Error?error.message:'Saved integration settings need review.';}
  return {ok:true,settings,saved:stored??null,validationIssue,siteGamPath:saved.site.gam_path,
    adUnits:saved.units.map(unit=>({...unit,enabled:unit.enabled===1})),revision:await revision(saved),changed:changedValue,
    requiredScriptVersion:hasAdvancedPublisherCompatibility(config)?'3.39.0':'3.37.3',
    requiredScriptVersions:hasAdvancedPublisherCompatibility(config)?['3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4']:['3.37.0','3.37.1','3.37.2','3.37.3','3.37.4','3.39.0','3.40.0','3.40.1','3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2','3.41.4-preview.3','3.41.4-preview.4']};
}
export async function getPublisherCompatibility(env:DatabaseEnv,siteId:string){
  if(!env.DB)return apiError('D1 database binding is not configured yet.',503);
  try{return json(await payload(await read(env.DB,siteId)));}
  catch(error){return failure(error);}
}
function failure(error:unknown){return apiError(error instanceof SettingsError?error.message:'Publisher integration settings could not be processed.',error instanceof SettingsError?error.status:500);}
export async function updatePublisherCompatibility(request:Request,env:DatabaseEnv,siteId:string){
  if(!env.DB)return apiError('D1 database binding is not configured yet.',503);
  try{
    const length=Number(request.headers.get('content-length')??0);
    if(length>65536)return apiError('Integration settings request is too large.',413);
    let input:unknown;
    try{
      if(!request.headers.get('content-type')?.toLowerCase().includes('application/json'))return apiError('Content-Type must be application/json.',415);
      const body=await request.text();if(new TextEncoder().encode(body).byteLength>65536)return apiError('Integration settings request is too large.',413);
      input=JSON.parse(body) as unknown;
    }catch{return apiError('Integration settings must contain valid JSON.',400);}
    if(!plain(input)||Object.keys(input).some(key=>!['expectedRevision','settings'].includes(key))||!Object.hasOwn(input,'settings')||typeof input.expectedRevision!=='string'||!/^[a-f0-9]{64}$/.test(input.expectedRevision))return apiError('Use settings and the current expectedRevision.',422);
    const saved=await read(env.DB,siteId);
    if(await revision(saved)!==input.expectedRevision)throw changed();
    const config=configFrom(saved),runtime=(config.runtimeControls??{}) as JsonObject;
    let settings:PublisherCompatibility;
    try{
      const old=plain(runtime.publisherCompatibility)?runtime.publisherCompatibility:{};
      const value=plain(input.settings)?{...(Object.hasOwn(old,'articleTagsMode')?{articleTagsMode:old.articleTagsMode}:{}),...(Object.hasOwn(old,'fallbackToTags')?{fallbackToTags:old.fallbackToTags}:{}),...input.settings}:input.settings;
      settings=normalizePublisherCompatibility(value,saved.units);
    }catch(error){return apiError(error instanceof Error?error.message:'Invalid integration settings.',422);}
    if(JSON.stringify(runtime.publisherCompatibility)===JSON.stringify(settings))return json(await payload(saved));
    const previous=runtime.publisherCompatibility??null;
    config.runtimeControls={...runtime,publisherCompatibility:settings};
    const nextJson=JSON.stringify(config),at=new Date().toISOString();
    const unitsJson=JSON.stringify(saved.units.map(unit=>[unit.code,unit.type,unit.enabled]));
    const results=await env.DB.batch([
      env.DB.prepare(`UPDATE publisher_configs SET config_json=?, config_hash=NULL, updated_at=?
        WHERE publisher_id=? AND config_json=?
        AND (SELECT gam_path FROM publishers WHERE id=?)=?
        AND (SELECT json_group_array(json_array(code,type,enabled)) FROM
          (SELECT code,type,enabled FROM ad_units WHERE publisher_id=? ORDER BY code))=?`)
        .bind(nextJson,at,siteId,saved.configJson,siteId,saved.site.gam_path,siteId,unitsJson),
      env.DB.prepare(`INSERT INTO audit_log(id,actor,action,publisher_id,entity_type,entity_id,details_json,created_at)
        SELECT ?,?,'publisher_compatibility.updated',?,'publisher_compatibility',?,?,? WHERE changes()=1`)
        .bind(crypto.randomUUID(),getActor(request),siteId,siteId,JSON.stringify({previous,next:settings}),at),
    ]);
    if(results[0].meta.changes!==1)throw changed();
    return json(await payload({...saved,configJson:nextJson},true));
  }catch(error){return failure(error);}
}
