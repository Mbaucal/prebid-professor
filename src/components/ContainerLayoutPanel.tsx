import {useEffect,useRef,useState} from 'react';
import {defaultContainerLayoutSettings,defaultLayoutPolicy,normalizeContainerLayoutSettings} from '../../shared/container-layout/settings-v2.mjs';
import type {ContainerLayoutSettings,LayoutPolicy} from '../../shared/container-layout/settings-v2.mjs';

type Props={publisherId:string;onChanged?:()=>void|Promise<void>;endpoint?:string};
type Payload={ok:true;settings:ContainerLayoutSettings;saved:unknown;validationIssue:string|null;
  adUnits:Array<{code:string;type:string;enabled:boolean}>;revision:string;changed:boolean};
async function request(url:string,init?:RequestInit):Promise<Payload>{
  const response=await fetch(url,init),body=await response.json() as Payload&{error?:string};
  if(!response.ok)throw new Error(body.error||'Container layout settings could not be loaded.');
  return body;
}
export default function ContainerLayoutPanel(props:Props){return <LayoutScope key={`${props.publisherId}:${props.endpoint??''}`} {...props}/>;}
function LayoutScope({publisherId,onChanged,endpoint}:Props){
  const [payload,setPayload]=useState<Payload|null>(null),[form,setForm]=useState<ContainerLayoutSettings>(defaultContainerLayoutSettings);
  const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false),[attempt,setAttempt]=useState(0),[dirty,setDirty]=useState(false);
  const [error,setError]=useState(''),[message,setMessage]=useState(''),[resetInvalid,setResetInvalid]=useState(false);
  const alive=useRef(true),generation=useRef(0),url=endpoint??`/api/publishers/${encodeURIComponent(publisherId)}/container-layout`;
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;generation.current++;};},[]);
  useEffect(()=>{
    const current=++generation.current;setLoading(true);setError('');
    request(url).then(next=>{if(!alive.current||generation.current!==current)return;setPayload(next);setForm(next.settings);setResetInvalid(false);setDirty(false);})
      .catch(reason=>{if(alive.current&&generation.current===current)setError(reason instanceof Error?reason.message:'Container layout settings could not be loaded.');})
      .finally(()=>{if(alive.current&&generation.current===current)setLoading(false);});
  },[url,attempt]);
  function edited(){setDirty(true);setMessage('');}
  function policyField<K extends 'availableSpace'|'contentAlignment',F extends keyof LayoutPolicy[K]>(code:string,group:K,field:F,value:LayoutPolicy[K][F]){
    setForm(previous=>{const policy=previous.layoutPolicies[code]??defaultLayoutPolicy();return {...previous,layoutPolicies:{...previous.layoutPolicies,[code]:{...policy,[group]:{...policy[group],[field]:value}}}};});edited();
  }
  function policyOption<K extends 'centering'|'recoverEmptyFixedParent'>(code:string,field:K,value:LayoutPolicy[K]){
    setForm(previous=>({...previous,layoutPolicies:{...previous.layoutPolicies,[code]:{...(previous.layoutPolicies[code]??defaultLayoutPolicy()),[field]:value}}}));edited();
  }
  function removePolicy(code:string){setForm(previous=>{const policies={...previous.layoutPolicies};delete policies[code];return {...previous,layoutPolicies:policies};});edited();}
  async function save(){
    if(!payload||loading||saving||payload.validationIssue&&!resetInvalid)return;
    const current=++generation.current;setSaving(true);setError('');setMessage('');
    try{
      const settings=normalizeContainerLayoutSettings(form,payload.adUnits),next=await request(url,{method:'PUT',headers:{'content-type':'application/json'},body:JSON.stringify({expectedRevision:payload.revision,settings})});
      if(!alive.current||generation.current!==current)return;
      setPayload(next);setForm(next.settings);setResetInvalid(false);setDirty(false);setMessage('Container layout settings saved. Select 3.39.0, 3.40.0, 3.40.1, 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4, 3.41.4 Preview2, 3.41.4 Preview3 or 3.41.4 Preview4 to apply centering overrides or fixed parent recovery.');
      try{await onChanged?.();}catch{if(alive.current&&generation.current===current)setMessage('Container layout settings saved. Reopen the site summary to refresh it.');}
    }catch(reason){if(alive.current&&generation.current===current)setError(reason instanceof Error?reason.message:'Container layout settings could not be saved.');}
    finally{if(alive.current&&generation.current===current)setSaving(false);}
  }
  async function removeSaved(){
    if(!payload||loading||saving||payload.saved===null)return;
    const current=++generation.current;setSaving(true);setError('');setMessage('');
    try{
      const next=await request(url,{method:'DELETE',headers:{'content-type':'application/json'},body:JSON.stringify({expectedRevision:payload.revision})});
      if(!alive.current||generation.current!==current)return;
      setPayload(next);setForm(next.settings);setResetInvalid(false);setDirty(false);setMessage('Saved container layout settings removed. The selected script is unchanged.');
      try{await onChanged?.();}catch{if(alive.current&&generation.current===current)setMessage('Saved container layout settings removed. Reopen the site summary to refresh it.');}
    }catch(reason){if(alive.current&&generation.current===current)setError(reason instanceof Error?reason.message:'Container layout settings could not be removed.');}
    finally{if(alive.current&&generation.current===current)setSaving(false);}
  }
  const blocked=Boolean(payload?.validationIssue&&!resetInvalid);
  return <article className="runtime-controls-card runtime-controls-floors runtime-container-layout" aria-label="Container layout">
    <div className="runtime-controls-card-heading"><div><span className="panel-kicker">Display &amp; loading</span><h3>Container layout</h3>
      <p>Recover eligible ad containers and add optional rules for the existing page layout.</p></div></div>
    <p className="runtime-controls-compatibility" role="status">Centering overrides and fixed parent recovery require script 3.39.0, 3.40.0, 3.40.1, 3.41.0, 3.41.1, 3.41.2, 3.41.3, 3.41.4, 3.41.4 Preview2, 3.41.4 Preview3 or 3.41.4 Preview4. Existing layout rules also support 3.37.4. Saving does not select a script or publish a package.</p>
    {loading?<p role="status">Loading container layout settings…</p>:null}
    {error?<div role="alert" className="form-error config-error">{error}</div>:null}
    {message?<div role="status" className="runtime-controls-message">{message}</div>:null}
    {!loading&&!payload?<button type="button" className="button secondary" onClick={()=>setAttempt(value=>value+1)}>Retry container layout settings</button>:null}
    {payload?<>
      {payload.validationIssue?<div className="runtime-controls-compatibility needs-review" role="status"><p>Saved layout settings need review. {payload.validationIssue} Other runtime controls can be saved independently.</p>
        {!resetInvalid?<button type="button" className="button secondary" disabled={saving} onClick={()=>{setForm(defaultContainerLayoutSettings());setResetInvalid(true);setDirty(true);setMessage('');}}>Replace layout settings with defaults</button>:null}</div>:null}
      <fieldset disabled={loading||saving||blocked} style={{border:0,padding:0,margin:0,minWidth:0}}>
        <label className="runtime-controls-check"><input type="checkbox" checked={form.containerRecovery.enabled} onChange={event=>{setForm(previous=>({...previous,containerRecovery:{enabled:event.target.checked}}));edited();}}/><span>
          <strong>Recover empty ad containers</strong><small>Enabled by default. Recheck when an existing container becomes visible or gains space. Hidden containers stay inactive.</small></span></label>
        <details><summary>Optional layout rules ({payload.adUnits.length} ad units)</summary>
          <p>Set each logical ad unit independently. Inherit keeps the selected script's centering behavior. Available-space and side-placement rules remain independent.</p>
          <p>Selectors support elements, classes, IDs and attributes, separated by spaces, &gt; or commas.</p>
          {payload.adUnits.map(unit=>{const policy=form.layoutPolicies[unit.code]??defaultLayoutPolicy();return <details key={unit.code} className="runtime-controls-card">
            <summary style={{overflowWrap:'anywhere'}}>{unit.code} · {unit.type}{unit.enabled?'':' · disabled'} · Centering: {policy.centering==='inherit'?'Inherit (default is Center)':policy.centering==='center'?'Center':'Publisher CSS'}</summary>
            <div className="runtime-controls-fields two-columns">
              <label><span>Centering for {unit.code}</span><select value={policy.centering} onChange={event=>policyOption(unit.code,'centering',event.target.value as LayoutPolicy['centering'])}><option value="inherit">Inherit (script default)</option><option value="center">Center</option><option value="publisher-css">Publisher CSS</option></select><small>Apply to this ad unit's selected page container.</small></label>
            </div>
            <label className="runtime-controls-check"><input type="checkbox" checked={policy.recoverEmptyFixedParent} disabled={!form.containerRecovery.enabled} onChange={event=>policyOption(unit.code,'recoverEmptyFixedParent',event.target.checked)}/><span><strong>Recover empty fixed parent for {unit.code}</strong><small>Measure an empty fixed parent while keeping publisher styles. Requires Recover empty ad containers; the saved choice stays inactive while it is off.</small></span></label>
            <label className="runtime-controls-check"><input type="checkbox" checked={policy.availableSpace.enabled} onChange={event=>policyField(unit.code,'availableSpace','enabled',event.target.checked)}/><span><strong>Only request sizes that fit {unit.code}</strong><small>Use measured available space and clipping boundaries around this position.</small></span></label>
            <div className="runtime-controls-fields two-columns">
              <label><span>Ad alignment for {unit.code}</span><select value={policy.availableSpace.anchor} onChange={event=>policyField(unit.code,'availableSpace','anchor',event.target.value as 'center'|'carrier-left')}><option value="center">Centered in container</option><option value="carrier-left">Starts at carrier's left edge</option></select></label>
              <label><span>Carrier selector for {unit.code}</span><input autoComplete="off" maxLength={512} value={policy.availableSpace.carrierSelector} placeholder=".carousel-item .ad-holder" onChange={event=>policyField(unit.code,'availableSpace','carrierSelector',event.target.value)}/><small>Required for carrier anchoring. Use an existing ancestor around the ad.</small></label>
              <label><span>Width limit selector for {unit.code}</span><input autoComplete="off" maxLength={512} value={policy.availableSpace.intrinsicCapSelector} placeholder=".content-column" onChange={event=>policyField(unit.code,'availableSpace','intrinsicCapSelector',event.target.value)}/><small>Optional ancestor whose content width limits this position.</small></label>
            </div>
            <label className="runtime-controls-check"><input type="checkbox" checked={policy.contentAlignment.enabled} onChange={event=>policyField(unit.code,'contentAlignment','enabled',event.target.checked)}/><span><strong>Align side placement {unit.code} with content</strong><small>Compensate for a narrower placement wrapper while keeping the publisher's existing margin.</small></span></label>
            <div className="runtime-controls-fields two-columns">
              <label><span>Content side for {unit.code}</span><select value={policy.contentAlignment.side} onChange={event=>policyField(unit.code,'contentAlignment','side',event.target.value as 'left'|'right')}><option value="left">Left</option><option value="right">Right</option></select></label>
              <label><span>Placement wrapper selector for {unit.code}</span><input autoComplete="off" maxLength={512} value={policy.contentAlignment.containerSelector} placeholder=".page-skin" onChange={event=>policyField(unit.code,'contentAlignment','containerSelector',event.target.value)}/></label>
              <label><span>Reference wrapper width for {unit.code} (px)</span><input type="number" min={0} max={100000} step="any" value={policy.contentAlignment.referenceOuterWidth||''} onChange={event=>policyField(unit.code,'contentAlignment','referenceOuterWidth',Number(event.target.value))}/><small>Enter the measured outer width of the original layout.</small></label>
              <label><span>Minimum screen width for {unit.code} (px)</span><input type="number" min={0} max={100000} step="any" value={policy.contentAlignment.minViewportWidth} onChange={event=>policyField(unit.code,'contentAlignment','minViewportWidth',Number(event.target.value))}/></label>
              <label><span>Gap adjustment for {unit.code} (px)</span><input type="number" min={-100000} max={100000} step="any" value={policy.contentAlignment.gapPx} onChange={event=>policyField(unit.code,'contentAlignment','gapPx',Number(event.target.value))}/><small>Added to the measured margin adjustment; leave 0 to keep the existing gap.</small></label>
            </div>
            {Object.hasOwn(form.layoutPolicies,unit.code)?<button type="button" className="button secondary" onClick={()=>removePolicy(unit.code)}>Remove rules for {unit.code}</button>:null}
          </details>;})}
          {!payload.adUnits.length?<p>Add ad units before configuring layout rules.</p>:null}
        </details>
      </fieldset>
      <div className="runtime-controls-actions"><button type="button" className="button secondary" disabled={loading||saving} onClick={()=>{setLoading(true);setError('');setMessage('');setAttempt(value=>value+1);}}>Reload saved layout settings</button>
        <button type="button" className="button primary" disabled={loading||saving||blocked||!dirty} onClick={()=>void save()}>{saving?'Saving…':'Save container layout'}</button></div>
      <p className="runtime-controls-compatibility">To generate an older script, remove these saved layout settings first. Other settings and the selected script stay unchanged.</p>
      <button type="button" className="button secondary" disabled={loading||saving||payload.saved===null} onClick={()=>void removeSaved()}>Remove saved layout settings</button>
    </>:null}
  </article>;
}
