import { unzipSync } from 'fflate';
import { digest } from '../runtime/preview-snapshot.mjs';
import { sha256 } from '../runtime/prebid-artifact-check.mjs';
import { describeCandidate } from '../runtime/draft-release-store.mjs';
import { descriptorForPin } from './runtime-catalog.mjs';
import { TEST_SITE, jsonBody } from './boundary.mjs';
import { generateMainOriginals, mainGenerationState } from './main-native-qa-generation.mjs';
import { mainNativeQaPage, mainNativeQaScript } from './main-native-qa-page.mjs';
import { readState as readTestState, readPrivate as readTestPrivate } from './native-qa-store.mjs';
import { readState, changeState, qaRequest, qaInput, putPrivate, readPrivate } from './main-native-qa-store.mjs';
import { MAIN_ORIGIN,MAIN_REPOSITORY,MAIN_BRANCH,MAIN_WORKFLOW,MAIN_WORKFLOW_PATH,MAIN_PROFILES,MAIN_ATTEMPT,
  MAX_ZIP,MAX_MEMBER,MAX_EXPANDED,MAX_PROOF,MAX_INPUTS,MAX_REQUESTS,ENGINES,ROLES,QA_TTL,
  HASH,COMMIT,RUN,UUID,check,exact,same,active,revision,mainInputIds,mainClaim,mainResult,mainProfile,admitMainInput,normalizedMainConfig } from './main-native-qa-contract.mjs';

const encode = value=>new TextEncoder().encode(JSON.stringify(value));
const decode = bytes=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
const iso = time=>new Date(time).toISOString();
const connected = env=>typeof env.TEST_DEPLOY_SECRET==='string'&&env.TEST_DEPLOY_SECRET.length>=32;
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
export async function findMainGeneration(env,actor,zipSha256,time=Date.now()) {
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
      && Object.values(MAIN_PROFILES).some(item=>item.sha256===runtime?.sha256)
      && Number.isFinite(created)&&created<=time+30000&&time-created<=7*24*60*60*1000){
      return {receiptId:row.id,artifactId:row.entity_id,recordedAt:row.created_at,configRevision:config.sha256,
        runtimeSha256:runtime.sha256,operation:value.operation};
    }
  }
  check(false,'This exact ZIP has no matching recent compiler receipt for this TEST account. Prepare the original ZIP again.',409);
}
export async function inspectMainOriginal(bytes,generation,profileName) {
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
  const allowedProfile=mainProfile(profileName);
  check(manifest.runtime?.runtimeId===allowedProfile.runtimeId&&manifest.runtime.runtimeVersion===allowedProfile.version
    &&manifest.runtime.runtimeSha256===allowedProfile.sha256,'Choose originals from this reviewed MAIN profile.');
  check(manifest.runtime.runtimeSha256===generation.runtimeSha256,'Original ZIP and compiler source differ.');
  const registered=descriptorForPin(manifest.runtime);
  check(registered.id===manifest.runtime.runtimeId&&registered.codeSha256===allowedProfile.sha256,'The TEST runtime pin changed.',409);
  const files=unzipSync(bytes);
  const checked=await describeCandidate(TEST_SITE,{files});
  return {manifestSha256:await sha256(files['manifest.json']),configSha256:await sha256(files['config.json']),
    normalizedConfigSha256:await digest(normalizedMainConfig(decode(files['config.json']))),
    runtime:checked.descriptor.runtime,prebidBuild:checked.descriptor.prebidBuild,
    mode:checked.descriptor.mode,nativeBootstrap:checked.descriptor.nativeBootstrap,
    files:checked.descriptor.files,generation};
}
function inputSummary(row){return {id:row.id,zipSha256:row.zipSha256,zipByteSize:row.zipByteSize,
  runtimeVersion:row.runtime.runtimeVersion,effectivePrebid:row.mode.effectivePrebid,createdAt:row.createdAt,expiresAt:iso(row.expiresAt)};}
function requestSummary(row){return {id:row.id,status:row.status,profile:row.profile,runtimeSha256:row.runtimeSha256,
  requestedCohort:row.requestedCohort,modeCoverage:{adx:true,prebid:true},commit:row.commit,manifestSha256:row.manifestSha256,
  createdAt:row.createdAt,expiresAt:iso(row.expiresAt),runId:row.runId??null,runAttempt:row.runAttempt??null,
  inputs:row.inputIds,results:row.results,dispatch:{workflow:MAIN_WORKFLOW,ref:MAIN_BRANCH,
    native_qa_request_id:row.id,native_qa_manifest_sha256:row.manifestSha256,expected_sha:row.commit}};}
export async function mainQaState(env,actor,{time=Date.now()}={}){
  const {own,rows}=await stagedInputs(env,actor,time);
  const profiles=Object.entries(MAIN_PROFILES).map(([id,pin])=>({id,version:pin.version,generation:pin.generation===true,
    inputs:Object.fromEntries(ROLES.map(role=>[role,rows.filter(item=>pin.generation===true?item.row.profile===id&&item.row.generatedRole===role&&own.state.generationSets.some(set=>set.id===item.row.generatedSetId&&set.status==='complete'):item.row.zipSha256===pin.originals[role].sha256)
      .sort((a,b)=>a.row.createdAt.localeCompare(b.row.createdAt)).slice(-1).map(item=>inputSummary(item.row))[0]??null]))}));
  return {revision:own.state.revision,connected:connected(env),profiles,
    requests:own.state.requests.filter(row=>row.actor===actor).map(requestSummary),generation:await mainGenerationState(env,actor)};
}
export async function stageMainOriginal(env,actor,request,{time=Date.now()}={}) {
  check((request.headers.get('content-type')||'').split(';')[0]==='application/zip'
    && request.headers.get('x-tessera-native-qa')==='original-zip','Upload an original TEST ZIP.',415);
  const expected=request.headers.get('x-tessera-zip-sha256');check(HASH.test(expected),'The original ZIP checksum is required.');
  const profileName=request.headers.get('x-tessera-main-qa-profile'),allowed=mainProfile(profileName);
  check(allowed.generation!==true,'Generate candidate originals through the prepared version action.');
  const role=ROLES.find(name=>allowed.originals[name].sha256===expected);
  check(role,'This original ZIP is not in the reviewed MAIN cohort.');
  const rev=request.headers.get('x-tessera-native-qa-revision');check(/^\d{1,12}$/.test(rev||''),'Reload compatibility checks before uploading.',409);
  const expectedRevision=revision(Number(rev));
  const before=await readState(env.BUILDS);check(before.state.revision===expectedRevision,'Compatibility checks changed. Reload before continuing.',409);
  const bytes=await boundedBytes(request,MAX_ZIP),hash=await sha256(bytes);
  check(hash===expected,'Uploaded original ZIP checksum differs.');
  // The trusted generation attempt, not the uploaded manifest, authorizes bytes.
  // Historical ON/OFF revisions are intentionally independent of today's editor.
  const generation=await findMainGeneration(env,actor,hash,time);
  const metadata=await inspectMainOriginal(bytes,generation,profileName);
  admitMainInput({zipSha256:hash,zipByteSize:bytes.length,...metadata},role,profileName);
  const existing=before.state.inputs.find(row=>row.actor===actor&&row.zipSha256===hash&&active(row,time));
  if(existing)return {input:inputSummary(existing),revision:before.state.revision};
  check(before.state.inputs.length<MAX_INPUTS,'Compatibility input history is full. Existing originals are retained.',409);
  const pin=await putPrivate(env.BUILDS,'inputs',bytes);
  const row={id:crypto.randomUUID(),actor,profile:profileName,zipSha256:pin.sha256,zipByteSize:pin.byteSize,...metadata,
    createdAt:iso(time),expiresAt:time+QA_TTL};
  const state=await changeState(env.BUILDS,expectedRevision,latest=>{
    check(latest.inputs.length<MAX_INPUTS,'Compatibility input history is full. Existing originals are retained.',409);
    latest.inputs.push(row);
  });
  return {input:inputSummary(row),revision:state.revision};
}
function manifestInput(row){return Object.fromEntries(['inputId','zipSha256','zipByteSize','manifestSha256','configSha256',
  'runtime','prebidBuild','mode','nativeBootstrap','files','generation'].map(key=>[key,key==='inputId'?row.id:row[key]]));}
async function publicGithubJson(path,maximum,fetcher){
  let r;
  try{r=await fetcher('https://api.github.com/repos/'+MAIN_REPOSITORY+path,{method:'GET',redirect:'error',
    signal:AbortSignal.timeout(20000),headers:{Accept:'application/vnd.github+json',
    'X-GitHub-Api-Version':'2022-11-28','User-Agent':'Tessera-MAIN-native-QA'}});}
  catch{check(false,'The public GitHub workflow identity could not be verified (transport unavailable).',503);}
  const status=Number.isInteger(r.status)&&r.status>=0&&r.status<=599?String(r.status):'unavailable';
  check(r.status===200,'The public GitHub workflow identity could not be verified (GitHub HTTP '+status+').',503);
  check(!r.redirected,'The public GitHub workflow identity could not be verified (redirect refused).',503);
  try{return decode(await boundedBytes(r,maximum));}catch{check(false,'The public GitHub workflow identity could not be verified.',503);}
}
async function githubMainHead(fetcher){
  const value=await publicGithubJson('/git/ref/heads/'+MAIN_BRANCH,32*1024,fetcher);
  check(value?.ref==='refs/heads/'+MAIN_BRANCH&&value.object?.type==='commit'&&COMMIT.test(value.object.sha),
    'The reviewed MAIN workflow head could not be confirmed.',503);return value.object.sha;
}
async function stagedInputs(env,actor,time){
  const [own,legacy]=await Promise.all([readState(env.BUILDS),readTestState(env.BUILDS)]);
  return {own,rows:[...own.state.inputs.map(row=>({row,legacy:false})),...legacy.state.inputs.map(row=>({row,legacy:true}))]
    .filter(item=>item.row.actor===actor&&active(item.row,time))};
}
export async function createMainQaRequest(env,actor,body,{time=Date.now(),fetcher=fetch}={}) {
  check(exact(body,['revision','inputIds','profile','acknowledge'])&&body.acknowledge===true,'Review the original ZIPs before preparing MAIN checks.');
  revision(body.revision);mainInputIds(body.inputIds);const allowed=mainProfile(body.profile);
  check(connected(env),'The existing private transfer connection is unavailable.',503);
  const {own,rows}=await stagedInputs(env,actor,time);
  check(own.state.revision===body.revision,'Compatibility checks changed. Reload before continuing.',409);
  check(own.state.requests.length<MAX_REQUESTS,'Compatibility request history is full. Existing evidence is retained.',409);
  const selected={};
  for(const role of ROLES){
    const matches=rows.filter(item=>item.row.id===body.inputIds[role]);
    check(matches.length===1,'An original ZIP is unavailable, expired or belongs to another account.',409);
    const {row,legacy}=matches[0];admitMainInput(row,role,body.profile);
    const bytes=await (legacy?readTestPrivate:readPrivate)(env.BUILDS,'inputs',inputPin(row));
    const generation=await findMainGeneration(env,actor,row.zipSha256,time);
    check(same(generation,row.generation),'The original compiler receipt changed. Stage the unchanged original again.',409);
    const inspected=await inspectMainOriginal(bytes,generation,body.profile);
    admitMainInput({zipSha256:row.zipSha256,zipByteSize:bytes.length,...inspected},role,body.profile);
    check(same(Object.fromEntries(Object.entries(inspected).filter(([key])=>key!=='normalizedConfigSha256')),Object.fromEntries(Object.keys(inspected).filter(key=>key!=='normalizedConfigSha256').map(key=>[key,row[key]]))),'The staged original metadata changed.',409);
    selected[role]={...row,normalizedConfigSha256:inspected.normalizedConfigSha256,storage:legacy?'test':'main'};
  }
  check(selected.on.normalizedConfigSha256===selected.onRoundtrip.normalizedConfigSha256,'The reopened ON configuration differs from the original.');
  let generationSetId=null,snapshotRevision=null;
  if(allowed.generation===true){
    generationSetId=selected.on.generatedSetId;snapshotRevision=selected.on.snapshotRevision;
    const set=own.state.generationSets.find(item=>item.id===generationSetId&&item.actor===actor&&item.profile===body.profile&&item.status==='complete');
    check(set&&set.snapshotRevision===snapshotRevision&&active(set,time)&&ROLES.every(role=>selected[role].generatedSetId===generationSetId
      &&selected[role].snapshotRevision===snapshotRevision&&set.inputIds[role]===selected[role].id
      &&selected[role].generation.configRevision===snapshotRevision),'Candidate originals do not belong to one frozen generation set.',409);
  }
  const commit=await githubMainHead(fetcher);
  const identity=await sha256(encode({profile:body.profile,commit,inputs:Object.fromEntries(ROLES.map(role=>[role,selected[role].zipSha256]))}));
  check(!own.state.requests.some(row=>row.actor===actor&&row.identity===identity),'These exact originals already have a MAIN request. Reload the existing result.',409);
  const id=crypto.randomUUID(),expiresAt=Math.min(time+QA_TTL,...Object.values(selected).map(row=>row.expiresAt));
  const manifest={schemaVersion:1,kind:'tessera-main3414-native-inputs',requestId:id,origin:MAIN_ORIGIN,repository:MAIN_REPOSITORY,
    ref:'refs/heads/'+MAIN_BRANCH,workflowPath:MAIN_WORKFLOW_PATH,event:'workflow_dispatch',commit,createdAt:iso(time),expiresAt:iso(expiresAt),
    runtimeSha256:allowed.sha256,requestedCohort:'dual-mode',modeCoverage:{adx:true,prebid:true},profile:body.profile,generationSetId,snapshotRevision,
    inputs:Object.fromEntries(ROLES.map(role=>[role,manifestInput(selected[role])]))};
  const pin=await putPrivate(env.BUILDS,'manifests',encode(manifest));
  const row={id,identity,actor,profile:body.profile,commit,runtimeSha256:allowed.sha256,requestedCohort:'dual-mode',
    inputIds:structuredClone(body.inputIds),inputs:selected,manifestSha256:pin.sha256,manifestByteSize:pin.byteSize,
    createdAt:iso(time),expiresAt,status:'ready',results:{},proofs:{},proofIntents:{}};
  const state=await changeState(env.BUILDS,body.revision,latest=>{
    check(latest.requests.length<MAX_REQUESTS&&!latest.requests.some(item=>item.actor===actor&&item.identity===identity),
      'These originals already have a MAIN request. Reload status.',409);latest.requests.unshift(row);
  });
  return {request:requestSummary(qaRequest(state,id)),revision:state.revision};
}
export const mainQaRunnerPath=path=>new RegExp(`^/test-api/main-native-qa/runner/(${UUID.source.slice(1,-1)})/(claim|manifest|inputs/(on|off|onRoundtrip)|proof/(chromium|firefox|webkit)|results/(chromium|firefox|webkit))$`).test(path);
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
  const run=request.headers.get('x-tessera-run-id'),attempt=request.headers.get('x-tessera-run-attempt');check(RUN.test(run)&&MAIN_ATTEMPT.test(attempt)&&row.runId===run&&row.runAttempt===attempt,'Claim this exact compatibility request first.',409);
}
function verifiedRun(value,runId,runAttempt,commit){return value&&value.runId===runId&&value.runAttempt===runAttempt&&value.commit===commit
  && value.repository===MAIN_REPOSITORY&&value.workflowPath==='.github/workflows/'+MAIN_WORKFLOW
  && value.event==='workflow_dispatch'&&value.branch===MAIN_BRANCH&&value.observedStatus==='in_progress';}
async function verifyActualRun(runId,runAttempt,commit,fetcher,time){
  const value=await publicGithubJson('/actions/runs/'+runId,64*1024,fetcher);
  check(String(value?.id)===runId&&String(value.run_attempt)===runAttempt&&value.repository?.full_name===MAIN_REPOSITORY
    &&value.path===MAIN_WORKFLOW_PATH&&value.event==='workflow_dispatch'&&value.head_sha===commit
    &&value.head_branch===MAIN_BRANCH&&value.status==='in_progress','This GitHub run is not the approved MAIN workflow.',409);
  return {runId,runAttempt,commit,repository:MAIN_REPOSITORY,workflowPath:value.path,event:value.event,
    branch:value.head_branch,observedStatus:value.status,verifiedAt:iso(time)};
}
export async function mainNativeQaRunnerResponse(request,env,headers,{time=Date.now(),fetcher=fetch}={}) {
  await authenticateRunner(request,env);
  const u=new URL(request.url);check(!u.search,'Unknown private compatibility query.',404);
  const match=u.pathname.match(/^\/test-api\/main-native-qa\/runner\/([^/]+)\/(.+)$/);
  check(match&&UUID.test(match[1]),'Private compatibility request not found.',404);
  const [,id,operation]=match;
  if(operation==='claim'){
    check(request.method==='POST','Method not allowed.',405);
    const body=mainClaim(await jsonBody(request,['runId','runAttempt','commit','manifestSha256']));
    const pending=qaRequest((await readState(env.BUILDS)).state,id);
    check(active(pending,time),'The compatibility request expired.',409);
    check(body.commit===pending.commit&&body.manifestSha256===pending.manifestSha256,'Workflow source or manifest differs from the saved request.',409);
    let verification;
    if(pending.runId){check(pending.runId===body.runId&&pending.status==='running'
      && verifiedRun(pending.verifiedRun,body.runId,body.runAttempt,body.commit),'This request is already claimed or completed.',409);verification=pending.verifiedRun;}
    else{
      check(['ready'].includes(pending.status),'This request cannot be claimed.',409);
      verification=await verifyActualRun(body.runId,body.runAttempt,body.commit,fetcher,time);
    }
    const state=await changeState(env.BUILDS,undefined,latest=>{
      const row=qaRequest(latest,id);check(active(row,time),'The compatibility request expired.',409);
      check(body.commit===row.commit&&body.manifestSha256===row.manifestSha256,'Workflow source or manifest differs from the saved request.',409);
      if(row.runId){check(row.runId===body.runId&&row.status==='running'
        && verifiedRun(row.verifiedRun,body.runId,body.runAttempt,body.commit),'This request is already claimed or completed.',409);return false;}
      check(['ready'].includes(row.status),'This request cannot be claimed.',409);
      row.runId=body.runId;row.runAttempt=body.runAttempt;row.verifiedRun=verification;row.status='running';row.startedAt=iso(time);
    });
    const row=qaRequest(state,id);
    return response({requestId:id,manifestSha256:row.manifestSha256,runId:row.runId,runAttempt:row.runAttempt,commit:row.commit,status:row.status},headers);
  }
  const current=qaRequest((await readState(env.BUILDS)).state,id);claimed(current,request,time);
  if(operation==='manifest'&&request.method==='GET')return file(await readPrivate(env.BUILDS,'manifests',manifestPin(current)),headers,null,'application/json');
  const input=operation.match(/^inputs\/(on|off|onRoundtrip)$/);
  if(input&&request.method==='GET'){
    check(current.inputIds[input[1]],'This original ZIP role was not approved.',404);
    const row=current.inputs[input[1]];
    check(row.actor===current.actor,'This original ZIP role differs.',409);
    return file(await (row.storage==='test'?readTestPrivate:readPrivate)(env.BUILDS,'inputs',inputPin(row)),headers,`${input[1]}-original.zip`);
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
    const engine=report[1],body=mainResult(await jsonBody(request,['runId','runAttempt','commit','status','proof','receipt']),engine);
    check(body.runId===current.runId&&body.runAttempt===current.runAttempt&&body.receipt.profile===current.profile&&body.commit===current.commit&&body.receipt.manifestSha256===current.manifestSha256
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
export async function mainNativeQaResponse(request,env,actor,headers){
  const u=new URL(request.url),path=u.pathname;
  if(!['/main-native-qa','/main-native-qa.js'].includes(path)&&!path.startsWith('/test-api/main-native-qa/'))return null;
  check(!u.search,'Unknown MAIN compatibility query.',404);const email=actorEmail(actor);
  if(path==='/main-native-qa'&&request.method==='GET')return new Response(mainNativeQaPage,{headers:{...headers,'content-type':'text/html; charset=utf-8'}});
  if(path==='/main-native-qa.js'&&request.method==='GET')return new Response(mainNativeQaScript,{headers:{...headers,'content-type':'application/javascript; charset=utf-8'}});
  if(path==='/test-api/main-native-qa/state'&&request.method==='GET')return response(await mainQaState(env,email),headers);
  if(path==='/test-api/main-native-qa/inputs'&&request.method==='POST')return response(await stageMainOriginal(env,email,request),headers,201);
  if(path==='/test-api/main-native-qa/generate'&&request.method==='POST')return response(await generateMainOriginals(env,email,await jsonBody(request,['revision','profile','snapshotRevision','acknowledge']),{findGeneration:findMainGeneration,inspectOriginal:inspectMainOriginal}),headers,201);
  if(path==='/test-api/main-native-qa/requests'&&request.method==='POST')return response(await createMainQaRequest(env,email,await jsonBody(request,['revision','inputIds','profile','acknowledge'])),headers,202);
  const proof=path.match(/^\/test-api\/main-native-qa\/requests\/([^/]+)\/proof\/(chromium|firefox|webkit)$/);
  if(proof&&request.method==='GET'){
    const row=actorRequest((await readState(env.BUILDS)).state,proof[1],email),pin=row.proofs[proof[2]];
    check(pin,'Private MAIN evidence is not available yet.',404);
    return file(await readPrivate(env.BUILDS,'proofs',pin),headers,`main-native-qa-${proof[2]}-${row.id}.zip`);
  }
  check(false,'MAIN compatibility operation not found.',404);
}
