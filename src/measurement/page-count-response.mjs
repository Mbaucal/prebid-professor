const record=value=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const whole=value=>Number.isSafeInteger(value)&&value>=0;
const iso=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const statuses=new Set(['unsupported','unregistered','scheduled','active','ended','stopped']);
function totals(value){return record(value)&&['received','requestedA','requestedB','executedA','executedB','fallback','loadError','excluded','terminalFailure'].every(key=>whole(value[key]));}
/** Untrusted private responses still need an exact selected-package binding. */
export function verifiedPageCountDetail(value,{collectionId,versionId,site,experimentId}){
  if(!record(value)||typeof value.supported!=='boolean'||value.coverage!=='unknown'||value.revenueReady!==false||!statuses.has(value.status)||!iso(value.asOf))return false;
  if(!record(value.source)||value.source.versionId!==versionId||typeof value.source.site!=='string'||typeof value.source.experimentId!=='string'||site!==undefined&&value.source.site!==site||experimentId!==undefined&&value.source.experimentId!==experimentId)return false;
  if(!record(value.totals)||!totals(value.totals.A)||!totals(value.totals.B)||!Array.isArray(value.days)||value.days.length>184||!value.days.every(day=>record(day)&&typeof day.date==='string'&&totals(day.A)&&totals(day.B)))return false;
  if(!record(value.outcomes)||!['A','B'].every(arm=>record(value.outcomes[arm])&&['executedA','executedB','notObserved'].every(key=>whole(value.outcomes[arm][key]))))return false;
  if(!Array.isArray(value.notes)||!value.notes.every(note=>typeof note==='string')||!record(value.limits)||!whole(value.limits.receivedPerDay)||value.limits.pageHours!==24||value.limits.dailyDays!==90||!Array.isArray(value.limits.saturatedDays)||!value.limits.saturatedDays.every(day=>typeof day==='string'))return false;
  if(value.stopPending!==undefined&&typeof value.stopPending!=='boolean'||value.stoppedAt!==null&&!iso(value.stoppedAt))return false;
  const backlog=value.limits.cleanupBacklog;if(backlog!==undefined&&(!record(backlog)||typeof backlog.pages!=='boolean'||typeof backlog.daily!=='boolean'))return false;
  return value.collection===null?value.status==='unsupported'||value.status==='unregistered':record(value.collection)&&value.collection.id===collectionId&&typeof value.collection.timeZone==='string'&&iso(value.collection.startsAt)&&iso(value.collection.endsAt)&&Array.isArray(value.collection.origins)&&value.collection.origins.every(origin=>typeof origin==='string');
}
export function verifiedPageCountListing(value,site){
  if(!record(value)||value.supported!==true||value.site!==site||!iso(value.asOf)||!Array.isArray(value.collections)||value.collections.length>500)return false;
  const seen=new Set();
  return value.collections.every(row=>{
    if(!record(row)||!/^apc-[a-f0-9]{64}$/.test(row.id)||!/^abx-[a-f0-9]{64}$/.test(row.experimentId)||!/^[a-z0-9_]{1,24}$/.test(row.versionId)||typeof row.name!=='string'||!iso(row.createdAt)||!iso(row.startsAt)||!iso(row.endsAt)||typeof row.timeZone!=='string'||!['scheduled','active','ended','stopped'].includes(row.status)||row.stoppedAt!==null&&!iso(row.stoppedAt)||seen.has(row.id)||Object.hasOwn(row,'capability'))return false;
    try{new Intl.DateTimeFormat('en-US',{timeZone:row.timeZone});}catch{return false;}
    seen.add(row.id);return true;
  });
}
