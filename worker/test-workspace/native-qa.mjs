import { unzipSync } from 'fflate';
import { sha256 } from '../runtime/prebid-artifact-check.mjs';
import { describeCandidate } from '../runtime/draft-release-store.mjs';
import { descriptorForPin } from './runtime-catalog.mjs';
import { TEST_SITE, jsonBody } from './boundary.mjs';
import { nativeQaPage, nativeQaScript } from './native-qa-page.mjs';
import { readState, changeState, qaRequest, qaInput, putPrivate, readPrivate } from './native-qa-store.mjs';
import { QA_ORIGIN,QA_REPOSITORY,QA_BRANCH,QA_WORKFLOW,QA_SOURCE,QA_PROFILES,QA_TTL,
  MAX_ZIP,MAX_MEMBER,MAX_EXPANDED,MAX_PROOF,MAX_INPUTS,MAX_REQUESTS,ENGINES,ROLES,
  HASH,COMMIT,RUN,UUID,check,exact,same,active,revision,inputIds,requestedCohort,claim,result,profile } from './native-qa-contract.mjs';

const encode = value=>new TextEncoder().encode(JSON.stringify(value));
const decode = bytes=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
const iso = time=>new Date(time).toISOString();
const connected = env=>typeof env.TEST_GITHUB_ACTIONS_TOKEN==='string' && env.TEST_GITHUB_ACTIONS_TOKEN.length>=20
  && typeof env.TEST_DEPLOY_SECRET==='string'&&env.TEST_DEPLOY_SECRET.length>=32;
const inputPin = row=>({sha256:row.zipSha256,byteSize:row.zipByteSize});
const manifestPin = row=>({sha256:row.manifestSha256,byteSize:row.manifestByteSize});
const response = (value,headers,status=200)=>new Response(JSON.stringify(value),{status,headers:{...headers,'cache-control':'private, no-store','content-type':'application/json; charset=utf-8'}});
const file = (bytes,headers,name,type='application/zip')=>new Response(bytes,{headers:{...headers,
  'cache-control':'private, no-store','x-content-type-options':'nosniff','content-type':type,
  ...(name?{'content-disposition':`attachment; filename="${name}"`}:{})}});
function actorEmail(actor){check(typeof actor?.email==='string'&&actor.email.length>0&&actor.email.length<=320,'TEST sign-in required.',401);return actor.email;}
function actorRequest(state,id,actor){const row=qaRequest(state,id);check(row.actor===actor,'Compatibility request not found.',404);return row;}
async function boundedBytes(request,maximum) {
  const declared=request.headers.get('content-length');
  if(declared!==null)check(/^\d+$/.test(declared)&&Number(declared)>0&&Number(declared)<=maximum,'Compatibility upload exceeds its limit.',413);
  const reader=request.body?.getReader();check(reader,'Original bytes are required.',400);
  const chunks=[];let size=0;
  try{for(;;){const {done,value}=await reader.read();if(done)break;size+=value.byteLength;
    if(size>maximum){await reader.cancel();check(false,'Compatibility upload exceeds its limit.',413);}chunks.push(value);
  }}finally{reader.releaseLock();}
  check(size>0,'Original bytes are required.',400);
  const bytes=new Uint8Array(size);let offset=0;for(const chunk of chunks){bytes.set(chunk,offset);offset+=chunk.length;}return bytes;
}
export async function findGeneration(env,actor,zipSha256,time=Date.now()) {
  const db=env.DB.withSession('first-primary');
  const rows=await db.prepare(`SELECT id,actor,publisher_id,entity_id,details_json,created_at FROM audit_log
    WHERE action='compiler.generation.receipt' AND publisher_id=? AND actor=? AND entity_id=?
    ORDER BY created_at DESC,id DESC LIMIT 20`).bind(TEST_SITE,actor,'candidate-'+zipSha256).all();
  for(const row of rows.results){
    let value;try{value=JSON.parse(row.details_json);}catch{continue;}
    if(!value||typeof value!=='object'||!Array.isArray(value.inputs))continue;
    const config=value.inputs?.find(input=>input.kind==='configuration-snapshot');
    const runtime=value.inputs?.find(input=>input.kind==='runtime-source');
    const created=Date.parse(row.created_at);
    if(row.actor===actor&&row.publisher_id===TEST_SITE&&row.entity_id==='candidate-'+zipSha256
      && UUID.test(row.id)&&value.schemaVersion===1&&value.attemptId===row.id
      && value.artifactId===row.entity_id&&value.contentSha256===zipSha256&&value.hashKind==='zip-sha256'
      && value.operation==='minify-builtin-candidate-download'&&value.disposition==='generated'
      && value.producerClaim==='current-attempt-only'&&value.selectedExecutor?.schemaVersion===1
      && value.selectedExecutor.name==='terser-compatible-security'&&value.actualExecutor&&typeof value.actualExecutor==='object'
      && ['terser-compatible-security','safe-whitespace-v1'].includes(value.actualExecutor.name)
      && Array.isArray(value.inputs)&&value.inputs.length===2&&HASH.test(config?.sha256)
      && Object.values(QA_PROFILES).some(item=>item.sha256===runtime?.sha256)
      && Number.isFinite(created)&&created<=time+30000&&time-created<=7*24*60*60*1000){
      return {receiptId:row.id,artifactId:row.entity_id,recordedAt:row.created_at,configRevision:config.sha256,
        runtimeSha256:runtime.sha256,operation:value.operation};
    }
  }
  check(false,'This exact ZIP has no matching recent compiler receipt for this TEST account. Prepare the original ZIP again.',409);
}
export async function inspectOriginal(bytes,generation) {
  const names=new Set();let total=0;
  const allowed=new Set(['ads.js','ads.min.js','sticky.css','min-height.css','gam-reporting.json','deals-plan.json',
    'prebid.js','config.json','implementation.html','div-export.csv','README.txt','manifest.json','publisher-integration.csv']);
  const metadata=unzipSync(bytes,{filter(entry){
    check(allowed.has(entry.name)&&!names.has(entry.name),'Unexpected or duplicate original ZIP member.');
    names.add(entry.name);total+=entry.originalSize;
    check(entry.originalSize>0&&entry.originalSize<=MAX_MEMBER&&total<=MAX_EXPANDED,'Expanded original ZIP exceeds its limit.',413);
    return entry.name==='manifest.json';
  }});
  check(metadata['manifest.json'],'Original ZIP manifest is missing.');
  const manifest=decode(metadata['manifest.json']);
  const allowedProfile=profile(manifest.runtime);
  check(manifest.runtime.runtimeSha256===generation.runtimeSha256,'Original ZIP and compiler source differ.');
  const registered=descriptorForPin(manifest.runtime);
  check(registered.id===manifest.runtime.runtimeId&&registered.codeSha256===allowedProfile.sha256,'The TEST runtime pin changed.',409);
  const files=unzipSync(bytes);
  const checked=await describeCandidate(TEST_SITE,{files});
  return {manifestSha256:await sha256(files['manifest.json']),configSha256:await sha256(files['config.json']),
    runtime:checked.descriptor.runtime,prebidBuild:checked.descriptor.prebidBuild,
    mode:checked.descriptor.mode,nativeBootstrap:checked.descriptor.nativeBootstrap,
    files:checked.descriptor.files,generation};
}
function inputSummary(row){return {id:row.id,zipSha256:row.zipSha256,zipByteSize:row.zipByteSize,
  runtimeVersion:row.runtime.runtimeVersion,effectivePrebid:row.mode.effectivePrebid,createdAt:row.createdAt,expiresAt:iso(row.expiresAt)};}
function requestSummary(row){const profile=Object.values(QA_PROFILES).find(item=>item.sha256===row.runtimeSha256);
  return {id:row.id,status:row.status,runtimeVersion:profile?.version??'Unavailable profile',purpose:profile?.purpose??'unavailable',runtimeSha256:row.runtimeSha256,
  requestedCohort:row.requestedCohort,modeCoverage:{adx:true,prebid:row.requestedCohort==='dual-mode'},
  commit:row.commit,manifestSha256:row.manifestSha256,
  createdAt:row.createdAt,expiresAt:iso(row.expiresAt),runId:row.runId??null,
  inputs:row.inputIds,results:row.results};}
export async function qaState(env,actor){
  const {state}=await readState(env.BUILDS);
  return {revision:state.revision,connected:connected(env),profiles:QA_PROFILES,
    inputs:state.inputs.filter(row=>row.actor===actor).map(inputSummary),
    requests:state.requests.filter(row=>row.actor===actor).map(requestSummary)};
}
export async function stageOriginal(env,actor,request,{time=Date.now()}={}) {
  check((request.headers.get('content-type')||'').split(';')[0]==='application/zip'
    && request.headers.get('x-tessera-native-qa')==='original-zip','Upload an original TEST ZIP.',415);
  const expected=request.headers.get('x-tessera-zip-sha256');check(HASH.test(expected),'The original ZIP checksum is required.');
  const rev=request.headers.get('x-tessera-native-qa-revision');check(/^\d{1,12}$/.test(rev||''),'Reload compatibility checks before uploading.',409);
  const expectedRevision=revision(Number(rev));
  const before=await readState(env.BUILDS);check(before.state.revision===expectedRevision,'Compatibility checks changed. Reload before continuing.',409);
  const bytes=await boundedBytes(request,MAX_ZIP),hash=await sha256(bytes);
  check(hash===expected,'Uploaded original ZIP checksum differs.');
  // The trusted generation attempt, not the uploaded manifest, authorizes bytes.
  // Historical ON/OFF revisions are intentionally independent of today's editor.
  const generation=await findGeneration(env,actor,hash,time);
  const metadata=await inspectOriginal(bytes,generation);
  const existing=before.state.inputs.find(row=>row.actor===actor&&row.zipSha256===hash&&active(row,time));
  if(existing)return {input:inputSummary(existing),revision:before.state.revision};
  check(before.state.inputs.length<MAX_INPUTS,'Compatibility input history is full. Existing originals are retained.',409);
  const pin=await putPrivate(env.BUILDS,'inputs',bytes);
  const row={id:crypto.randomUUID(),actor,zipSha256:pin.sha256,zipByteSize:pin.byteSize,...metadata,
    createdAt:iso(time),expiresAt:time+QA_TTL};
  const state=await changeState(env.BUILDS,expectedRevision,latest=>{
    check(latest.inputs.length<MAX_INPUTS,'Compatibility input history is full. Existing originals are retained.',409);
    latest.inputs.push(row);
  });
  return {input:inputSummary(row),revision:state.revision};
}
function manifestInput(row){return Object.fromEntries(['inputId','zipSha256','zipByteSize','manifestSha256','configSha256',
  'runtime','prebidBuild','mode','nativeBootstrap','files','generation'].map(key=>[key,key==='inputId'?row.id:row[key]]));}
async function githubHead(env,fetcher){
  let r;
  try{
    // Reuse the existing dispatch credential only at this fixed GitHub API
    // destination. Public metadata still requires exact source validation.
    r=await fetcher(`https://api.github.com/repos/${QA_REPOSITORY}/git/ref/heads/${QA_BRANCH}`,{
      redirect:'manual',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+env.TEST_GITHUB_ACTIONS_TOKEN,
        Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'Tessera-TEST-native-QA'}});
  }catch{check(false,'The reviewed TEST workflow head could not be confirmed (GitHub transport unavailable).',503);}
  const status=Number.isInteger(r.status)&&r.status>=0&&r.status<=599?String(r.status):'unavailable';
  check(r.status===200,'The reviewed TEST workflow head could not be confirmed (GitHub HTTP '+status+').',503);
  check(!r.redirected,'The reviewed TEST workflow head could not be confirmed (GitHub redirect refused).',503);
  let text;try{text=await r.text();}catch{check(false,'The reviewed TEST workflow head could not be confirmed.',503);}
  check(text.length<=32768,'The reviewed TEST workflow head could not be confirmed.',503);
  let value;try{value=JSON.parse(text);}catch{check(false,'The reviewed TEST workflow head could not be confirmed.',503);}
  check(value?.ref==='refs/heads/'+QA_BRANCH&&value.object?.type==='commit'&&COMMIT.test(value.object.sha),
    'The reviewed TEST workflow head could not be confirmed.',503);return value.object.sha;
}
export async function createQaRequest(env,actor,body,{time=Date.now(),fetcher=fetch}={}) {
  check(exact(body,['revision','inputIds','acknowledge'])&&body.acknowledge===true,'Review the original ZIPs and requested coverage before checking them.');
  revision(body.revision);inputIds(body.inputIds);check(connected(env),'The existing private TEST runner connection is unavailable.',503);
  const {state}=await readState(env.BUILDS);check(state.revision===body.revision,'Compatibility checks changed. Reload before continuing.',409);
  check(state.requests.length<MAX_REQUESTS,'Compatibility request history is full. Existing evidence is retained.',409);
  const selected={};
  for(const [role,id] of Object.entries(body.inputIds)){
    const input=qaInput(state,id);
    check(input.actor===actor&&active(input,time),'An original ZIP is unavailable or expired. Upload it again.',409);
    check(input.mode.effectivePrebid===(role!=='off')&&input.mode.requestedPrebid===(role!=='off'),
      'The selected ON/OFF roles differ from the original ZIPs.');
    await readPrivate(env.BUILDS,'inputs',inputPin(input));selected[role]=input;
  }
  const primary=selected.on??selected.off,source=primary.runtime.runtimeSha256,cohort=requestedCohort(body.inputIds);
  check(Object.values(selected).every(row=>row.runtime.runtimeSha256===source
    && row.runtime.runtimeId===primary.runtime.runtimeId),'Use originals from the same reviewed script version.');
  const commit=await githubHead(env,fetcher);
  const identity=await sha256(encode({commit,inputs:Object.fromEntries(ROLES.filter(role=>selected[role]).map(role=>[role,selected[role].zipSha256]))}));
  check(!state.requests.some(row=>row.actor===actor&&row.identity===identity),
    'These exact originals already have a request for this TEST source. Reload the existing result.',409);
  const id=crypto.randomUUID(),expiresAt=Math.min(time+QA_TTL,...Object.values(selected).map(row=>row.expiresAt));
  const manifest={schemaVersion:1,kind:'tessera-hosted343-native-inputs',requestId:id,origin:QA_ORIGIN,repository:QA_REPOSITORY,
    ref:'refs/heads/'+QA_BRANCH,commit,createdAt:iso(time),expiresAt:iso(expiresAt),runtimeSha256:source,
    requestedCohort:cohort,modeCoverage:{adx:true,prebid:cohort==='dual-mode'},
    inputs:Object.fromEntries(ROLES.filter(role=>selected[role]).map(role=>[role,manifestInput(selected[role])]))};
  const pin=await putPrivate(env.BUILDS,'manifests',encode(manifest));
  const row={id,identity,actor,commit,runtimeSha256:source,requestedCohort:cohort,inputIds:structuredClone(body.inputIds),manifestSha256:pin.sha256,manifestByteSize:pin.byteSize,
    createdAt:iso(time),expiresAt,status:'dispatching',results:{},proofs:{},proofIntents:{}};
  await changeState(env.BUILDS,body.revision,latest=>{
    check(latest.requests.length<MAX_REQUESTS&&!latest.requests.some(item=>item.actor===actor&&item.identity===identity),
      'These originals already have a compatibility request. Reload status.',409);
    for(const input of Object.values(selected))check(active(qaInput(latest,input.id),time),'An original ZIP expired.',409);
    latest.requests.unshift(row);
  });
  let outcome='dispatch-unknown';
  try{
    const r=await fetcher(`https://api.github.com/repos/${QA_REPOSITORY}/actions/workflows/${QA_WORKFLOW}/dispatches`,{
      method:'POST',redirect:'manual',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+env.TEST_GITHUB_ACTIONS_TOKEN,
        Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'Tessera-TEST-native-QA','Content-Type':'application/json'},
      body:JSON.stringify({ref:QA_BRANCH,inputs:{native_qa_request_id:id,native_qa_manifest_sha256:pin.sha256,expected_sha:commit}})});
    if(r.status===204&&!r.redirected)outcome='queued';
    else if([400,401,403,404,422].includes(r.status))outcome='dispatch-failed';
  }catch{ /* Dispatch may have reached GitHub. Never retry it automatically. */ }
  const final=await changeState(env.BUILDS,undefined,latest=>{
    const current=qaRequest(latest,id);if(current.status!=='dispatching')return false;
    current.status=outcome;
  });
  return {request:requestSummary(qaRequest(final,id)),revision:final.revision};
}
export const qaRunnerPath=path=>new RegExp(`^/test-api/native-qa/runner/(${UUID.source.slice(1,-1)})/(claim|manifest|inputs/(on|off|onRoundtrip)|proof/(chromium|firefox|webkit)|results/(chromium|firefox|webkit))$`).test(path);
async function authenticateRunner(request,env){
  check(connected(env),'The private TEST runner connection is unavailable.',503);
  const actual=request.headers.get('authorization')||'';check(actual.length<=512,'Private runner authorization required.',401);
  const hash=value=>crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  const [left,right]=await Promise.all([hash(actual),hash('Bearer '+env.TEST_DEPLOY_SECRET)]);
  const a=new Uint8Array(left),b=new Uint8Array(right);let diff=0;for(let i=0;i<a.length;i++)diff|=a[i]^b[i];
  check(diff===0,'Private runner authorization required.',401);
}
function claimed(row,request,time){
  check(active(row,time),'The compatibility request expired.',409);
  const run=request.headers.get('x-tessera-run-id');check(RUN.test(run)&&row.runId===run,'Claim this exact compatibility request first.',409);
}
function verifiedRun(value,runId,commit){return value&&value.runId===runId&&value.commit===commit
  && value.repository===QA_REPOSITORY&&value.workflowPath==='.github/workflows/'+QA_WORKFLOW
  && value.event==='workflow_dispatch'&&value.branch===QA_BRANCH&&value.observedStatus==='in_progress';}
async function verifyActualRun(env,runId,commit,fetcher,time){
  let r;
  try{
    r=await fetcher(`https://api.github.com/repos/${QA_REPOSITORY}/actions/runs/${runId}`,{
      redirect:'error',signal:AbortSignal.timeout(20000),headers:{Authorization:'Bearer '+env.TEST_GITHUB_ACTIONS_TOKEN,Accept:'application/vnd.github+json',
        'X-GitHub-Api-Version':'2022-11-28','User-Agent':'Tessera-TEST-native-QA'}});
  }catch{check(false,'The actual GitHub workflow identity could not be verified (GitHub transport unavailable).',503);}
  const status=Number.isInteger(r.status)&&r.status>=0&&r.status<=599?String(r.status):'unavailable';
  check(r.status===200,'The actual GitHub workflow identity could not be verified (GitHub HTTP '+status+').',503);
  check(!r.redirected,'The actual GitHub workflow identity could not be verified.',503);
  let value;try{value=decode(await boundedBytes(r,64*1024));}catch{check(false,'The actual GitHub workflow identity could not be verified.',503);}
  check(String(value?.id)===runId&&value.repository?.full_name===QA_REPOSITORY
    && value.path==='.github/workflows/'+QA_WORKFLOW&&value.event==='workflow_dispatch'
    && value.head_sha===commit&&value.head_branch===QA_BRANCH&&value.status==='in_progress',
    'This GitHub run is not the approved compatibility workflow.',409);
  return {runId,commit,repository:QA_REPOSITORY,workflowPath:value.path,event:value.event,
    branch:value.head_branch,observedStatus:value.status,verifiedAt:iso(time)};
}
export async function nativeQaRunnerResponse(request,env,headers,{time=Date.now(),fetcher=fetch}={}) {
  await authenticateRunner(request,env);
  const u=new URL(request.url);check(!u.search,'Unknown private compatibility query.',404);
  const match=u.pathname.match(/^\/test-api\/native-qa\/runner\/([^/]+)\/(.+)$/);
  check(match&&UUID.test(match[1]),'Private compatibility request not found.',404);
  const [,id,operation]=match;
  if(operation==='claim'){
    check(request.method==='POST','Method not allowed.',405);
    const body=claim(await jsonBody(request,['runId','commit','manifestSha256']));
    const pending=qaRequest((await readState(env.BUILDS)).state,id);
    check(active(pending,time),'The compatibility request expired.',409);
    check(body.commit===pending.commit&&body.manifestSha256===pending.manifestSha256,'Workflow source or manifest differs from the saved request.',409);
    let verification;
    if(pending.runId){check(pending.runId===body.runId&&pending.status==='running'
      && verifiedRun(pending.verifiedRun,body.runId,body.commit),'This request is already claimed or completed.',409);verification=pending.verifiedRun;}
    else{
      check(['dispatching','queued','dispatch-unknown'].includes(pending.status),'This request cannot be claimed.',409);
      verification=await verifyActualRun(env,body.runId,body.commit,fetcher,time);
    }
    const state=await changeState(env.BUILDS,undefined,latest=>{
      const row=qaRequest(latest,id);check(active(row,time),'The compatibility request expired.',409);
      check(body.commit===row.commit&&body.manifestSha256===row.manifestSha256,'Workflow source or manifest differs from the saved request.',409);
      if(row.runId){check(row.runId===body.runId&&row.status==='running'
        && verifiedRun(row.verifiedRun,body.runId,body.commit),'This request is already claimed or completed.',409);return false;}
      check(['dispatching','queued','dispatch-unknown'].includes(row.status),'This request cannot be claimed.',409);
      row.runId=body.runId;row.verifiedRun=verification;row.status='running';row.startedAt=iso(time);
    });
    const row=qaRequest(state,id);
    return response({requestId:id,manifestSha256:row.manifestSha256,runId:row.runId,commit:row.commit,status:row.status},headers);
  }
  const current=qaRequest((await readState(env.BUILDS)).state,id);claimed(current,request,time);
  if(operation==='manifest'&&request.method==='GET')return file(await readPrivate(env.BUILDS,'manifests',manifestPin(current)),headers,null,'application/json');
  const input=operation.match(/^inputs\/(on|off|onRoundtrip)$/);
  if(input&&request.method==='GET'){
    check(current.inputIds[input[1]],'This original ZIP role was not approved.',404);
    const row=qaInput((await readState(env.BUILDS)).state,current.inputIds[input[1]]);
    check(row.actor===current.actor,'This original ZIP role differs.',409);
    return file(await readPrivate(env.BUILDS,'inputs',inputPin(row)),headers,`${input[1]}-original.zip`);
  }
  const proof=operation.match(/^proof\/(chromium|firefox|webkit)$/);
  if(proof&&request.method==='POST'){
    check((request.headers.get('content-type')||'').split(';')[0]==='application/zip','Private evidence must be a ZIP.',415);
    const expected=request.headers.get('x-tessera-proof-sha256');check(HASH.test(expected),'Private evidence checksum is required.');
    const engine=proof[1];
    // Reserve the one immutable hash before any R2 object write. Interrupted
    // uploads can retry those same bytes; rejected replacements cannot leave
    // unbounded untracked proof objects outside the fixed history caps.
    await changeState(env.BUILDS,undefined,latest=>{
      const row=qaRequest(latest,id);claimed(row,request,time);
      row.proofIntents??={};
      if(row.proofIntents[engine]){check(row.proofIntents[engine]===expected,'Prior private evidence cannot be replaced.',409);return false;}
      check(!row.results[engine]&&!row.proofs[engine],'A completed engine result cannot be replaced.',409);
      row.proofIntents[engine]=expected;
    });
    const bytes=await boundedBytes(request,MAX_PROOF);check(await sha256(bytes)===expected,'Private evidence checksum differs.');
    const pin=await putPrivate(env.BUILDS,'proofs',bytes);
    await changeState(env.BUILDS,undefined,latest=>{
      const row=qaRequest(latest,id);claimed(row,request,time);
      if(row.proofs[engine]){check(same(row.proofs[engine],pin),'Prior private evidence cannot be replaced.',409);return false;}
      check(!row.results[engine],'A completed engine result cannot be replaced.',409);row.proofs[engine]=pin;
    });
    return response({engine,...pin},headers);
  }
  const report=operation.match(/^results\/(chromium|firefox|webkit)$/);
  if(report&&request.method==='POST'){
    const engine=report[1],body=result(await jsonBody(request,['runId','commit','status','proof','receipt']),engine);
    check(body.runId===current.runId&&body.commit===current.commit&&body.receipt.manifestSha256===current.manifestSha256
      && body.receipt.runtimeSha256===current.runtimeSha256&&body.receipt.requestedCohort===current.requestedCohort,
      'Result belongs to another compatibility workflow.',409);
    check(same(current.proofs[engine],body.proof),'Upload this engine\'s exact private evidence first.',409);
    await readPrivate(env.BUILDS,'proofs',body.proof);
    const state=await changeState(env.BUILDS,undefined,latest=>{
      const row=qaRequest(latest,id);claimed(row,request,time);
      if(row.results[engine]){check(same(row.results[engine],body),'An engine result cannot be replaced.',409);return false;}
      row.results[engine]=body;
      if(ENGINES.every(name=>row.results[name]))row.status=ENGINES.every(name=>row.results[name].status==='pass')?'pass':'fail';
    });
    return response({request:requestSummary(qaRequest(state,id))},headers);
  }
  check(false,'Unknown private compatibility operation.',405);
}
export async function nativeQaResponse(request,env,actor,headers){
  const u=new URL(request.url),path=u.pathname;
  if(!['/native-qa','/native-qa.js'].includes(path)&&!path.startsWith('/test-api/native-qa/'))return null;
  check(!u.search,'Unknown compatibility query.',404);
  const email=actorEmail(actor);
  if(path==='/native-qa'&&request.method==='GET')return new Response(nativeQaPage,{headers:{...headers,'content-type':'text/html; charset=utf-8'}});
  if(path==='/native-qa.js'&&request.method==='GET')return new Response(nativeQaScript,{headers:{...headers,'content-type':'application/javascript; charset=utf-8'}});
  if(path==='/test-api/native-qa/state'&&request.method==='GET')return response(await qaState(env,email),headers);
  if(path==='/test-api/native-qa/inputs'&&request.method==='POST')return response(await stageOriginal(env,email,request),headers,201);
  if(path==='/test-api/native-qa/requests'&&request.method==='POST')return response(await createQaRequest(env,email,await jsonBody(request,['revision','inputIds','acknowledge'])),headers,202);
  const proof=path.match(/^\/test-api\/native-qa\/requests\/([^/]+)\/proof\/(chromium|firefox|webkit)$/);
  if(proof&&request.method==='GET'){
    const row=actorRequest((await readState(env.BUILDS)).state,proof[1],email),pin=row.proofs[proof[2]];
    check(pin,'Private compatibility evidence is not available yet.',404);
    return file(await readPrivate(env.BUILDS,'proofs',pin),headers,`native-qa-${proof[2]}-${row.id}.zip`);
  }
  check(false,'Compatibility operation not found.',404);
}
