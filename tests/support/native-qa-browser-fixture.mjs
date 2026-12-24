/** Local TEST admin UI fixture. No sockets, hosted credentials or live demand. */
import '../../worker/runtime-canonical/install-test-workspace.mjs';
import { createInterface } from 'node:readline';
import { zipSync } from 'fflate';
import worker from '../../worker/test-workspace/index.mjs';
import { nativeQaStore,NATIVE_QA_SECRET } from './native-qa-store.mjs';
import { TEST_EMAIL,TEST_PASSWORD } from './test-workspace-store.mjs';
import { initializeTestSchema } from '../../worker/test-workspace/schema.mjs';
import { runtime3413QaSnapshots } from '../../scripts/prepare-runtime3413-qa.mjs';
import { descriptor } from '../../.generated/runtime-3413-manifest.mjs';
import { createArtifactBuilder3413 } from '../../worker/runtime-3413/artifact-candidate.mjs';
import { pinRuntime } from '../../worker/runtime/version-pin.mjs';
import { checkedPrebid341 } from './runtime341-native-fixture.mjs';
import { QA_ORIGIN,QA_BRANCH,QA_SOURCE } from '../../worker/test-workspace/native-qa-contract.mjs';
import { sha256 } from '../../worker/runtime/prebid-artifact-check.mjs';
import { readState } from '../../worker/test-workspace/native-qa-store.mjs';
import { nativeQaRunnerResponse } from '../../worker/test-workspace/native-qa.mjs';

const f=nativeQaStore(),head='a'.repeat(40),runId='123456';
await initializeTestSchema(f.env.DB,TEST_EMAIL);
const originals={};
for(const enabled of [true,false]){
  const snapshot=structuredClone(runtime3413QaSnapshots().find(row=>row.key==='lazy-'+(enabled?'on':'off')).snapshot);
  snapshot.site={...snapshot.site,id:'test-site'};
  const candidate=await createArtifactBuilder3413(descriptor)({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261224_130000',
    prebid:enabled?(await checkedPrebid341(snapshot)).prebid:null,countryTarget:'test'});
  const raw=zipSync(candidate.files,{level:0}),hash=await sha256(raw),id=crypto.randomUUID();
  const details={schemaVersion:1,attemptId:id,artifactId:'candidate-'+hash,contentSha256:hash,hashKind:'zip-sha256',disposition:'generated',
    operation:'minify-builtin-candidate-download',selectedExecutor:{schemaVersion:1,name:'terser-compatible-security'},actualExecutor:{name:'terser-compatible-security'},
    inputs:[{kind:'configuration-snapshot',sha256:(enabled?'b':'c').repeat(64)},{kind:'runtime-source',sha256:QA_SOURCE}],producerClaim:'current-attempt-only'};
  f.sqlite.prepare('INSERT INTO audit_log(id,actor,action,publisher_id,entity_type,entity_id,details_json,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id,TEST_EMAIL,'compiler.generation.receipt','test-site','artifact','candidate-'+hash,JSON.stringify(details),new Date().toISOString());
  originals[enabled?'on':'off']=Buffer.from(raw).toString('base64');
}
const before=JSON.stringify(f.sqlite.prepare('SELECT * FROM publisher_configs ORDER BY id').all());
let githubCalls=0;
globalThis.fetch=async(url,options)=>{
  if(url===`https://api.github.com/repos/Mbaucal/prebid-professor/git/ref/heads/${QA_BRANCH}`&&!options.method)return new Response(JSON.stringify({ref:'refs/heads/'+QA_BRANCH,object:{type:'commit',sha:head}}));
  if(url==='https://api.github.com/repos/Mbaucal/prebid-professor/actions/workflows/test-workspace.yml/dispatches'&&options.method==='POST'){githubCalls++;return new Response(null,{status:204});}
  if(url==='https://api.github.com/repos/Mbaucal/prebid-professor/actions/runs/'+runId&&!options.method)return new Response(JSON.stringify({id:Number(runId),repository:{full_name:'Mbaucal/prebid-professor'},path:'.github/workflows/test-workspace.yml',event:'workflow_dispatch',head_sha:head,head_branch:QA_BRANCH,status:'in_progress'}));
  throw Error('External fixture request blocked');
};
async function complete(){
  const row=(await readState(f.env.BUILDS)).state.requests[0];if(!row)throw Error('Missing fixture QA request');
  const call=(suffix,body,headers={})=>nativeQaRunnerResponse(new Request(QA_ORIGIN+'/test-api/native-qa/runner/'+row.id+'/'+suffix,{method:'POST',headers:{authorization:'Bearer '+NATIVE_QA_SECRET,'x-tessera-run-id':runId,'content-type':'application/json',...headers},body:body instanceof Uint8Array?body:JSON.stringify(body)}),f.env,{});
  await call('claim',{runId,commit:head,manifestSha256:row.manifestSha256});
  for(const engine of ['chromium','firefox','webkit']){
    const proof=zipSync({'receipt.json':new TextEncoder().encode(JSON.stringify({scope:'Synthetic admin UI result only',engine}))});
    const hash=await sha256(proof);await call('proof/'+engine,proof,{'content-type':'application/zip','x-tessera-proof-sha256':hash});
    const failed=engine==='firefox';
    await call('results/'+engine,{runId,commit:head,status:failed?'fail':'pass',proof:{sha256:hash,byteSize:proof.length},
      receipt:{engine,manifestSha256:row.manifestSha256,runtimeSha256:QA_SOURCE,requestedCohort:row.requestedCohort,commandsPlanned:2,commandsAttempted:2,commandsPassed:failed?1:2,casesTotal:6,casesPassed:failed?5:6}});
  }
}
console.log(JSON.stringify({ready:true,origin:QA_ORIGIN,email:TEST_EMAIL,password:TEST_PASSWORD}));
for await(const line of createInterface({input:process.stdin})){
  try{
    const item=JSON.parse(line);
    if(item.op==='fixtures'){console.log(JSON.stringify(originals));continue;}
    if(item.op==='complete'){await complete();console.log(JSON.stringify({complete:true,scope:'Synthetic TEST admin results; no native ad execution'}));continue;}
    if(item.op==='metrics'){console.log(JSON.stringify({githubCalls,qaPuts:f.qaPuts.length,publisherWrites:before!==JSON.stringify(f.sqlite.prepare('SELECT * FROM publisher_configs ORDER BY id').all()),legacyPuts:f.log.puts.length}));continue;}
    const request=new Request(QA_ORIGIN+item.path,{method:item.method||'GET',headers:item.headers||{},
      ...(item.bodyBase64?{body:Buffer.from(item.bodyBase64,'base64')}:{})});
    const response=await worker.fetch(request,f.env);
    console.log(JSON.stringify({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer()).toString('base64')}));
  }catch{console.log(JSON.stringify({fixtureError:'Local synthetic fixture request failed'}));}
}
f.close();
