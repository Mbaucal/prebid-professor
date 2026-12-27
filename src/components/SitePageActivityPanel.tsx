import {useEffect,useRef,useState} from 'react';
import type {PageCountCollectionListing,PageCountCollectionSummary,PageCountDetail} from '../../worker/experiments/ab-page-count-contracts.mjs';
import {verifiedPageCountDetail,verifiedPageCountListing} from '../measurement/page-count-response.mjs';
import PageCountTrend from './PageCountTrend';
import './site-page-activity.css';

type Props={publisherId:string;onOpenMeasurement:(experimentId?:string)=>void};
const statusLabels={scheduled:'Scheduled',active:'Ready to receive counts',ended:'Collection period ended',stopped:'Collection stopped'};
async function failed(response:Response,fallback:string){try{return new Error(((await response.json()) as {error?:string}).error||fallback);}catch{return new Error(fallback);}}

export default function SitePageActivityPanel(props:Props){return <SiteActivity key={props.publisherId} {...props}/>;}
function SiteActivity({publisherId,onOpenMeasurement}:Props){
  const endpoint=`/api/publishers/${encodeURIComponent(publisherId)}/ab-tests`;
  const [listing,setListing]=useState<PageCountCollectionListing|null>(null),[selected,setSelected]=useState(''),[listingError,setListingError]=useState(''),[listAttempt,setListAttempt]=useState(0),[listingBusy,setListingBusy]=useState(true);
  const [data,setData]=useState<PageCountDetail|null>(null),[error,setError]=useState(''),[attempt,setAttempt]=useState(0),[busy,setBusy]=useState(false);
  const [readScope,setReadScope]=useState('');
  const listTicket=useRef(0),dataTicket=useRef(0);
  useEffect(()=>{
    const controller=new AbortController(),ticket=++listTicket.current;setListingBusy(true);
    void (async()=>{try{
      const response=await fetch(endpoint+'/page-counts',{credentials:'same-origin',cache:'no-store',signal:controller.signal});
      if(!response.ok)throw await failed(response,'Page-count packages could not be read. Retry.');
      const value:unknown=await response.json();if(!verifiedPageCountListing(value,publisherId))throw new Error('The page-count package list does not match this site. Retry.');
      if(controller.signal.aborted||ticket!==listTicket.current)return;
      setListing(value);setListingError('');setSelected(old=>value.collections.some(row=>row.id===old)?old:value.collections[0]?.id??'');
    }catch(problem){if(!controller.signal.aborted&&ticket===listTicket.current)setListingError(problem instanceof Error?problem.message:'Page-count packages could not be read. Retry.');}
    finally{if(!controller.signal.aborted&&ticket===listTicket.current)setListingBusy(false);}})();
    return()=>{controller.abort();listTicket.current++;};
  },[endpoint,publisherId,listAttempt]);
  const choice:PageCountCollectionSummary|undefined=listing?.collections.find(row=>row.id===selected);
  useEffect(()=>{
    if(!choice){setData(null);setReadScope('');setError('');setBusy(false);return;}
    const current=choice,controller=new AbortController(),ticket=++dataTicket.current;setBusy(true);setError('');
    // A refresh may keep this package's last successful result. Changing packages
    // clears it immediately; a late response can never appear under another ID.
    setData(old=>readScope===current.id?old:null);
    void (async()=>{try{
      const response=await fetch(`${endpoint}/${current.experimentId}/measurement/page-counts`,{credentials:'same-origin',cache:'no-store',signal:controller.signal});
      if(!response.ok)throw await failed(response,'Received page counts could not be read. Retry.');
      const value:unknown=await response.json();
      if(!verifiedPageCountDetail(value,{collectionId:current.id,versionId:current.versionId,site:publisherId,experimentId:current.experimentId})||value.collection&&(value.collection.timeZone!==current.timeZone||value.collection.startsAt!==current.startsAt||value.collection.endsAt!==current.endsAt))throw new Error('The page-count response does not match this saved package. Refresh to retry.');
      if(controller.signal.aborted||ticket!==dataTicket.current)return;
      setData(value);setReadScope(current.id);setError('');
    }catch(problem){if(!controller.signal.aborted&&ticket===dataTicket.current)setError(problem instanceof Error?problem.message:'Received page counts could not be read. Retry.');}
    finally{if(!controller.signal.aborted&&ticket===dataTicket.current)setBusy(false);}})();
    return()=>{controller.abort();dataTicket.current++;};
  },[endpoint,publisherId,choice?.id,attempt]);
  const displayed=data&&readScope===selected?data:null;
  const state=displayed?.stopPending?'Stop requested · confirmation pending':displayed?.status==='unregistered'?'Registration unconfirmed':displayed?.status==='unsupported'?'Page counting unavailable':displayed?statusLabels[displayed.status as keyof typeof statusLabels]:choice?statusLabels[choice.status]:null;
  return <article className="panel site-page-activity" aria-label="Page activity">
    <div className="panel-heading"><div><span className="panel-kicker">Selected saved package</span><h2>Page activity</h2></div><button type="button" className="button secondary" onClick={()=>onOpenMeasurement(choice?.experimentId)}>Open Measurement</button></div>
    <p>Recorded page views for the selected A/B package. One recorded page opening, even if it displays several ads. Complete site traffic and this package's deployment are not verified.</p>
    {listingBusy?<p role="status">Loading page-count packages…</p>:null}
    {listingError?<p role="alert" className="runtime-error">{listingError}{listing?' The last successful package list remains available.':''} <button type="button" disabled={listingBusy} onClick={()=>setListAttempt(value=>value+1)}>Retry packages</button></p>:null}
    {listing&&!listing.collections.length?<div className="site-page-activity-empty"><p>No registered page-counting packages for this site.</p><p>Enable page counting when creating a new A/B package in Measurement, deploy that ZIP, and check its collection period. Existing ZIPs are not changed.</p><button type="button" className="button secondary" onClick={()=>onOpenMeasurement()}>Open Measurement setup</button></div>:null}
    {choice?<>
      <div className="site-page-activity-controls"><label>Saved package<select aria-label="Saved package" value={selected} disabled={listingBusy} onChange={event=>{setData(null);setReadScope('');setSelected(event.target.value);}}>{listing?.collections.map(row=><option key={row.id} value={row.id}>{row.versionId} · {row.name}</option>)}</select></label><button type="button" className="button secondary" disabled={listingBusy||busy} onClick={()=>setAttempt(value=>value+1)}>Refresh page counts</button></div>
      {busy?<p role="status">{displayed?'Refreshing received page counts…':'Loading received page counts…'}</p>:null}
      {error?<p role="alert" className="runtime-error">{error}{displayed?' The last successful result remains below.':''}</p>:null}
      {state?<p className="site-page-activity-status">{state} · {choice.timeZone}</p>:null}
      {displayed?<>
        <p className="site-page-activity-read">Last successful read: {new Date(displayed.asOf).toLocaleString()}</p>
        {displayed.status==='unregistered'?<p className="site-page-activity-warning">Registration is unconfirmed. Open Measurement to review or complete setup; missing registration is not zero traffic.</p>:!displayed.supported?<p className="site-page-activity-warning">{displayed.reason??'This saved package has no page-counting instrumentation.'}</p>:<>
          {displayed.stopPending?<p className="site-page-activity-warning">A Stop request is saved but its confirmation is pending. Open Measurement to review it.</p>:null}
          <PageCountTrend key={selected} detail={displayed} versionId={choice.versionId}/>
          {displayed.limits.cleanupBacklog?.pages||displayed.limits.cleanupBacklog?.daily?<p className="site-page-activity-warning">Expired rows are excluded. Physical cleanup is pending and will continue in bounded runs.</p>:null}
        </>}
      </>:null}
    </>:null}
  </article>;
}
