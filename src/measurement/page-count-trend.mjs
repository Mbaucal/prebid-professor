import {pageCountDay} from '../../worker/experiments/ab-page-count-contracts.mjs';

const DAY=86400000;
const instant=value=>typeof value==='string'&&Number.isFinite(Date.parse(value));
const date=value=>typeof value==='string'&&/^\d{4}-\d\d-\d\d$/.test(value)&&Number.isFinite(Date.parse(value+'T00:00:00.000Z'))&&new Date(value+'T00:00:00.000Z').toISOString().slice(0,10)===value;
const count=value=>Number.isSafeInteger(value)&&value>=0;
const shift=(value,days)=>new Date(Date.parse(value+'T00:00:00.000Z')+days*DAY).toISOString().slice(0,10);
function midnight(value,timeZone){
  const parts=Object.fromEntries(new Intl.DateTimeFormat('en-GB',{timeZone,hourCycle:'h23',hour:'2-digit',minute:'2-digit',second:'2-digit'}).formatToParts(new Date(value)).map(row=>[row.type,row.value]));
  return parts.hour==='00'&&parts.minute==='00'&&parts.second==='00'&&Date.parse(value)%1000===0;
}
/** A view of received rows only, never a claim of total site traffic or coverage.
 * Calendar arithmetic uses date-only UTC values after the server instant has
 * been mapped to the immutable collection zone, so DST cannot skip a date. */
export function pageCountTrend(detail,period=7){
  if(period!==7&&period!==30)throw Error('Choose a 7-day or 30-day period.');
  if(!detail?.collection||!detail.supported||detail.status==='unsupported'||detail.status==='unregistered')return null;
  if(!instant(detail.asOf)||!instant(detail.collection.startsAt)||!instant(detail.collection.endsAt)||!Array.isArray(detail.days)||detail.days.length>184)throw Error('The received-page history is unavailable. Refresh to retry.');
  const {timeZone,startsAt,endsAt}=detail.collection,asOf=detail.asOf,now=Date.parse(asOf),today=pageCountDay(now,timeZone);
  const startDay=pageCountDay(Date.parse(startsAt),timeZone),endDay=pageCountDay(Date.parse(endsAt),timeZone);
  const stopDay=detail.stoppedAt&&instant(detail.stoppedAt)?pageCountDay(Date.parse(detail.stoppedAt),timeZone):null;
  const retainedDay=pageCountDay(now-detail.limits.dailyDays*DAY,timeZone);
  const source=new Map();
  for(const day of detail.days){
    if(!date(day?.date)||source.has(day.date)||!count(day.A?.received)||!count(day.B?.received)||!Number.isSafeInteger(day.A.received+day.B.received))throw Error('The received-page history is invalid. Refresh to retry.');
    source.set(day.date,day);
  }
  const firstDay=shift(today,1-period),saturated=new Set(detail.limits.saturatedDays);
  const startPartial=!midnight(startsAt,timeZone);
  const days=[];let a=0,b=0,observedDays=0;
  for(let i=0;i<period;i++){
    const label=shift(firstDay,i),row=source.get(label);
    const outside=label<startDay||label>endDay||Boolean(stopDay&&label>stopDay);
    // These are first-receipt dates, not assignment dates. A receipt may land
    // exactly at endsAt, or commit before a Stop with the same millisecond.
    // Verified retained rows take precedence over inferred empty-window hints.
    const scope=label<retainedDay?'expired':row?'recorded':outside?'outside-window':'no-receipts';
    const observed=scope==='recorded';
    if(observed){a+=row.A.received;b+=row.B.received;observedDays++;if(!Number.isSafeInteger(a+b))throw Error('The received-page period exceeds supported precision.');}
    days.push({date:label,A:observed?row.A.received:null,B:observed?row.B.received:null,total:observed?row.A.received+row.B.received:null,scope,partial:label===today||label===startDay&&startPartial||label===endDay||label===stopDay,limited:saturated.has(label)});
  }
  return {period,from:firstDay,to:today,timeZone,asOf,days,observedDays,gaps:period-observedDays,totals:{A:observedDays?a:null,B:observedDays?b:null,total:observedDays?a+b:null},expiredHistory:Date.parse(endsAt)<=now-detail.limits.dailyDays*DAY,limitedDays:days.filter(day=>day.limited).map(day=>day.date)};
}
