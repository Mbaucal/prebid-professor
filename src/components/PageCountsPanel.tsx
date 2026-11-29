import {useEffect,useRef,useState} from 'react';
import type {PageCountDetail,PageCountTotals} from '../../worker/experiments/ab-page-count-contracts.mjs';
import './page-counts.css';

type Props={endpoint:string;collectionId:string;versionId:string;disabled?:boolean};
type CountDetail=PageCountDetail&{stopPending?:boolean;limits:PageCountDetail['limits']&{cleanupBacklog?:{pages:boolean;daily:boolean}}};
const number=(value:number)=>value.toLocaleString('en-US');
const time=(value:string)=>new Date(value).toLocaleString();
const labels:Record<PageCountDetail['status'],string>={unsupported:'Unavailable',unregistered:'Registration unconfirmed',scheduled:'Scheduled',active:'Ready to receive counts',ended:'Collection period ended',stopped:'Collection stopped'};
const metrics:Array<{key:keyof PageCountTotals;name:string}>=[
  {key:'received',name:'Received assignments'},
  {key:'executedA',name:'Executed script A'},
  {key:'executedB',name:'Executed script B'},
  {key:'fallback',name:'Fallback to script A'},
  {key:'loadError',name:'Pages with a script load error'},
  {key:'excluded',name:'Excluded after assignment'},
  {key:'terminalFailure',name:'Terminal script failures'},
];
const record=(value:unknown):value is Record<string,unknown>=>value!==null&&typeof value==='object'&&!Array.isArray(value);
const whole=(value:unknown)=>Number.isSafeInteger(value)&&Number(value)>=0;
function totals(value:unknown):value is PageCountTotals{return record(value)&&['received','requestedA','requestedB','executedA','executedB','fallback','loadError','excluded','terminalFailure'].every(key=>whole(value[key]));}
function verified(value:unknown,id:string):value is CountDetail{
  if(!record(value)||typeof value.supported!=='boolean'||value.coverage!=='unknown'||value.revenueReady!==false||!Object.hasOwn(labels,String(value.status)))return false;
  if(!record(value.totals)||!totals(value.totals.A)||!totals(value.totals.B)||!Array.isArray(value.days)||!value.days.every(day=>record(day)&&typeof day.date==='string'&&totals(day.A)&&totals(day.B)))return false;
  if(!record(value.outcomes)||!['A','B'].every(arm=>record(value.outcomes)&&record(value.outcomes[arm])&&['executedA','executedB','notObserved'].every(key=>whole((value.outcomes as Record<string,Record<string,unknown>>)[arm][key]))))return false;
  if(!Array.isArray(value.notes)||!value.notes.every(note=>typeof note==='string')||!record(value.limits)||!whole(value.limits.receivedPerDay)||!whole(value.limits.pageHours)||!whole(value.limits.dailyDays)||!Array.isArray(value.limits.saturatedDays)||!value.limits.saturatedDays.every(day=>typeof day==='string'))return false;
  if(value.stopPending!==undefined&&typeof value.stopPending!=='boolean')return false;
  const backlog=value.limits.cleanupBacklog;if(backlog!==undefined&&(!record(backlog)||typeof backlog.pages!=='boolean'||typeof backlog.daily!=='boolean'))return false;
  return value.collection===null?value.status==='unsupported'||value.status==='unregistered':record(value.collection)&&value.collection.id===id&&typeof value.collection.timeZone==='string'&&typeof value.collection.startsAt==='string'&&typeof value.collection.endsAt==='string'&&Array.isArray(value.collection.origins)&&value.collection.origins.every(origin=>typeof origin==='string');
}
async function failure(response:Response,fallback:string){try{return new Error(((await response.json()) as {error?:string}).error||fallback);}catch{return new Error(fallback);}}
function download(bytes:string,name:string){const url=URL.createObjectURL(new Blob([bytes],{type:'application/json'})),link=document.createElement('a');link.href=url;link.download=name;link.click();setTimeout(()=>URL.revokeObjectURL(url),60000);}

export default function PageCountsPanel(props:Props){return <CollectionCounts key={`${props.endpoint}:${props.collectionId}`} {...props}/>;}

function CollectionCounts({endpoint,collectionId,versionId,disabled=false}:Props){
  const [data,setData]=useState<CountDetail|null>(null),[error,setError]=useState(''),[loading,setLoading]=useState(false),[attempt,setAttempt]=useState(0);
  const [action,setAction]=useState<''|'export'|'stop'|'register'>(''),[notice,setNotice]=useState<{text:string;error:boolean}|null>(null),[readAt,setReadAt]=useState(''),[stopConfirmed,setStopConfirmed]=useState(false);
  const active=useRef(true),ticket=useRef(0),lock=useRef(false),controllers=useRef(new Set<AbortController>()),noticeRef=useRef<HTMLParagraphElement>(null);
  useEffect(()=>{active.current=true;return()=>{active.current=false;ticket.current++;for(const controller of controllers.current)controller.abort();controllers.current.clear();};},[]);
  useEffect(()=>{if(!action&&notice)noticeRef.current?.focus();},[action,notice]);
  async function request(path='',body?:unknown){
    const controller=new AbortController();controllers.current.add(controller);
    try{return await fetch(endpoint+path,{method:body===undefined?'GET':'POST',credentials:'same-origin',cache:'no-store',signal:controller.signal,headers:body===undefined?{}:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});}
    finally{controllers.current.delete(controller);}
  }
  async function load(){
    const current=++ticket.current;setLoading(true);
    try{
      const response=await request();if(!response.ok)throw await failure(response,'Could not read received page counts. Retry.');
      const value:unknown=await response.json();if(!verified(value,collectionId))throw new Error('The page-count response does not match this saved package. Refresh to retry.');
      if(!active.current||current!==ticket.current)return false;
      setData(value);setError('');setReadAt(new Date().toISOString());return true;
    }catch(problem){if(active.current&&current===ticket.current)setError(problem instanceof Error?problem.message:'Could not read received page counts. Retry.');return false;}
    finally{if(active.current&&current===ticket.current)setLoading(false);}
  }
  useEffect(()=>{void load();},[attempt]);
  async function run(kind:'export'|'stop'|'register'){
    if(lock.current||disabled)return;
    if(kind==='stop'&&!window.confirm('Stop receiving page counts for this saved package? Ads and A/B script delivery keep running. Existing received totals are retained until their expiry.'))return;
    lock.current=true;setAction(kind);setNotice(null);
    try{
      if(kind==='export'){
        const response=await request('/export.json');if(!response.ok)throw await failure(response,'Could not export page counts. Retry.');
        const value:unknown=await response.json();if(!verified(value,collectionId))throw new Error('The export does not match this saved package. Nothing was downloaded.');
        if(!active.current)return;download(JSON.stringify(value,null,2)+'\n',`page-counts-${versionId}-${collectionId.slice(-8)}.json`);
        setNotice({text:'Received page counts exported. Coverage remains unknown; this is separate from the GAM report.',error:false});
      }else if(kind==='register'){
        const response=await request('/register',{confirmId:collectionId});if(!response.ok)throw await failure(response,'Page-count setup is unconfirmed. Refresh or retry the same setup.');
        let value:unknown;try{value=await response.json();}catch{throw new Error('Page-count setup is unconfirmed. Refresh or retry the same setup.');}
        if(!verified(value,collectionId)||!['active','scheduled','ended','stopped'].includes(value.status)||value.stopPending)throw new Error('Page-count setup is unconfirmed. The response does not confirm this saved collection. Refresh or retry the same setup.');
        if(!active.current)return;setData(value);setError('');setReadAt(new Date().toISOString());setStopConfirmed(value.status==='stopped');
        setNotice({text:'Page-count setup completed for this saved package. Its ZIP and collection settings were not changed.',error:false});
      }else{
        const response=await request('/stop',{confirmId:collectionId});if(!response.ok)throw await failure(response,'Collection stop is unconfirmed. Refresh its status before retrying.');
        let value:unknown;try{value=await response.json();}catch{throw new Error('Collection stop is unconfirmed. Refresh its status before retrying.');}
        if(!verified(value,collectionId)||value.status!=='stopped'||value.stopPending)throw new Error('Collection stop is unconfirmed. The response does not confirm that this saved collection stopped. Refresh its status before retrying.');
        if(!active.current)return;setData(value);setError('');setReadAt(new Date().toISOString());setStopConfirmed(true);
        setNotice({text:'Page-count collection stopped. Ads and A/B script delivery were not changed.',error:false});
      }
    }catch(problem){if(kind==='stop'&&active.current)await load();if(active.current)setNotice({text:problem instanceof Error?problem.message:'The page-count action failed. Retry.',error:true});}
    finally{lock.current=false;if(active.current)setAction('');}
  }
  const locked=disabled||loading||action!=='';
  const canStop=Boolean(data?.collection&&(['active','scheduled'].includes(data.status)||data.stopPending&&data.status!=='unregistered')&&!stopConfirmed);
  return <section className="page-counts-panel" aria-label="Received page assignments">
    <h5>Received page assignments</h5>
    <p>Count pages by their original random A/B assignment, including pages without an ad or with a failed script. A page assigned B that executes A remains in assigned B.</p>
    <p className="page-counts-notice"><strong>Coverage unknown.</strong> Blocked or missing counting requests cannot be seen here. Received assignments are not proof of every eligible page view. Page RPM, uplift and a winner remain unavailable.</p>
    {loading?<p className="ab-tests-status" role="status">{data?'Refreshing received page counts…':'Loading received page counts…'}</p>:null}
    {error?<p className="runtime-error" role="alert">{error}{data?' The last successful totals remain below.':''}</p>:null}
    <div className="runtime-actions"><button type="button" disabled={locked} onClick={()=>{setNotice(null);setAttempt(value=>value+1);}}>Refresh page counts</button><button type="button" disabled={locked||!data?.supported||!data.collection||data.status==='unregistered'} onClick={()=>void run('export')}>Export page counts JSON</button>{data?.status==='unregistered'?<button type="button" disabled={locked||!data.collection} onClick={()=>void run('register')}>Complete page-count setup</button>:null}<button type="button" disabled={locked||!canStop} onClick={()=>void run('stop')}>{data?.stopPending?'Retry page-count stop':'Stop page counting'}</button></div>
    {action?<p className="ab-tests-status" role="status">{action==='export'?'Exporting page counts…':action==='register'?'Completing page-count setup…':'Stopping page-count collection…'}</p>:null}
    {notice?<p ref={noticeRef} tabIndex={-1} role={notice.error?'alert':'status'} className={notice.error?'runtime-error':'ab-tests-status'}>{notice.text}</p>:null}
    {data?<>
      <dl className="page-counts-context"><div><dt>Version ID</dt><dd><code>{versionId}</code></dd></div><div><dt>Collection status</dt><dd>{data.stopPending?'Stop requested · confirmation pending':stopConfirmed&&data.status!=='stopped'?'Collection stopped · refresh pending':labels[data.status]}</dd></div>
        {data.collection?<><div><dt>Counting population</dt><dd>All randomly assigned pages · selected for this package independently of advertising CMP decisions</dd></div><div><dt>Received date</dt><dd>{data.collection.timeZone} · day of first server receipt</dd></div><div><dt>Collection window</dt><dd>{time(data.collection.startsAt)} – {time(data.collection.endsAt)} · displayed in your local time</dd></div><div><dt>Allowed page origins</dt><dd>{data.collection.origins.join(', ')}</dd></div></>:null}
        <div><dt>Last successful read</dt><dd>{time(readAt)}</dd></div>
      </dl>
      {!data.supported?<p>{data.reason??'Page counting was not enabled in this saved package. Create a new counted A/B ZIP to collect assignments.'}</p>:data.status==='unregistered'?<p>Received totals are unavailable while page-count setup is unconfirmed. Complete setup or refresh its status; missing registration is not evidence of zero page views.</p>:<>
        <div className="page-counts-table"><table><caption>Received page observations by original assignment</caption><thead><tr><th scope="col">Page observation</th><th scope="col">Assigned A</th><th scope="col">Assigned B</th></tr></thead><tbody>
          {metrics.map(row=><tr key={row.key}><th scope="row">{row.name}</th><td>{number(data.totals.A[row.key])}</td><td>{number(data.totals.B[row.key])}</td></tr>)}
          <tr><th scope="row">Execution not observed</th><td>{number(data.outcomes.A.notObserved)}</td><td>{number(data.outcomes.B.notObserved)}</td></tr>
        </tbody></table></div>
        <p className="ab-tests-help">Rows overlap and must not be added together. Script execution is not an ad impression. No-fill is not inferred from a missing script outcome; pages without an ad still belong to their received assignment.</p>
        <details><summary>Daily received assignments</summary>{data.days.length?<div className="page-counts-table"><table><caption>First server receipt day · {data.collection?.timeZone??'time zone unavailable'}</caption><thead><tr><th scope="col">Date</th><th scope="col">Assigned A</th><th scope="col">Assigned B</th></tr></thead><tbody>{data.days.map(day=><tr key={day.date}><th scope="row">{day.date}</th><td>{number(day.A.received)}</td><td>{number(day.B.received)}</td></tr>)}</tbody></table></div>:<p>No assignments have been received in the retained data. This does not prove that no pages ran the package.</p>}</details>
        <p className="ab-tests-help">Up to {number(data.limits.receivedPerDay)} received pages per day. Document-scoped IDs expire after {data.limits.pageHours} hours and daily totals after {data.limits.dailyDays} days; physical cleanup can finish later. Expired data is not treated as a complete historical period.</p>
        {data.limits.cleanupBacklog?.pages||data.limits.cleanupBacklog?.daily?<p className="page-counts-notice">Expired records are excluded from these totals. Physical cleanup is still pending and will continue in bounded runs.</p>:null}
        {data.limits.saturatedDays.length?<p className="runtime-error" role="alert">Collection limit reached on {data.limits.saturatedDays.join(', ')}. Additional pages could not be counted; these days are incomplete.</p>:null}
      </>}
      {data.notes.length?<details><summary>Measurement scope and missing data</summary><ul>{data.notes.map((note,index)=><li key={index}>{note}</li>)}</ul></details>:null}
    </>:null}
  </section>;
}
