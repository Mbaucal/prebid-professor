import {useEffect,useRef,useState} from 'react';
import {defaultPublisherCompatibility,normalizePublisherCompatibility} from '../../shared/publisher-compatibility/settings-v2.mjs';
import type {PublisherCompatibility,PublisherUnitIntegration} from '../../shared/publisher-compatibility/settings-v2.mjs';

type Props={publisherId:string;onChanged?:()=>void|Promise<void>;endpoint?:string};
type Payload={ok:true;settings:PublisherCompatibility;saved:unknown;validationIssue:string|null;siteGamPath:string;
  adUnits:Array<{code:string;type:string;enabled:boolean}>;revision:string;changed:boolean};
type ErrorBody={error?:string};
async function request(url:string,init?:RequestInit):Promise<Payload>{
  const response=await fetch(url,init);
  const body=await response.json() as Payload&ErrorBody;
  if(!response.ok)throw new Error(body.error||'Publisher integration settings could not be loaded.');
  return body;
}

export default function PublisherCompatibilityPanel(props:Props){
  return <CompatibilityScope key={`${props.publisherId}:${props.endpoint??''}`} {...props}/>;
}
function CompatibilityScope({publisherId,onChanged,endpoint}:Props){
  const [payload,setPayload]=useState<Payload|null>(null);
  const [form,setForm]=useState<PublisherCompatibility>(defaultPublisherCompatibility);
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
  const [error,setError]=useState(''),[message,setMessage]=useState(''),[resetInvalid,setResetInvalid]=useState(false);
  const [attempt,setAttempt]=useState(0),[dirty,setDirty]=useState(false);
  const alive=useRef(true),generation=useRef(0);
  const url=endpoint??`/api/publishers/${encodeURIComponent(publisherId)}/publisher-compatibility`;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;};},[]);
  useEffect(()=>{
    const current=++generation.current;
    setLoading(true);setError('');
    request(url).then(next=>{
      if(!alive.current||generation.current!==current)return;
      setPayload(next);setForm(next.settings);setResetInvalid(false);setDirty(false);
    }).catch(reason=>{if(alive.current&&generation.current===current)setError(reason instanceof Error?reason.message:'Publisher integration settings could not be loaded.');})
      .finally(()=>{if(alive.current&&generation.current===current)setLoading(false);});
  },[url,attempt]);
  function change<K extends keyof PublisherCompatibility>(key:K,value:PublisherCompatibility[K]){
    setForm(previous=>({...previous,[key]:value}));setDirty(true);setMessage('');
  }
  function unitField(code:string,field:keyof PublisherUnitIntegration,value:string){
    setForm(previous=>{
      const units={...previous.units},unit={...units[code]};
      if(value)unit[field]=value;else delete unit[field];
      if(Object.keys(unit).length)units[code]=unit;else delete units[code];
      return {...previous,units};
    });setDirty(true);setMessage('');
  }
  async function save(){
    if(!payload||loading||saving||payload.validationIssue&&!resetInvalid)return;
    const current=++generation.current;
    setSaving(true);setError('');setMessage('');
    try{
      const settings=normalizePublisherCompatibility(form,payload.adUnits);
      const next=await request(url,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({expectedRevision:payload.revision,settings})});
      if(!alive.current||generation.current!==current)return;
      setPayload(next);setForm(next.settings);setResetInvalid(false);setDirty(false);
      setMessage('Publisher integration settings saved. Select 3.39.0, 3.40.0, 3.40.1, 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4, 3.41.4 Preview2, 3.41.4 Preview3 or 3.41.4 Preview4 to apply article tag formatting and fallback.');
      try{await onChanged?.();}catch{if(alive.current&&generation.current===current)setMessage('Publisher integration settings saved. Reopen the site summary to refresh it.');}
    }catch(reason){if(alive.current&&generation.current===current)setError(reason instanceof Error?reason.message:'Publisher integration settings could not be saved.');}
    finally{if(alive.current&&generation.current===current)setSaving(false);}
  }
  const blocked=Boolean(payload?.validationIssue&&!resetInvalid);
  return <article className="runtime-controls-card runtime-controls-floors runtime-publisher-integration" aria-label="Publisher integration">
    <div className="runtime-controls-card-heading"><div>
      <span className="panel-kicker">Existing publisher setup</span><h3>Publisher integration</h3>
      <p>Match existing page containers to their GAM inventory and keep the publisher's targeting values.</p>
    </div></div>
    <p className="runtime-controls-compatibility" role="status">Article tag formatting and fallback require script 3.39.0, 3.40.0, 3.40.1, 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4, 3.41.4 Preview2, 3.41.4 Preview3 or 3.41.4 Preview4. Saving does not change the selected script or publish a package.</p>
    {loading?<p role="status">Loading publisher integration settings…</p>:null}
    {error?<div role="alert" className="form-error config-error">{error}</div>:null}
    {message?<div role="status" className="runtime-controls-message">{message}</div>:null}
    {!loading&&!payload?<button type="button" className="button secondary" onClick={()=>setAttempt(value=>value+1)}>Retry integration settings</button>:null}
    {payload?<>
      {payload.validationIssue?<div className="runtime-controls-compatibility needs-review" role="status">
        <p>Saved integration settings need review. {payload.validationIssue} Other runtime controls can be saved independently.</p>
        {!resetInvalid?<button type="button" className="button secondary" disabled={saving} onClick={()=>{setForm(defaultPublisherCompatibility());setResetInvalid(true);setDirty(true);setMessage('');}}>Replace integration settings with defaults</button>:null}
      </div>:null}
      <fieldset disabled={loading||saving||blocked} style={{border:0,padding:0,margin:0,minWidth:0}}>
        <label className="runtime-controls-check"><input type="checkbox" checked={form.enabled} onChange={event=>change('enabled',event.target.checked)}/><span>
          <strong>Enable publisher compatibility</strong><small>Off by default. Apply these options only with a compatible script selected in Script setup.</small>
        </span></label>
        <div className="runtime-controls-fields two-columns">
          <label><span>Publisher targeting source</span><select value={form.keywordSource} onChange={event=>change('keywordSource',event.target.value as PublisherCompatibility['keywordSource'])}>
            <option value="window">window.adsKeywords</option><option value="global-binding">Global adsKeywords binding</option>
          </select><small>Use the global binding when the publisher declares adsKeywords with let or const.</small></label>
          <label><span>Repeated container IDs</span><select value={form.duplicateDomIds} onChange={event=>change('duplicateDomIds',event.target.value as PublisherCompatibility['duplicateDomIds'])}>
            <option value="first">First matching container</option><option value="visible-only">Visible matching container</option>
          </select><small>Visible matching supports separate desktop and mobile containers using the same ID.</small></label>
        </div>
        <div className="runtime-controls-fields two-columns">
          <label><span>Article tag values</span><select value={form.articleTagsMode} onChange={event=>change('articleTagsMode',event.target.value as PublisherCompatibility['articleTagsMode'])}><option value="legacy">Legacy formatting</option><option value="multiple">Separate GAM values</option></select><small>Separate values splits comma-separated strings and keeps array entries intact, in their original order.</small></label>
        </div>
        <p>Article tag options work independently of Enable publisher compatibility.</p>
        <label className="runtime-controls-check"><input type="checkbox" checked={form.fallbackToTags} onChange={event=>change('fallbackToTags',event.target.checked)}/><span><strong>Use tags when articleTags is missing</strong><small>Fall back only when articleTags is missing or null. Empty values do not trigger fallback. Send the result as articleTags only.</small></span></label>
        <button type="button" className="button secondary" disabled={form.articleTagsMode==='legacy'&&!form.fallbackToTags} onClick={()=>{setForm(previous=>({...previous,articleTagsMode:'legacy',fallbackToTags:false}));setDirty(true);setMessage('');}}>Reset article tag settings</button>
        <label className="runtime-controls-check"><input type="checkbox" checked={form.sendPosition} onChange={event=>change('sendPosition',event.target.checked)}/><span><strong>Send position targeting</strong><small>Send the configured position value with this slot's GAM requests.</small></span></label>
        <label className="runtime-controls-check"><input type="checkbox" checked={form.legacyRefreshBucket} onChange={event=>change('legacyRefreshBucket',event.target.checked)}/><span><strong>Keep legacy refresh_bucket targeting</strong><small>Use this when existing GAM campaigns target the publisher's refresh buckets.</small></span></label>
        <details><summary>Ad unit mapping ({payload.adUnits.length})</summary>
          <p>Blank fields use the saved ad unit code and site GAM path. Choose either a GAM code or a full GAM path for each ad unit.</p>
          {payload.adUnits.map(unit=>{
            const values=form.units[unit.code]??{};
            const effectivePath=values.gamPath||`${payload.siteGamPath.replace(/\/?$/,'/')}${values.gamCode||unit.code}`;
            return <details key={unit.code} className="runtime-controls-card">
              <summary>{unit.code} · {unit.type}{unit.enabled?'':' · disabled'}</summary>
              <div className="runtime-controls-fields two-columns">
                <label><span>Page container ID for {unit.code}</span><input autoComplete="off" value={values.domId??''} placeholder={unit.code} maxLength={128} onChange={event=>unitField(unit.code,'domId',event.target.value)}/></label>
                <label><span>GAM code for {unit.code}</span><input autoComplete="off" value={values.gamCode??''} placeholder={unit.code} maxLength={100} onChange={event=>unitField(unit.code,'gamCode',event.target.value)}/></label>
                <label><span>Full GAM path for {unit.code}</span><input autoComplete="off" value={values.gamPath??''} placeholder="/network/ad-unit" maxLength={512} onChange={event=>unitField(unit.code,'gamPath',event.target.value)}/></label>
                <label><span>Position value for {unit.code}</span><input autoComplete="off" value={values.position??''} maxLength={128} onChange={event=>unitField(unit.code,'position',event.target.value)}/></label>
              </div>
              <p style={{overflowWrap:'anywhere'}}>GAM inventory: <code>{effectivePath}</code></p>
            </details>;
          })}
          {!payload.adUnits.length?<p>Add ad units before configuring their integration.</p>:null}
        </details>
      </fieldset>
      <div className="runtime-controls-actions">
        <button type="button" className="button secondary" disabled={loading||saving} onClick={()=>{setLoading(true);setError('');setMessage('');setAttempt(value=>value+1);}}>Reload saved integration settings</button>
        <button type="button" className="button primary" disabled={loading||saving||blocked||!dirty} onClick={()=>void save()}>{saving?'Saving…':'Save publisher integration'}</button>
      </div>
    </>:null}
  </article>;
}
