import '../../worker/runtime-canonical/install-test-workspace.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { zipSync,unzipSync,Zip,ZipPassThrough } from 'fflate';
import worker from '../../worker/test-workspace/index.mjs';
import { stageOriginal,createQaRequest,nativeQaRunnerResponse,findGeneration,nativeQaResponse } from '../../worker/test-workspace/native-qa.mjs';
import { QA_ORIGIN,QA_BRANCH,QA_SOURCE,QA_PROFILES,QA_TTL,MAX_ZIP,MAX_MEMBER,MAX_INPUTS,MAX_REQUESTS,result,profile } from '../../worker/test-workspace/native-qa-contract.mjs';
import { readState,changeState,putPrivate,QA_STATE } from '../../worker/test-workspace/native-qa-store.mjs';
import { nativeQaStore,NATIVE_QA_SECRET } from '../support/native-qa-store.mjs';
import { TEST_EMAIL,TEST_PASSWORD } from '../support/test-workspace-store.mjs';
import { initializeTestSchema } from '../../worker/test-workspace/schema.mjs';
import { runtime3413QaSnapshots } from '../../scripts/prepare-runtime3413-qa.mjs';
import { descriptor } from '../../.generated/runtime-3413-manifest.mjs';
import { createArtifactBuilder3413 } from '../../worker/runtime-3413/artifact-candidate.mjs';
import { pinRuntime } from '../../worker/runtime/version-pin.mjs';
import { checkedPrebid341 } from '../support/runtime341-native-fixture.mjs';
import { sha256 } from '../../worker/runtime/prebid-artifact-check.mjs';

const actor={email:TEST_EMAIL},head='a'.repeat(40),runId='123456';
const fixtureTime=Date.parse('2026-12-24T13:00:00.000Z');
const post=(path,value,headers={})=>new Request(QA_ORIGIN+path,{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(value)});
const cases=new Map();
async function original(enabled){
  if(cases.has(enabled))return cases.get(enabled);
  const snapshot=structuredClone(runtime3413QaSnapshots().find(row=>row.key==='lazy-'+(enabled?'on':'off')).snapshot);
  snapshot.site={...snapshot.site,id:'test-site'};
  const candidate=await createArtifactBuilder3413(descriptor)({snapshot,pin:pinRuntime(descriptor,{allowPreview:true}),buildTimestamp:'20261224_130000',
    prebid:enabled?(await checkedPrebid341(snapshot)).prebid:null,countryTarget:'test'});
  const bytes=zipSync(candidate.files,{level:0});cases.set(enabled,bytes);return bytes;
}
async function receipt(f,bytes,{owner=TEST_EMAIL,time=fixtureTime,source=QA_SOURCE,config='b'.repeat(64),patch={}}={}){
  const hash=await sha256(bytes),id=crypto.randomUUID();
  const value={schemaVersion:1,attemptId:id,artifactId:'candidate-'+hash,contentSha256:hash,hashKind:'zip-sha256',disposition:'generated',
    operation:'minify-builtin-candidate-download',selectedExecutor:{schemaVersion:1,name:'terser-compatible-security'},actualExecutor:{name:'terser-compatible-security'},
    inputs:[{kind:'configuration-snapshot',sha256:config},{kind:'runtime-source',sha256:source}],producerClaim:'current-attempt-only',...patch};
  f.sqlite.prepare('INSERT INTO audit_log(id,actor,action,publisher_id,entity_type,entity_id,details_json,created_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id,owner,'compiler.generation.receipt','test-site','artifact','candidate-'+hash,JSON.stringify(value),new Date(time).toISOString());
  return hash;
}
async function fixture(){const f=nativeQaStore();await initializeTestSchema(f.env.DB,TEST_EMAIL);return f;}
async function stage(f,bytes,{owner=TEST_EMAIL,time=fixtureTime,rev,checksum}={}){
  const revision=rev??(await readState(f.env.BUILDS)).state.revision;
  return stageOriginal(f.env,owner,new Request(QA_ORIGIN+'/test-api/native-qa/inputs',{method:'POST',headers:{'content-type':'application/zip',
    'x-tessera-native-qa':'original-zip','x-tessera-zip-sha256':checksum??await sha256(bytes),'x-tessera-native-qa-revision':String(revision)},body:bytes}),{time});
}
function github(calls=[],{status=204,lost=false,commit=head}={}){return async(url,options)=>{
  calls.push({url,options});if(!options.method)return new Response(JSON.stringify({ref:'refs/heads/'+QA_BRANCH,object:{type:'commit',sha:commit}}));
  if(lost)throw Error('Synthetic dispatch response loss');return new Response(null,{status});
};}
function actualRun(patch={},calls=[]){return async(url,options)=>{
  calls.push({url,options});
  return new Response(JSON.stringify({id:Number(runId),repository:{full_name:'Mbaucal/prebid-professor'},path:'.github/workflows/test-workspace.yml',
    event:'workflow_dispatch',head_sha:head,head_branch:QA_BRANCH,status:'in_progress',...patch}));
};}
async function requestFixture(f,{fetcher=github(),time=fixtureTime}={}){
  const on=await original(true),off=await original(false);await receipt(f,on,{config:'b'.repeat(64)});await receipt(f,off,{config:'c'.repeat(64)});
  const first=await stage(f,on),second=await stage(f,off);
  const r=await createQaRequest(f.env,TEST_EMAIL,{revision:second.revision,inputIds:{on:first.input.id,off:second.input.id},acknowledge:true},{time,fetcher});
  return r.request;
}
async function runner(f,row,operation,body,{time=fixtureTime,run=runId,secret=NATIVE_QA_SECRET,headers={},fetcher=actualRun()}={}){
  const path='/test-api/native-qa/runner/'+row.id+'/'+operation;
  const request=body===undefined?new Request(QA_ORIGIN+path,{headers:{authorization:'Bearer '+secret,'x-tessera-run-id':run,...headers}})
    :post(path,body,{authorization:'Bearer '+secret,'x-tessera-run-id':run,...headers});
  return nativeQaRunnerResponse(request,f.env,{}, {time,fetcher});
}
async function claim(f,row,extra={},options){return (await runner(f,row,'claim',{runId,commit:head,manifestSha256:row.manifestSha256,...extra},options)).json();}

test('only explicit reviewed pins are admitted; future registry entries grant no input access',()=>{
  assert.equal(QA_PROFILES[descriptor.id].sha256,QA_SOURCE);assert.equal(profile(pinRuntime(descriptor,{allowPreview:true})).sha256,QA_SOURCE);
  assert.equal(profile({runtimeId:'ad-runtime-3.41.4',runtimeVersion:'3.41.4',runtimeSha256:'443c5fe1c87ae1931cbf14d4af25b4e59d66d38558de6fe58e7782902be1f2a8'}).purpose,'candidate');
  for(const pin of [{},{runtimeId:'constructor'},{runtimeId:'__proto__'},
    {runtimeId:'ad-runtime-9.99.0',runtimeVersion:'9.99.0',runtimeSha256:'d'.repeat(64)},
    {runtimeId:'ad-runtime-3.41.4',runtimeVersion:'3.41.4',runtimeSha256:'d'.repeat(64)},
    {runtimeId:descriptor.id,runtimeVersion:descriptor.version,runtimeSha256:'d'.repeat(64)}])assert.throws(()=>profile(pin),/reviewed TEST profile/);
});
test('original ON/OFF staging requires exact raw ZIP provenance and preserves every existing record',async()=>{
  const f=await fixture();try{
    const bytes=await original(false),before=f.sqlite.prepare('SELECT * FROM publisher_configs ORDER BY id').all(),old=[...f.objects.entries()];
    await assert.rejects(stage(f,bytes),/no matching recent compiler receipt/);assert.equal(f.qaPuts.length,0);
    await receipt(f,bytes);
    const first=await stage(f,bytes);assert.equal(first.input.effectivePrebid,false);assert.equal(first.revision,1);
    assert.equal(first.input.zipSha256,await sha256(bytes));
    assert.deepEqual((await stage(f,bytes)).input,first.input);assert.equal((await readState(f.env.BUILDS)).state.inputs.length,1);
    await assert.rejects(stage(f,bytes,{owner:'other@example.invalid'}),/no matching recent compiler receipt/);
    await assert.rejects(stage(f,bytes,{checksum:'f'.repeat(64)}),/checksum differs/);
    await assert.rejects(stage(f,bytes,{rev:0}),/changed/);
    assert.deepEqual(f.sqlite.prepare('SELECT * FROM publisher_configs ORDER BY id').all(),before);assert.deepEqual([...f.objects.entries()],old);
    assert(f.qaPuts.every(key=>key.startsWith('test-native-qa/v1/')));assert.equal(f.log.puts.length,0);
  }finally{f.close();}
});
test('compiler receipt validation rejects expired, future, foreign source and non-generation attempts',async()=>{
  for(const patch of [{time:fixtureTime-8*24*3600000},{time:fixtureTime+60000},{source:'e'.repeat(64)},
    {patch:{operation:'minify-builtin-test-draft'}},{patch:{hashKind:'candidate-inventory-sha256'}},{patch:{producerClaim:'old-producer'}},
    {patch:{actualExecutor:null}},{patch:{actualExecutor:'untrusted'}},{patch:{inputs:{}}},{patch:{inputs:null}},
    {owner:'other@example.invalid'}]){
    const f=await fixture();try{const bytes=await original(false);await receipt(f,bytes,patch);await assert.rejects(stage(f,bytes),/no matching recent compiler receipt/);assert.equal(f.qaPuts.length,0);}finally{f.close();}
  }
});
test('bounded uploads reject wrong content type, checksum, oversized headers and original member tampering',async()=>{
  const f=await fixture();try{
    const bytes=await original(false);await receipt(f,bytes);
    const bad=unzipSync(bytes);bad['ads.js']=new TextEncoder().encode('void 0;');const tampered=zipSync(bad);await receipt(f,tampered);
    await assert.rejects(stage(f,tampered),/checksum mismatch/);
    const bomb=zipSync({'manifest.json':new Uint8Array(MAX_MEMBER+1)});await receipt(f,bomb);
    await assert.rejects(stage(f,bomb),/Expanded original ZIP exceeds/);
    const nested=zipSync({'../ads.js':new Uint8Array([1])});await receipt(f,nested);await assert.rejects(stage(f,nested),/Unexpected or duplicate/);
    const duplicate=[];const zip=new Zip((error,chunk)=>{assert.ifError(error);duplicate.push(chunk);});
    for(let i=0;i<2;i++){const member=new ZipPassThrough('manifest.json');zip.add(member);member.push(new Uint8Array([123,125]),true);}zip.end();
    const doubled=Uint8Array.from(Buffer.concat(duplicate.map(row=>Buffer.from(row))));await receipt(f,doubled);await assert.rejects(stage(f,doubled),/Unexpected or duplicate/);
    await assert.rejects(stageOriginal(f.env,TEST_EMAIL,new Request(QA_ORIGIN+'/test-api/native-qa/inputs',{method:'POST',headers:{'content-type':'text/plain'},body:bytes}),{time:fixtureTime}),/original TEST ZIP/);
    await assert.rejects(stageOriginal(f.env,TEST_EMAIL,new Request(QA_ORIGIN+'/test-api/native-qa/inputs',{method:'POST',headers:{'content-type':'application/zip','x-tessera-native-qa':'original-zip','x-tessera-zip-sha256':await sha256(bytes),'x-tessera-native-qa-revision':'0','content-length':String(MAX_ZIP+1)},body:bytes}),{time:fixtureTime}),/exceeds its limit/);
    assert.equal(f.qaPuts.length,0);
  }finally{f.close();}
});
test('paired historical revisions remain valid after editor changes; requests dispatch only exact private metadata',async()=>{
  const f=await fixture(),calls=[];try{
    const row=await requestFixture(f,{fetcher:github(calls)});assert.equal(row.status,'queued');
    const state=(await readState(f.env.BUILDS)).state,stored=state.requests[0];
    assert.equal(state.inputs.length,2);assert.notEqual(state.inputs[0].generation.configRevision,state.inputs[1].generation.configRevision);
    assert.equal(calls.length,2);const sent=JSON.parse(calls[1].options.body);
    assert.equal(calls[0].url,'https://api.github.com/repos/Mbaucal/prebid-professor/git/ref/heads/'+QA_BRANCH);
    assert.equal(calls[0].options.redirect,'manual');assert(calls[0].options.signal instanceof AbortSignal);
    assert.equal(calls[0].options.headers.Authorization,'Bearer '+f.env.TEST_GITHUB_ACTIONS_TOKEN);
    assert.equal(calls[1].url,'https://api.github.com/repos/Mbaucal/prebid-professor/actions/workflows/test-workspace.yml/dispatches');
    assert.equal(calls[1].options.headers.Authorization,calls[0].options.headers.Authorization);
    assert.equal(sent.ref,QA_BRANCH);assert.deepEqual(Object.keys(sent.inputs).sort(),['expected_sha','native_qa_manifest_sha256','native_qa_request_id']);
    assert.equal(sent.inputs.expected_sha,head);assert.equal(sent.inputs.native_qa_request_id,row.id);assert.equal(sent.inputs.native_qa_manifest_sha256,row.manifestSha256);
    assert(!JSON.stringify(sent).includes('prebid'));assert(!JSON.stringify(state).includes(NATIVE_QA_SECRET));
    assert(!JSON.stringify(state).includes(f.env.TEST_GITHUB_ACTIONS_TOKEN));assert(!JSON.stringify(row).includes(f.env.TEST_GITHUB_ACTIONS_TOKEN));
    assert.equal(stored.commit,head);assert.equal(stored.runtimeSha256,QA_SOURCE);
    assert.equal(f.log.puts.length,0);assert(!f.qaPuts.some(key=>key.includes('test-deployments')));
    const claimed=await claim(f,row);assert.equal(claimed.status,'running');await claim(f,row);
    const manifestResponse=await runner(f,row,'manifest');const manifest=await manifestResponse.json();
    assert.equal(manifest.commit,head);assert.equal(manifest.runtimeSha256,QA_SOURCE);
    assert(!JSON.stringify(manifest).includes(f.env.TEST_GITHUB_ACTIONS_TOKEN));
    assert.equal(manifest.inputs.on.generation.configRevision,'b'.repeat(64));assert.equal(manifest.inputs.off.generation.configRevision,'c'.repeat(64));
    assert.equal(manifest.inputs.on.files.length,13);assert.equal(manifest.inputs.off.files.length,11);
    assert.equal(await sha256(new Uint8Array(await (await runner(f,row,'inputs/off')).arrayBuffer())),state.inputs[1].zipSha256);
    await assert.rejects(runner(f,row,'inputs/onRoundtrip'),/not approved/);
  }finally{f.close();}
});
test('authenticated head lookup fails closed with bounded status diagnostics and no request or credential persistence',async()=>{
  const valid={ref:'refs/heads/'+QA_BRANCH,object:{type:'commit',sha:head}};
  const variants=[
    ...[401,403,404,429,503].map(status=>({name:'HTTP '+status,reply:secret=>new Response(secret,{status}),diagnostic:'GitHub HTTP '+status})),
    {name:'redirect',reply:()=>new Response(null,{status:302,headers:{location:'https://foreign.example.invalid/secret'}}),diagnostic:'GitHub HTTP 302'},
    {name:'followed redirect',reply:()=>{const r=new Response(JSON.stringify(valid));Object.defineProperty(r,'redirected',{value:true});return r;}},
    {name:'transport',reply:secret=>{throw Error(secret);},diagnostic:'GitHub transport unavailable'},
    {name:'body read',reply:secret=>({status:200,redirected:false,headers:new Headers(),body:{getReader(){throw Error(secret);}}})},
    {name:'JSON',reply:secret=>new Response(secret)},
    {name:'32KiB limit',reply:()=>new Response(' '.repeat(32769))},
    {name:'null',reply:()=>new Response('null')},
    {name:'ref',reply:()=>new Response(JSON.stringify({...valid,ref:'refs/heads/main'}))},
    {name:'object type',reply:()=>new Response(JSON.stringify({...valid,object:{...valid.object,type:'tag'}}))},
    {name:'commit',reply:()=>new Response(JSON.stringify({...valid,object:{...valid.object,sha:'a'.repeat(39)}}))},
  ];
  for(const item of variants){const f=await fixture(),calls=[];try{
    const secret=f.env.TEST_GITHUB_ACTIONS_TOKEN;
    await assert.rejects(requestFixture(f,{fetcher:async(url,options)=>{
      calls.push({url,options});assert.equal(url,'https://api.github.com/repos/Mbaucal/prebid-professor/git/ref/heads/'+QA_BRANCH);
      assert.equal(options.headers.Authorization,'Bearer '+secret);assert.equal(options.redirect,'manual');return item.reply(secret);
    }}),error=>{
      assert.equal(error.status,503,item.name);assert.match(error.message,/The reviewed TEST workflow head could not be confirmed/);
      if(item.diagnostic)assert(error.message.includes(item.diagnostic),item.name);
      assert(error.message.length<160);assert(!error.message.includes(secret));assert(!error.message.includes('foreign.example.invalid'));return true;
    });
    assert.equal(calls.length,1);const state=(await readState(f.env.BUILDS)).state;
    assert.equal(state.revision,2);assert.equal(state.inputs.length,2);assert.equal(state.requests.length,0);
    assert(!f.qaPuts.some(key=>key.includes('/manifests/')));assert(!JSON.stringify(state).includes(secret));
    assert.equal(f.log.puts.length,0);
  }finally{f.close();}}
});
test('the exact 32KiB authenticated head response retains source pinning and dispatches once',async()=>{
  const f=await fixture(),calls=[];try{
    const json=JSON.stringify({ref:'refs/heads/'+QA_BRANCH,object:{type:'commit',sha:head},note:'é'.repeat(100)});
    const body=json+' '.repeat(32768-new TextEncoder().encode(json).length);
    assert.equal(new TextEncoder().encode(body).length,32768);assert(body.length<32768);
    const row=await requestFixture(f,{fetcher:async(url,options)=>{calls.push({url,options});return options.method?new Response(null,{status:204}):new Response(body);}});
    assert.equal(row.status,'queued');assert.equal(row.commit,head);assert.equal(calls.length,2);
    assert.equal(calls.filter(item=>item.options.method==='POST').length,1);
  }finally{f.close();}
});
test('head metadata limits count UTF8 bytes and cancel over-limit streams before another read',async()=>{
  const valid={ref:'refs/heads/'+QA_BRANCH,object:{type:'commit',sha:head}},encoder=new TextEncoder();
  for(const kind of ['declared length','UTF8 overflow','chunked overflow','invalid UTF8']){
    const f=await fixture();let pulls=0,cancels=0;try{
      const unicode=JSON.stringify({...valid,note:'é'.repeat(17000)}),unicodeBytes=encoder.encode(unicode);
      assert(unicode.length<32768);assert(unicodeBytes.length>32768);
      const chunks=kind==='UTF8 overflow'?[unicodeBytes]:[encoder.encode(' '.repeat(16384)),encoder.encode(' '.repeat(16385))];
      const fetcher=async()=>{
        if(kind==='declared length')return {status:200,redirected:false,headers:new Headers({'content-length':'32769'}),body:{getReader(){assert.fail('Oversized declaration must be refused before reading');}}};
        if(kind==='invalid UTF8')return new Response(new Uint8Array([0xc0,0xaf]));
        return new Response(new ReadableStream({
          pull(controller){const chunk=chunks[pulls++];if(chunk)controller.enqueue(chunk);else controller.error(Error(f.env.TEST_GITHUB_ACTIONS_TOKEN));},
          cancel(){cancels++;},
        },{highWaterMark:0}));
      };
      await assert.rejects(requestFixture(f,{fetcher}),error=>{
        assert.equal(error.status,503,kind);assert.match(error.message,/head could not be confirmed/);
        assert(!error.message.includes(f.env.TEST_GITHUB_ACTIONS_TOKEN));return true;
      });
      if(kind==='UTF8 overflow'||kind==='chunked overflow'){
        assert.equal(pulls,chunks.length,kind);assert.equal(cancels,1,kind);
      }
      const state=(await readState(f.env.BUILDS)).state;assert.equal(state.revision,2);assert.equal(state.requests.length,0);
      assert(!f.qaPuts.some(key=>key.includes('/manifests/')));assert.equal(f.log.puts.length,0);
    }finally{f.close();}
  }
});
test('stale form, role reversal, missing acknowledgement and duplicate dispatch fail without publisher writes',async()=>{
  const f=await fixture();try{
    const calls=[],row=await requestFixture(f,{fetcher:github(calls)}),state=(await readState(f.env.BUILDS)).state;
    const body={revision:state.revision,inputIds:row.inputs,acknowledge:true};
    await assert.rejects(createQaRequest(f.env,TEST_EMAIL,{...body,revision:0},{time:fixtureTime,fetcher:github(calls)}),/changed/);
    await assert.rejects(createQaRequest(f.env,TEST_EMAIL,{...body,acknowledge:false},{time:fixtureTime,fetcher:github(calls)}),/Review/);
    await assert.rejects(createQaRequest(f.env,TEST_EMAIL,{...body,inputIds:{on:body.inputIds.off,off:body.inputIds.on}},{time:fixtureTime,fetcher:github(calls)}),/roles differ/);
    await assert.rejects(createQaRequest(f.env,TEST_EMAIL,body,{time:fixtureTime,fetcher:github(calls)}),/already have a request/);
    assert.equal(calls.filter(item=>item.options.method==='POST').length,1);assert.equal((await readState(f.env.BUILDS)).state.requests.length,1);
  }finally{f.close();}
});
test('uncertain dispatch is retained without automatic repetition or deployment fallback',async()=>{
  const f=await fixture(),calls=[];try{
    const row=await requestFixture(f,{fetcher:github(calls,{lost:true})});assert.equal(row.status,'dispatch-unknown');
    await claim(f,row);assert.equal((await readState(f.env.BUILDS)).state.requests[0].status,'running');
    assert.equal(calls.filter(item=>item.options.method==='POST').length,1);
    assert(!calls.some(item=>item.url.includes('deploy-pages')));
  }finally{f.close();}
});
test('claims reject wrong source, manifest, runner, extra fields, expiry and foreign identity',async()=>{
  const f=await fixture();try{
    const row=await requestFixture(f);
    await assert.rejects(claim(f,row,{commit:'c'.repeat(40)}),/source or manifest differs/);
    await assert.rejects(claim(f,row,{manifestSha256:'d'.repeat(64)}),/source or manifest differs/);
    await assert.rejects(claim(f,row,{}, {secret:'wrong'}),/authorization required/);
    await assert.rejects(runner(f,row,'manifest'),/Claim this exact/);
    await claim(f,row);
    await assert.rejects(claim(f,row,{runId:'999'}),/already claimed/);
    await assert.rejects(runner(f,row,'manifest',undefined,{run:'999'}),/Claim this exact/);
    await assert.rejects(runner(f,row,'manifest',undefined,{time:fixtureTime+QA_TTL+1}),/expired/);
    await assert.rejects(claim(f,row,{unexpected:true}),/Unknown request field/);
  }finally{f.close();}
});
test('the first claim verifies actual public GitHub run metadata and caches only that identity',async()=>{
  const f=await fixture();try{
    const row=await requestFixture(f),base=(await readState(f.env.BUILDS)).state.revision;
    for(const patch of [{id:999},{repository:{full_name:'another/repository'}},{path:'.github/workflows/deploy-pages-release.yml'},
      {event:'pull_request'},{head_sha:'c'.repeat(40)},{head_branch:'main'},{status:'queued'},{status:'completed'}]){
      await assert.rejects(claim(f,row,{}, {fetcher:actualRun(patch)}),/not the approved compatibility workflow/);
      assert.equal((await readState(f.env.BUILDS)).state.revision,base);
    }
    await assert.rejects(claim(f,row,{runId:'999'},{fetcher:actualRun()}),/not the approved compatibility workflow/);
    await assert.rejects(claim(f,row,{}, {fetcher:async()=>{throw Error('Synthetic public API unavailable');}}),/could not be verified/);
    await assert.rejects(claim(f,row,{}, {fetcher:async()=>new Response('{}',{status:503})}),/could not be verified/);
    const calls=[];await claim(f,row,{}, {fetcher:actualRun({},calls)});
    assert.equal(calls.length,1);assert.equal(calls[0].url,'https://api.github.com/repos/Mbaucal/prebid-professor/actions/runs/'+runId);
    assert.equal(calls[0].options.redirect,'error');assert(calls[0].options.signal instanceof AbortSignal);
    assert.equal(calls[0].options.headers.Authorization,'Bearer '+f.env.TEST_GITHUB_ACTIONS_TOKEN);
    await claim(f,row,{}, {fetcher:async()=>assert.fail('Cached identical claim must not fetch GitHub again')});
    const cached=(await readState(f.env.BUILDS)).state.requests[0].verifiedRun;
    assert.equal(cached.runId,runId);assert.equal(cached.commit,head);assert.equal(cached.event,'workflow_dispatch');
    assert(!JSON.stringify(cached).includes(f.env.TEST_GITHUB_ACTIONS_TOKEN));
  }finally{f.close();}
});
test('authenticated run lookup retains redirect, size and identity guards without exposing transport data',async()=>{
  const f=await fixture();try{
    const row=await requestFixture(f),base=(await readState(f.env.BUILDS)).state.revision,secret=f.env.TEST_GITHUB_ACTIONS_TOKEN;
    const variants=[
      ...[401,403,404,429,503].map(status=>({reply:()=>new Response(secret,{status}),diagnostic:'GitHub HTTP '+status})),
      {reply:()=>new Response(null,{status:302,headers:{location:'https://foreign.example.invalid/secret'}}),diagnostic:'GitHub HTTP 302'},
      {reply:()=>{const r=new Response('{}');Object.defineProperty(r,'redirected',{value:true});return r;}},
      {reply:()=>{throw Error(secret);},diagnostic:'GitHub transport unavailable'},
      {reply:()=>new Response(secret)},
      {reply:()=>new Response(' '.repeat(64*1024+1))},
      {reply:()=>new Response('{}',{headers:{'content-length':String(64*1024+1)}})},
    ];
    for(const item of variants){let count=0;
      await assert.rejects(claim(f,row,{}, {fetcher:async(url,options)=>{
        count++;assert.equal(url,'https://api.github.com/repos/Mbaucal/prebid-professor/actions/runs/'+runId);
        assert.equal(options.headers.Authorization,'Bearer '+secret);assert.equal(options.redirect,'error');return item.reply();
      }}),error=>{
        assert.equal(error.status,503);assert.match(error.message,/The actual GitHub workflow identity could not be verified/);
        if(item.diagnostic)assert(error.message.includes(item.diagnostic));
        assert(error.message.length<160);assert(!error.message.includes(secret));assert(!error.message.includes('foreign.example.invalid'));return true;
      });
      assert.equal(count,1);const state=(await readState(f.env.BUILDS)).state;
      assert.equal(state.revision,base);assert.equal(state.requests[0].status,'queued');assert.equal(state.requests[0].runId,undefined);
      assert(!JSON.stringify(state).includes(secret));
    }
    const value={id:Number(runId),repository:{full_name:'Mbaucal/prebid-professor'},path:'.github/workflows/test-workspace.yml',
      event:'workflow_dispatch',head_sha:head,head_branch:QA_BRANCH,status:'in_progress'};
    await claim(f,row,{}, {fetcher:async()=>new Response(JSON.stringify(value).padEnd(64*1024,' '))});
    assert.equal((await readState(f.env.BUILDS)).state.requests[0].status,'running');
  }finally{f.close();}
});
test('an explicit OFF-only cohort needs no owned SDK and cannot claim dual-mode coverage',async()=>{
  const f=await fixture();try{
    const bytes=await original(false);await receipt(f,bytes);
    const staged=await stage(f,bytes);
    const saved=await createQaRequest(f.env,TEST_EMAIL,{revision:staged.revision,inputIds:{off:staged.input.id},acknowledge:true},{time:fixtureTime,fetcher:github()});
    const row=saved.request;assert.equal(row.requestedCohort,'adx-only');assert.deepEqual(row.modeCoverage,{adx:true,prebid:false});
    await claim(f,row);const manifest=await (await runner(f,row,'manifest')).json();
    assert.deepEqual(Object.keys(manifest.inputs),['off']);assert.equal(manifest.inputs.off.prebidBuild,null);
    assert.equal(manifest.inputs.off.nativeBootstrap,null);assert.equal(manifest.requestedCohort,'adx-only');
    assert.deepEqual(manifest.modeCoverage,{adx:true,prebid:false});
    await assert.rejects(runner(f,row,'inputs/on'),/not approved/);
    for(const engine of ['chromium','firefox','webkit']){
      const proof=zipSync({'receipt.json':new TextEncoder().encode(JSON.stringify({engine,scope:'adx-only'}))}),hash=await sha256(proof);
      await nativeQaRunnerResponse(new Request(QA_ORIGIN+'/test-api/native-qa/runner/'+row.id+'/proof/'+engine,{method:'POST',headers:{authorization:'Bearer '+NATIVE_QA_SECRET,
        'x-tessera-run-id':runId,'content-type':'application/zip','x-tessera-proof-sha256':hash},body:proof}),f.env,{}, {time:fixtureTime});
      const body={runId,commit:head,status:'pass',proof:{sha256:hash,byteSize:proof.length},receipt:{engine,manifestSha256:row.manifestSha256,runtimeSha256:QA_SOURCE,
        requestedCohort:'adx-only',commandsPlanned:2,commandsAttempted:2,commandsPassed:2,casesTotal:6,casesPassed:6}};
      await assert.rejects(runner(f,row,'results/'+engine,{...body,receipt:{...body.receipt,requestedCohort:'dual-mode'}}),/another compatibility workflow/);
      await runner(f,row,'results/'+engine,body);
    }
    const finished=(await readState(f.env.BUILDS)).state.requests[0];assert.equal(finished.status,'pass');assert.equal(finished.requestedCohort,'adx-only');
    assert.equal(finished.results.chromium.receipt.requestedCohort,'adx-only');assert.equal(f.log.puts.length,0);
  }finally{f.close();}
});
test('private proofs and safe results are immutable; incomplete execution cannot become a pass',async()=>{
  const f=await fixture();try{
    const row=await requestFixture(f);await claim(f,row);
    const proof=zipSync({'receipt.json':new TextEncoder().encode('{"private":"synthetic-only"}')});const proofHash=await sha256(proof);
    async function upload(engine,body=proof){return nativeQaRunnerResponse(new Request(QA_ORIGIN+'/test-api/native-qa/runner/'+row.id+'/proof/'+engine,{method:'POST',headers:{authorization:'Bearer '+NATIVE_QA_SECRET,'x-tessera-run-id':runId,'content-type':'application/zip','x-tessera-proof-sha256':await sha256(body)},body}),f.env,{}, {time:fixtureTime});}
    for(const engine of ['chromium','firefox','webkit']){
      if(engine==='chromium'){
        const interrupted=new Request(QA_ORIGIN+'/test-api/native-qa/runner/'+row.id+'/proof/'+engine,{method:'POST',headers:{authorization:'Bearer '+NATIVE_QA_SECRET,'x-tessera-run-id':runId,'content-type':'application/zip','x-tessera-proof-sha256':proofHash},body:new Uint8Array([0])});
        await assert.rejects(nativeQaRunnerResponse(interrupted,f.env,{}, {time:fixtureTime}),/checksum differs/);
      }
      const pin=await (await upload(engine)).json();assert.deepEqual(pin,{engine,sha256:proofHash,byteSize:proof.length});await upload(engine);
      await assert.rejects(upload(engine,new Uint8Array([1,2,3])),/Prior private evidence cannot be replaced/);
      const body={runId,commit:head,status:engine==='firefox'?'fail':'pass',proof:{sha256:proofHash,byteSize:proof.length},receipt:{engine,manifestSha256:row.manifestSha256,runtimeSha256:QA_SOURCE,requestedCohort:'dual-mode',commandsPlanned:2,commandsAttempted:2,commandsPassed:engine==='firefox'?1:2,casesTotal:6,casesPassed:engine==='firefox'?5:6}};
      assert.throws(()=>result({...body,status:'pass',receipt:{...body.receipt,commandsAttempted:1,commandsPassed:1}},engine),/Incomplete execution/);
      assert.throws(()=>result({...body,receipt:{...body.receipt,rawConfig:'never'}},engine),/approved counters and hashes/);
      await runner(f,row,'results/'+engine,body);await runner(f,row,'results/'+engine,body);
      await assert.rejects(runner(f,row,'results/'+engine,{...body,status:'fail',receipt:{...body.receipt,casesTotal:7}}),/cannot be replaced/);
    }
    const state=(await readState(f.env.BUILDS)).state;assert.equal(state.requests[0].status,'fail');
    assert.equal([...f.qaObjects.keys()].filter(key=>key.startsWith('test-native-qa/v1/proofs/')).length,1,'Rejected proof replacements leave no untracked object');
    await assert.rejects(claim(f,row),/already claimed or completed/);
    const download=await nativeQaResponse(new Request(QA_ORIGIN+'/test-api/native-qa/requests/'+row.id+'/proof/chromium'),f.env,actor,{});
    assert.equal(download.headers.get('cache-control'),'private, no-store');assert.equal(await sha256(new Uint8Array(await download.arrayBuffer())),proofHash);
    await assert.rejects(nativeQaResponse(new Request(QA_ORIGIN+'/test-api/native-qa/requests/'+row.id+'/proof/chromium'),f.env,{email:'other@example.invalid'},{}),/not found/);
  }finally{f.close();}
});
test('fixed private history caps preserve prior originals; CAS races never discard evidence',async()=>{
  const f=await fixture();try{
    const first=await readState(f.env.BUILDS);const attempts=await Promise.allSettled([
      changeState(f.env.BUILDS,first.state.revision,state=>{state.inputs=[];}),
      changeState(f.env.BUILDS,first.state.revision,state=>{state.inputs=[];}),
    ]);assert.equal(attempts.filter(item=>item.status==='fulfilled').length,1);
    const on=await original(true);await receipt(f,on);
    await changeState(f.env.BUILDS,undefined,state=>{state.inputs=Array.from({length:MAX_INPUTS},()=>({id:crypto.randomUUID(),zipSha256:'e'.repeat(64)}));});
    await assert.rejects(stage(f,on),/history is full/);
    assert.equal((await readState(f.env.BUILDS)).state.inputs.length,MAX_INPUTS);assert.equal(MAX_REQUESTS,24);
  }finally{f.close();}
});
test('TEST host, existing session, same-origin and exact runner namespace guard every entry',async()=>{
  const f=await fixture();try{
    const login=await worker.fetch(new Request(QA_ORIGIN+'/api/auth/login',{method:'POST',headers:{origin:QA_ORIGIN,'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams({email:TEST_EMAIL,password:TEST_PASSWORD})}),f.env);
    assert.equal(login.status,303);const cookie=login.headers.get('set-cookie').split(';')[0];
    assert.equal((await worker.fetch(new Request(QA_ORIGIN+'/native-qa'),f.env)).status,303);
    const page=await worker.fetch(new Request(QA_ORIGIN+'/native-qa',{headers:{cookie}}),f.env);assert.equal(page.status,200);assert((await page.text()).includes('Compatibility checks'));
    for(const headers of [{cookie},{cookie,origin:'https://foreign.example.invalid'}, {origin:QA_ORIGIN}]){
      const r=await worker.fetch(post('/test-api/native-qa/requests',{revision:0,inputIds:{},acknowledge:true},headers),f.env);assert([401,403].includes(r.status));
    }
    const outside=await worker.fetch(new Request('https://prebid-professor.mbaucal.workers.dev/test-api/native-qa/state',{headers:{cookie}}),f.env);assert.equal(outside.status,404);
    const fake=await worker.fetch(post('/test-api/native-qa/runner/not-a-uuid/claim',{}, {authorization:'Bearer '+NATIVE_QA_SECRET}),f.env);assert.notEqual(fake.status,200);
    assert.equal(f.qaPuts.length,0);assert.equal(f.log.puts.length,0);
  }finally{f.close();}
});
