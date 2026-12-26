import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {unzipSync} from 'fflate';
import {neutralDraft} from '../support/neutral-ab-fixtures.mjs';
import {syntheticDraft,versionReader} from '../support/ab-synthetic-drafts.mjs';
import {memoryR2} from '../support/memory-r2.mjs';
import {pageCountingConfig} from '../support/ab-page-count-page.mjs';
import {checkAbCompatibility,composeAbBundle,abGamIdentity,isAbTestSchema} from '../../worker/experiments/ab-bundle.mjs';
import {createAbTest,readAbTest,readAbZip,listAbTests} from '../../worker/experiments/ab-store.mjs';
import {abTestsResponse} from '../../worker/experiments/ab-tests-api.mjs';
import {AB_LOADER_TEMPLATE} from '../../worker/experiments/ab-loader-1.5.0.mjs';
import registry from '../../worker/experiments/ab-loader-registry.json' with {type:'json'};
import {PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE} from '../../shared/runtime-branding/public-contract-v1.mjs';

const encode=new TextEncoder(),decode=new TextDecoder(),hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const site='neutral-site',actor={email:'qa@example.invalid'};

async function input(){return {site,actor,a:await neutralDraft(),b:await neutralDraft({label:'B'}),name:'Cache comparison',testId:'neutral_1',trafficBPercent:50,reportingKey:'VersionId'};}
const checked=async value=>{const result=await checkAbCompatibility(value);assert.equal(result.compatible,true,JSON.stringify(result));return result;};

test('future pair chooses pinned neutral loader, keeps each saved arm exact and publishes only VersionId/Variant without collection',async()=>{
  const value=await input(),result=await checked(value),bundle=await composeAbBundle(value),files=unzipSync(bundle.zip);
  assert(result.checks.some(c=>c.check==='public-output'&&c.result==='neutral-owned-protocol'));
  assert.deepEqual(bundle.record.loader,{version:'1.5.0',sha256:hash(AB_LOADER_TEMPLATE)});assert.equal(registry['1.5.0'].sha256,hash(AB_LOADER_TEMPLATE));
  assert.equal(bundle.record.schema,'ad-ab-test-1');assert.equal(isAbTestSchema(bundle.record),true);assert.equal(isAbTestSchema({...bundle.record,schema:'tessera-ab-test-1'}),false);
  assert.deepEqual(abGamIdentity(bundle.record),{key:'VersionId',value:value.testId,label:'Version ID'});
  for(const side of ['A','B']){const arm=bundle.record.arms[side],bytes=value[side.toLowerCase()].files['ads.min.js'];assert.deepEqual(files[arm.path],bytes);assert.equal(arm.sha256,hash(bytes));assert.equal(arm.integrity,'sha384-'+createHash('sha384').update(bytes).digest('base64'));}
  assert.deepEqual(files['prebid.js'],value.a.files['prebid.js']);
  for(const bytes of Object.values(files))assert.doesNotMatch(decode.decode(bytes),/tessera/i);
  assert.doesNotMatch(decode.decode(files['ads.js']),/sendBeacon|pageCounting|\/collect|fetch\(/);assert.equal(bundle.record.pageCounting,undefined);
  assert.equal(bundle.zipSha256,hash(bundle.zip));assert.equal((await composeAbBundle(value)).zipSha256,bundle.zipSha256);
});

test('mixed and counted neutral combinations refuse before writes; a valid corrected retry succeeds',async()=>{
  const value=await input(),legacy=await syntheticDraft({siteId:site}),r2=memoryR2();
  for(const [changes,code] of [[{a:legacy},'public-script-formats-differ'],[{b:legacy},'public-script-formats-differ'],[{pageCounting:pageCountingConfig()},'neutral-counting-unavailable'],[{loaderVersion:'1.2.0'},'neutral-loader-required'],[{reportingKey:'TestId'},'neutral-version-id-required']]){
    const result=await checkAbCompatibility({...value,...changes});assert.equal(result.compatible,false);assert.equal(result.refusal.code,code);assert.match(result.refusal.message,/Choose|choose|Script|Generate|New/);
    await assert.rejects(composeAbBundle({...value,...changes}),e=>e.code===code&&e.status===422);
    if(!changes.loaderVersion)await assert.rejects(createAbTest(r2.bucket,{...value,...changes}),e=>e.code===code&&e.status===422);
    assert.equal(r2.log.puts.length,0);
  }
  const save=await createAbTest(r2.bucket,value);assert.equal(save.created,true);assert.equal(save.record.loader.version,'1.5.0');
  const puts=r2.log.puts.length,retry=await createAbTest(r2.bucket,value);assert.equal(retry.created,false);assert.equal(r2.log.puts.length,puts);assert.deepEqual(retry.record,save.record);
  assert.deepEqual((await readAbZip(r2.bucket,site,save.record.id)).bytes,(await composeAbBundle(value)).zip);
  assert.equal((await readAbTest(r2.bucket,site,save.record.id)).record.schema,'ad-ab-test-1');assert.equal((await listAbTests(r2.bucket,site)).tests.length,1);
});

test('neutral startup proof checks parsed statements and shared marker semantics after real formatting minification',async()=>{
  const value=await input();await checked(value);
  for(const changes of [{helper:PUBLIC_EXISTING_RUNTIME_GUARD_SOURCE.replace("values[1] !== values[0]","false")},{third:''},{third:'if(false)return;'}]){
    const bad=await neutralDraft({label:'B',...changes}),result=await checkAbCompatibility({...value,b:bad});assert.equal(result.compatible,false);assert.equal(result.refusal.code,'startup-guard-missing');
  }
});

test('publisher strings remain byte-exact while owned protocols are neutral; old version pairs retain frozen output',async()=>{
  const label='Publisher Tessera input',partner='partner-tessera-77',a=await neutralDraft({label,publisher:{partner},script:`window.partnerId=${JSON.stringify(partner)};`}),b=await neutralDraft({label:'B'}),value={...await input(),a,b,name:label};
  const bundle=await composeAbBundle(value),loader=decode.decode(bundle.files['ads.js']);assert(loader.includes(label));assert(decode.decode(bundle.files[bundle.record.arms.A.path]).includes(partner));
  assert.doesNotMatch(loader,/__tessera|__TESSERA|tessera-ab-|\[Tessera\]/);
  const oldInput={...value,a:await syntheticDraft({siteId:site}),b:await syntheticDraft({siteId:site,note:'B',script:'window.arm="B";'})};
  const old=await composeAbBundle({...oldInput,loaderVersion:'1.2.0'}),auto=await composeAbBundle(oldInput);assert.equal(old.record.schema,'tessera-ab-test-1');assert.equal(auto.zipSha256,old.zipSha256);assert.deepEqual(auto.zip,old.zip);
  // Registration is append-only: existing release pins are unchanged.
  const historical=JSON.parse(execFileSync('git',['show','e43ff6dc2cf6d0a531ccc46fe2ca963d1c6fecb2:worker/experiments/ab-loader-registry.json'],{encoding:'utf8'}));
  assert.deepEqual(Object.fromEntries(Object.entries(registry).filter(([key])=>!['1.5.0','1.6.0','1.6.1','1.6.2','1.6.3','1.7.0','1.7.1','1.7.2','1.7.3','1.7.4','1.7.5','1.7.6','1.7.7','1.7.8','1.7.9','1.7.10','1.7.11'].includes(key))),historical);
  assert.deepEqual(Object.fromEntries(Object.entries(registry).filter(([key])=>key.startsWith('1.7.')&&!['1.7.6','1.7.7'].includes(key))),{
    '1.7.0':{sha256:'192929a269724e3b17b73a576111e0438998ee4bac5e7401c170a29b0f2576b7',created:'2026-12-21'},
    '1.7.1':{sha256:'a53395fb19cbb45f5b63cb13a2622d9a79d67f9031217b08d6e1b2b0a8bc6be4',created:'2026-12-21'},
    '1.7.2':{sha256:'17c8cea07f199741664f716ad36125b3b8bb8e2f2af114add2f190e30334cad3',created:'2026-12-22'},
    '1.7.3':{sha256:'ba4d757b32f75c77d4dd99d88626677c05f1bf618930df148973e4b48bf56115',created:'2026-12-22'},
    '1.7.4':{sha256:'f81aa34a9c116286558949372e1c9cbc3d19d7e310cab64186f81be4c904e8dd',created:'2026-12-23'},
    '1.7.5':{sha256:'0962e5f7065277e9db1fee61ca5d54dc0a682dd06c24d30d69e4bf2e293f4964',created:'2026-12-23'},
    '1.7.8':{sha256:'07cfbd5df35afdc03acfc8fe57b1d0293a4e0e04b2e7c325f0d39cd72f5e88a8',created:'2026-12-24'},
    '1.7.9':{sha256:'11c96c296ba5d18e7dd85d35ae5a9917c07ae35094e1e01504d38ebd20bdc716',created:'2026-12-24'},
    '1.7.10':{sha256:'df71c63dd374c25a1cb7f61042695cf6dfcb70cd5a6e9d55bd5fa34927467d0a',created:'2026-12-25'},
    '1.7.11':{sha256:'06e10fd083db9b2533aeb077ad0d6f5b14cd36587c788032b81afc1ef9de13e6',created:'2026-12-25'},
  });
});

test('existing compatibility/save/download flow chooses neutral, reports mixed errors, and preserves CAS recovery',async()=>{
  const value=await input(),legacy=await syntheticDraft({siteId:site}),r2=memoryR2(),reader=versionReader([value.a,value.b,legacy]),base='/api/ab-tests';
  async function call(path,body){return abTestsResponse(new Request('https://admin.example'+base+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}),{bucket:r2.bucket,site,actor,base,headers:{},testOnly:true,readVersion:reader.readVersion});}
  const body={name:value.name,testId:value.testId,trafficBPercent:50,reportingKey:'VersionId',a:value.a.release.id,b:value.b.release.id};
  const refused=await call('/check',{...body,a:legacy.release.id});assert.equal(refused.status,200);assert.equal((await refused.json()).refusal.code,'public-script-formats-differ');assert.equal(r2.log.puts.length,0);
  const dry=await call('/check',body);assert.equal(dry.status,200);assert.equal((await dry.json()).compatible,true);assert.equal(r2.log.puts.length,0);
  const save=await call('',body);assert.equal(save.status,201);assert.equal((await save.json()).record.loader.version,'1.5.0');const puts=r2.log.puts.length;
  const retry=await call('',body);assert.equal(retry.status,200);assert.equal((await retry.json()).created,false);assert.equal(r2.log.puts.length,puts);
});
