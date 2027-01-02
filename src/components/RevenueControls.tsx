import {useEffect,useRef,useState} from 'react';
import {batchWindows,emptyRevenue,normalizeRevenue,resolveRevenue} from '../../shared/revenue-optimization/settings.mjs';
import type {Device,RevenueSettings,Scope} from '../../shared/revenue-optimization/settings.mjs';
import './revenue-controls.css';

type Props={publisherId:string;endpoint?:string;onChanged?:()=>void|Promise<void>};
type Unit={code:string;type:string;enabled:boolean;sticky:boolean;baseLazy:boolean|null;baseDistance:number|null};
type Payload={revision:string;validationIssue:string|null;adUnits:Unit[];settings:RevenueSettings;error?:string};
type Layer='all'|'desktop'|'mobile';
const site='__DEFAULT__';
const groups=[[site,'Site default'],['__ATF__','ATF group'],['__BTF__','BTF group']];
const label=(key:string)=>groups.find(([k])=>k===key)?.[1]||key;
const choices:Layer[]=['all','desktop','mobile'];
function errorText(error:unknown){return error instanceof Error?error.message:'Review the revenue settings and try again.';}
async function load(url:string,options?:RequestInit){
  const response=await fetch(url,options);
  const data=await response.json() as Payload;
  if(!response.ok||!Array.isArray(data.adUnits))throw Error(data.error||'Could not load revenue settings.');
  return data;
}
function describe(settings:RevenueSettings,u:Unit){
  const r=resolveRevenue(settings,u.code,u.type);
  function device(key:'desktop'|'mobile'){
    const d=r[key],active=d.mode?d.mode==='lazy':u.baseLazy;
    const px=d.distancePx??u.baseDistance;
    const source=Object.values(r.sources[key]).map(s=>s.split(' / ').map(label).join(' / '));
    const text=active===false?'Immediate':active==null?'Inherit loading':px==null?'Lazy':'Lazy '+px+' px';
    return text+(active&&d.adaptive&&u.type==='BTF'?' up to '+(d.maxPx??1000)+' px':'')+(d.estimateMs!=null?' · '+d.estimateMs+' ms estimate':'')+' · '+([...new Set(source)].join(', ')||'Unit rules');
  }
  const excluded=['advertisers '+(r.advertiserIds.join(', ')||'none'),'line items '+(r.lineItemIds.join(', ')||'none')].join(', ');
  const status=u.enabled?'':'Disabled · ';
  return status+(u.sticky?'Sticky · separate timer':r.refreshBatchWindowMs+' ms · '+label(r.sources.refreshBatchWindowMs||'Script default')+' | Desktop '+device('desktop')+' | Mobile '+device('mobile'))+' | Excluded '+excluded;
}
export default function RevenueControls(props:Props){
  return <Editor key={props.publisherId+':'+(props.endpoint||'')} {...props}/>;
}
function Editor({publisherId,endpoint,onChanged}:Props){
  const url=endpoint??'/api/publishers/'+encodeURIComponent(publisherId)+'/revenue-optimization';
  const [data,setData]=useState<Payload|null>(null),[form,setForm]=useState(emptyRevenue);
  const [scope,setScope]=useState(site),[layer,setLayer]=useState<Layer>('all');
  const [retry,setRetry]=useState(0),[saving,setSaving]=useState(false),[dirty,setDirty]=useState(false);
  const [error,setError]=useState(''),[message,setMessage]=useState(''),[copies,setCopies]=useState<string[]>([]);
  const [idText,setIdText]=useState<Record<string,string>>({});
  const alive=useRef(false);
  const [loading,setLoading]=useState(true);
  useEffect(()=>{
    alive.current=true;
    const abort=new AbortController();
    setError('');setLoading(true);
    load(url,{signal:abort.signal}).then(next=>{
      if(abort.signal.aborted)return;
      setData(next);setForm(next.settings);setDirty(false);setIdText({});setScope(site);setCopies([]);setMessage('');
    }).catch(e=>{if(!abort.signal.aborted)setError(errorText(e));}).finally(()=>{if(!abort.signal.aborted)setLoading(false);});
    return ()=>{alive.current=false;abort.abort();};
  },[url,retry]);
  const value=form.scopes[scope]??{},device=value[layer]??{};
  function change(next:RevenueSettings){setForm(next);setMessage('');setDirty(true);}
  function update(next:Scope){
    const cleaned=JSON.parse(JSON.stringify(next)) as Scope;
    change({...form,scopes:{...form.scopes,[scope]:cleaned}});
  }
  function override(patch:Partial<Device>){update({...value,[layer]:{...device,...patch}});}
  async function save(){
    if(!data||saving||loading)return;
    setSaving(true);setError('');setMessage('');
    try {
      const settings=normalizeRevenue(form,data.adUnits);
      const next=await load(url,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({expectedRevision:data.revision,settings})});
      if(!alive.current)return;
      setData(next);setForm(next.settings);setDirty(false);setIdText({});setCopies([]);
      setMessage('Revenue settings saved. Generate a new 3.40.0, 3.40.1, 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4, 3.41.4 Preview2, 3.41.4 Preview3 or 3.41.4 Preview4 package to apply them.');
      try{await onChanged?.();}catch{if(alive.current)setMessage('Settings saved. Reload to refresh the site summary.');}
    }catch(e){if(alive.current)setError(errorText(e));}
    finally{if(alive.current)setSaving(false);}
  }
  function numeric(key:'distancePx'|'maxPx'|'estimateMs',title:string){
    return <label>{title}<input type="number" min={key==='estimateMs'?1:0} max={10000} step={1} placeholder="Inherit" value={device[key]??''}
      onChange={e=>override({[key]:e.target.value===''?undefined:e.target.valueAsNumber})}/></label>;
  }
  function idField(key:'advertiserIds'|'lineItemIds',title:string){
    const row=scope+':'+key;
    return <label>{title}<input placeholder="Comma-separated IDs" value={idText[row]??value[key]?.join(', ')??''} onChange={e=>{
      const raw=e.target.value;setIdText({...idText,[row]:raw});
      update({...value,[key]:raw.trim()?raw.trim().split(/[\s,]+/).map(n=>/^\d+$/.test(n)?Number(n):-1):[]});
    }}/></label>;
  }
  return <article className="runtime-controls-card runtime-controls-floors revenue340" aria-label="Revenue optimization">
    <div className="runtime-controls-card-heading"><div><span className="panel-kicker">Display &amp; loading · 3.40.0, 3.40.1, 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4, 3.41.4 Preview2, 3.41.4 Preview3 and 3.41.4 Preview4</span>
      <h3>Revenue optimization</h3><p>Recheck visible ads before refresh. Adjust request timing for a new HTML GAM / AdX package, with optional Prebid in 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4, 3.41.4 Preview2, 3.41.4 Preview3 and 3.41.4 Preview4. Live scripts stay unchanged.</p></div></div>
    {error&&<div className="form-error config-error" role="alert">{error}</div>}
    {message&&<p role="status">{message}</p>}
    {!data?(error?<button type="button" className="button secondary" onClick={()=>setRetry(retry+1)}>Retry revenue settings</button>:<p role="status">Loading revenue settings…</p>):<>
    {data.validationIssue&&<div role="alert">{data.validationIssue} Reset all overrides to replace invalid settings.</div>}
    {loading&&<p role="status">Reloading revenue settings…</p>}
    <fieldset disabled={saving||loading}>
      <div className="revenue340-grid">
        <label>Apply to<select value={scope} onChange={e=>{setScope(e.target.value);setCopies([]);}}>
          {groups.map(([k,v])=><option key={k} value={k}>{v}</option>)}
          {data.adUnits.map(u=><option key={u.code} value={u.code}>{u.code} · {u.type}</option>)}
        </select></label>
        <label>Refresh batch window<select value={value.refreshBatchWindowMs??''} onChange={e=>update({...value,refreshBatchWindowMs:e.target.value===''?undefined:Number(e.target.value)})}>
          <option value="">Inherit</option>{batchWindows.map(x=><option key={x} value={x}>{x===0?'Send immediately':x+' ms'}</option>)}</select></label>
      </div>
      <p>The batch window starts after eligibility. The default is 2,000 ms. Sticky keeps its own timer. In 3.40.1, 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4, 3.41.4 Preview2, 3.41.4 Preview3 and 3.41.4 Preview4 it pauses on hidden pages even when all standard ad units have refresh turned off. With Prebid enabled, 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4, 3.41.4 Preview2, 3.41.4 Preview3 and 3.41.4 Preview4 recheck eligibility before the auction and before the GAM request. Manage intervals, view time and refresh limits in Advanced refresh.</p>
      <div className="revenue340-grid">{idField('advertiserIds','Exclude advertiser IDs')}{idField('lineItemIds','Exclude line item IDs')}</div>
      <p>Exclusions add up across levels. For protected inventory with unknown campaign IDs, turn off refresh for that ad unit.</p>
      <div className="revenue340-grid">
        <label>Device<select value={layer} onChange={e=>setLayer(e.target.value as Layer)}>{choices.map(k=><option key={k} value={k}>{k==='all'?'All devices':k==='desktop'?'Desktop':'Mobile'}</option>)}</select></label>
        <label>Load mode<select value={device.mode??''} onChange={e=>override({mode:(e.target.value||undefined) as Device['mode']})}><option value="">Inherit</option><option value="immediate">Immediately after consent</option><option value="lazy">Lazy</option></select></label>
        {numeric('distancePx','GAM request distance (px)')}
        <label>Adaptive BTF loading<select value={device.adaptive===undefined?'':String(device.adaptive)} onChange={e=>override({adaptive:e.target.value===''?undefined:e.target.value==='true'})}><option value="">Inherit</option><option value="true">On</option><option value="false">Off</option></select></label>
        {numeric('maxPx','Maximum distance (px)')}{numeric('estimateMs','Initial latency estimate (ms)')}
      </div>
      <p>Zero pixels waits for screen entry. Adaptive loading advances lazy BTF requests up to the maximum (default 1,000 px). With no timing samples or estimate it keeps the base distance. Sticky uses its existing loading flow.</p>
      <details><summary>Copy these overrides to selected ad units</summary>
        <p>This replaces timing and loading overrides. Protected advertiser and line item IDs are combined. Review changes below before saving.</p>
        {data.adUnits.filter(u=>u.code!==scope).map(u=><label className="revenue340-check" key={u.code}><input type="checkbox" checked={copies.includes(u.code)} onChange={e=>setCopies(e.target.checked?[...copies,u.code]:copies.filter(c=>c!==u.code))}/>{u.code}</label>)}
        <button type="button" className="button secondary" disabled={!copies.length} onClick={()=>{
          const scopes={...form.scopes};
          for(const code of copies){
            const target=structuredClone(value);
            for(const key of ['advertiserIds','lineItemIds'] as const){
              const keep=[...new Set([...(scopes[code]?.[key]??[]),...(target[key]??[])])];
              if(keep.length)target[key]=keep;
            }
            scopes[code]=target;
          }
          change({...form,scopes});setCopies([]);setIdText({});
        }}>Preview copy ({copies.length})</button>
      </details>
      <details open={dirty}><summary>Effective settings and changes ({data.adUnits.length})</summary>
        {data.adUnits.map(u=>{
          const before=describe(data.settings,u),after=describe(form,u);
          return <div className="revenue340-preview" key={u.code}><b>{u.code}</b>{before!==after&&<div>Saved · {before}</div>}<div>{before!==after?'Proposed · ':''}{after}</div></div>;
        })}
      </details>
      <div className="runtime-controls-actions">
        <button type="button" className="button secondary" onClick={()=>{update({});setIdText({});}}>Inherit this scope</button>
        <button type="button" className="button secondary" onClick={()=>{change(emptyRevenue());setIdText({});}}>Reset all overrides</button>
        <button type="button" className="button secondary" onClick={()=>setRetry(retry+1)}>Reload saved settings</button>
        <button type="button" className="button primary" disabled={!dirty||Boolean(data.validationIssue&&Object.keys(form.scopes).length)} onClick={()=>void save()}>{saving?'Saving…':'Save revenue settings'}</button>
      </div>
    </fieldset></>}
  </article>;
}
