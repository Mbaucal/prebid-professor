import {useEffect, useRef, useState} from 'react';
import '../site-workspace/runtime.css';
import ScriptSetupPanel from './ScriptSetupPanel';
import {normalizePlacementSignal, type PlacementDevice, type PlacementPosition, type PlacementSignal} from '../../shared/placement-signals/settings-v1.mjs';

type Overlay = {demand:string;desktopMinWidth:number;desktopSeconds:number;mobileSeconds:number;countdown:boolean;frequencyMinutes:number};
type Lazy = {enabled:boolean;fetchMarginPx:number;renderMarginPx:number};
type Position = {code:string;type:string;sizeMap:string;enabled:boolean;display:string;overlay:Overlay|null;lazy:Lazy|null;signals:PlacementSignal};
type State = {site:{id:string;name:string;domain:string};revision:string;selected:{runtimeVersion:string}|null;validationIssue:string|null;enablePrebid:boolean;positions:Position[];placementSignals?:{supported:boolean;validationIssue:string|null}};
type Props = {publisherId:string;view:'versions'|'positions';unitCode?:string;endpoint?:string;onChanged?:()=>void|Promise<void>;onOpenPrebid?:()=>void};
const overlayDefaults:Overlay = {demand:'gam',desktopMinWidth:1024,desktopSeconds:10,mobileSeconds:5,countdown:true,frequencyMinutes:0};
const positionOptions:Array<[PlacementPosition,string]> = [[0,'Unknown'],[1,'Above the fold'],[3,'Below the fold'],[4,'Header'],[5,'Footer'],[6,'Sidebar'],[7,'Full screen']];
const deviceOptions:Array<[PlacementDevice,string]> = [['desktop','Desktop'],['tablet','Tablet'],['mobile','Mobile']];

export default function SiteRuntimePanel(props:Props){
 if(props.view==='versions')return <ScriptSetupPanel publisherId={props.publisherId} endpoint={props.endpoint} onChanged={props.onChanged} onOpenPrebid={props.onOpenPrebid}/>;
 return <PositionEditor {...props}/>;
}

function PositionEditor({publisherId,unitCode,endpoint,onChanged}:Props){
 const url=endpoint??`/api/publishers/${encodeURIComponent(publisherId)}/builtin-site-settings`;
 const [state,setState]=useState<State|null>(null),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[failed,setFailed]=useState(false),[stale,setStale]=useState(false);
 const [draft,setDraft]=useState<Position|null>(null);
 const contextRef=useRef(0);
 async function request(body?:unknown){
  const r=await fetch(url,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined});
  if(!r.ok){const e=await r.json() as {error?:string};throw Error(e.error||'Request failed.');}
  return r;
 }
 function accept(data:State){setState(data);setDraft(null);setStale(false);}
 useEffect(()=>{
  const context=++contextRef.current;
  setState(null);setDraft(null);setMessage('');setFailed(false);setStale(false);setBusy(false);
  request().then(r=>r.json() as Promise<State>).then(data=>{if(contextRef.current===context)accept(data);}).catch(e=>{if(contextRef.current===context){setMessage(e.message);setFailed(true);}});
  return()=>{contextRef.current++;};
 },[url,publisherId,unitCode]);
 async function run(fn:(context:number)=>Promise<void>,working='Loading saved settings…'){
  if(busy)return;
  const context=contextRef.current;
  setBusy(true);setFailed(false);setMessage(working);
  try{await fn(context);}catch(e){if(contextRef.current===context){setMessage((e instanceof Error?e.message:'Could not complete this action.')+' Your entries are kept. Reload saved settings before trying again.');setFailed(true);setStale(true);}}
  finally{if(contextRef.current===context)setBusy(false);}
 }
 async function reload(context:number,note='Saved settings loaded.'){
  const data=await(await request()).json() as State;
  if(contextRef.current!==context)return;
  accept(data);setMessage(note);
 }
 async function savePosition(context:number){
  if(!draft||!state)return;
  let signals:PlacementSignal;
  try{signals=normalizePlacementSignal(draft.signals);}catch(e){throw Error(e instanceof Error?e.message:'Review placement signals.');}
  const position={code:draft.code,display:draft.display,overlay:draft.display==='takeover'?draft.overlay:null,lazy:draft.display==='takeover'?null:draft.lazy,signals};
  await request({action:'position',revision:state.revision,position});
  if(contextRef.current!==context)return;
  await reload(context,'Position settings saved. They apply to the next generated package.');
  if(contextRef.current===context)await onChanged?.();
 }
 const field=(label:string,key:Exclude<keyof Overlay,'demand'|'countdown'>)=><label key={key}>{label}<input type="number" min="0" step="1" value={draft?.overlay?.[key]??0} onChange={e=>setDraft(draft?{...draft,overlay:{...(draft.overlay??overlayDefaults),[key]:Number(e.target.value)}}:null)}/></label>;
 function changeSignal(patch:Partial<PlacementSignal>){if(draft)setDraft({...draft,signals:{...draft.signals,...patch}});}
 return <section className="site-runtime-panel" aria-label="Ad position display settings">
  <h2>Display and loading</h2>
  {state?<p>{state.site.name} · {state.site.domain}</p>:!failed?<p>Loading saved site settings…</p>:null}
  {message?<p role="status" className={failed?'runtime-error':'runtime-message'}>{message}</p>:null}
  {state?.validationIssue?<p className="runtime-error">{state.validationIssue}</p>:null}
  {state?<>
   <p>Use the ad unit’s existing size map and bidder overrides. These settings apply to the next generated package.</p>
   {!state.selected?<p className="runtime-error">Save a Script version before changing display settings.</p>:null}
   {state.positions.filter(p=>!unitCode||p.code===unitCode).map(p=><article className="runtime-position" key={p.code}><strong>{p.code}</strong><p>{p.type} · Map: {p.sizeMap} · {p.display==='takeover'?'TakeOver':p.display==='sticky'?'Bottom Sticky':'Standard'}{p.display==='takeover'?` · ${p.overlay?.demand==='site'?'Prebid + GAM':'GAM only'}`:''}</p><button disabled={busy||Boolean(draft)} onClick={()=>{setDraft({...structuredClone(p),signals:p.signals??normalizePlacementSignal()});setMessage('');}}>Configure {p.code}</button></article>)}
   {draft?<fieldset disabled={busy} className="runtime-edit"><legend>{draft.code}</legend>
    <label>Display<select aria-label="Display" value={draft.display} onChange={e=>setDraft({...draft,display:e.target.value,overlay:e.target.value==='takeover'?(draft.overlay??{...overlayDefaults}):null})}><option value="standard">Standard</option><option value="sticky">Bottom Sticky</option><option value="takeover">TakeOver</option></select></label>
    <p>Size map: {draft.sizeMap}. Edit its dimensions under Size maps.</p>
    {draft.display==='takeover'?<>
     <label>Demand<select aria-label="Demand" value={draft.overlay?.demand??'gam'} onChange={e=>setDraft({...draft,overlay:{...(draft.overlay??overlayDefaults),demand:e.target.value}})}><option value="gam">GAM only</option><option value="site" disabled={!state.enablePrebid}>Prebid + GAM · site bidders{!state.enablePrebid?' (enable Prebid first)':''}</option></select></label>
     <div className="runtime-grid">{field('Desktop starts at (px)','desktopMinWidth')}{field('Desktop auto-close (seconds)','desktopSeconds')}{field('Mobile auto-close (seconds)','mobileSeconds')}{field('Minimum interval in this tab (minutes)','frequencyMinutes')}</div>
     <label className="runtime-check"><input type="checkbox" checked={draft.overlay?.countdown??true} onChange={e=>setDraft({...draft,overlay:{...(draft.overlay??overlayDefaults),countdown:e.target.checked}})}/>Show countdown</label><p>One numeric size per map width; an empty row disables TakeOver at that width. Use 0 for manual close or no interval.</p>
    </>:<>
     <label>Loading<select aria-label="Loading" value={draft.lazy==null?'inherit':draft.lazy.enabled?'lazy':'immediate'} onChange={e=>setDraft({...draft,lazy:e.target.value==='inherit'?null:{enabled:e.target.value==='lazy',fetchMarginPx:500,renderMarginPx:0}})}><option value="inherit">Use group settings</option><option value="immediate">Immediately after consent</option><option value="lazy">Lazy load</option></select></label>
     {draft.lazy?.enabled?<div className="runtime-grid">{(['fetchMarginPx','renderMarginPx'] as const).map(key=><label key={key}>{key==='fetchMarginPx'?'Fetch ahead (px)':'Render ahead (px)'}<input type="number" min="0" step="1" value={draft.lazy?.[key]??0} onChange={e=>setDraft({...draft,lazy:{...(draft.lazy as Lazy),[key]:Number(e.target.value)}})}/></label>)}</div>:null}
    </>}
    <h3>Placement signals</h3>
    <p>{state.placementSignals?.supported?'The selected script supports these placement signals.':'Placement signals apply with script 3.29.0. Your saved values are kept while an earlier script is selected.'} They describe the position for bidders and do not change loading, refresh or measured viewability.</p>
    {state.placementSignals?.validationIssue?<p className="runtime-error">{state.placementSignals.validationIssue}</p>:null}
    <label>Ad position<select aria-label="Ad position" value={draft.signals.pos} onChange={e=>changeSignal({pos:Number(e.target.value) as PlacementPosition})}>{positionOptions.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select></label>
    <p>Choose the actual placement. Leave Unknown when unsure; ATF/BTF loading groups do not determine this value.</p>
    <details><summary>Device position overrides</summary><p>Use the all-device position unless a device has a different placement.</p><div className="runtime-grid">{deviceOptions.map(([device,label])=><label key={device}>{label} ad position<select aria-label={`${label} ad position`} value={Object.hasOwn(draft.signals.devices,device)?draft.signals.devices[device]:'inherit'} onChange={e=>{const overrides={...draft.signals.devices};if(e.target.value==='inherit')delete overrides[device];else overrides[device]=Number(e.target.value) as PlacementPosition;changeSignal({devices:overrides});}}><option value="inherit">Use all-device position</option>{positionOptions.map(([value,name])=><option key={value} value={value}>{name}</option>)}</select></label>)}</div></details>
    <details><summary>Advanced placement identity</summary><label>GPID override<input aria-label="GPID override" maxLength={512} value={draft.signals.gpid??''} onChange={e=>{const signals={...draft.signals};if(e.target.value==='')delete signals.gpid;else signals.gpid=e.target.value;setDraft({...draft,signals});}}/></label><p>Leave empty for an automatic identity from the GAM position. Set an override only when agreed with your demand partners. The visitor’s URL or user ID should not be used.</p></details>
    <div className="runtime-actions"><button type="button" onClick={()=>setDraft({...draft,signals:normalizePlacementSignal()})}>Clear placement signals</button></div>
    <div className="runtime-actions"><button disabled={stale||!state.selected||Boolean(state.placementSignals?.validationIssue)} onClick={()=>void run(savePosition,'Saving position settings…')}>{busy?'Saving…':'Save position settings'}</button><button onClick={()=>setDraft(null)}>Cancel</button></div>
   </fieldset>:null}
  </>:null}
  <div className="runtime-actions"><button disabled={busy} onClick={()=>{if(draft&&!window.confirm('Discard unsaved position edits and reload?'))return;void run(context=>reload(context));}}>Reload saved settings</button></div>
 </section>;
}
