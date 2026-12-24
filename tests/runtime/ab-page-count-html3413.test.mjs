import {descriptor as runtime3413Descriptor} from '../../.generated/runtime-3413-manifest.mjs';
/** Mutable reporting only. Real SQLite intake and immutable bundle storage only; no saved ad program is executed. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {store} from '../support/ab-page-count-fixture.mjs';
import {memoryR2} from '../support/memory-r2.mjs';
import {bidCacheSite} from './bid-cache323-site.mjs';
import {createArtifactBuilder3413} from '../../worker/runtime-3413/artifact-candidate.mjs';
import {pinRuntime} from '../../worker/runtime/version-pin.mjs';
import {describeCandidate} from '../../worker/runtime/draft-release-store.mjs';
import {createAbTest,readAbTest,readAbZip} from '../../worker/experiments/ab-store.mjs';
import {abGamIdentity} from '../../worker/experiments/ab-bundle.mjs';
import {readPageCounts,createPageCountingProvider,receivePageCount} from '../../worker/experiments/ab-page-count-store.mjs';
import {PAGE_COUNT_ENDPOINT} from '../../worker/experiments/ab-page-count-contracts.mjs';

const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const registry=JSON.parse(readFileSync('worker/experiments/ab-loader-registry.json','utf8'));
const testIdLoaders=['1.0.0','1.0.1','1.0.2','1.1.0','1.1.1'];
const versionIdLoaders=['1.2.0','1.3.0','1.4.0','1.4.1','1.5.0','1.6.0','1.6.1','1.6.2','1.6.3','1.7.0','1.7.1','1.7.2','1.7.3','1.7.4','1.7.5','1.7.6','1.7.7','1.7.8','1.7.9'];
const record=version=>({id:'abx-'+'a'.repeat(64),site:'identity-site',testId:'identity_case',trafficBPercent:50,
  loader:{version,sha256:registry[version]?.sha256??'f'.repeat(64)},
  arms:{A:{release:'a',sha256:'b'.repeat(64)},B:{release:'b',sha256:'c'.repeat(64)}},bundle:{zipSha256:'d'.repeat(64)}});

test('counting source projections retain the verified identity of every registered immutable loader',async()=>{
  assert.deepEqual(Object.keys(registry),[...testIdLoaders,...versionIdLoaders],'Classify each new saved-loader identity explicitly');
  const env={get DB(){assert.fail('An uninstrumented projection must not open or initialize counting storage');}};
  for(const version of Object.keys(registry)){
    const saved=record(version),before=structuredClone(saved),expected=testIdLoaders.includes(version)?'TestId':'VersionId';
    const detail=await readPageCounts(env,{site:saved.site,record:saved,recordSha256:'e'.repeat(64)});
    assert.equal(detail.status,'unsupported');assert.equal(detail.supported,false);
    assert.equal(detail.source.reportingKey,expected,version);
    assert.deepEqual(abGamIdentity(saved),{key:expected,value:saved.testId,label:'Version ID'},version);
    assert.deepEqual(saved,before);
  }
  const unknown=record('1.7.10');
  assert.throws(()=>abGamIdentity(unknown),/no verified GAM identity/);
  assert.equal((await readPageCounts(env,{site:unknown.site,record:unknown,recordSha256:'e'.repeat(64)})).source.reportingKey,'TestId','Unknown future loaders do not acquire VersionId by a broad version comparison');
});

test('actual counted HTML 3.41.3 candidates keep VersionId across immutable ZIP and TEST counting storage',async()=>{
  const originalFetch=globalThis.fetch;globalThis.fetch=()=>assert.fail('No publisher, GAM, SSP or collector network');
  const db=store(),r2=memoryR2({prefix:''}),site='counted-html-fixture',origin='https://'+site+'.example.invalid';
  const now=Date.parse('2026-12-24T12:00:00Z'),actor={email:'counted3413@fixture.invalid'},testId='html3413_counted';
  try{
    async function arm(label,timeout){
      const snapshot=bidCacheSite(),config=JSON.parse(snapshot.config.config_json);config.enablePrebid=false;
      snapshot.site={...snapshot.site,id:site,domain:site+'.example.invalid'};snapshot.config.config_json=JSON.stringify(config);
      snapshot.rules=[{rule_key:'__DEFAULT__',rule_json:JSON.stringify({timeout,refresh:{enabled:false}})}];
      const before=structuredClone(snapshot),candidate=await createArtifactBuilder3413(runtime3413Descriptor)({snapshot,
        pin:pinRuntime(runtime3413Descriptor,{allowPreview:true}),buildTimestamp:'20261224_120000'});
      assert.deepEqual(snapshot,before);
      const {descriptor}=await describeCandidate(site,candidate);
      return {files:candidate.files,release:{id:descriptor.releaseId,siteId:site,note:label}};
    }
    const a=await arm('Version A',800),b=await arm('Version B',1200),sources=structuredClone([a,b]);
    const provider=createPageCountingProvider({env:db.env,site,actor,domain:site+'.example.invalid',
      endpoint:'https://control.example.invalid'+PAGE_COUNT_ENDPOINT,now:()=>now});
    const pageCounting=await provider.prepare({site,testId,a,b,options:{population:'all-assigned-v1',timeZone:'UTC',allowedOrigins:[origin],
      startsAt:new Date(now-60000).toISOString(),endsAt:new Date(now+3600000).toISOString()}});
    const saved=await createAbTest(r2.bucket,{site,actor,a,b,name:'Counted HTML identity',testId,trafficBPercent:50,reportingKey:'VersionId',pageCounting,now:new Date(now)});
    await provider.register(saved);const immutable=saved.record,readArgs={site,record:immutable,recordSha256:saved.recordSha256,now};
    assert.equal(immutable.loader.version,'1.7.7');assert.deepEqual(abGamIdentity(immutable),{key:'VersionId',value:testId,label:'Version ID'});
    for(const source of Object.values(immutable.arms))assert.equal(source.runtimeVersion,'3.41.3');
    for(const source of Object.values(immutable.sources))assert.equal(source.effectiveConfigSha256.length,64);
    const zip=await readAbZip(r2.bucket,site,immutable.id);assert.equal(hash(zip.bytes),immutable.bundle.zipSha256);
    const before=await readPageCounts(db.env,readArgs);
    for(const [key,value]of Object.entries({reportingKey:'VersionId',site,experimentId:immutable.id,versionId:testId,
      recordSha256:saved.recordSha256,zipSha256:immutable.bundle.zipSha256}))assert.equal(before.source[key],value,key);
    assert.equal(before.collection.id,pageCounting.id);assert.equal(before.totals.A.received,0);
    const puts=r2.log.puts.length,payload={schemaVersion:1,collectionId:pageCounting.id,capability:pageCounting.capability,
      pageId:'a'.repeat(32),assigned:'A',assignedAt:now,sequence:0,observations:{requestedA:true,requestedB:false,executed:'A',
        fallback:false,loadError:false,excluded:false,terminalFailure:false}};
    assert.deepEqual(await receivePageCount(db.env,payload,{origin,now}),{accepted:true,collectionId:payload.collectionId,pageId:payload.pageId,sequence:0,origin});
    const after=await readPageCounts(db.env,readArgs),exported=JSON.parse(JSON.stringify(after));
    assert.deepEqual(after.source,before.source);assert.deepEqual(exported.source,before.source);
    for(const totals of [after.totals.A,exported.totals.A]){
      assert.equal(totals.received,1);assert.equal(totals.requestedA,1);assert.equal(totals.executedA,1);
    }
    assert.equal(after.totals.B.received,0);assert.equal(after.coverage,'unknown');assert.equal(after.revenueReady,false);
    assert.equal(r2.log.puts.length,puts,'Counting reads/intake must not rewrite immutable packages');
    assert.deepEqual((await readAbTest(r2.bucket,site,immutable.id)).record,immutable);
    assert.deepEqual((await readAbZip(r2.bucket,site,immutable.id)).bytes,zip.bytes);assert.deepEqual([a,b].map(value=>({...value,files:{...value.files}})),sources);
  }finally{db.close();globalThis.fetch=originalFetch;}
});
