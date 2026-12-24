/** TEST retained saved-loader identities only; no MAIN fixture, SDK or browser execution. */
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {abGamIdentity} from '../../worker/experiments/ab-bundle.mjs';
import {readPageCounts} from '../../worker/experiments/ab-page-count-store.mjs';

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
