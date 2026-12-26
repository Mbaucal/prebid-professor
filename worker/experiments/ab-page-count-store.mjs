import {isHtml341Runtime} from '../../shared/runtime-html/artifact-profile.mjs';
import {sha256} from '../runtime/prebid-artifact-check.mjs';
import {PAGE_COUNT_ENDPOINT,PAGE_COUNT_LIMITS as L,PAGE_COUNT_FLAGS,normalizePageCountingOptions,validatePageCountingConfig,validatePageCountReceipt,pageCountCanonical as canonical,pageCountFail as fail,pageCountDay,emptyPageCountTotals} from './ab-page-count-contracts.mjs';
import {pageCountDdl,validPageCountObjects} from './ab-page-count-schema.mjs';
import {html341SourceLineage} from './html341-source.mjs';
const encode=new TextEncoder();
const hash=value=>sha256(encode.encode(typeof value==='string'?value:canonical(value)));
const SITE=/^[a-z0-9][a-z0-9-]{0,97}$/,TEST=/^[a-z0-9_]{1,24}$/,HASH=/^[a-f0-9]{64}$/,ABX=/^abx-[a-f0-9]{64}$/;
const flagColumns={requestedA:'requested_a',requestedB:'requested_b',fallback:'fallback',loadError:'load_error',excluded:'excluded',terminalFailure:'terminal_failure'};
const check=(ok,status,message,code)=>{if(!ok)fail(status,message,code);};
const dbOf=env=>{check(env?.DB,503,'Page-count storage is unavailable.');return env.DB.withSession?env.DB.withSession('first-primary'):env.DB;};
async function batch(db,queries){const out=await db.batch(queries);check(out.length===queries.length&&out.every(row=>row.success!==false),503,'Page-count changes could not be confirmed. Retry the same page.');return out;}
export async function pageCountSchemaReady(db){
  const {results}=await db.prepare("SELECT name,type,sql FROM sqlite_master WHERE name GLOB 'abpc_*' ORDER BY name").all();
  if(!results.length)return false;
  check(validPageCountObjects(results),409,'Page-count storage does not match its supported schema. No counts were changed.','page-count-schema');
  return true;
}
async function ensureSchema(db){if(await pageCountSchemaReady(db))return;try{await batch(db,pageCountDdl.map(sql=>db.prepare(sql)));}catch(error){if(!await pageCountSchemaReady(db))throw error;}}
function configOf(row){
  let config;try{config=validatePageCountingConfig(JSON.parse(row.config_json));}catch{fail(409,'The saved page-counting configuration is invalid.');}
  check(config.id===row.id,409,'The saved page-counting identity differs.');return config;
}
async function source(pkg,site){
  const id=pkg?.release?.id,files=pkg?.files;
  check(/^builtin-(draft|release)-[a-f0-9]{64}$/.test(id??'')&&files?.['ads.min.js'] instanceof Uint8Array&&files?.['manifest.json'] instanceof Uint8Array,422,'Page counting requires saved built-in source packages.');
  let manifest;try{manifest=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(files['manifest.json']));}catch{fail(422,'The saved source manifest is invalid.');}
  check(manifest.siteId===site,422,'Both counted source versions must belong to this site.');
  let lineage=null,config;
  if(isHtml341Runtime(manifest.runtime)){
    try{config=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(files['config.json']));lineage=await html341SourceLineage(files,manifest,config,id.startsWith('builtin-draft-')?'candidate':'release');}
    catch{fail(422,'The saved HTML 3.41 counting source metadata differs.');}
  }
  return {release:id,scriptSha256:await sha256(files['ads.min.js']),manifestSha256:await sha256(files['manifest.json']),prebidSha256:files['prebid.js']?await sha256(files['prebid.js']):null,
    ...(lineage?{lineage,nativeBootstrap:config.nativeBootstrap}:{})};
}
async function verifyCollection(row){
  const config=configOf(row);let identity;
  try{identity=JSON.parse(row.identity_json);}catch{fail(409,'The saved page-counting source identity is invalid.');}
  check('apc-'+await hash(row.identity_json)===config.id&&canonical(identity)===row.identity_json,409,'The saved page-counting source identity differs.');
  check(identity.site===row.site&&identity.testId===row.test_id&&identity.endpoint===config.endpoint&&canonical(identity.options)===canonical({population:config.population,timeZone:config.timeZone,allowedOrigins:config.origins,startsAt:config.startsAt,endsAt:config.endsAt})&&row.starts_at===Date.parse(config.startsAt)&&row.ends_at===Date.parse(config.endsAt),409,'The saved page-counting scope differs from its source identity.');
  return config;
}
function providerCapabilities(domain){
  let origins=[];try{const url=new URL('https://'+domain);if(url.origin==='https://'+domain)origins=[url.origin];}catch{}
  return {supported:true,population:'all-assigned-v1',retention:{pageHours:24,dailyDays:90},limits:{receivedPerDay:L.receivedPerDay,maxPeriodDays:L.maxPeriodDays,maxOrigins:L.maxOrigins},defaults:{timeZone:'UTC',allowedOrigins:origins},coverage:'unknown',revenueReady:false};
}
/** Private-only preparation. Dry-run checks do not initialize schema or save a capability. */
export function createPageCountingProvider({env,site,endpoint,actor,domain=null,dryRun=false,now=()=>Date.now()}){
  const clock=typeof now==='function'?now:()=>now;
  return {capabilities:providerCapabilities(domain),
    async prepare({site:requestedSite=site,testId,a,b,options,actor:providedActor=actor}){
      check(SITE.test(site)&&requestedSite===site&&TEST.test(testId??''),422,'Use a valid site and Version ID.');
      const normalized=normalizePageCountingOptions(options),A=await source(a,site),B=await source(b,site);
      check(A.prebidSha256===B.prebidSha256,422,'Counted versions must use the same Prebid build.');
      const identity={schemaVersion:1,site,testId,endpoint,sources:{A,B},options:normalized},identityJson=canonical(identity),id='apc-'+await hash(identityJson),db=dbOf(env);
      const makeConfig=capability=>validatePageCountingConfig({schemaVersion:1,id,endpoint,capability,origins:normalized.allowedOrigins,timeZone:normalized.timeZone,startsAt:normalized.startsAt,endsAt:normalized.endsAt,population:normalized.population,retention:{pageHours:24,dailyDays:90}});
      const ready=await pageCountSchemaReady(db),existing=ready?await db.prepare('SELECT * FROM abpc_collections WHERE id=?').bind(id).first():null;
      if(existing){check(existing.identity_json===identityJson,409,'Page-counting identity conflicts with its saved sources.');return verifyCollection(existing);}
      if(dryRun)return makeConfig('0'.repeat(64));
      const email=typeof providedActor==='string'?providedActor:providedActor?.email;
      check(typeof email==='string'&&email.length>0&&email.length<=254,401,'An authenticated operator is required.');
      check(Date.parse(normalized.endsAt)>clock(),422,'Choose a collection period that has not ended.');
      await ensureSchema(db);
      const bytes=new Uint8Array(32);crypto.getRandomValues(bytes);const capability=Array.from(bytes,byte=>byte.toString(16).padStart(2,'0')).join('');
      const config=makeConfig(capability);
      await batch(db,[db.prepare('INSERT INTO abpc_collections (id,site,test_id,identity_json,config_json,created_by,created_at,starts_at,ends_at) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').bind(id,site,testId,identityJson,JSON.stringify(config),email,clock(),Date.parse(normalized.startsAt),Date.parse(normalized.endsAt))]);
      const saved=await db.prepare('SELECT * FROM abpc_collections WHERE id=?').bind(id).first();
      check(saved&&saved.identity_json===identityJson,503,'Page-count preparation is unconfirmed. Retry the same values.');return verifyCollection(saved);
    },
    async register({record,recordSha256}){
      check(!dryRun,409,'A dry-run cannot register page counting.');
      const config=validatePageCountingConfig(record?.pageCounting),db=dbOf(env);
      check(await pageCountSchemaReady(db),503,'Prepare this page-counting configuration before registering it.');
      const row=await db.prepare('SELECT * FROM abpc_collections WHERE id=?').bind(config.id).first();
      check(row,409,'The prepared page-counting configuration is missing. Retry the original save.');
      const stored=await verifyCollection(row),identity=JSON.parse(row.identity_json);
      check(record.site===site&&row.site===site&&record.testId===row.test_id&&ABX.test(record.id)&&HASH.test(recordSha256??'')&&await hash(JSON.stringify(record,null,2)+'\n')===recordSha256&&HASH.test(record.bundle?.zipSha256??''),409,'The saved counted test does not match its immutable record.');
      check(canonical(stored)===canonical(config)&&['1.4.0','1.4.1','1.6.1','1.6.3','1.7.1','1.7.3','1.7.5','1.7.7','1.7.9','1.7.11'].includes(record.loader?.version),409,'The saved loader does not match this counting configuration.');
      for(const side of ['A','B'])check(record.arms?.[side]?.release===identity.sources[side].release&&record.arms[side].sha256===identity.sources[side].scriptSha256,409,'The counted source files differ from the prepared versions.');
      if(['1.7.1','1.7.3','1.7.5','1.7.7','1.7.9','1.7.11'].includes(record.loader.version)||['A','B'].some(side=>identity.sources[side].lineage))for(const side of ['A','B'])check(['1.7.1','1.7.3','1.7.5','1.7.7','1.7.9','1.7.11'].includes(record.loader.version)&&identity.sources[side].lineage&&canonical(record.sources?.[side])===canonical(identity.sources[side].lineage)&&record.nativeBootstrap!==undefined&&canonical(record.nativeBootstrap)===canonical(identity.sources[side].nativeBootstrap),409,'The counted HTML 3.41 source lineage differs from the saved record.');
      check((record.prebid?.sha256??null)===identity.sources.A.prebidSha256,409,'The counted Prebid file differs from the prepared version.');
      await batch(db,[db.prepare('UPDATE abpc_collections SET record_id=?,record_sha256=?,zip_sha256=? WHERE id=? AND (record_id IS NULL OR (record_id=? AND record_sha256=? AND zip_sha256=?))').bind(record.id,recordSha256,record.bundle.zipSha256,config.id,record.id,recordSha256,record.bundle.zipSha256)]);
      const saved=await db.prepare('SELECT record_id,record_sha256,zip_sha256 FROM abpc_collections WHERE id=?').bind(config.id).first();
      check(saved?.record_id===record.id&&saved.record_sha256===recordSha256&&saved.zip_sha256===record.bundle.zipSha256,409,'This page-count collection is already bound to another immutable test.');
    },
  };
}
export async function prunePageCounts(env,{now=Date.now(),limit=L.pruneRows}={}){
  const db=dbOf(env);if(!await pageCountSchemaReady(db))return {ready:false,pages:0,daily:0};
  check(Number.isInteger(limit)&&limit>0&&limit<=L.cronBatchRows,422,'Use a bounded page-count cleanup.');
  const result=await batch(db,[db.prepare('DELETE FROM abpc_pages WHERE rowid IN (SELECT rowid FROM abpc_pages WHERE expires_at<=? ORDER BY expires_at LIMIT ?)').bind(now,limit),db.prepare('DELETE FROM abpc_daily WHERE rowid IN (SELECT rowid FROM abpc_daily WHERE expires_at<=? ORDER BY expires_at LIMIT ?)').bind(now,limit)]);
  return {ready:true,pages:result[0].meta?.changes??0,daily:result[1].meta?.changes??0};
}
/** Public intake never initializes schema. Assignment and cumulative observations commit atomically. */
export async function receivePageCount(env,input,{origin,now=Date.now()}={}){
  const value=validatePageCountReceipt(input,now),db=dbOf(env);let allowed=false;
  try{
    check(typeof origin==='string'&&origin!=='null',403,'An approved page origin is required.');
    check(await pageCountSchemaReady(db),503,'Page counting has not been prepared.');
    const row=await db.prepare('SELECT * FROM abpc_collections WHERE id=?').bind(value.collectionId).first();
    check(row,404,'Page-count collection not found.');const config=await verifyCollection(row);
    check(config.origins.includes(origin),403,'This page origin is not approved for the collection.');allowed=true;
    check(value.capability===config.capability&&row.record_id!==null,403,'Page-counting capability is not active.');
    check(row.stopped_at===null,403,'Page counting has been stopped.');
    check(now>=row.starts_at&&now<=row.ends_at+L.assignmentAgeMs,410,'Page counting is outside its collection period.');
    check(value.assignedAt>=now-L.assignmentAgeMs,410,'The original page assignment is too old.');
    check(value.assignedAt>=row.starts_at&&value.assignedAt<row.ends_at,410,'The original page assignment is outside the collection period.');
    const observations=value.observations,date=pageCountDay(now,config.timeZone),pageExpiry=now+L.pageHours*3600000,dailyExpiry=now+L.dailyDays*86400000;
    const fields=['collection_id','page_id','assigned','assigned_at','first_received_at','received_date','expires_at','daily_expires_at','sequence','executed',...Object.values(flagColumns)];
    const values=[value.collectionId,value.pageId,value.assigned,value.assignedAt,now,date,pageExpiry,dailyExpiry,value.sequence,observations.executed,...PAGE_COUNT_FLAGS.map(key=>Number(observations[key]))];
    const immutable='abpc_pages.assigned=excluded.assigned AND abpc_pages.assigned_at=excluded.assigned_at';
    const execution="(abpc_pages.executed IS NULL OR excluded.executed IS NULL OR abpc_pages.executed=excluded.executed) AND NOT (abpc_pages.terminal_failure=1 AND excluded.executed IS NOT NULL) AND NOT (excluded.terminal_failure=1 AND abpc_pages.executed IS NOT NULL)";
    const upsert=`INSERT INTO abpc_pages (${fields.join(',')}) SELECT ${fields.map(()=>'?').join(',')} FROM abpc_collections c WHERE c.id=? AND c.record_id IS NOT NULL AND c.stopped_at IS NULL AND ?>=c.starts_at AND ?<=c.ends_at+? AND (EXISTS(SELECT 1 FROM abpc_pages WHERE collection_id=? AND page_id=? AND expires_at>?) OR (?<=c.ends_at AND COALESCE((SELECT SUM(received_count) FROM abpc_daily WHERE collection_id=? AND received_date=? AND expires_at>?),0)<?)) ON CONFLICT(collection_id,page_id) DO UPDATE SET sequence=max(abpc_pages.sequence,excluded.sequence),executed=coalesce(abpc_pages.executed,excluded.executed),${Object.values(flagColumns).map(key=>`${key}=max(abpc_pages.${key},excluded.${key})`).join(',')} WHERE ${immutable} AND ${execution} AND abpc_pages.expires_at>? RETURNING page_id`;
    const result=await batch(db,[
      db.prepare('DELETE FROM abpc_pages WHERE rowid IN (SELECT rowid FROM abpc_pages WHERE collection_id=? AND expires_at<=? LIMIT ?)').bind(value.collectionId,now,L.pruneRows),
      db.prepare('DELETE FROM abpc_daily WHERE rowid IN (SELECT rowid FROM abpc_daily WHERE collection_id=? AND expires_at<=? LIMIT ?)').bind(value.collectionId,now,L.pruneRows),
      db.prepare(upsert).bind(...values,value.collectionId,now,now,L.assignmentAgeMs,value.collectionId,value.pageId,now,now,value.collectionId,date,now,L.receivedPerDay,now),
      db.prepare('SELECT * FROM abpc_pages WHERE collection_id=? AND page_id=? AND expires_at>?').bind(value.collectionId,value.pageId,now),
      db.prepare('SELECT stopped_at FROM abpc_collections WHERE id=?').bind(value.collectionId),
      db.prepare('SELECT COALESCE(SUM(received_count),0) AS total FROM abpc_daily WHERE collection_id=? AND received_date=? AND expires_at>?').bind(value.collectionId,date,now),
    ]);
    if(!result[2].results?.length){
      if(result[4].results?.[0]?.stopped_at!==null)fail(403,'Page counting has been stopped.');
      if(result[3].results?.length)fail(409,'A page nonce has conflicting assignment or execution observations.');
      if(now>row.ends_at)fail(410,'New page receipts are outside the collection period.');
      if(result[5].results?.[0]?.total>=L.receivedPerDay)fail(429,'The daily received-page limit has been reached. Existing page outcomes can still be updated.','page-count-limit');
      fail(503,'The page receipt could not be confirmed. Retry the same page.');
    }
    return {accepted:true,collectionId:value.collectionId,pageId:value.pageId,sequence:value.sequence,origin};
  }catch(error){if(allowed)error.allowedOrigin=origin;throw error;}
}
const notes=[
  'Counts describe received randomized page assignments only. Unreceived pages and differential missingness are unknown.',
  'Original assigned A/B is retained after errors, exclusions, no-fill, or control fallback. Script execution is not an impression.',
  'Daily buckets use first server receipt in the collection time zone, not assignment date or GAM impression date.',
  'Public capability and origin checks bind routing but do not authenticate visitors or prove client-source execution.',
  'No URL, referrer, user-agent, IP address, visitor identifier, or raw consent string is stored by this feature.',
  'Page IDs expire after 24 hours and daily totals after 90 days. Expired data is excluded immediately; physical deletion uses bounded intake/read cleanup and a separate 15-minute job.',
  'The operator selected this counting population independently of advertising CMP. This feature does not change permission to serve ads.',
  'Page RPM, uplift and a winner remain unavailable; GAM scope and revenue cohort are not verified by these counts.',
];
const collectionStatus=(row,now)=>row.stopped_at!==null?'stopped':now<row.starts_at?'scheduled':now>row.ends_at?'ended':'active';
function detailBase(config,status,stoppedAt=null,now=Date.now()){return {supported:Boolean(config),collection:config,status,asOf:new Date(now).toISOString(),coverage:'unknown',revenueReady:false,totals:{A:emptyPageCountTotals(),B:emptyPageCountTotals()},days:[],outcomes:{A:{executedA:0,executedB:0,notObserved:0},B:{executedA:0,executedB:0,notObserved:0}},notes:[...notes],limits:{receivedPerDay:L.receivedPerDay,pageHours:L.pageHours,dailyDays:L.dailyDays,assignmentAgeMs:L.assignmentAgeMs,saturatedDays:[]},stoppedAt};}
/** Private overview index. The caller supplies bounded, verified non-trashed R2
 * summaries. No saved summary/record is rewritten and GET never initializes schema. */
export async function readPageCountCollections(env,{site,tests,now=Date.now()}){
  check(SITE.test(site)&&Array.isArray(tests)&&tests.length<=500&&tests.every(test=>ABX.test(test?.id??'')&&TEST.test(test?.testId??'')&&HASH.test(test?.zipSha256??'')&&typeof test.name==='string'&&typeof test.createdAt==='string'),422,'Use the saved packages of one site.');
  const detail={supported:true,site,asOf:new Date(now).toISOString(),collections:[]};
  const db=dbOf(env);
  if(!tests.length)return detail;
  if(!await pageCountSchemaReady(db))return detail;
  const summaries=new Map(tests.map(test=>[test.id,test]));
  const {results}=await db.prepare('SELECT * FROM abpc_collections WHERE site=? AND record_id IN (SELECT value FROM json_each(?)) ORDER BY created_at DESC,id LIMIT 501').bind(site,JSON.stringify([...summaries.keys()])).all();
  check(results.length<=tests.length,409,'Registered page-count packages are ambiguous.');
  const seen=new Set();
  for(const row of results){
    const summary=summaries.get(row.record_id),config=await verifyCollection(row);
    check(summary&&row.site===site&&row.test_id===summary.testId&&row.zip_sha256===summary.zipSha256&&HASH.test(row.record_sha256??'')&&!seen.has(row.record_id),409,'A registered page-count package differs from its saved package.');
    seen.add(row.record_id);
    detail.collections.push({id:config.id,experimentId:row.record_id,versionId:summary.testId,name:summary.name,createdAt:summary.createdAt,timeZone:config.timeZone,startsAt:config.startsAt,endsAt:config.endsAt,status:collectionStatus(row,now),stoppedAt:row.stopped_at===null?null:new Date(row.stopped_at).toISOString()});
  }
  detail.collections.sort((a,b)=>b.createdAt.localeCompare(a.createdAt)||a.experimentId.localeCompare(b.experimentId));
  return detail;
}
function recordContext(record,recordSha256,site){check(record?.site===site&&ABX.test(record.id)&&HASH.test(recordSha256??''),404,'A saved site-scoped test is required.');}
function sourceProjection(record,recordSha256){return {site:record.site,experimentId:record.id,versionId:record.testId,reportingKey:['1.2.0','1.3.0','1.4.0','1.4.1','1.5.0','1.6.0','1.6.1','1.6.2','1.6.3','1.7.0','1.7.1','1.7.2','1.7.3','1.7.4','1.7.5','1.7.6','1.7.7','1.7.8','1.7.9','1.7.10','1.7.11'].includes(record.loader.version)?'VersionId':'TestId',recordSha256,zipSha256:record.bundle.zipSha256,loader:{version:record.loader.version,sha256:record.loader.sha256},trafficBPercent:record.trafficBPercent,arms:Object.fromEntries(['A','B'].map(side=>[side,{release:record.arms[side].release,scriptSha256:record.arms[side].sha256}]))};}
async function registeredRow(env,{site,record,recordSha256}){
  recordContext(record,recordSha256,site);
  if(!record.pageCounting)return null;
  const config=validatePageCountingConfig(record.pageCounting),db=dbOf(env);
  if(!await pageCountSchemaReady(db))return {db,config,row:null};
  const row=await db.prepare('SELECT * FROM abpc_collections WHERE id=?').bind(config.id).first();
  if(row){const stored=await verifyCollection(row);check(row.site===site&&canonical(stored)===canonical(config),409,'The collection does not match the saved test.');if(row.record_id===null)return {db,config,row:null};check(row.record_id===record.id&&row.record_sha256===recordSha256&&row.zip_sha256===record.bundle.zipSha256,409,'The collection does not match the saved test. Retry its original save to repair registration.');}
  return {db,config,row};
}
export async function readPageCounts(env,{site,record,recordSha256,now=Date.now()}){
  const context=await registeredRow(env,{site,record,recordSha256});
  const source=sourceProjection(record,recordSha256);
  if(!context)return {...detailBase(null,'unsupported',null,now),source,reason:'This saved ZIP has no page-counting instrumentation. Create a new counted built-in test.'};
  const {db,config,row}=context;
  if(!row)return {...detailBase(config,'unregistered',null,now),source};
  await prunePageCounts(env,{now});
  const status=collectionStatus(row,now),detail={...detailBase(config,status,row.stopped_at===null?null:new Date(row.stopped_at).toISOString(),now),source};
  const result=await db.prepare('SELECT * FROM abpc_daily WHERE collection_id=? AND expires_at>? ORDER BY received_date,assigned LIMIT 184').bind(config.id,now).all(),days=new Map();
  for(const daily of result.results){
    check(daily.assigned==='A'||daily.assigned==='B',409,'The stored assignment group is invalid.');
    if(!days.has(daily.received_date))days.set(daily.received_date,{date:daily.received_date,A:emptyPageCountTotals(),B:emptyPageCountTotals()});
    const totals={received:daily.received_count,requestedA:daily.requested_a,requestedB:daily.requested_b,executedA:daily.executed_a,executedB:daily.executed_b,fallback:daily.fallback,loadError:daily.load_error,excluded:daily.excluded,terminalFailure:daily.terminal_failure};
    for(const [key,count] of Object.entries(totals)){check(Number.isSafeInteger(count)&&count>=0,409,'Stored page counts exceed supported precision.');days.get(daily.received_date)[daily.assigned][key]=count;detail.totals[daily.assigned][key]+=count;}
  }
  detail.days=[...days.values()];
  for(const side of ['A','B']){const total=detail.totals[side];detail.outcomes[side]={executedA:total.executedA,executedB:total.executedB,notObserved:total.received-total.executedA-total.executedB};}
  detail.limits.saturatedDays=detail.days.filter(day=>day.A.received+day.B.received>=L.receivedPerDay).map(day=>day.date);
  if(detail.limits.saturatedDays.length)detail.notes.unshift('The received-page limit was reached on the listed days. Additional first receipts were rejected; missing assignments are not zero.');
  detail.limits.cleanupBacklog=await pageCountCleanupBacklog(env,{now,collectionId:config.id});
  if(detail.limits.cleanupBacklog.pages||detail.limits.cleanupBacklog.daily)detail.notes.unshift('Expired rows are excluded from this view, but physical cleanup still has a backlog. The next bounded cleanup run will continue deleting them.');
  return detail;
}
export async function stopPageCounts(env,{site,record,recordSha256,confirmId,now=Date.now()}){
  const context=await registeredRow(env,{site,record,recordSha256});check(context?.row,409,'This saved test has no registered page-count collection.');
  check(confirmId===context.config.id,422,'Confirm the exact collection ID before stopping.');
  await batch(context.db,[context.db.prepare('UPDATE abpc_collections SET stopped_at=coalesce(stopped_at,?) WHERE id=? AND record_id=? AND record_sha256=?').bind(now,confirmId,record.id,recordSha256)]);
  return readPageCounts(env,{site,record,recordSha256,now});
}
export async function pageCountOriginAllowed(env,origin,now=Date.now()){
  const db=dbOf(env);if(!await pageCountSchemaReady(db))return false;
  return Boolean(await db.prepare("SELECT 1 AS ok FROM abpc_collections c,json_each(c.config_json,'$.origins') o WHERE o.value=? AND c.record_id IS NOT NULL AND c.stopped_at IS NULL AND c.starts_at<=? AND c.ends_at+?>=? LIMIT 1").bind(origin,now,L.assignmentAgeMs,now).first());
}
/** Indexed existence checks expose cleanup progress without reading page identifiers. */
export async function pageCountCleanupBacklog(env,{now=Date.now(),collectionId=null}={}){
  const db=dbOf(env);if(!await pageCountSchemaReady(db))return {pages:false,daily:false};
  const where=collectionId?'collection_id=? AND expires_at<=?':'expires_at<=?',args=collectionId?[collectionId,now]:[now];
  const row=await db.prepare(`SELECT EXISTS(SELECT 1 FROM abpc_pages WHERE ${where}) AS pages,EXISTS(SELECT 1 FROM abpc_daily WHERE ${where}) AS daily`).bind(...args,...args).first();
  return {pages:Boolean(row?.pages),daily:Boolean(row?.daily)};
}
/** Explicit private recovery; a missing config is rebuilt only from the exact saved source packages. */
export async function registerSavedPageCounts(env,{site,record,recordSha256,confirmId,actor,readVersion,stoppedAt=null,now=Date.now()}){
  recordContext(record,recordSha256,site);const config=validatePageCountingConfig(record.pageCounting);
  check(confirmId===config.id,422,'Confirm the exact collection ID before completing setup.');
  check(await hash(JSON.stringify(record,null,2)+'\n')===recordSha256,409,'The saved counted record differs from its checksum.');
  const db=dbOf(env),ready=await pageCountSchemaReady(db),existing=ready?await db.prepare('SELECT * FROM abpc_collections WHERE id=?').bind(config.id).first():null;
  check(stoppedAt===null||Number.isSafeInteger(stoppedAt)&&stoppedAt>=0,422,'The saved Stop timestamp is invalid.');
  if(existing){const known=await verifyCollection(existing);check(canonical(known)===canonical(config)&&(existing.record_id===null||existing.record_id===record.id&&existing.record_sha256===recordSha256&&existing.zip_sha256===record.bundle.zipSha256),409,'The counting configuration conflicts with its immutable saved record.');}
  if(!existing){
    check(typeof readVersion==='function',422,'Restore the saved A and B source packages before completing page-count setup.');
    const sources={};
    for(const side of ['A','B']){
      let pkg;try{pkg=await readVersion(record.arms?.[side]?.release);}catch(error){if(error?.status!==404)fail(503,'A saved counting source could not be read. Restore it or retry.');}
      check(pkg,422,'Restore the saved A and B source packages before completing page-count setup.');sources[side]=await source(pkg,site);
      check(sources[side].release===record.arms[side].release&&sources[side].scriptSha256===record.arms[side].sha256,409,'The saved source files differ from the counted ZIP.');
    }
    const options=normalizePageCountingOptions({population:config.population,timeZone:config.timeZone,allowedOrigins:config.origins,startsAt:config.startsAt,endsAt:config.endsAt});
    const identityJson=canonical({schemaVersion:1,site,testId:record.testId,endpoint:config.endpoint,sources,options});
    check('apc-'+await hash(identityJson)===config.id,409,'The original page-count source identity cannot be reconstructed. Restore the exact saved sources.');
    const email=typeof actor==='string'?actor:actor?.email;check(typeof email==='string'&&email.length>0&&email.length<=254,401,'An authenticated operator is required.');
    await ensureSchema(db);
    await batch(db,[db.prepare('INSERT INTO abpc_collections (id,site,test_id,identity_json,config_json,created_by,created_at,starts_at,ends_at,stopped_at) VALUES (?,?,?,?,?,?,?,?,?,?) ON CONFLICT(id) DO NOTHING').bind(config.id,site,record.testId,identityJson,JSON.stringify(config),email,now,Date.parse(config.startsAt),Date.parse(config.endsAt),stoppedAt)]);
  }
  // Apply a durable Stop before binding an unregistered row: no public activation gap.
  if(stoppedAt!==null)await batch(db,[db.prepare('UPDATE abpc_collections SET stopped_at=coalesce(stopped_at,?) WHERE id=? AND (record_id IS NULL OR (record_id=? AND record_sha256=? AND zip_sha256=?))').bind(stoppedAt,config.id,record.id,recordSha256,record.bundle.zipSha256)]);
  const provider=createPageCountingProvider({env,site,endpoint:config.endpoint,actor,now:()=>now});
  await provider.register({record,recordSha256});
  return readPageCounts(env,{site,record,recordSha256,now});
}
