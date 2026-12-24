// Received assignment diagnostics only. A public capability is not visitor authentication.
export const PAGE_COUNT_ENDPOINT='/api/ab-page-counts/collect';
export const PAGE_COUNT_LIMITS=Object.freeze({bodyBytes:8192,receivedPerDay:1000000,assignmentAgeMs:600000,futureSkewMs:60000,pageHours:24,dailyDays:90,maxPeriodDays:30,maxOrigins:10,maxSequence:255,pruneRows:500,cronBatchRows:5000,cronMaxBatches:60,cronBudgetMs:20000});
export const PAGE_COUNT_COLLECTION_ID=/^apc-[a-f0-9]{64}$/;
export const PAGE_COUNT_FLAGS=Object.freeze(['requestedA','requestedB','fallback','loadError','excluded','terminalFailure']);
export const pageCountFail=(status,message,code='page-count-invalid')=>{throw Object.assign(new Error(message),{status,code});};
const check=(ok,message,status=422)=>{if(!ok)pageCountFail(status,message);};
const object=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
export const pageCountCanonical=value=>Array.isArray(value)?`[${value.map(pageCountCanonical).join(',')}]`:object(value)?`{${Object.keys(value).sort().map(key=>JSON.stringify(key)+':'+pageCountCanonical(value[key])).join(',')}}`:JSON.stringify(value??null);
const exact=(value,keys)=>object(value)&&Object.keys(value).sort().join(',')===[...keys].sort().join(',');
function iso(value){check(typeof value==='string'&&Number.isFinite(Date.parse(value))&&new Date(value).toISOString()===value,'Use complete UTC timestamps for the collection period.');return value;}
export function normalizePageCountingOptions(input){
  check(exact(input,['population','timeZone','allowedOrigins','startsAt','endsAt']),'Choose the complete page-counting population, time zone, origins and period.');
  check(input.population==='all-assigned-v1','Choose the all-assigned page population explicitly.');
  check(typeof input.timeZone==='string'&&input.timeZone.length<=80,'Choose an IANA time zone.');
  try{new Intl.DateTimeFormat('en-US',{timeZone:input.timeZone}).format();}catch{pageCountFail(422,'Choose a valid IANA time zone.');}
  check(Array.isArray(input.allowedOrigins)&&input.allowedOrigins.length>0&&input.allowedOrigins.length<=PAGE_COUNT_LIMITS.maxOrigins,'Choose between one and ten exact HTTPS page origins.');
  const origins=input.allowedOrigins.map(origin=>{let parsed;try{parsed=new URL(origin);}catch{pageCountFail(422,'Use exact HTTPS origins without paths or credentials.');}check(typeof origin==='string'&&origin.length<=255&&parsed.protocol==='https:'&&parsed.origin===origin&&!parsed.username&&!parsed.password,'Use exact HTTPS origins without paths or credentials.');return origin;});
  check(new Set(origins).size===origins.length,'Do not repeat page origins.');
  const startsAt=iso(input.startsAt),endsAt=iso(input.endsAt),duration=Date.parse(endsAt)-Date.parse(startsAt);
  check(duration>0&&duration<=PAGE_COUNT_LIMITS.maxPeriodDays*86400000,'Use a collection period of at most 30 days.');
  return {population:'all-assigned-v1',timeZone:input.timeZone,allowedOrigins:origins.sort(),startsAt,endsAt};
}
export function validatePageCountingConfig(config){
  check(exact(config,['schemaVersion','id','endpoint','capability','origins','timeZone','startsAt','endsAt','population','retention']),'A complete versioned page-counting configuration is required.');
  check(config.schemaVersion===1&&PAGE_COUNT_COLLECTION_ID.test(config.id)&&/^[a-f0-9]{64}$/.test(config.capability),'The page-counting identity is invalid.');
  let endpoint;try{endpoint=new URL(config.endpoint);}catch{pageCountFail(422,'Use the approved page-counting endpoint.');}
  check(endpoint.protocol==='https:'&&endpoint.origin+PAGE_COUNT_ENDPOINT===config.endpoint&&!endpoint.username&&!endpoint.password,'Use the approved HTTPS page-counting endpoint.');
  const normalized=normalizePageCountingOptions({population:config.population,timeZone:config.timeZone,allowedOrigins:config.origins,startsAt:config.startsAt,endsAt:config.endsAt});
  check(pageCountCanonical(normalized.allowedOrigins)===pageCountCanonical(config.origins),'Page origins must be canonical.');
  check(exact(config.retention,['pageHours','dailyDays'])&&config.retention.pageHours===24&&config.retention.dailyDays===90,'The supported retention is 24 hours for page IDs and 90 days for daily totals.');
  return structuredClone(config);
}
export function validatePageCountReceipt(input,now=Date.now()){
  check(exact(input,['schemaVersion','collectionId','capability','pageId','assigned','assignedAt','sequence','observations']),'Unexpected page-counting fields.');
  check(input.schemaVersion===1&&PAGE_COUNT_COLLECTION_ID.test(input.collectionId)&&/^[a-f0-9]{64}$/.test(input.capability)&&/^[a-f0-9]{32}$/.test(input.pageId),'Invalid page-counting identity.');
  check(['A','B'].includes(input.assigned)&&Number.isSafeInteger(input.assignedAt)&&input.assignedAt>=0&&input.assignedAt<=now+PAGE_COUNT_LIMITS.futureSkewMs,'Invalid original assignment or timestamp.');
  check(Number.isInteger(input.sequence)&&input.sequence>=0&&input.sequence<=PAGE_COUNT_LIMITS.maxSequence,'Invalid page-counting sequence.');
  check(exact(input.observations,[...PAGE_COUNT_FLAGS,'executed'])&&PAGE_COUNT_FLAGS.every(key=>typeof input.observations[key]==='boolean')&&(input.observations.executed===null||['A','B'].includes(input.observations.executed)),'Invalid cumulative page observations.');
  check(!input.observations.fallback||input.assigned==='B','A fallback must retain its original assigned B group.');
  check(!input.observations.fallback||input.observations.executed==='A','An actual fallback must execute A.');
  check(input.observations.executed!=='A'||input.observations.requestedA,'Executed A must have been requested.');
  check(input.observations.executed!=='B'||input.observations.requestedB,'Executed B must have been requested.');
  check(!input.observations.terminalFailure||input.observations.executed===null,'A terminal failure cannot claim a running script.');
  return structuredClone(input);
}
export function pageCountDay(now,timeZone){const p=Object.fromEntries(new Intl.DateTimeFormat('en-US',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date(now)).map(row=>[row.type,row.value]));return `${p.year}-${p.month}-${p.day}`;}
export const emptyPageCountTotals=()=>({received:0,requestedA:0,requestedB:0,executedA:0,executedB:0,fallback:0,loadError:0,excluded:0,terminalFailure:0});
