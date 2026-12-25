import '../../worker/runtime-canonical/install-test-workspace.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { mainNativeQaStore,NATIVE_QA_SECRET } from '../support/main-native-qa-store.mjs';
import worker from '../../worker/test-workspace/index.mjs';
import { TEST_EMAIL,TEST_PASSWORD } from '../support/test-workspace-store.mjs';
import { initializeTestSchema } from '../../worker/test-workspace/schema.mjs';
import { mainProfile,admitMainInput,mainInputIds,mainClaim,mainResult,normalizedMainConfig,mainGenerationInputs,assertMainCompilerSnapshot,MAIN_PROFILES,MAIN_ORIGIN,MAIN_BRANCH,MAIN_WORKFLOW_PATH,QA_TTL } from '../../worker/test-workspace/main-native-qa-contract.mjs';
import { mainQaState,createMainQaRequest,stageMainOriginal,findMainGeneration,mainNativeQaRunnerResponse } from '../../worker/test-workspace/main-native-qa.mjs';
import { readState,changeState,putPrivate } from '../../worker/test-workspace/main-native-qa-store.mjs';
import { generateMainOriginals,assertMainGenerationSnapshot } from '../../worker/test-workspace/main-native-qa-generation.mjs';
import { qaState } from '../../worker/test-workspace/native-qa.mjs';
import { sha256 } from '../../worker/runtime/prebid-artifact-check.mjs';

const time=Date.parse('2026-12-25T12:00:00Z'),commit='a'.repeat(40),runId='123456',runAttempt='1',profile='control3414';
const descriptor=MAIN_PROFILES[profile];
const post=(path,body,headers={})=>new Request(MAIN_ORIGIN+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
async function fixture(){const f=mainNativeQaStore();await initializeTestSchema(f.env.DB,TEST_EMAIL);return f;}
function admitted(role){return {id:crypto.randomUUID(),actor:TEST_EMAIL,zipSha256:descriptor.originals[role].sha256,zipByteSize:descriptor.originals[role].byteSize,
  runtime:{runtimeId:descriptor.runtimeId,runtimeVersion:descriptor.version,runtimeSha256:descriptor.sha256},generation:{runtimeSha256:descriptor.sha256},
  mode:{requestedPrebid:role!=='off',effectivePrebid:role!=='off'},prebidBuild:role==='off'?null:{sha256:descriptor.sdkSha256,byteSize:descriptor.sdkByteSize,version:descriptor.sdkVersion},
  nativeBootstrap:role==='off'?null:{sha256:descriptor.sdkSha256,byteSize:descriptor.sdkByteSize,integrity:descriptor.sdkIntegrity}};}
function actualRun(patch={},calls=[]){return async(url,options)=>{calls.push({url,options});return new Response(JSON.stringify({id:Number(runId),run_attempt:Number(runAttempt),repository:{full_name:'Mbaucal/prebid-professor'},
  path:MAIN_WORKFLOW_PATH,event:'workflow_dispatch',head_sha:commit,head_branch:MAIN_BRANCH,status:'in_progress',...patch}));};}
async function ready(f,patch={}){const manifest=await putPrivate(f.env.BUILDS,'manifests',new TextEncoder().encode('{"synthetic":"private manifest"}'));
  const row={id:crypto.randomUUID(),actor:TEST_EMAIL,profile,identity:'b'.repeat(64),commit,manifestSha256:manifest.sha256,manifestByteSize:manifest.byteSize,
    runtimeSha256:descriptor.sha256,requestedCohort:'dual-mode',createdAt:new Date(time).toISOString(),expiresAt:time+QA_TTL,status:'ready',inputIds:{},inputs:{},proofs:{},proofIntents:{},results:{},...patch};
  await changeState(f.env.BUILDS,undefined,state=>state.requests.push(row));return row;}
async function runner(f,row,operation,body,{fetcher=actualRun(),attempt=runAttempt,run=runId,secret=NATIVE_QA_SECRET,headers={}}={}){const h={authorization:'Bearer '+secret,'x-tessera-run-id':run,'x-tessera-run-attempt':attempt,...headers};
  return mainNativeQaRunnerResponse(body===undefined?new Request(MAIN_ORIGIN+'/test-api/main-native-qa/runner/'+row.id+'/'+operation,{headers:h}):post('/test-api/main-native-qa/runner/'+row.id+'/'+operation,body,h),f.env,{}, {time,fetcher});}
const claim=(f,row,extra={},options)=>runner(f,row,'claim',{runId,runAttempt,commit,manifestSha256:row.manifestSha256,...extra},options);
function result(row,engine,proof){return {runId,runAttempt,commit,status:'pass',proof,receipt:{engine,manifestSha256:row.manifestSha256,runtimeSha256:descriptor.sha256,requestedCohort:'dual-mode',
  commandsPlanned:2,commandsAttempted:2,commandsPassed:2,casesTotal:60,casesPassed:60,profile,runId,runAttempt}};}

test('MAIN admits only explicit named source/private SDK/original triplets',()=>{
  for(const role of ['on','off','onRoundtrip'])assert.equal(admitMainInput(admitted(role),role,profile).zipSha256,descriptor.originals[role].sha256);
  for(const name of ['constructor','__proto__','future',''])assert.throws(()=>mainProfile(name),/explicitly reviewed/);
  for(const [role,patch] of [['on',{zipSha256:'f'.repeat(64)}],['off',{mode:{requestedPrebid:true,effectivePrebid:false}}],['on',{nativeBootstrap:{sha256:descriptor.sdkSha256,byteSize:descriptor.sdkByteSize,integrity:'forged'}}],['off',{prebidBuild:{}}]])assert.throws(()=>admitMainInput({...admitted(role),...patch},role,profile));
  const ids={on:crypto.randomUUID(),off:crypto.randomUUID(),onRoundtrip:crypto.randomUUID()};assert.equal(mainInputIds(ids),ids);assert.throws(()=>mainInputIds({...ids,onRoundtrip:ids.on}));
  assert.throws(()=>mainClaim({runId,runAttempt:'0',commit,manifestSha256:'b'.repeat(64)}));
});
test('MAIN connection does not depend on or alter legacy TEST dispatch authority',async()=>{const f=await fixture();try{
  assert.equal(f.env.TEST_GITHUB_ACTIONS_TOKEN,undefined);assert.equal((await mainQaState(f.env,TEST_EMAIL,{time})).connected,true);
  assert.equal((await qaState(f.env,TEST_EMAIL)).connected,false);assert.equal(f.qaPuts.length,0);
  await assert.rejects(generateMainOriginals(f.env,TEST_EMAIL,{revision:0,profile,snapshotRevision:'b'.repeat(64),acknowledge:true}),/unchanged prepared originals/);
}finally{f.close();}});
test('unknown raw inputs and foreign/expired staged IDs cannot become MAIN requests',async()=>{const f=await fixture();try{
  const before=f.sqlite.prepare('SELECT * FROM publisher_configs ORDER BY id').all();
  await assert.rejects(stageMainOriginal(f.env,TEST_EMAIL,new Request(MAIN_ORIGIN+'/test-api/main-native-qa/inputs',{method:'POST',headers:{'content-type':'application/zip','x-tessera-native-qa':'original-zip',
    'x-tessera-main-qa-profile':profile,'x-tessera-zip-sha256':'f'.repeat(64),'x-tessera-native-qa-revision':'0'},body:new Uint8Array([1,2])}),{time}),/reviewed MAIN cohort/);
  const inputIds=Object.fromEntries(['on','off','onRoundtrip'].map(role=>[role,crypto.randomUUID()]));
  await assert.rejects(createMainQaRequest(f.env,TEST_EMAIL,{revision:0,inputIds,profile,acknowledge:true},{time}),/unavailable, expired or belongs/);
  assert.equal(f.qaPuts.length,0);assert.deepEqual(f.sqlite.prepare('SELECT * FROM publisher_configs ORDER BY id').all(),before);
}finally{f.close();}});
test('actual run is independently checked at fixed PUBLIC metadata URL with no credential relay',async()=>{const f=await fixture();try{
  const row=await ready(f),calls=[];const response=await claim(f,row,{}, {fetcher:actualRun({},calls)});assert.equal(response.status,200);
  assert.deepEqual(await response.json(),{requestId:row.id,manifestSha256:row.manifestSha256,runId,runAttempt,commit,status:'running'});
  assert.equal(calls.length,1);assert.equal(calls[0].url,'https://api.github.com/repos/Mbaucal/prebid-professor/actions/runs/'+runId);
  assert.equal(calls[0].options.redirect,'error');assert.equal(calls[0].options.method,'GET');assert(!Object.keys(calls[0].options.headers).some(k=>k.toLowerCase()==='authorization'));
  assert.equal((await runner(f,row,'manifest')).status,200);
  await assert.rejects(runner(f,row,'manifest',undefined,{attempt:'2'}),/Claim this exact/);
  await assert.rejects(claim(f,row,{runAttempt:'2'}),/already claimed/);
  await assert.rejects(claim(f,row,{runId:'999'}),/already claimed/);
  await assert.rejects(runner(f,row,'manifest',undefined,{secret:'wrong'}),/authorization required/);
}finally{f.close();}});
test('wrong actual repository/workflow/event/source/ref/status/attempt never claims private input',async()=>{
  const patches=[{id:999},{run_attempt:2},{repository:{full_name:'other/repo'}},{path:'.github/workflows/other.yml'},{event:'pull_request'},
    {head_sha:'b'.repeat(40)},{head_branch:'feature/isolated-runtime-workspace-v1'},{status:'completed'}];
  for(const patch of patches){const f=await fixture();try{const row=await ready(f);await assert.rejects(claim(f,row,{}, {fetcher:actualRun(patch)}),/not the approved MAIN/);
    assert.equal((await readState(f.env.BUILDS)).state.requests[0].status,'ready');await assert.rejects(runner(f,row,'manifest'),/Claim this exact/);
  }finally{f.close();}}
});
test('metadata transport, status, redirect, size and UTF8 failures fail closed without token fallback',async()=>{
  const factories=[()=>{throw Error('offline');},()=>new Response('{}',{status:401}),()=>new Response('{}',{status:403}),()=>new Response('{}',{status:429}),
    ()=>new Response('not JSON'),()=>new Response(new Uint8Array([255])),()=>new Response('x'.repeat(65537)),()=>{const r=new Response('{}');Object.defineProperty(r,'redirected',{value:true});return r;}];
  for(const factory of factories){const f=await fixture();try{const row=await ready(f);let calls=0;await assert.rejects(claim(f,row,{}, {fetcher:async()=>{calls++;return factory();}}),/could not be verified/);
    assert.equal(calls,1);assert.equal((await readState(f.env.BUILDS)).state.requests[0].status,'ready');
  }finally{f.close();}}
});
test('proof intents and scalar results are immutable and bound to one run attempt',async()=>{const f=await fixture();try{
  const row=await ready(f);await claim(f,row);const bytes=new Uint8Array([80,75,1,2]),proof={sha256:await sha256(bytes),byteSize:bytes.length};
  for(const engine of ['chromium','firefox','webkit']){
    const request=new Request(MAIN_ORIGIN+'/test-api/main-native-qa/runner/'+row.id+'/proof/'+engine,{method:'POST',headers:{authorization:'Bearer '+NATIVE_QA_SECRET,'x-tessera-run-id':runId,'x-tessera-run-attempt':runAttempt,'content-type':'application/zip','x-tessera-proof-sha256':proof.sha256},body:bytes});
    assert.equal((await mainNativeQaRunnerResponse(request,f.env,{}, {time})).status,200);
    const value=result(row,engine,proof);assert.equal(mainResult(value,engine).receipt.casesTotal,60);
    assert.throws(()=>mainResult({...value,receipt:{...value.receipt,casesTotal:68,casesPassed:68}},engine),/Incomplete/);
    assert.throws(()=>mainResult({...value,receipt:{...value.receipt,rawConfig:'private'}},engine));
    assert.throws(()=>mainResult({...value,receipt:{...value.receipt,casesTotal:59,casesPassed:59}},engine),/Incomplete/);
    await assert.rejects(runner(f,row,'results/'+engine,{...value,runAttempt:'2',receipt:{...value.receipt,runAttempt:'2'}}),/another compatibility/);
    assert.equal((await runner(f,row,'results/'+engine,value)).status,200);
  }
  assert.equal((await readState(f.env.BUILDS)).state.requests[0].status,'pass');await assert.rejects(claim(f,row),/already claimed/);
  assert(f.qaPuts.every(key=>key.startsWith('main-native-qa/v1/')));assert.equal(f.log.puts.length,0);
}finally{f.close();}});
test('fresh generation snapshot guard fixes isolated scope and reviewed inventory/revision',()=>{
  const pin={unitCount:20,mapCount:6,snapshotRevision:'a'.repeat(64)},saved={site:{id:'test-site'},units:Array(20).fill({}),maps:Array(6).fill({}),prebidBuilds:[{}]};
  assert.doesNotThrow(()=>assertMainGenerationSnapshot(saved,pin,'a'.repeat(64)));
  for(const invalid of [{...saved,site:{id:'publisher'}},{...saved,units:[]},{...saved,maps:[]},{...saved,prebidBuilds:[]}])assert.throws(()=>assertMainGenerationSnapshot(invalid,pin,'a'.repeat(64)),/inventory changed/);
  assert.throws(()=>assertMainGenerationSnapshot(saved,pin,'b'.repeat(64)),/reviewed revision/);
});

test('roundtrip normalization removes only the four generator identity fields',()=>{
  const config={runtime:{version:'changed'},core:{generatorProfileId:'changed',buildVersion:'changed',targeting:{articleTags:['news']}},options:{buildTimestamp:'changed',lazy:{fetchPercent:500}},other:{enabled:true}};
  assert.deepEqual(normalizedMainConfig(config),{core:{targeting:{articleTags:['news']}},options:{lazy:{fetchPercent:500}},other:{enabled:true}});
  assert.equal(config.options.buildTimestamp,'changed');
  assert.notDeepEqual(normalizedMainConfig(config),normalizedMainConfig({...config,other:{enabled:false}}));
  assert.throws(()=>assertMainGenerationSnapshot({site:{id:'test-site'},units:[],maps:[],prebidBuilds:[{}]},{unitCount:0,mapCount:0},'a'.repeat(64)),/reviewed revision/);
});
test('MAIN operator routes retain TEST-only session and same-origin boundaries',async()=>{const f=await fixture();try{
  const login=await worker.fetch(new Request(MAIN_ORIGIN+'/api/auth/login',{method:'POST',headers:{origin:MAIN_ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env);
  assert.equal(login.status,303);const cookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await worker.fetch(new Request(MAIN_ORIGIN+'/main-native-qa'),f.env)).status,303);
  const page=await worker.fetch(new Request(MAIN_ORIGIN+'/main-native-qa',{headers:{cookie}}),f.env);assert.equal(page.status,200);assert((await page.text()).includes('MAIN browser checks'));
  for(const headers of [{cookie},{cookie,origin:'https://foreign.example.invalid'},{origin:MAIN_ORIGIN}]){
    const response=await worker.fetch(post('/test-api/main-native-qa/requests',{revision:0,inputIds:{},profile,acknowledge:true},headers),f.env);assert([401,403].includes(response.status));
  }
  assert.equal((await worker.fetch(new Request('https://prebid-professor.mbaucal.workers.dev/test-api/main-native-qa/state',{headers:{cookie}}),f.env)).status,404);
  assert.equal(f.qaPuts.length,0);assert.equal(f.log.puts.length,0);
}finally{f.close();}});

test('new candidate receipts distinguish the fixed saved revision from exact compiler inputs',()=>{
  const source='456b3c37ec74d917254b534143aecfafc1fe4d893f682a1d0516110d843e2ac7',base='b'.repeat(64),effectiveOn='c'.repeat(64),effectiveOff='d'.repeat(64);
  const candidate={generation:true,sha256:source,snapshotRevision:base};
  const inputs=[{kind:'configuration-snapshot',sha256:base},{kind:'runtime-source',sha256:source},{kind:'compiler-snapshot',sha256:effectiveOn}];
  assert.deepEqual(mainGenerationInputs(inputs,candidate),{configRevision:base,runtimeSha256:source,compilerSnapshotSha256:effectiveOn});
  assert.doesNotThrow(()=>assertMainCompilerSnapshot({configHash:effectiveOn},{configRevision:base,compilerSnapshotSha256:effectiveOn},candidate));
  assert.throws(()=>assertMainCompilerSnapshot({configHash:effectiveOff},{configRevision:base,compilerSnapshotSha256:effectiveOn},candidate),/effective compiler snapshot/);
  assert.throws(()=>assertMainCompilerSnapshot({configHash:effectiveOn},{configRevision:effectiveOff,compilerSnapshotSha256:effectiveOn},candidate),/effective compiler snapshot/);
  for(const invalid of [inputs.slice(0,2),[...inputs,{kind:'unknown',sha256:base}],inputs.map(row=>row.kind==='compiler-snapshot'?{...row,sha256:'bad'}:row),
    inputs.map(row=>row.kind==='compiler-snapshot'?{kind:'configuration-snapshot',sha256:effectiveOn}:row),inputs.map(row=>row.kind==='configuration-snapshot'?{...row,sha256:effectiveOff}:row)]){
    assert.equal(mainGenerationInputs(invalid,candidate),null);
  }
  const control=MAIN_PROFILES.control3414,old=[{kind:'configuration-snapshot',sha256:base},{kind:'runtime-source',sha256:control.sha256}];
  assert.deepEqual(mainGenerationInputs(old,control),{configRevision:base,runtimeSha256:control.sha256});
  assert.equal(mainGenerationInputs([...old,{kind:'compiler-snapshot',sha256:effectiveOn}],control),null);
  assert.throws(()=>assertMainCompilerSnapshot({configHash:base},{compilerSnapshotSha256:base},control),/effective compiler snapshot/);
});
