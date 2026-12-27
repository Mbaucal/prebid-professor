import ReleaseDeleteButton from './ReleaseDeleteButton';
import { useEffect,useState } from 'react';
import ScriptSetupPanel from './ScriptSetupPanel';
import { testPageUrl } from './SiteTestPagePanel';
import {downloadStoredPackage} from '../download/saved-package.mjs';
import ExternalDeploymentsPanel from './ExternalDeploymentsPanel';
import AbExperimentPanel from './AbExperimentPanel';
import ScriptLibraryPanel from './ScriptLibraryPanel';
import AbTestsPanel from './AbTestsPanel';
import '../site-workspace/runtime.css';
import { runtimeIntegrationSuffix, runtimeLabel } from '../site-workspace/runtime-labels';
import { runtimeNoticeSuffix } from '../site-workspace/runtime-notices';
import {isManagedIntegrationRuntime} from '../../shared/integration-kit/profiles.mjs';
import type {IntegrationKitFormat} from '../../shared/integration-kit/profiles.mjs';
type Release = {id:string;version:string;notes:string|null;status:'draft'|'staging'|'production'|'archived'|'failed';createdAt:string;publishedAt:string|null;canRestore?:boolean};
type PackageState = {
 site:{id:string;name:string};runtime:{runtimeId?:string;runtimeVersion:string;runtimeSha256?:string}|null;enablePrebid:boolean;
 revision:string;channelRevision:string;ready:boolean;error:string|null;nextStep:string|null;
 testOnly:boolean;releases:Release[];earlierReleases:Release[];
 warnings?:string[];
};
type Props={publisherId:string;endpoint?:string;settingsEndpoint?:string;onChanged?:()=>void|Promise<void>;onNavigate?:(destination:'prebid'|'versions'|'demand')=>void;onOpenMeasurement?:(id?:string)=>void};
export default function SitePackagesPanel({publisherId,endpoint,settingsEndpoint,onChanged,onNavigate,onOpenMeasurement}:Props){
 const [editingSetup,setEditingSetup]=useState(false);
 const [abRefresh,setAbRefresh]=useState(0);
 const [integrationKitFormat,setIntegrationKitFormat]=useState<IntegrationKitFormat>('both');
 const url=endpoint??`/api/publishers/${encodeURIComponent(publisherId)}/builtin-releases`;
 const [state,setState]=useState<PackageState|null>(null),[notes,setNotes]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[failed,setFailed]=useState(false);
 async function request(body?:unknown){const r=await fetch(url,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined});if(!r.ok)throw Error((await r.json() as {error?:string}).error||'Package request failed.');return r;}
 async function reload(){setState(await(await request()).json() as PackageState);setAbRefresh(value=>value+1);}
 useEffect(()=>{let alive=true;setState(null);setMessage('');setIntegrationKitFormat('both');request().then(r=>r.json() as Promise<PackageState>).then(s=>{if(alive)setState(s);}).catch(e=>{if(alive){setMessage(e.message);setFailed(true);}});return()=>{alive=false;};},[url,publisherId]);
 async function run(fn:()=>Promise<void>){if(busy)return;setBusy(true);setFailed(false);try{await fn();}catch(e){setMessage(e instanceof Error?e.message:'Package action failed.');setFailed(true);}finally{setBusy(false);}}
 async function generate(){const managed=isManagedIntegrationRuntime(state!.runtime);await request({action:'generate',revision:state!.revision,notes,...(managed?{integrationKitFormat}:{})});setNotes('');await reload();setMessage(managed?`${integrationKitFormat==='both'?'HTML and React':integrationKitFormat==='react'?'React':'HTML'} integration package saved in Releases. Your settings are unchanged.`:'Package saved in Releases. Your settings are unchanged.');await onChanged?.();}
 async function download(id:string){await downloadStoredPackage(id,setMessage,state!.testOnly?{}:{siteId:publisherId});}
 async function restoreEarlier(r:Release){
  if(!r.canRestore||!window.confirm(`Restore previously published version ${r.version} to Tessera's current channel?`))return;
  const response=await fetch(`/api/publishers/${encodeURIComponent(publisherId)}/releases/${encodeURIComponent(r.id)}/rollback`,{method:'POST',credentials:'same-origin'});
  if(!response.ok)throw Error((await response.json() as {error?:string}).error||'Could not restore the earlier release.');
  await reload();await onChanged?.();setMessage('Earlier published package restored. Cloudflare site delivery remains a separate action.');
 }
 function deleteButton(r:Release){return <ReleaseDeleteButton publisherId={publisherId} release={{...r,displayName:r.notes||r.version||r.id,manifest:null}} disabled={busy} onError={text=>{setFailed(true);setMessage(text);}} onDeleted={async text=>{await reload();await onChanged?.();setFailed(false);setMessage(text);}}/>;}
 async function channel(id:string,action:string){if(!window.confirm(`${action==='staging'?'Stage':action==='rollback'?'Restore':'Publish'} this complete saved package?`))return;await request({action,releaseId:id,channelRevision:state!.channelRevision,acknowledge:true});await reload();await onChanged?.();setMessage('Release channel updated. Cloudflare site delivery is managed below.');}
 const earlierBuild=/^3\.16\.0-(?:tessera|revenue)\.preview\.\d+$/.test(state?.runtime?.runtimeVersion??'');
 return <section className="site-runtime-panel" aria-label="Saved packages"><h2>Generate and releases</h2>
 {message?<p role="status" className={failed?'runtime-error':'runtime-message'}>{message}</p>:null}
 {!state?<p>Loading saved packages…</p>:<>
 <p>{state.site.name} · {state.runtime?runtimeLabel(state.runtime.runtimeVersion)+runtimeIntegrationSuffix(state.runtime):'Setup needed'}{earlierBuild?' · Saved earlier build':''}</p>
 {/* Saved bid cache settings the selected script version cannot apply: say why Generate is blocked. */}
 {!state.ready && state.nextStep==='demand' && state.error ? <p role="alert" className="runtime-error">{state.error}</p> : null}
 {(!state.ready && state.nextStep) || editingSetup ? <ScriptSetupPanel
   publisherId={publisherId} endpoint={settingsEndpoint}
   onOpenPrebid={onNavigate?()=>onNavigate('prebid'):undefined}
   onChanged={async()=>{await reload();setEditingSetup(false);await onChanged?.();}}
 /> : <>
   {state.error?<p role="alert" className="runtime-error">{state.error}</p>:null}
   <div className="script-version-summary"><span><strong>{state.enablePrebid?'GAM + Prebid':'GAM / AdX only'}</strong> · {state.runtime?runtimeLabel(state.runtime.runtimeVersion)+runtimeIntegrationSuffix(state.runtime)+runtimeNoticeSuffix(state.runtime):'Setup needed'}{earlierBuild?' · Saved earlier build':''}</span><button disabled={busy} onClick={()=>setEditingSetup(true)}>Change script setup</button></div>
 </>}
 {editingSetup && state.ready ? <button disabled={busy} onClick={()=>setEditingSetup(false)}>Cancel setup changes</button> : null}
 <h3>2. Generate your script</h3>
 {state.warnings?.map(warning=><p role="status" className="script-prebid-note" key={warning}>{warning}</p>)}
 <p>Create a ZIP from your saved ad units and size maps, then download it below.</p>
 <label>Version name<input maxLength={160} value={notes} disabled={busy} onChange={e=>setNotes(e.target.value)} placeholder="For example: Bid cache on"/></label>
 {isManagedIntegrationRuntime(state.runtime)?<label>Integration kit<select aria-label="Integration kit" value={integrationKitFormat} disabled={busy} onChange={event=>setIntegrationKitFormat(event.target.value as IntegrationKitFormat)}><option value="both">HTML and React</option><option value="html">HTML</option><option value="react">React</option></select><small>Choose which setup examples to include. Both use the same managed display script. Send one installation method to the publisher.</small></label>:null}
 <div className="runtime-actions"><button disabled={busy||!state.ready||editingSetup} onClick={()=>void run(generate)}>{busy?'Working…':'Generate and save package'}</button><button disabled={busy} onClick={()=>void run(reload)}>Reload releases</button></div>
 {state.testOnly?<p>This is your TEST copy. Preview delivery is available in <a href="/deployments">TEST deployments</a>.</p>:<p>Stage a saved package before publishing. Existing site URLs stay the same.</p>}
 <h3>Saved versions</h3>{state.releases.length===0?<p>No built-in packages saved yet.</p>:state.releases.map((r:Release)=><article key={r.id} className="runtime-release"><strong>{r.notes||'Generated package'}</strong><p>{new Date(r.createdAt).toLocaleString()} · {r.status}</p><details><summary>Package ID</summary><code>{r.id}</code></details><div className="runtime-actions"><button disabled={busy} onClick={()=>void run(()=>download(r.id))}>Download saved ZIP</button><a className="button" href={testPageUrl(publisherId,r.id,state.testOnly)} target="_blank" rel="noopener noreferrer">Open test page</a>{!state.testOnly?<><button disabled={busy||r.status==='production'} onClick={()=>void run(()=>channel(r.id,'staging'))}>Stage package</button>{r.status==='staging'?<button disabled={busy} onClick={()=>void run(()=>channel(r.id,'production'))}>Publish package</button>:null}{r.status==='archived'?<button disabled={busy} onClick={()=>void run(()=>channel(r.id,'rollback'))}>Restore published package</button>:null}{deleteButton(r)}</>:null}</div></article>)}
 {!state.testOnly?<AbTestsPanel publisherId={publisherId} endpoint={`/api/publishers/${encodeURIComponent(publisherId)}/ab-tests`} refreshKey={abRefresh} onOpenMeasurement={onOpenMeasurement}/>:null}
 {!state.testOnly&&state.earlierReleases?.length?<><h3>Earlier packages</h3><p>Packages created before the built-in generator remain available. Restore a previously published version without changing your current editor settings.</p>{state.earlierReleases.map((r:Release)=><article key={r.id} className="runtime-release"><strong>{r.notes||r.version}</strong><p>{r.version} · {r.status} · {new Date(r.createdAt).toLocaleString()}</p>{r.canRestore?<button disabled={busy} onClick={()=>void run(()=>restoreEarlier(r))}>Restore earlier published package</button>:null}{deleteButton(r)}</article>)}</>:null}
 {!state.testOnly?<>{onOpenMeasurement?<details><summary>Earlier script library</summary><ScriptLibraryPanel key={publisherId} publisherId={publisherId} onOpenDemand={onNavigate?()=>onNavigate('demand'):undefined}/></details>:<ScriptLibraryPanel key={publisherId} publisherId={publisherId} onOpenDemand={onNavigate?()=>onNavigate('demand'):undefined}/>}<AbExperimentPanel key={'earlier-'+publisherId} publisherId={publisherId} archiveOnly/><ExternalDeploymentsPanel publisherId={publisherId} releases={[...state.releases,...(state.earlierReleases??[])]} /></>:null}
 </>}
 </section>;
}
