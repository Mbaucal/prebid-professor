import {useEffect,useRef,useState} from 'react';
import './revenue-review.css';
import type {GamReportV2Plan} from '../../worker/experiments/gam-report-v2-contracts.mjs';
import type {PageCountDetail} from '../../worker/experiments/ab-page-count-contracts.mjs';
import {csvRows,GAM_CSV_BYTES} from '../measurement/gam-csv';
import {verifiedPageCountDetail} from '../measurement/page-count-response.mjs';
import {compareRevenue,readCensus,readDelivery,revenueTemplate,reviewEligible,reviewRuntimeVersion,validateGuardrails} from '../measurement/revenue-review';
import type {ArmResults,FileKind,Guardrails,RevenueReport} from '../measurement/revenue-review';

type Props={plan:GamReportV2Plan;countsEndpoint:string;collectionId?:string;disabled:boolean};
const currencyFields = new Set(['adxRevenue','directRevenue','pageRpm','sessionRpm','adxEcpm']);
const labels: Record<keyof ArmResults,string> = {
  pageRpm:'AdX revenue / 1,000 pages',pages:'Assigned pages',adxRevenue:'AdX revenue',
  adxImpressions:'AdX impressions',adxEcpm:'AdX eCPM',impressionsPerK:'AdX impressions / 1,000 pages',
  requests:'Ad requests',initial:'Initial requests',refresh:'Refresh requests',responses:'Responses served',
  unfilled:'Unfilled requests',responsePct:'Response rate (%)',requestsPerK:'Requests / 1,000 pages',
  firstPerK:'Initial requests / 1,000 pages',refreshPerK:'Refresh requests / 1,000 pages',
  directRevenue:'Direct revenue',directImpressions:'Direct impressions',measurable:'Measurable impressions',
  viewable:'Viewable impressions',viewability:'Active View (%)',sessions:'Exclusive sessions',sessionRpm:'AdX revenue / 1,000 exclusive sessions'
};
const dimensions={device:'Device',pageType:'Page type',adUnit:'Ad unit',creativeSize:'Delivered size',refresh_bucket:'Refresh bucket'};
const criteria={minPages:'Minimum pages per arm',minDays:'Minimum full days',maxVolumeLoss:'Maximum volume loss (%)',minEffect:'Minimum meaningful RPM change (%)'};
function download(name:string,data:string){
  const url=URL.createObjectURL(new Blob([data],{type:name.endsWith('.csv')?'text/csv':'application/json'}));
  const link=document.createElement('a');
  link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);
}
const display=(v:number|null)=>v===null?'Unavailable':v.toLocaleString('en-GB',{maximumFractionDigits:6});
const percent=(v:number|null)=>v===null?'Unavailable':v.toLocaleString('en-GB',{maximumFractionDigits:3,signDisplay:'exceptZero'})+'%';

function Comparison({report}:{report:RevenueReport}){
  const [dimension,setDimension]=useState(''),[selected,setSelected]=useState('');
  const group=report.groups.find(g=>g.dimension===dimension);
  const value=group?.rows.find(r=>r.value===selected)??group?.rows[0];
  const result=value??report.overall;
  const unit=report.scope.currency;
  const exceeded=report.groups.find(g=>g.dimension==='device')?.rows.filter(r=>r.volumeAlerts.length).map(r=>r.value)??[];
  return <>
    {report.matching?<p className="ab-tests-status">Independent daily controls reconcile to the delivery rows and received assignments. The comparison describes the supplied data. The files cannot authenticate the original sources or establish a causal winner.</p>:
      <div className="ab-tests-note" role="status">Delivery totals only. Rates per page and session are unavailable.
        <ul>{report.issues.slice(0,5).map(i=><li key={i}>{i}</li>)}</ul>
        {report.issues.length>5?<p>See all {report.issues.length} issues in the review download.</p>:null}
      </div>}
    {report.receiptAsOf?<p className="ab-tests-help">Receipt snapshot as of {report.receiptAsOf}. Run the review again to update it.</p>:null}
    {exceeded.length?<p className="ab-tests-note">Volume loss exceeds the selected limit on {exceeded.join(', ')}.</p>:null}
    <div className="detailed-gam-report-grid">
      <label>Compare by<select aria-label="Compare by" value={dimension} onChange={e=>{setDimension(e.target.value);setSelected('');}}>
        <option value="">All delivery</option>
        {report.groups.map(g=><option key={g.dimension} value={g.dimension}>{dimensions[g.dimension]}</option>)}
      </select></label>
      {group?<label>{dimensions[group.dimension]}<select aria-label={dimensions[group.dimension]} value={value?.value} onChange={e=>setSelected(e.target.value)}>
        {group.rows.map(r=><option key={r.value} value={r.value}>{r.value}</option>)}
      </select></label>:null}
    </div>
    {group&&dimension!=='device'?<p className="ab-tests-help">Contribution to the whole arm per 1,000 assigned pages. The denominator includes pages without this position or bucket.</p>:null}
    {result.volumeAlerts.length?<p role="status" className="ab-tests-note">Review the decrease in {result.volumeAlerts.map(k=>labels[k]).join(' and ')} before considering a rollout.</p>:null}
    {report.matching&&!result.enough?<p className="ab-tests-note">Inconclusive. Sample size or reporting duration is below the selected minimum.</p>:null}
    {result.belowMinEffect?<p className="ab-tests-note">Inconclusive. The RPM difference is below the selected effect size.</p>:null}
    {!report.sessionsReady?<p className="ab-tests-help">Per-arm session rates need distinct sessions assigned to one arm. Combined AdX revenue per 1,000 site sessions in this test ({unit}) · {display(report.combinedSessionRpm)}</p>:null}
    <div className="detailed-gam-report-table" role="region" tabIndex={0} aria-label="Reconciled delivery metrics">
      <table><caption>{value?.value??'All delivery'} · {unit} · Changes use unrounded values</caption>
        <thead><tr><th scope="col">Metric</th><th scope="col">A</th><th scope="col">B</th><th scope="col">B vs A</th></tr></thead>
        <tbody>{(Object.keys(labels) as (keyof ArmResults)[]).map(key=><tr key={key}>
          <th scope="row">{labels[key]}{currencyFields.has(key)?' ('+unit+')':''}</th><td>{display(result.A[key])}</td><td>{display(result.B[key])}</td>
          <td>{Object.hasOwn(result.delta,key)?percent(result.delta[key as keyof typeof result.delta]):'—'}</td>
        </tr>)}</tbody>
      </table>
    </div>
    <p className="ab-tests-help">Blank or missing source values remain unavailable. Volumes count slots, not HTTP requests. Compare changes against your saved stop condition. No script is activated here.</p>
    <button type="button" onClick={()=>download('revenue-review-'+report.scope.VersionId+'.json',JSON.stringify(report,null,2))}>Download revenue review</button>
  </>;
}

const names={delivery:'GAM delivery',census:'Independent page census'};
export default function RevenueReviewPanel({plan,countsEndpoint,collectionId,disabled}:Props){
  const pickers=useRef<Partial<Record<FileKind,HTMLInputElement|null>>>({});
  const [files,setFiles]=useState<Partial<Record<FileKind,File>>>({});
  const [review,setReview]=useState<RevenueReport|null>(null);
  const [error,setError]=useState(''),[busy,setBusy]=useState('');
  const [rules,setRules]=useState<Guardrails>({minPages:10000,minDays:7,maxVolumeLoss:5,minEffect:2,stopCondition:'Pause for a delivery regression or excess volume loss.'});
  const controller=useRef<AbortController|null>(null);
  useEffect(()=>()=>controller.current?.abort(),[]);
  const runtimeVersion=reviewRuntimeVersion(plan);
  if(['3.41.0','3.41.1','3.41.2','3.41.3','3.41.4','3.41.4-preview.2'].includes(runtimeVersion??'')&&plan.prebidSha256!==null)return <p className="ab-tests-help">This Prebid-enabled HTML report covers GAM delivery and GAM-reported revenue. SSP revenue is not reconciled here. These totals cannot establish combined Page RPM or a winning version. Use a GAM / AdX-only pair for the AdX revenue comparison.</p>;
  if(!reviewEligible(plan))return <p className="ab-tests-help">For the {runtimeVersion??'3.40.0, 3.40.1, 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4 or 3.41.4 Preview2'} revenue comparison, select Overall A/B result, Total revenue and a known gross or net basis, without order or line-item filters.</p>;
  const locked=disabled||!!busy;
  function clear(){setError('');setReview(null);}
  function showProblem(problem:unknown){setError(problem instanceof Error?problem.message:'Could not process this input. Check the file and try again.');}
  function saveRules(){
    try{
      const settings={kind:'revenue-criteria-340',planId:plan.id,metric:'AdX Page RPM',rules:validateGuardrails(rules)};
      download('revenue-criteria-'+plan.versionId+'.json',JSON.stringify(settings,null,2));setError('');
    }catch(e){showProblem(e);}
  }
  async function loadRules(file:File){
    clear();setBusy('Reading comparison criteria…');
    try{
      if(file.size>4096)throw new Error('Choose a criteria JSON from this saved plan.');
      const saved=JSON.parse(await file.text());
      if(saved.kind!=='revenue-criteria-340'||saved.planId!==plan.id)throw new Error('Choose criteria from this exact saved report.');
      setRules(validateGuardrails(saved.rules));
    }catch(e){showProblem(e);}finally{setBusy('');}
  }
  async function run(){
    if(!files.delivery||locked)return;
    const abort=new AbortController();controller.current=abort;
    clear();setBusy('Checking scope, delivery and coverage…');
    async function read(file:File){
      if(!/\.csv$/i.test(file.name)||file.size>GAM_CSV_BYTES)throw new Error('Choose a CSV up to 20 MiB.');
      return csvRows(new TextDecoder('utf-8',{fatal:true}).decode(await file.arrayBuffer()));
    }
    try{
      validateGuardrails(rules);
      const delivery=readDelivery(plan,await read(files.delivery));
      let census:ReturnType<typeof readCensus>=[],counts:PageCountDetail|null=null;
      try{
        if(files.census)census=readCensus(plan,await read(files.census));
        if(census.length&&collectionId){
          const response=await fetch(countsEndpoint,{cache:'no-store',credentials:'same-origin',signal:abort.signal});
          if(!response.ok)throw new Error('Could not load assignment receipts. Retry the review.');
          const result:unknown=await response.json();
          if(!verifiedPageCountDetail(result,{collectionId,versionId:plan.versionId,site:plan.site,experimentId:plan.experimentId}))
            throw new Error('Receipt data does not belong to this package. Retry the review.');
          counts=result;
        }
      }catch(e){if(!abort.signal.aborted)showProblem(e);}
      if(!abort.signal.aborted)setReview(compareRevenue(plan,delivery,census,counts,collectionId,rules));
    }catch(e){if(!abort.signal.aborted)showProblem(e);}
    finally{if(!abort.signal.aborted)setBusy('');}
  }
  return <details className="detailed-gam-report-form revenue-review">
    <summary>AdX revenue comparison · {runtimeVersion}</summary>
    <p>Compare initial delivery and refreshes against all assigned pages, including no-fill, denied and failed loads. The saved plan fixes the inventory, period and version. Files stay in this browser view.</p>
    {!collectionId?<p className="ab-tests-note">This saved test has no page counting. You can compare raw delivery and eCPM. A page-based comparison requires a new test with counting enabled and an independent census.</p>:null}
    <details><summary>1. Define comparison criteria</summary>
      <p className="ab-tests-help">Edit the example criteria for AdX Page RPM before the test. Save a local copy to reuse for this plan. Thresholds flag a review, without selecting a winner.</p>
      <div className="detailed-gam-report-grid">{(Object.keys(criteria) as (keyof typeof criteria)[]).map(key=>
        <label key={key}>{criteria[key]}<input type="number" disabled={locked} min={key.startsWith('min')&&key!=='minEffect'?1:0}
          step={key==='minDays'||key==='minPages'?1:'any'} value={Number.isFinite(rules[key])?rules[key]:''}
          onChange={e=>{clear();setRules({...rules,[key]:e.target.valueAsNumber});}}/></label>)}</div>
      <label>When to stop<input value={rules.stopCondition} maxLength={300} disabled={locked} onChange={e=>{clear();setRules({...rules,stopCondition:e.target.value});}}/></label>
      <button type="button" disabled={locked} onClick={saveRules}>Save criteria as JSON</button>
      <label>Restore criteria from this report<input type="file" accept=".json" disabled={locked} onChange={e=>{const file=e.target.files?.[0];e.target.value='';if(file)void loadRules(file);}}/></label>
    </details>
    <details><summary>2. Prepare the comparison files</summary>
      <p>Use these separate normalized templates, up to 20 MiB and 50,000 rows each. Leave the package fields unchanged. Include both assigned variants on every full day. Repeat rows for dimensions reported together. Exclude totals and overlapping raw Key-values.</p>
      <p>Delivery needs refresh_bucket for every row. Use initial plus the grouped or publisher scheme. Leave any unavailable dimension blank throughout. When including creativeSize leave requests, responses and unfilled blank. Report AdX and direct amounts separately in {plan.report.currency}, with decimal points. Active View and request counts cover the display inventory.</p>
      <p>The independent census needs one row per day and assigned arm, with the same device split. Identify the source and matching method. Count all assigned documents, including those without requests. Include errors, terminal failures, fallback and exclusions. Reconcile missing labels and midnight boundaries before reporting zero unresolved rows.</p>
      <p>Use separate unsegmented controls for checkRequests, checkAdxImpressions and checkAdxRevenue at that same daily grain. Avoid copying the delivery breakdown. Leave missing metrics blank. Count each session once on its start day. Use mixedSessions for cross-arm sessions and enter combined siteSessionStarts on A rows only.</p>
      <p>On review, Tessera reads received assignments for this package if a census and optional counting are present. The page rate stays unavailable for incomplete days, unknown coverage or inconsistent controls. No collection is started.</p>
    </details>
    <div className="detailed-gam-report-grid">{(['delivery','census'] as FileKind[]).map(kind=><div key={kind}>
      <button type="button" disabled={locked} onClick={()=>download('revenue-'+kind+'-'+plan.versionId+'.csv',revenueTemplate(plan,kind))}>Download {kind} template</button>
      <label>{names[kind]} CSV{kind==='census'?' (optional)':''}<input ref={node=>{pickers.current[kind]=node;}} disabled={locked} type="file" accept=".csv,text/csv" onChange={e=>{
        const file=e.target.files?.[0];clear();setFiles({...files,[kind]:file});
      }}/></label>
      {files[kind]?<button type="button" disabled={locked} onClick={()=>{
        const picker=pickers.current[kind];
        if(picker)picker.value='';
        clear();setFiles({...files,[kind]:undefined});
      }}>Remove {kind}</button>:null}
    </div>)}</div>
    <div className="runtime-actions"><button type="button" disabled={!files.delivery||locked} onClick={()=>void run()}>Review revenue and coverage</button></div>
    {busy?<p role="status">{busy}</p>:null}
    {error?<p role="alert" className="runtime-error">{error}</p>:null}
    {review?<Comparison report={review}/>:null}
  </details>;
}
