import { useEffect,useRef,useState } from 'react';
import ScriptSetupPanel from './ScriptSetupPanel';
import { testPageUrl } from './SiteTestPagePanel';
import {downloadStoredPackage} from '../download/saved-package.mjs';
import ExternalDeploymentsPanel from './ExternalDeploymentsPanel';
import '../site-workspace/runtime.css';
import { runtimeLabel } from '../site-workspace/runtime-labels';
import { runtimeNoticeSuffix } from '../site-workspace/runtime-notices';
type Release = {id:string;version:string;notes:string|null;status:'draft'|'staging'|'production'|'archived'|'failed';createdAt:string;publishedAt:string|null;canRestore?:boolean};
type PackageState = {
 site:{id:string;name:string};runtime:{runtimeVersion:string;runtimeSha256?:string}|null;enablePrebid:boolean;
 revision:string;channelRevision:string;ready:boolean;error:string|null;nextStep:string|null;
 testOnly:boolean;releases:Release[];earlierReleases:Release[];
 warnings?:string[];
 cleanup?:{count:number;limit:number;deletable:number;protectedCount:number;pending:number;revision:string};
};
type Props={publisherId:string;endpoint?:string;settingsEndpoint?:string;onChanged?:()=>void|Promise<void>;onNavigate?:(destination:'prebid'|'versions')=>void};
type TestZip={url:string;filename:string;revision:string;context:number;publisherId:string;endpoint:string;settingsEndpoint:string};
export default function SitePackagesPanel({publisherId,endpoint,settingsEndpoint,onChanged,onNavigate}:Props){
 const [editingSetup,setEditingSetup]=useState(false);
 const url=endpoint??`/api/publishers/${encodeURIComponent(publisherId)}/builtin-releases`;
 const candidateContext=useRef(0);
 const candidateUrl=useRef<string|null>(null);
 const [testZip,setTestZip]=useState<TestZip|null>(null);
 const [state,setState]=useState<PackageState|null>(null),[notes,setNotes]=useState(''),[busy,setBusy]=useState(false),[message,setMessage]=useState(''),[failed,setFailed]=useState(false);
 function revokeTestZip(){const previous=candidateUrl.current;candidateUrl.current=null;if(previous)URL.revokeObjectURL(previous);}
 function clearTestZip(){candidateContext.current++;revokeTestZip();setTestZip(null);}
 useEffect(()=>{clearTestZip();return()=>{candidateContext.current++;revokeTestZip();};},[url,publisherId,settingsEndpoint,state?.revision]);
 async function request(body?:unknown){const r=await fetch(url,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',headers:body?{'content-type':'application/json'}:{},body:body?JSON.stringify(body):undefined});if(!r.ok)throw Error((await r.json() as {error?:string}).error||'Package request failed.');return r;}
 async function reload(){setFailed(false);setMessage('');setState(await(await request()).json() as PackageState);}
 useEffect(()=>{let alive=true;setState(null);setMessage('');request().then(r=>r.json() as Promise<PackageState>).then(s=>{if(alive)setState(s);}).catch(e=>{if(alive){setMessage(e.message);setFailed(true);}});return()=>{alive=false;};},[url,publisherId]);
 async function run(fn:()=>Promise<void>){if(busy)return;setBusy(true);setFailed(false);try{await fn();}catch(e){setMessage(e instanceof Error?e.message:'Package action failed.');setFailed(true);}finally{setBusy(false);}}
 async function generate(){if(state?.testOnly&&settingsEndpoint==='/test-api/site-runtime'){clearTestZip();setMessage('');}await request({action:'generate',revision:state!.revision,notes});setNotes('');await reload();setMessage('Package saved in Releases. Your settings are unchanged.');await onChanged?.();}
 async function prepareTestZip(){
  if(!state?.testOnly||settingsEndpoint!=='/test-api/site-runtime'||!state.ready||!state.runtime||editingSetup)throw Error('Review the saved TEST script setup before downloading.');
  clearTestZip();setMessage('Preparing TEST ZIP…');
  const context=candidateContext.current;
  const filename=`${publisherId}-${state.runtime.runtimeVersion}-candidate.zip`;
  const response=await fetch(settingsEndpoint,{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'content-type':'application/json'},body:JSON.stringify({action:'bundle',revision:state.revision,acknowledge:true})});
  if(context!==candidateContext.current)return;
  if(!response.ok)throw Error((await response.json() as {error?:string}).error||'Could not download the TEST ZIP.');
  if(response.headers.get('content-type')!=='application/zip'||response.headers.get('content-disposition')!==`attachment; filename="${filename}"`)throw Error('The TEST ZIP response does not match the displayed script setup. Reload releases and try again.');
  const blob=await response.blob();if(context!==candidateContext.current)return;
  const downloadUrl=URL.createObjectURL(blob);candidateUrl.current=downloadUrl;
  setTestZip({url:downloadUrl,filename,revision:state.revision,context,publisherId,endpoint:url,settingsEndpoint});
  setMessage('TEST ZIP ready. Use the download link. No package was saved.');
 }
 async function download(id:string){await downloadStoredPackage(id,setMessage,state!.testOnly?{}:{siteId:publisherId});}
 async function clearGenerated(){
  const cleanup=state?.cleanup;if(!cleanup||!state?.testOnly)return;
  if(cleanup.deletable&&!window.confirm(`Delete ${cleanup.deletable} generated TEST packages? Their saved ZIPs and test pages will no longer be available. Site settings and existing deployments stay unchanged.`))return;
  const response=await fetch('/test-api/package-cleanup',{method:'POST',credentials:'same-origin',headers:{'content-type':'application/json'},body:JSON.stringify({revision:cleanup.revision,acknowledge:true})});
  if(!response.ok)throw Error((await response.json() as {error?:string}).error||'Could not delete generated packages.');
  const result=await response.json() as {deleted:number;count:number;limit:number;pending:number};
  await reload();await onChanged?.();
  setMessage(`${result.deleted} generated packages deleted. ${result.count} of ${result.limit} spaces used.${result.pending?' Some stored files still need cleanup. Use Retry file cleanup.':''}`);
 }
 async function restoreEarlier(r:Release){
  if(!r.canRestore||!window.confirm(`Restore previously published version ${r.version} to Tessera's current channel?`))return;
  const response=await fetch(`/api/publishers/${encodeURIComponent(publisherId)}/releases/${encodeURIComponent(r.id)}/rollback`,{method:'POST',credentials:'same-origin'});
  if(!response.ok)throw Error((await response.json() as {error?:string}).error||'Could not restore the earlier release.');
  await reload();await onChanged?.();setMessage('Earlier published package restored. Cloudflare site delivery remains a separate action.');
 }
 async function channel(id:string,action:string){if(!window.confirm(`${action==='staging'?'Stage':action==='rollback'?'Restore':'Publish'} this complete saved package?`))return;await request({action,releaseId:id,channelRevision:state!.channelRevision,acknowledge:true});await reload();await onChanged?.();setMessage('Release channel updated. Cloudflare site delivery is managed below.');}
 const earlierBuild=/^3\.16\.0-(?:tessera|revenue)\.preview\.\d+$/.test(state?.runtime?.runtimeVersion??'');
 const readyTestZip=testZip&&state?.testOnly&&settingsEndpoint==='/test-api/site-runtime'&&!busy&&!editingSetup&&testZip.context===candidateContext.current&&testZip.publisherId===publisherId&&testZip.endpoint===url&&testZip.settingsEndpoint===settingsEndpoint&&testZip.revision===state.revision&&testZip.filename===`${publisherId}-${state.runtime?.runtimeVersion}-candidate.zip`?testZip:null;
 return <section className="site-runtime-panel" aria-label="Saved packages" data-release-busy={busy?true:undefined} data-release-test-only={state?.testOnly?true:undefined}><h2>Generate and releases</h2>
 {message?<p role="status" className={failed?'runtime-error':'runtime-message'}>{message}</p>:null}
 {!state?(failed?<button data-release-retry onClick={()=>void run(reload)}>Retry releases</button>:<p data-release-loading>Loading saved packages…</p>):<>
 <p>{state.site.name} · {state.runtime?runtimeLabel(state.runtime.runtimeVersion):'Setup needed'}{earlierBuild?' · Saved earlier build':''}</p>
 {/* Saved bid cache settings the selected script version cannot apply: say why Generate is blocked. */}
 {!state.ready && state.nextStep==='demand' && state.error ? <p role="alert" className="runtime-error">{state.error}</p> : null}
 {(!state.ready && state.nextStep) || editingSetup ? <div tabIndex={-1} data-release-target="setup"><ScriptSetupPanel
   publisherId={publisherId} endpoint={settingsEndpoint}
   onOpenPrebid={onNavigate?()=>onNavigate('prebid'):undefined}
   onChanged={async()=>{await reload();setEditingSetup(false);await onChanged?.();}}
 /></div> : <>
   {state.error?<p tabIndex={-1} data-release-target="blocked" role="alert" className="runtime-error">{state.error}</p>:null}
   <div className="script-version-summary"><span><strong>{state.enablePrebid?'GAM + Prebid':'GAM / AdX only'}</strong> · {state.runtime?runtimeLabel(state.runtime.runtimeVersion)+runtimeNoticeSuffix(state.runtime):'Setup needed'}{earlierBuild?' · Saved earlier build':''}</span><button disabled={busy} onClick={()=>setEditingSetup(true)}>Change script setup</button></div>
 </>}
 {editingSetup && state.ready ? <button disabled={busy} onClick={()=>setEditingSetup(false)}>Cancel setup changes</button> : null}
 <h3>2. Generate your script</h3>
 {state.testOnly&&state.cleanup?<div className="runtime-actions"><span>{state.cleanup.count} of {state.cleanup.limit} package spaces used{state.cleanup.protectedCount?` · ${state.cleanup.protectedCount} incomplete uploads retained`:''}</span><button disabled={busy||(!state.cleanup.deletable&&!state.cleanup.pending)} onClick={()=>void run(clearGenerated)}>{state.cleanup.pending&&!state.cleanup.deletable?'Retry file cleanup':'Delete all generated packages'}</button></div>:null}
 {state.warnings?.map(warning=><p role="status" className="script-prebid-note" key={warning}>{warning}</p>)}
 <p>Create a ZIP from your saved ad units and size maps, then download it below.</p>
 <label>What changed?<input maxLength={160} value={notes} disabled={busy} onChange={e=>setNotes(e.target.value)} placeholder="Short release note"/></label>
 <div className="runtime-actions"><button data-release-target="generate" disabled={busy||!state.ready||editingSetup} onClick={()=>void run(generate)}>{busy?'Working…':'Generate and save package'}</button>{state.testOnly&&settingsEndpoint==='/test-api/site-runtime'?<button disabled={busy||!state.ready||editingSetup} onClick={()=>void run(prepareTestZip)}>Prepare TEST ZIP</button>:null}{readyTestZip?<a className="runtime-test-link" href={readyTestZip.url} download={readyTestZip.filename}>Download TEST ZIP</a>:null}<button disabled={busy} onClick={()=>void run(reload)}>Reload releases</button></div>
 {state.testOnly?<p>Prepare TEST ZIP creates a candidate from your saved settings without adding a saved version or using a package space. Use the download link when it is ready.{settingsEndpoint==='/test-api/site-runtime'?<> <a href="/native-qa">Check downloaded ZIPs</a>.</>:null}</p>:null}
 {state.testOnly?<p>This is your TEST copy. Preview delivery is available in <a data-release-target={state.releases.length?'preview':undefined} href="/deployments">TEST deployments</a>.</p>:<p>Stage a saved package before publishing. Existing site URLs stay the same.</p>}
 <h3>Saved versions</h3>{state.releases.length===0?<p>No built-in packages saved yet.</p>:state.releases.map((r:Release)=><article key={r.id} className="runtime-release"><strong>{r.notes||'Generated package'}</strong><p>{new Date(r.createdAt).toLocaleString()} · {r.status}</p><details><summary>Package ID</summary><code>{r.id}</code></details><div className="runtime-actions"><button disabled={busy} onClick={()=>void run(()=>download(r.id))}>Download saved ZIP</button><a className="runtime-test-link" href={testPageUrl(publisherId,r.id,state.testOnly)} target="_blank" rel="noopener noreferrer">Open test page</a>{!state.testOnly?<><button data-release-target="stage" disabled={busy||r.status==='production'} onClick={()=>void run(()=>channel(r.id,'staging'))}>Stage package</button>{r.status==='staging'?<button data-release-target="publish" disabled={busy} onClick={()=>void run(()=>channel(r.id,'production'))}>Publish package</button>:null}{r.status==='archived'?<button disabled={busy} onClick={()=>void run(()=>channel(r.id,'rollback'))}>Restore published package</button>:null}</>:null}</div></article>)}
 {!state.testOnly&&state.earlierReleases?.length?<><h3>Earlier packages</h3><p>Packages created before the built-in generator remain available. Restore a previously published version without changing your current editor settings.</p>{state.earlierReleases.map((r:Release)=><article key={r.id} className="runtime-release"><strong>{r.notes||r.version}</strong><p>{r.version} · {r.status} · {new Date(r.createdAt).toLocaleString()}</p>{r.canRestore?<button disabled={busy} onClick={()=>void run(()=>restoreEarlier(r))}>Restore earlier published package</button>:null}</article>)}</>:null}
 {!state.testOnly?<ExternalDeploymentsPanel publisherId={publisherId} releases={[...state.releases,...(state.earlierReleases??[])]} />:null}
 </>}
 </section>;
}
