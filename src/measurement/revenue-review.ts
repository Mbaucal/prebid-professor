import type {GamReportV2Plan} from '../../worker/experiments/gam-report-v2-contracts.mjs';
import type {PageCountDetail} from '../../worker/experiments/ab-page-count-contracts.mjs';

// A reconciliation of independently supplied period totals, never a replacement
// for the immutable GAM v2 preview, its coverage state, or a deployment claim.
const arms = ['A','B'] as const;
type Arm = typeof arms[number];
const dimensions = ['device','pageType','adUnit','creativeSize','refresh_bucket'] as const;
const cycles = ['initial','r1_3','r4_plus','1','2','3','4_5','6_10','11_20','21_plus'];
const deliveryMetrics = ['requests','responses','unfilled','adxImpressions','adxRevenue','directImpressions','directRevenue','measurable','viewable'] as const;
const censusMetrics = ['pages','withRequest','withoutRequest','loadErrors','terminalFailures','fallbacks','excluded','unresolvedLabels','unresolvedMidnight','checkRequests','checkAdxImpressions','checkAdxRevenue','sessionStarts','mixedSessions','siteSessionStarts'] as const;
const contextFields = ['site','VersionId','packageSha256','networkCode','inventoryPath','currency','basis','timeZone','startDate','endDate','date','Variant'] as const;
export type FileKind = 'delivery'|'census';
const columns = {
  delivery: [...contextFields,...dimensions,...deliveryMetrics],
  census: [...contextFields,'device','population','source','method',...censusMetrics]
};
type Metric = typeof deliveryMetrics[number] | typeof censusMetrics[number];
type Cell = number|null;
type Base = {date:string;variant:Arm;device:string};
type Delivery = Base & Record<typeof dimensions[number],string> & Record<typeof deliveryMetrics[number],Cell>;
type Census = Base & {source:string;method:string} & Record<typeof censusMetrics[number],Cell>;
type Row = Record<string,string>;
export type Guardrails = {minPages:number;minDays:number;maxVolumeLoss:number;minEffect:number;stopCondition:string};
const equal = (a:Cell,b:Cell) => a!==null && b!==null && a===b;
function check(test:unknown,message:string):asserts test {if(!test)throw new Error(message);}
function numeric(value:string,key:Metric,index:number):Cell{
  if(!value)return null;
  const money=key.endsWith('Revenue');
  check(value.length<=24 && (money?/^-?(?:0|[1-9]\d*)(?:\.\d{1,6})?$/:/^(?:0|[1-9]\d*)$/).test(value),'Row '+index+' has an invalid '+key+'. Use whole counts or decimal revenue with up to six places.');
  if(!money){check(Number.isSafeInteger(Number(value)),'Count exceeds safe precision.');return Number(value);}
  const [whole,decimal='']=value.replace(/^-/,'').split('.');
  const micros=BigInt(whole)*1_000_000n+BigInt(decimal.padEnd(6,'0'));
  check(micros<=BigInt(Number.MAX_SAFE_INTEGER),'Revenue exceeds safe precision.');
  return Number(micros)*(value.startsWith('-')?-1:1);
}
function sum<T>(rows:T[],key:keyof T):Cell{
  if(!rows.length)return null;
  let total=0;
  for(const row of rows){
    const n=row[key];
    if(typeof n!=='number')return null;
    total+=n;
    check(Number.isSafeInteger(total),'Totals exceed safe precision. Select a shorter period.');
  }
  return total;
}
function ratio(n:Cell,d:Cell,scale:number):Cell{return n===null||d===null||d<=0?null:scale===0.001?n/(d*1000):n*scale/d;}
function change(a:Cell,b:Cell):Cell{return a===null||a<=0||b===null?null:(b-a)/a*100;}
function context(plan:GamReportV2Plan){
  const {networkCode,inventoryPath,currency,revenueBasis,timeZone,startDate,endDate}=plan.report;
  return {site:plan.site,VersionId:plan.versionId,packageSha256:plan.zipSha256,networkCode,inventoryPath,currency,basis:revenueBasis,timeZone,startDate,endDate};
}
export function reviewRuntimeVersion(plan:GamReportV2Plan){
  const version=plan.arms.A.runtimeVersion;
  return (version==='3.40.0'||version==='3.40.1'||version==='3.41.0'||version==='3.41.1'||version==='3.41.2'||version==='3.41.3'||version==='3.41.4'||version==='3.41.4-preview.2')&&plan.arms.B.runtimeVersion===version?version:null;
}
export function reviewEligible(plan:GamReportV2Plan){
  const r=plan.report;
  return plan.identityKey==='VersionId' && reviewRuntimeVersion(plan)!==null &&
    plan.prebidSha256===null && r.purpose==='overall' && r.metricFamily==='total' && r.revenueMetric==='total' &&
    !r.scope.orderIds.length && !r.scope.lineItemIds.length && r.revenueBasis!=='unknown';
}
function dates(plan:GamReportV2Plan){
  const values:string[]=[];
  for(let d=Date.parse(plan.report.startDate); d<=Date.parse(plan.report.endDate); d+=86400000){
    check(values.length<366,'Select a shorter period.');
    values.push(new Date(d).toISOString().slice(0,10));
  }
  check(values.length,'Invalid report period.');
  return values;
}
const quote = (value:string) => '"'+value.replaceAll('"','""')+'"';
export function revenueTemplate(plan:GamReportV2Plan,kind:FileKind){
  const fields=columns[kind],rows=[fields.join(',')];
  for(const date of dates(plan))for(const Variant of arms){
    const record:Row={...context(plan),date,Variant,population:'all-assigned-v1'};
    rows.push(fields.map(name=>quote(record[name]??'')).join(','));
  }
  return rows.join('\r\n')+'\r\n';
}
function read(plan:GamReportV2Plan,kind:FileKind,matrix:string[][]){
  const [header,...data]=matrix,expected=columns[kind],scope=context(plan);
  check(header && header.length===expected.length && expected.every((k,i)=>k===header[i]),'Use the '+kind+' template with its exact header and column order.');
  check(data.length>0 && data.length<=50000,'Import 1 to 50,000 data rows.');
  const seen=new Set<string>(),allowedDays=new Set(dates(plan));
  const dims=kind==='delivery'?dimensions:['device'];
  const shape=dims.map(k=>Boolean(data[0][header.indexOf(k)]));
  return data.map((cells,i)=>{
    const index=i+2;
    check(cells.length===header.length,'Row '+index+' has a different number of columns.');
    const row:Row=Object.fromEntries(header.map((k,j)=>[k,cells[j]]));
    for(const [key,value] of Object.entries(scope))check(row[key]===value,'Row '+index+' has a different '+key+' from this saved report.');
    check(allowedDays.has(row.date) && (row.Variant==='A'||row.Variant==='B'),'Row '+index+' needs a date in this period and Variant A or B.');
    for(const [j,key] of dims.entries()){
      const value=row[key];
      check(shape[j]===Boolean(value) && value.length<=255 && !/^(?:all|total|totals|grand total|subtotal|\*)$/i.test(value) && !/[\x00-\x1f]/.test(value),
        'Row '+index+' has mixed detail and totals or a missing '+key+'. Use one common grain, without subtotals.');
    }
    const id=JSON.stringify([row.date,row.Variant,...dims.map(k=>row[k])]);
    check(!seen.has(id),'Duplicate '+kind+' row '+index+'. Check the date, variant and dimensions.');
    seen.add(id);
    return {row,index,base:{date:row.date,variant:row.Variant as Arm,device:row.device}};
  });
}
export function readDelivery(plan:GamReportV2Plan,matrix:string[][]):Delivery[]{
  const result=read(plan,'delivery',matrix).map(({row,index,base})=>{
    check(cycles.includes(row.refresh_bucket),'Row '+index+' needs an initial or recognized refresh bucket.');
    const values=Object.fromEntries(deliveryMetrics.map(k=>[k,numeric(row[k],k,index)])) as Record<typeof deliveryMetrics[number],Cell>;
    const {requests,responses,unfilled,measurable,viewable}=values;
    check((requests===null&&responses===null&&unfilled===null)||(requests!==null&&responses!==null&&unfilled!==null&&responses+unfilled===requests),
      'Row '+index+' needs requests = responses + unfilled, or three blanks.');
    check(!row.creativeSize||requests===null,'Delivered sizes cannot include unfilled traffic. Leave all three request columns blank.');
    check((measurable===null&&viewable===null)||(measurable!==null&&viewable!==null&&viewable<=measurable),'Invalid Active View counts at row '+index+'.');
    return {...base,adUnit:row.adUnit,creativeSize:row.creativeSize,pageType:row.pageType,refresh_bucket:row.refresh_bucket,...values};
  });
  check(!result.some(r=>cycles.indexOf(r.refresh_bucket)>2)||!result.some(r=>['r1_3','r4_plus'].includes(r.refresh_bucket)),'Do not mix publisher and grouped refresh buckets in one export.');
  return result;
}
export function readCensus(plan:GamReportV2Plan,matrix:string[][]):Census[]{
  const result=read(plan,'census',matrix).map(({row,index,base})=>{
    check(row.population==='all-assigned-v1','Use all assigned documents, including failures and pages without ad requests.');
    check([row.source,row.method].every(v=>v.length>=4&&v.length<=160&&!/[\x00-\x1f]/.test(v)), 'Document the independent source and reconciliation method on row '+index+'.');
    const values=Object.fromEntries(censusMetrics.map(k=>[k,numeric(row[k],k,index)])) as Record<typeof censusMetrics[number],Cell>;
    const {pages,withRequest,withoutRequest,terminalFailures,sessionStarts,siteSessionStarts}=values;
    if(pages!==null){
      check(withRequest===null||withoutRequest===null||withRequest+withoutRequest===pages,'Page totals do not reconcile at row '+index+'.');
      check(terminalFailures===null||withoutRequest===null||terminalFailures<=withoutRequest,'Include failed loads among no-request pages.');
      check(sessionStarts===null||sessionStarts<=pages,'Session starts exceed page views.');
    }
    check(siteSessionStarts===null||base.variant==='A','Enter combined, deduplicated site session starts on A rows only.');
    return {...base,source:row.source,method:row.method,...values};
  });
  check(new Set(result.map(r=>JSON.stringify([r.source,r.method]))).size===1,'Use one consistent census source and method.');
  return result;
}

// The census is the denominator. Tessera receipts can veto the match, never
// supply missing cells. Preserve assignment (including fallback and errors).
function reconcile(plan:GamReportV2Plan,delivery:Delivery[],census:Census[],counts:PageCountDetail|null,collectionId?:string){
  const reasons=new Set<string>(),period=dates(plan);
  const issue=(reason:string)=>reasons.add(reason);
  if(!census.length)issue('Import independent all-assigned page counts and daily controls.');
  if(!collectionId)issue('This package has no optional page counting. Delivery results only.');
  else if(!counts?.collection)issue('No matching assignment receipts are available.');
  if(counts?.collection){
    const {collection,source}=counts;
    if(!counts.supported||counts.stopPending||!['active','ended','stopped'].includes(counts.status)||
      collection.id!==collectionId||source.site!==plan.site||source.experimentId!==plan.experimentId||source.versionId!==plan.versionId||
      source.recordSha256!==plan.recordSha256||source.zipSha256!==plan.zipSha256||source.reportingKey!==plan.identityKey||
      collection.population!=='all-assigned-v1'||collection.timeZone!==plan.report.timeZone)
      issue('Receipt identity, availability, population or time zone differs from the saved plan.');
    const local=new Intl.DateTimeFormat('sv-SE',{timeZone:plan.report.timeZone,year:'numeric',month:'2-digit',day:'2-digit'});
    const beforeDay=(v:string)=>local.format(new Date(Date.parse(v)-1));
    // The first and last days must be entirely covered in the reporting zone,
    // including 23h/25h DST days and a stop marker at local midnight.
    if(beforeDay(collection.startsAt)>=plan.report.startDate||
      [collection.endsAt,counts.asOf,...(counts.stoppedAt?[counts.stoppedAt]:[])].some(v=>local.format(new Date(v))<=plan.report.endDate))
      issue('Use completed reporting days fully inside the collection window.');
    if(counts.limits.saturatedDays.some(day=>period.includes(day)))issue('Receipt intake reached its daily limit.');
    if(new Set(counts.days.map(day=>day.date)).size!==counts.days.length)issue('Duplicate assignment days.');
  }
  const ledger=new Map(counts?.days.map(row=>[row.date,row]));
  const rowsByDay=new Map<string,Delivery[]>();
  for(const row of delivery){
    const key=row.date+row.variant;
    if(!rowsByDay.has(key))rowsByDay.set(key,[]);
    rowsByDay.get(key)!.push(row);
  }
  const pagesByDay=new Map<string,Census[]>();
  for(const row of census){
    const key=row.date+row.variant;
    if(!pagesByDay.has(key))pagesByDay.set(key,[]);
    pagesByDay.get(key)!.push(row);
  }
  for(const day of period)for(const arm of arms){
    const key=day+arm,traffic=rowsByDay.get(key),population=pagesByDay.get(key),receipts=ledger.get(day)?.[arm];
    if(!traffic){issue('Delivery rows are missing for '+day+' '+arm+'.');continue;}
    if(!population){if(census.length)issue('Page evidence is missing for '+day+' '+arm+'.');continue;}
    if(!receipts){if(counts)issue('No receipt record for '+day+' '+arm+'.');continue;}
    const pages=sum(population,'pages'),withAds=sum(population,'withRequest'),withoutAds=sum(population,'withoutRequest');
    if(!equal(pages,receipts.received)||!equal(sum(population,'terminalFailures'),receipts.terminalFailure)||
       !equal(sum(population,'loadErrors'),receipts.loadError)||!equal(sum(population,'fallbacks'),receipts.fallback)||
       !equal(sum(population,'excluded'),receipts.excluded)||receipts.executedA+receipts.executedB+receipts.terminalFailure+receipts.excluded!==receipts.received)
      issue('Receipt totals or execution outcomes are incomplete for '+day+' '+arm+'.');
    if(withAds===null||withoutAds===null||pages===null||withAds+withoutAds!==pages||
       sum(population,'unresolvedLabels')!==0||sum(population,'unresolvedMidnight')!==0)
      issue('Reconcile no-request pages, missing labels, fallback and midnight boundaries for '+day+' '+arm+'.');
    const byDevice=new Map<string,Delivery[]>();
    for(const row of traffic){
      if(!byDevice.has(row.device))byDevice.set(row.device,[]);
      byDevice.get(row.device)!.push(row);
    }
    for(const p of population){
      const group=byDevice.get(p.device)??[];
      byDevice.delete(p.device);
      if(!equal(p.checkAdxImpressions,sum(group,'adxImpressions'))||!equal(p.checkAdxRevenue,sum(group,'adxRevenue'))||
         (!traffic[0].creativeSize&&(!equal(p.checkRequests,sum(group,'requests'))||p.withRequest===null||p.checkRequests===null||
         p.withRequest>p.checkRequests||(p.withRequest===0)!==(p.checkRequests===0)||
         (p.withRequest>0&&(sum(group.filter(r=>r.refresh_bucket==='initial'),'requests')??0)<p.withRequest))))
        issue('Independent control totals do not match the GAM breakdown on '+day+' '+arm+' '+p.device+'.');
    }
    if(byDevice.size)issue('Match the device breakdown in both exports.');
  }
  if(arms.some(arm=>(sum(census.filter(row=>row.variant===arm),'pages')??0)<=0))issue('Both arms need positive page counts.');
  return [...reasons];
}

function totals(rows:Delivery[],pages:Cell,sessions:Cell){
  const amounts=Object.fromEntries(deliveryMetrics.map(k=>[k,sum(rows,k)])) as Record<typeof deliveryMetrics[number],Cell>;
  const {adxRevenue,adxImpressions,requests,responses,measurable,viewable,directRevenue}=amounts;
  const initial=sum(rows.filter(r=>r.refresh_bucket==='initial'),'requests');
  const refresh=sum(rows.filter(r=>r.refresh_bucket!=='initial'),'requests');
  return {...amounts,pages,sessions,initial,refresh,
    adxRevenue:adxRevenue===null?null:adxRevenue/1e6,directRevenue:directRevenue===null?null:directRevenue/1e6,
    adxEcpm:ratio(adxRevenue,adxImpressions,0.001),pageRpm:ratio(adxRevenue,pages,0.001),
    sessionRpm:ratio(adxRevenue,sessions,0.001),requestsPerK:ratio(requests,pages,1000),
    firstPerK:ratio(initial,pages,1000),refreshPerK:ratio(refresh,pages,1000),impressionsPerK:ratio(adxImpressions,pages,1000),
    responsePct:ratio(responses,requests,100),viewability:ratio(viewable,measurable,100)};
}
export type ArmResults=ReturnType<typeof totals>;
export function validateGuardrails(input:Guardrails){
  check(Number.isSafeInteger(input.minPages)&&input.minPages>=1&&Number.isInteger(input.minDays)&&input.minDays>=1&&input.minDays<=366,
    'Use positive whole page counts and 1–366 days.');
  check([input.maxVolumeLoss,input.minEffect].every(x=>Number.isFinite(x)&&x>=0&&x<=100),'Enter percentages from 0 to 100.');
  check(typeof input.stopCondition==='string'&&input.stopCondition.trim().length>0&&input.stopCondition.length<=300,'Describe when to stop this test.');
  return {minPages:input.minPages,minDays:input.minDays,maxVolumeLoss:input.maxVolumeLoss,minEffect:input.minEffect,stopCondition:input.stopCondition};
}

export function compareRevenue(plan:GamReportV2Plan,delivery:Delivery[],census:Census[],counts:PageCountDetail|null,collectionId:string|undefined,rules:Guardrails){
  check(reviewEligible(plan),'Select an overall GAM plan with matching supported script versions and a stated revenue basis.');
  const guardrails=validateGuardrails(rules);
  const issues=reconcile(plan,delivery,census,counts,collectionId);
  const matched=!issues.length;
  const days=dates(plan).length;
  const sessionsReady=matched&&sum(census,'mixedSessions')===0&&census.every(p=>p.sessionStarts!==null);
  function compare(rows:Delivery[],pages:Census[]){
    function armResult(arm:Arm){
      const p=pages.filter(r=>r.variant===arm);
      return totals(rows.filter(r=>r.variant===arm),matched?sum(p,'pages'):null,sessionsReady?sum(p,'sessionStarts'):null);
    }
    const A=armResult('A'),B=armResult('B');
    const delta={pageRpm:change(A.pageRpm,B.pageRpm),requestsPerK:change(A.requestsPerK,B.requestsPerK),
      impressionsPerK:change(A.impressionsPerK,B.impressionsPerK),sessionRpm:change(A.sessionRpm,B.sessionRpm)};
    const volumeAlerts=(['requestsPerK','impressionsPerK'] as const).filter(key=>delta[key]!==null&&delta[key]<-guardrails.maxVolumeLoss);
    const enough=matched&&days>=guardrails.minDays&&Math.min(A.pages??0,B.pages??0)>=guardrails.minPages;
    return {A,B,delta,volumeAlerts,enough,belowMinEffect:delta.pageRpm!==null&&Math.abs(delta.pageRpm)<guardrails.minEffect};
  }
  const groups=dimensions.flatMap(dimension=>{
    if(!delivery[0]?.[dimension])return [];
    const data=new Map<string,Delivery[]>();
    for(const row of delivery){
      const name=row[dimension];
      if(!data.has(name))data.set(name,[]);
      data.get(name)!.push(row);
    }
    check(data.size<=1000,'Limit each dimension to 1,000 values or select a shorter period.');
    const values=Array.from(data.keys()).sort((a,b)=>dimension==='refresh_bucket'?cycles.indexOf(a)-cycles.indexOf(b):a.localeCompare(b,'en'));
    return [{dimension,rows:values.map(value=>({value,...compare(data.get(value)!,dimension==='device'?census.filter(p=>p.device===value):census)}))}];
  });
  const overall=compare(delivery,census);
  const siteStarts=matched?sum(census.filter(c=>c.variant==='A'),'siteSessionStarts'):null;
  return {format:'revenue-reconciliation-340',planId:plan.id,scope:context(plan),days,guardrails,
    independent:census[0]?{source:census[0].source,method:census[0].method}:null,receiptAsOf:counts?.asOf??null,
    matching:matched,issues,overall,groups,sessionsReady,combinedSessionRpm:ratio(sum(delivery,'adxRevenue'),siteStarts,0.001),
    sourceAuthenticated:false,winner:null,interpretation:'Descriptive reconciliation of supplied reports. Completeness of source ledgers cannot be authenticated by a CSV. No causal winner.'};
}
export type RevenueReport=ReturnType<typeof compareRevenue>;
