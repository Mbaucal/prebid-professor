import {useEffect,useId,useRef,useState} from 'react';
import type {PageCountDetail} from '../../worker/experiments/ab-page-count-contracts.mjs';
import {pageCountTrend,type PageCountTrendModel} from '../measurement/page-count-trend.mjs';
import './page-count-trend.css';

const shown=(value:number|null)=>value===null?'—':value.toLocaleString('en-US');
const compact=(value:number)=>new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:1}).format(value);
const scopeLabel={recorded:'Received data', 'no-receipts':'No received data', 'outside-window':'Outside collection window',expired:'Expired data'};

function Chart({model}:{model:PageCountTrendModel}){
  const id=useId(),figure=useRef<HTMLElement>(null),[width,setWidth]=useState(720);
  useEffect(()=>{const element=figure.current;if(!element)return;const resize=()=>setWidth(Math.max(240,Math.round(element.getBoundingClientRect().width)));resize();const observer=new ResizeObserver(resize);observer.observe(element);return()=>observer.disconnect();},[]);
  const left=48,right=14,top=24,base=202,step=(width-left-right)/model.period;
  const max=Math.max(1,...model.days.flatMap(day=>[day.A??0,day.B??0]));
  const height=(value:number)=>(base-top)*value/max;
  return <figure className="page-count-trend-figure" ref={figure}>
    <svg viewBox={`0 0 ${width} 252`} role="img" aria-labelledby={`${id}-title ${id}-description`}>
      <title id={`${id}-title`}>Received pages by assigned group</title><desc id={`${id}-description`}>{model.period} calendar days in {model.timeZone}. Orange bars show assigned A and blue bars assigned B. Missing dates are gaps, not zero page views. The daily table provides the exact values.</desc>
      {[0,max/2,max].map((value,index)=>{const y=base-height(value);return <g key={index}><line x1={left} x2={width-right} y1={y} y2={y} className="page-count-trend-grid"/><text x={left-8} y={y+7} textAnchor="end">{compact(value)}</text></g>;})}
      {model.days.map((day,index)=>{
        const x=left+index*step,bar=Math.max(1,(step-2)/2),tickEvery=model.period===7?width<500?2:1:width<500?10:6,tick=index===0||index===model.period-1||index%tickEvery===0;
        return <g key={day.date} className={day.total===null?'page-count-trend-gap':'page-count-trend-point'} data-date={day.date} data-recorded={day.total!==null}>
          <title>{day.date}: {day.total===null?scopeLabel[day.scope]:`Assigned A ${shown(day.A)}, assigned B ${shown(day.B)}`}{day.partial?' · partial day':''}{day.limited?' · collection limit reached':''}</title>
          {day.total===null?<rect x={x+1} y={top} width={Math.max(1,step-3)} height={base-top} className="page-count-trend-missing"/>:<>
            <rect x={x+1} y={base-height(day.A!)} width={bar} height={height(day.A!)} className="page-count-trend-a"/>
            <rect x={x+1+bar} y={base-height(day.B!)} width={bar} height={height(day.B!)} className="page-count-trend-b"/>
            {day.limited?<rect x={x+1} y={top} width={Math.max(1,step-2)} height={base-top} className="page-count-trend-limited"/>:null}
          </>}
          {tick?<text x={x+step/2} y={base+32} textAnchor="middle">{day.date.slice(5)}</text>:null}
        </g>;
      })}
    </svg>
    <figcaption><span><i className="page-count-trend-key-a"/>Assigned A</span><span><i className="page-count-trend-key-b"/>Assigned B</span><span><i className="page-count-trend-key-gap"/>Missing data</span></figcaption>
  </figure>;
}

/** Reuses the exact same retained daily response in Overview and Measurement. */
export default function PageCountTrend({detail,versionId}:{detail:PageCountDetail;versionId:string}){
  const [period,setPeriod]=useState<7|30>(7);
  let model:PageCountTrendModel|null;
  try{model=pageCountTrend(detail,period);}catch(error){return <p role="alert" className="runtime-error">{error instanceof Error?error.message:'Received-page history is unavailable. Refresh to retry.'}</p>;}
  if(!model)return null;
  return <div className="page-count-trend" role="group" aria-label="Received page history">
    <div className="page-count-trend-heading"><h4>Recorded A/B page views</h4><div className="page-count-trend-periods" aria-label="History period">{([7,30] as const).map(days=><button type="button" key={days} aria-pressed={period===days} onClick={()=>setPeriod(days)}>{days} days</button>)}</div></div>
    <p className="page-count-trend-scope">Version ID <code>{versionId}</code> · {model.from} – {model.to} · {model.timeZone} · includes today</p>
    <dl className="page-count-trend-metrics"><div><dt>Received total</dt><dd>{shown(model.totals.total)}</dd></div><div><dt>Assigned A</dt><dd>{shown(model.totals.A)}</dd></div><div><dt>Assigned B</dt><dd>{shown(model.totals.B)}</dd></div></dl>
    {model.expiredHistory?<p className="page-count-trend-note">This collection's daily history has expired. Its saved ZIP cannot restore expired counts.</p>:null}
    {!model.observedDays?<p className="page-count-trend-note">No recorded page views in this retained period. Missing data is not zero site traffic.</p>:null}
    <Chart model={model}/>
    <p className="page-count-trend-note">{model.observedDays} of {period} dates have received data. Gaps are not filled with zeros. Today and collection boundaries may be partial; coverage is not verified.</p>
    {model.limitedDays.length?<p role="alert" className="page-count-trend-warning">Collection limit reached on {model.limitedDays.join(', ')}. These dates are incomplete.</p>:null}
    <details className="page-count-trend-table"><summary>Daily values for the selected period</summary><div><table><caption>Received pages in selected period · {model.timeZone}</caption><thead><tr><th scope="col">Date</th><th scope="col">Assigned A</th><th scope="col">Assigned B</th><th scope="col">Status</th></tr></thead><tbody>{model.days.map(day=><tr key={day.date}><th scope="row">{day.date}</th><td>{shown(day.A)}</td><td>{shown(day.B)}</td><td>{scopeLabel[day.scope]}{day.partial?' · partial day':''}{day.limited?' · limit reached':''}</td></tr>)}</tbody></table></div></details>
    <p className="page-count-trend-note">Daily totals are retained for {detail.limits.dailyDays} days. Each counted package collects for its fixed window of at most 30 days; this is not continuous site analytics.</p>
  </div>;
}
