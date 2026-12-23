import {useEffect,useRef,useState,type FormEvent} from 'react';

type Arm={id:string;name:string;runtimeVersion:'3.40.1'|'3.41.0'|'3.41.1'|'3.41.2'};
type SavedTest={id:string;name:string;testId:string;trafficBPercent:number;createdAt:string;loaderVersion:string;pageCounting:boolean;zipSha256:string};
type PackageState={siteId:'test-site';arms:Arm[];tests:SavedTest[];proposedTestId:string};
type SaveResult={created:boolean;test:SavedTest};
const endpoint='/test-api/ab-packages';

async function request<T>(body?:unknown,signal?:AbortSignal):Promise<T>{
  let response:Response;
  try{
    response=await fetch(endpoint,{method:body?'POST':'GET',credentials:'same-origin',cache:'no-store',signal,
      ...(body?{headers:{'content-type':'application/json'},body:JSON.stringify(body)}:{})});
  }catch(error){
    if(signal?.aborted)throw error;
    throw Error('Could not reach the TEST workspace. Your entries are kept. Reload A/B packages before trying again.');
  }
  let data:unknown;
  try{data=await response.json();}catch{throw Error('The TEST workspace returned an unreadable response. Reload A/B packages and try again.');}
  if(!response.ok){
    const message=data&&typeof data==='object'&&'error' in data&&typeof data.error==='string'?data.error:'Could not complete the TEST A/B package request.';
    throw Error(message);
  }
  return data as T;
}

export default function TestAbPackagesPanel(){
  const [state,setState]=useState<PackageState|null>(null),[loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
  const [loadError,setLoadError]=useState(''),[saveError,setSaveError]=useState(''),[message,setMessage]=useState('');
  const [name,setName]=useState(''),[testId,setTestId]=useState(''),[releaseA,setReleaseA]=useState(''),[releaseB,setReleaseB]=useState('');
  const [traffic,setTraffic]=useState('50'),[pageCounting,setPageCounting]=useState(false);
  const initialized=useRef(false),editedTestId=useRef(false),savingNow=useRef(false),mounted=useRef(false);
  const pendingLoad=useRef<AbortController|null>(null);

  async function reload(){
    pendingLoad.current?.abort();
    const controller=new AbortController();pendingLoad.current=controller;
    setLoading(true);setLoadError('');
    try{
      const next=await request<PackageState>(undefined,controller.signal);
      if(controller.signal.aborted)return;
      if(next.siteId!=='test-site'||!Array.isArray(next.arms)||!Array.isArray(next.tests)||typeof next.proposedTestId!=='string'){
        throw Error('The TEST A/B package list could not be verified. Reload the list and try again.');
      }
      setState(next);
      if(!initialized.current){
        initialized.current=true;
        if(!editedTestId.current)setTestId(next.proposedTestId);
        setReleaseA(next.arms[0]?.id??'');
        setReleaseB(next.arms[1]?.id??next.arms[0]?.id??'');
      }
    }catch(error){if(!controller.signal.aborted)setLoadError(error instanceof Error?error.message:'Could not load TEST A/B packages.');}
    finally{if(!controller.signal.aborted)setLoading(false);}
  }
  useEffect(()=>{mounted.current=true;void reload();return()=>{mounted.current=false;pendingLoad.current?.abort();};},[]);

  async function save(event:FormEvent<HTMLFormElement>){
    event.preventDefault();
    if(savingNow.current||loading||loadError)return;
    const percent=Number(traffic);
    if(!traffic.trim()||!Number.isInteger(percent)||percent<0||percent>100){setSaveError('Enter a whole percentage from 0 to 100.');return;}
    if(!state?.arms.some(arm=>arm.id===releaseA)||!state.arms.some(arm=>arm.id===releaseB)){
      setSaveError('Choose compatible saved 3.40.1, 3.41.0, 3.41.1 or 3.41.2 versions for both arms. Reload A/B packages if a version is missing.');return;
    }
    savingNow.current=true;setSaving(true);setSaveError('');setMessage('');
    try{
      const result=await request<SaveResult>({name:name.trim(),testId:testId.trim(),releaseA,releaseB,trafficBPercent:percent,pageCounting});
      if(!mounted.current)return;
      setState(current=>current?{...current,tests:[result.test,...current.tests.filter(row=>row.id!==result.test.id)]}:current);
      setMessage(result.created?'A/B package saved. Download its original ZIP below. Nothing was published.':'This A/B package was already saved. Its original ZIP is available below.');
    }catch(error){if(mounted.current)setSaveError(error instanceof Error?error.message:'Could not save the TEST A/B package. Your entries are kept.');}
    finally{savingNow.current=false;if(mounted.current)setSaving(false);}
  }
  const arms=state?.arms??[];
  const missingSelection=(id:string)=>Boolean(id&&!arms.some(arm=>arm.id===id));
  const disabled=saving||loading||Boolean(loadError)||!arms.length;
  return <section className="site-runtime-panel" aria-labelledby="test-ab-packages-heading" style={{marginTop:24}}>
    <h2 id="test-ab-packages-heading">A/B packages for isolated QA</h2>
    <p>Combine compatible saved 3.40.1, 3.41.0, 3.41.1 or 3.41.2 versions from this TEST copy. No ads run on this page. Saving or downloading a package does not publish it or change existing scripts.</p>
    <p>Generate and save the versions above, then reload this list. Use the same script version, delivery mode and Prebid build for both arms. Existing saved packages keep their original files.</p>
    <div className="runtime-actions"><button type="button" disabled={loading||saving} onClick={()=>void reload()}>{loading?'Loading A/B packages…':'Reload A/B packages'}</button></div>
    {loadError?<p role="alert" className="runtime-error">{loadError}</p>:null}
    {message?<p role="status" className="runtime-message">{message}</p>:null}
    {saveError?<p role="alert" className="runtime-error">{saveError}</p>:null}
    {!loading&&!loadError&&!arms.length?<p>No compatible 3.40.1 or 3.41.0 versions are saved yet.</p>:null}
    <form onSubmit={event=>void save(event)} aria-busy={saving}>
      <div className="runtime-grid">
        <label style={{minWidth:0}}>A/B test name<input value={name} onChange={event=>setName(event.target.value)} maxLength={60} disabled={saving} required/></label>
        <label style={{minWidth:0}}>Version ID<input value={testId} onChange={event=>{editedTestId.current=true;setTestId(event.target.value);}} maxLength={24} pattern="[a-z0-9_]+" disabled={saving} required/></label>
        <div style={{minWidth:0}}><label htmlFor="test-ab-release-a">Version A</label><select id="test-ab-release-a" value={releaseA} onChange={event=>setReleaseA(event.target.value)} disabled={saving||!arms.length} required>
          <option value="">Choose a saved version</option>{missingSelection(releaseA)?<option value={releaseA} disabled>Previously selected version is unavailable</option>:null}
          {arms.map(arm=><option key={arm.id} value={arm.id}>{arm.name} · {arm.runtimeVersion}</option>)}
        </select></div>
        <div style={{minWidth:0}}><label htmlFor="test-ab-release-b">Version B</label><select id="test-ab-release-b" value={releaseB} onChange={event=>setReleaseB(event.target.value)} disabled={saving||!arms.length} required>
          <option value="">Choose a saved version</option>{missingSelection(releaseB)?<option value={releaseB} disabled>Previously selected version is unavailable</option>:null}
          {arms.map(arm=><option key={arm.id} value={arm.id}>{arm.name} · {arm.runtimeVersion}</option>)}
        </select></div>
      </div>
      <label>Traffic for version B (%)<input type="number" min={0} max={100} step={1} value={traffic} onChange={event=>setTraffic(event.target.value)} disabled={saving} required/></label>
      <label className="runtime-check"><input type="checkbox" checked={pageCounting} onChange={event=>setPageCounting(event.target.checked)} disabled={saving}/>Include page-counting code for isolated QA</label>
      <p>Page-counting code uses fixed .invalid test addresses. It does not activate a collector.</p>
      <div className="runtime-actions"><button type="submit" disabled={disabled||!name.trim()||!testId.trim()||missingSelection(releaseA)||missingSelection(releaseB)}>{saving?'Saving A/B package…':'Save A/B package'}</button></div>
    </form>
    <h3>Saved TEST A/B packages</h3>
    {!loading&&!loadError&&!state?.tests.length?<p>No TEST A/B packages saved yet.</p>:null}
    {state?.tests.map(test=><article key={test.id} className="runtime-release" style={{overflowWrap:'anywhere'}}>
      <h4>{test.name}</h4>
      <p>Version ID {test.testId} · B {test.trafficBPercent}% · {new Date(test.createdAt).toLocaleString()}</p>
      <p>Loader {test.loaderVersion} · {test.pageCounting?'Page-counting code included for isolated QA':'No page-counting code'}</p>
      <details><summary>Package checksum</summary><code>{test.zipSha256}</code></details>
      <div className="runtime-actions">
        <a className="runtime-test-link" href={`${endpoint}/${encodeURIComponent(test.id)}/download`} download>Download A/B ZIP</a>
        <a className="runtime-test-link" href={`${endpoint}/${encodeURIComponent(test.id)}/record`} download>Download test record</a>
      </div>
    </article>)}
  </section>;
}
